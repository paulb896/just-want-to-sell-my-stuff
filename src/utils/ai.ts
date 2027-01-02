import { CATEGORY_MAP } from '../data/templates';
import type { AIResearchResult, ListingItem } from '../types';

const API_KEY_STORAGE = 'techstash-gemini-api-key';

export function getSavedGeminiKey(): string {
  try {
    return localStorage.getItem(API_KEY_STORAGE) || '';
  } catch {
    return '';
  }
}

export function saveGeminiKey(key: string): void {
  try {
    if (key.trim()) {
      localStorage.setItem(API_KEY_STORAGE, key.trim());
    } else {
      localStorage.removeItem(API_KEY_STORAGE);
    }
  } catch {
    // Ignore storage error
  }
}

export async function checkServerGeminiStatus(): Promise<boolean> {
  try {
    const res = await fetch('/api/ai/status');
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data.hasServerGeminiKey);
  } catch {
    return false;
  }
}

export function buildAntigravityPrompt(item: ListingItem): string {
  const cat = CATEGORY_MAP[item.category];
  const existingSpecs = item.specs
    .filter((s) => s.label.trim())
    .map((s) => `- ${s.label}: ${s.value.trim() || '(unknown - fill if standard for model)'}`)
    .join('\n');

  const today = new Date().toISOString().slice(0, 10);
  const currency = item.currency ?? 'CAD';
  const marketCond = item.marketCondition ?? 'normal';

  return `Today is ${today}. Research CURRENT (last 30-60 days) used/sold market prices (eBay.ca / eBay.com recently sold, r/CanadianHardwareSwap, r/hardwareswap, Swappa, PriceCharting) and tech specs for this item I want to sell on Slack in ${currency}:

Item: ${item.title || `${item.brand} ${item.model}`.trim() || '(describe item here)'}
Category: ${cat.label}
Condition: ${item.condition}
Condition Notes: ${item.conditionNotes || 'None yet'}
Includes: ${item.includes.length > 0 ? item.includes.join(', ') : 'Not specified'}
Market Supply Setting: ${marketCond}
Current Specs:
${existingSpecs}

IMPORTANT PRICING RULES:
- Prioritize the most recent 7-30 day SOLD listings AND current retail replacement prices (Amazon.ca, Best Buy CA, Memory Express) over older historical prices or generic depreciation formulas.
- Account for current component/chip/memory supply conditions: DRAM/DDR5/DDR4, SSDs/NVMe, proprietary console storage (e.g. Seagate/WD Xbox Series X|S Storage Expansion Cards, CFexpress/microSD Express), high-RAM laptops, and GPUs have risen or held much firmer in price due to shortages. Set "msrpPrice" to TODAY'S current retail replacement price (not an outdated lower sale price from years ago).
- Return prices in ${currency}. Include the approximate sale timeframe in each comp's "note" (e.g. "Sold last 2 weeks").

Return ONLY a valid JSON block matching this exact shape so I can paste it straight back into TechStash:
\`\`\`json
{
  "suggestedTitle": "Clean concise listing title",
  "brand": "Brand name",
  "model": "Model name",
  "suggestedPrice": 350,
  "msrpPrice": 599,
  "conditionNotes": "Short honest condition summary",
  "specs": [
    { "label": "Spec Name", "value": "Spec Value" }
  ],
  "includes": ["Original Charger", "Original Box"],
  "description": "1-2 plain, direct sentences for coworkers on Slack. No emojis or sales hype.",
  "comps": [
    { "source": "eBay.ca Sold", "price": 395, "condition": "Excellent", "note": "Sold within last 14 days" },
    { "source": "r/CanadianHardwareSwap", "price": 380, "condition": "Good", "note": "Sold within last 30 days" }
  ]
}
\`\`\``;
}

export function parseAIJsonResponse(rawText: string): AIResearchResult {
  const trimmed = rawText.trim();
  // Extract JSON from markdown code block if present
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  let jsonCandidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  // Fallback: locate first { and last }
  if (!jsonCandidate.startsWith('{')) {
    const start = jsonCandidate.indexOf('{');
    const end = jsonCandidate.lastIndexOf('}');
    if (start !== -1 && end !== -1 && end > start) {
      jsonCandidate = jsonCandidate.slice(start, end + 1);
    }
  }

  const parsed = JSON.parse(jsonCandidate);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Could not parse a JSON object from the response.');
  }

  const result: AIResearchResult = {};
  if (typeof parsed.suggestedTitle === 'string') result.suggestedTitle = parsed.suggestedTitle;
  if (typeof parsed.brand === 'string') result.brand = parsed.brand;
  if (typeof parsed.model === 'string') result.model = parsed.model;
  if (typeof parsed.suggestedPrice === 'number' && parsed.suggestedPrice > 0) {
    result.suggestedPrice = Math.round(parsed.suggestedPrice);
  }
  if (typeof parsed.msrpPrice === 'number' && parsed.msrpPrice > 0) {
    result.msrpPrice = Math.round(parsed.msrpPrice);
  }
  if (typeof parsed.conditionNotes === 'string') result.conditionNotes = parsed.conditionNotes;
  if (typeof parsed.description === 'string') result.description = parsed.description;
  if (Array.isArray(parsed.includes)) {
    result.includes = parsed.includes.filter((x: unknown) => typeof x === 'string' && x.trim());
  }
  if (Array.isArray(parsed.specs)) {
    result.specs = parsed.specs
      .filter((s: unknown) => s && typeof (s as { label?: string }).label === 'string')
      .map((s: { label: string; value?: string }) => ({
        label: s.label.trim(),
        value: String(s.value ?? '').trim(),
      }))
      .filter((s: { label: string; value: string }) => s.label && s.value);
  }
  if (Array.isArray(parsed.comps)) {
    result.comps = parsed.comps
      .filter((c: unknown) => c && typeof (c as { price?: number }).price === 'number' && (c as { price: number }).price > 0)
      .map((c: { source?: string; price: number; condition?: string; note?: string; url?: string }) => ({
        source: String(c.source || 'Market Comp').trim(),
        price: Math.round(c.price),
        condition: c.condition ? String(c.condition) : undefined,
        note: c.note ? String(c.note) : undefined,
        url: c.url ? String(c.url) : undefined,
      }));
  }

  return result;
}

export async function runGeminiResearch(
  item: ListingItem,
  options: { apiKey?: string; useServerProxy?: boolean; includePhotos?: boolean }
): Promise<AIResearchResult> {
  const promptText = buildAntigravityPrompt(item);

  const parts: Array<Record<string, unknown>> = [{ text: promptText }];

  if (options.includePhotos && item.images.length > 0) {
    // Attach up to 2 photos so Gemini Vision can identify model, accessories, and cosmetic condition
    for (const img of item.images.slice(0, 2)) {
      const match = img.dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (match) {
        parts.push({
          inlineData: {
            mimeType: match[1],
            data: match[2],
          },
        });
      }
    }
  }

  const payload = {
    contents: [{ role: 'user', parts }],
    tools: [{ google_search: {} }],
    generationConfig: {
      temperature: 0.2,
    },
  };

  let res: Response;
  if (options.useServerProxy) {
    res = await fetch('/api/ai/gemini', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'gemini-2.5-flash', payload }),
    });
  } else {
    if (!options.apiKey?.trim()) {
      throw new Error('Please enter a Gemini API key or use the Antigravity Prompt Bridge.');
    }
    res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(options.apiKey.trim())}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
  }

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || data?.error || `Gemini API error (${res.status})`);
  }

  const text =
    data?.candidates?.[0]?.content?.parts
      ?.map((p: { text?: string }) => p.text || '')
      .join('\n') || '';

  if (!text) {
    throw new Error('Gemini returned an empty response.');
  }

  const parsed = parseAIJsonResponse(text);

  // Extract grounding sources if Google Search was used
  const chunks = data?.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (Array.isArray(chunks)) {
    const sources: Array<{ title: string; uri: string }> = [];
    for (const chunk of chunks) {
      if (chunk?.web?.uri) {
        sources.push({
          title: chunk.web.title || chunk.web.uri,
          uri: chunk.web.uri,
        });
      }
    }
    if (sources.length > 0) {
      parsed.groundingSources = sources.slice(0, 6);
    }
  }

  return parsed;
}
