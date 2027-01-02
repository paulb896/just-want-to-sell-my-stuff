import { CATEGORY_MAP } from '../data/templates';
import type { ItemCondition, ListingItem, TechCategory } from '../types';
import { getSavedGeminiKey } from './ai';

export type AgentBackend = 'antigravity' | 'local-ollama' | 'local-bridge' | 'openai-compat' | 'gemini';

export interface LocalAgentConfig {
  backend: AgentBackend;
  model: string;
  bridgeUrl: string;
  bridgeToken: string;
  openaiBaseUrl: string;
  openaiApiKey: string;
  autoApply: boolean;
}

export interface LocalSetupStatus {
  devProxyAvailable: boolean;
  devAgyAvailable: boolean;
  devOllamaRunning: boolean;
  devOllamaModels: string[];
  devHasGeminiKey: boolean;
  bridgeRunning: boolean;
  bridgeAgyAvailable: boolean;
  bridgeOllamaRunning: boolean;
  bridgeModels: string[];
  bridgeHasGeminiKey: boolean;
  directOllamaRunning: boolean;
  directOllamaModels: string[];
}

export interface ListingPatch {
  title?: string;
  brand?: string;
  model?: string;
  category?: TechCategory;
  condition?: ItemCondition;
  conditionNotes?: string;
  askingPrice?: number;
  msrpPrice?: number;
  obo?: boolean;
  description?: string;
  location?: string;
  pickupOrShip?: 'local' | 'ship' | 'both';
  specs?: Array<{ label: string; value: string }>;
  includes?: string[];
  comps?: Array<{ source: string; price: number; condition?: string; note?: string }>;
}

export interface FieldOptionChoice {
  label: string;
  value: string;
  patch: ListingPatch;
}

export interface FieldOptionGroup {
  field: string;
  label: string;
  options: FieldOptionChoice[];
  refineTip?: string;
}

export interface ListingGapItem {
  key: string;
  label: string;
  value: string;
  filled: boolean;
  isSpec?: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  patch?: ListingPatch;
  fieldOptions?: FieldOptionGroup[];
  patchApplied?: boolean;
  modelUsed?: string;
  timestamp: string;
}

const AGENT_CONFIG_KEY = 'techstash-local-agent-config-v1';

export function loadAgentConfig(): LocalAgentConfig {
  const defaults: LocalAgentConfig = {
    backend: 'antigravity',
    model: 'default',
    bridgeUrl: 'http://127.0.0.1:8787',
    bridgeToken: '',
    openaiBaseUrl: 'http://127.0.0.1:1234/v1',
    openaiApiKey: '',
    autoApply: false,
  };
  try {
    const raw = localStorage.getItem(AGENT_CONFIG_KEY);
    if (!raw) return defaults;
    return { ...defaults, ...JSON.parse(raw) };
  } catch {
    return defaults;
  }
}

/**
 * Absorbs optional ?agentUrl=...&agentToken=... query params so a user can
 * pair their phone to their laptop's remote Antigravity bridge in 1 tap.
 */
export function absorbAgentConfigFromUrl(): { imported: boolean; config: LocalAgentConfig } {
  const current = loadAgentConfig();
  try {
    const url = new URL(window.location.href);
    const agentUrl = url.searchParams.get('agentUrl');
    const agentToken = url.searchParams.get('agentToken');
    if (!agentUrl && !agentToken) return { imported: false, config: current };

    const updated: LocalAgentConfig = {
      ...current,
      backend: 'antigravity',
      ...(agentUrl ? { bridgeUrl: agentUrl.trim() } : {}),
      ...(agentToken ? { bridgeToken: agentToken.trim() } : {}),
    };
    saveAgentConfig(updated);

    url.searchParams.delete('agentUrl');
    url.searchParams.delete('agentToken');
    window.history.replaceState({}, '', url.toString());
    return { imported: true, config: updated };
  } catch {
    return { imported: false, config: current };
  }
}

export function buildRemoteAgentPairUrl(config: LocalAgentConfig): string {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  if (config.bridgeUrl.trim()) url.searchParams.set('agentUrl', config.bridgeUrl.trim());
  if (config.bridgeToken.trim()) url.searchParams.set('agentToken', config.bridgeToken.trim());
  return url.toString();
}

export function saveAgentConfig(cfg: LocalAgentConfig): void {
  try {
    localStorage.setItem(AGENT_CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage quota errors
  }
}

export async function detectLocalSetup(
  bridgeUrl = 'http://127.0.0.1:8787',
  bridgeToken = ''
): Promise<LocalSetupStatus> {
  const status: LocalSetupStatus = {
    devProxyAvailable: false,
    devAgyAvailable: false,
    devOllamaRunning: false,
    devOllamaModels: [],
    devHasGeminiKey: false,
    bridgeRunning: false,
    bridgeAgyAvailable: false,
    bridgeOllamaRunning: false,
    bridgeModels: [],
    bridgeHasGeminiKey: false,
    directOllamaRunning: false,
    directOllamaModels: [],
  };

  // 1. Check Vite dev server proxy (/api/ai/status)
  try {
    const res = await fetch('/api/ai/status', { signal: AbortSignal.timeout(1500) });
    if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
      const data = await res.json();
      status.devProxyAvailable = true;
      status.devAgyAvailable = Boolean(data.agyAvailable);
      status.devOllamaRunning = Boolean(data.ollamaRunning);
      status.devOllamaModels = Array.isArray(data.ollamaModels) ? data.ollamaModels : [];
      status.devHasGeminiKey = Boolean(data.hasServerGeminiKey);
    }
  } catch {
    // Static build / GitHub Pages (no Vite dev server)
  }

  // 2. Check standalone Local/Remote Agent Bridge if running statically OR when user configured a remote URL
  const isCustomRemote =
    Boolean(bridgeUrl.trim()) &&
    !bridgeUrl.includes('127.0.0.1:8787') &&
    !bridgeUrl.includes('localhost:8787');

  if (!status.devProxyAvailable || isCustomRemote) {
    try {
      const cleanBridge = bridgeUrl.replace(/\/+$/, '');
      const headers: Record<string, string> = {};
      if (bridgeToken.trim()) headers['Authorization'] = `Bearer ${bridgeToken.trim()}`;
      const res = await fetch(`${cleanBridge}/health`, {
        headers,
        signal: AbortSignal.timeout(2200),
      });
      if (res.ok) {
        const data = await res.json();
        status.bridgeRunning = Boolean(data.ok);
        status.bridgeAgyAvailable = Boolean(data.agyAvailable);
        status.bridgeOllamaRunning = Boolean(data.ollamaRunning);
        status.bridgeModels = Array.isArray(data.ollamaModels) ? data.ollamaModels : [];
        status.bridgeHasGeminiKey = Boolean(data.hasGeminiKey);
      }
    } catch {
      // Bridge not running or unreachable
    }
  }

  // 3. Check direct Ollama if dev proxy & bridge are not running
  if (!status.devOllamaRunning && !status.bridgeOllamaRunning) {
    try {
      const res = await fetch('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(1500) });
      if (res.ok) {
        const data = await res.json();
        status.directOllamaRunning = true;
        status.directOllamaModels = Array.isArray(data.models)
          ? data.models.map((m: { name: string }) => m.name)
          : [];
      }
    } catch {
      // Direct Ollama unreachable or CORS blocked
    }
  }

  return status;
}

export function getListingDetailAudit(item: ListingItem): ListingGapItem[] {
  const rows: ListingGapItem[] = [
    { key: 'title', label: 'Title', value: item.title.trim(), filled: item.title.trim().length >= 3 },
    { key: 'brand', label: 'Brand', value: item.brand.trim(), filled: item.brand.trim().length > 0 },
    { key: 'model', label: 'Model', value: item.model.trim(), filled: item.model.trim().length > 0 },
    {
      key: 'askingPrice',
      label: 'Asking Price',
      value: item.askingPrice != null && item.askingPrice > 0 ? `$${item.askingPrice}${item.obo ? ' OBO' : ''}` : '',
      filled: item.askingPrice != null && item.askingPrice > 0,
    },
    {
      key: 'msrpPrice',
      label: 'Original MSRP',
      value: item.msrpPrice != null && item.msrpPrice > 0 ? `$${item.msrpPrice}` : '',
      filled: item.msrpPrice != null && item.msrpPrice > 0,
    },
    {
      key: 'conditionNotes',
      label: 'Condition Notes',
      value: item.conditionNotes.trim(),
      filled: item.conditionNotes.trim().length > 0,
    },
    {
      key: 'description',
      label: 'Slack Blurb',
      value: item.description.trim(),
      filled: item.description.trim().length > 0,
    },
    {
      key: 'includes',
      label: 'Included Items',
      value: item.includes.join(', '),
      filled: item.includes.length > 0,
    },
    {
      key: 'comps',
      label: 'Price Comps',
      value: item.comps.length > 0 ? `${item.comps.length} logged` : '',
      filled: item.comps.length > 0,
    },
  ];

  for (const spec of item.specs) {
    if (!spec.label.trim()) continue;
    rows.push({
      key: `spec:${spec.label}`,
      label: spec.label,
      value: spec.value.trim(),
      filled: spec.value.trim().length > 0,
      isSpec: true,
    });
  }

  return rows;
}

export function buildAutoFillGapsPrompt(item: ListingItem): string {
  const audit = getListingDetailAudit(item);
  const gaps = audit.filter((r) => !r.filled);
  if (gaps.length === 0) {
    return 'Review all filled details on this listing and suggest 2-3 refinement options (better pricing, punchier Slack blurb, or missing buyer-friendly details) using <field_options>.';
  }
  const gapNames = gaps.map((g) => `- ${g.label} (field key: ${g.key})`).join('\n');
  return `Auto-fill check: Please help complete the remaining missing details on this listing:
${gapNames}

For EACH missing detail above:
1. If you can determine or estimate likely values (like standard model specs, MSRP, fair Slack pricing tiers, or a Slack blurb), provide 2-3 concrete selectable options inside <field_options>.
2. If the value depends on my specific physical unit (like battery health, scratches, serial/storage variant, or included accessories), give clear step-by-step instructions in "refineTip" showing how I can check or refine it (e.g. exact OS command/menu or what to look for).

Return a brief conversational summary followed by a valid <field_options> JSON array.`;
}

export function buildListingSystemPrompt(item: ListingItem): string {
  const cat = CATEGORY_MAP[item.category];
  const filledSpecs = item.specs
    .filter((s) => s.label.trim() && s.value.trim())
    .map((s) => `${s.label}: ${s.value}`)
    .join(', ');
  const missingFields = getListingDetailAudit(item)
    .filter((r) => !r.filled)
    .map((r) => r.label)
    .join(', ');

  const today = new Date().toISOString().slice(0, 10);
  const currency = item.currency ?? 'CAD';
  const marketCond = item.marketCondition ?? 'normal';

  return `You are TechStash Assistant helping sell a ${cat.shortLabel} on Slack (#for-sale). Today is ${today}.
Current listing (${currency}, market supply: ${marketCond}):
- Title: ${item.title || '(blank)'}
- Brand/Model: ${[item.brand, item.model].filter(Boolean).join(' ') || '(blank)'}
- Price: ${item.askingPrice ?? 'TBD'} (MSRP: ${item.msrpPrice ?? 'none'}, OBO: ${item.obo})
- Condition: ${item.condition}${item.conditionNotes ? ` (${item.conditionNotes})` : ''}
- Specs: ${filledSpecs || '(none)'}
- Includes: ${item.includes.join(', ') || '(none)'}
- Description: ${item.description || '(blank)'}
- Missing / Gaps: ${missingFields || 'None!'}

Pricing guidance: Base estimates on CURRENT (last 30-60 days) sold comps AND today's current retail replacement prices (Amazon.ca, Best Buy CA, Memory Express) in ${currency}. Account for current chip, DRAM/DDR5/DDR4 memory, NAND/SSD, proprietary console storage (like Xbox Series X|S Expansion Cards), and GPU supply shortages where items have risen above older prices—never depreciate off an outdated lower price.
Reply concisely in plain, direct language—no emojis, no hype, no sales clichés.
- For direct single-value updates, append <listing_patch>{"askingPrice":950,"specs":[{"label":"RAM","value":"16GB"}]}</listing_patch> with ONLY changed fields from: title, brand, model, category, condition, conditionNotes, askingPrice, msrpPrice, obo, description, includes, specs ([{label,value}]), comps ([{source,price,condition,note}]).
- When asked for options or to auto-fill remaining gaps, append <field_options>[{"field":"askingPrice","label":"Asking Price","options":[{"label":"Quick Sale","value":"$925 OBO","patch":{"askingPrice":925,"obo":true}},{"label":"Fair Slack","value":"$1,025 OBO","patch":{"askingPrice":1025,"obo":true}}],"refineTip":"How to verify or refine this field"}]</field_options> with valid JSON.`;
}

const VALID_CATEGORIES = new Set<TechCategory>([
  'laptop',
  'console',
  'peripheral',
  'mobile',
  'audio-video',
  'component',
]);

const VALID_CONDITIONS = new Set<ItemCondition>([
  'brand-new',
  'mint',
  'excellent',
  'good',
  'fair',
  'parts',
]);

function sanitizeListingPatch(parsed: unknown): ListingPatch | undefined {
  if (!parsed || typeof parsed !== 'object') return undefined;
  const obj = parsed as Record<string, unknown>;
  const clean: ListingPatch = {};
  if (typeof obj.title === 'string' && obj.title.trim()) clean.title = obj.title.trim();
  if (typeof obj.brand === 'string' && obj.brand.trim()) clean.brand = obj.brand.trim();
  if (typeof obj.model === 'string' && obj.model.trim()) clean.model = obj.model.trim();
  if (typeof obj.category === 'string' && VALID_CATEGORIES.has(obj.category as TechCategory)) {
    clean.category = obj.category as TechCategory;
  }
  if (typeof obj.condition === 'string' && VALID_CONDITIONS.has(obj.condition as ItemCondition)) {
    clean.condition = obj.condition as ItemCondition;
  }
  if (typeof obj.conditionNotes === 'string') clean.conditionNotes = obj.conditionNotes.trim();
  if (typeof obj.askingPrice === 'number' && obj.askingPrice > 0) {
    clean.askingPrice = Math.round(obj.askingPrice);
  }
  if (typeof obj.msrpPrice === 'number' && obj.msrpPrice > 0) {
    clean.msrpPrice = Math.round(obj.msrpPrice);
  }
  if (typeof obj.obo === 'boolean') clean.obo = obj.obo;
  if (typeof obj.description === 'string' && obj.description.trim()) {
    clean.description = obj.description.trim();
  }
  if (typeof obj.location === 'string' && obj.location.trim()) {
    clean.location = obj.location.trim();
  }
  if (obj.pickupOrShip === 'local' || obj.pickupOrShip === 'ship' || obj.pickupOrShip === 'both') {
    clean.pickupOrShip = obj.pickupOrShip;
  }
  if (Array.isArray(obj.includes)) {
    const inc = obj.includes.filter((x: unknown): x is string => typeof x === 'string' && Boolean(x.trim()));
    if (inc.length > 0) clean.includes = inc;
  }
  if (Array.isArray(obj.specs)) {
    const sp = obj.specs
      .filter((s: unknown) => s && typeof (s as { label?: string }).label === 'string')
      .map((s: { label: string; value?: string }) => ({
        label: s.label.trim(),
        value: String(s.value ?? '').trim(),
      }))
      .filter((s: { label: string; value: string }) => s.label && s.value);
    if (sp.length > 0) clean.specs = sp;
  }
  if (Array.isArray(obj.comps)) {
    const cmps = obj.comps
      .filter(
        (c: unknown) =>
          c && typeof (c as { price?: number }).price === 'number' && (c as { price: number }).price > 0
      )
      .map((c: { source?: string; price: number; condition?: string; note?: string }) => ({
        source: String(c.source || 'Market Comp').trim(),
        price: Math.round(c.price),
        condition: c.condition ? String(c.condition) : undefined,
        note: c.note ? String(c.note) : undefined,
      }));
    if (cmps.length > 0) clean.comps = cmps;
  }

  return Object.keys(clean).length > 0 ? clean : undefined;
}

export function parseAgentReply(raw: string): {
  displayText: string;
  reasoning?: string;
  patch?: ListingPatch;
  fieldOptions?: FieldOptionGroup[];
} {
  let text = raw.trim();
  let reasoning: string | undefined;

  // Strip <think>...</think> blocks produced by reasoning models like deepseek-r1
  const thinkMatch = text.match(/<think>([\s\S]*?)<\/think>/i);
  if (thinkMatch) {
    reasoning = thinkMatch[1].trim();
    text = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  }

  let patch: ListingPatch | undefined;
  const patchMatch = text.match(/<listing_patch>\s*([\s\S]*?)\s*<\/listing_patch>/i);

  if (patchMatch) {
    text = text.replace(/<listing_patch>[\s\S]*?<\/listing_patch>/gi, '').trim();
    let jsonStr = patchMatch[1].trim();
    const fence = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) jsonStr = fence[1].trim();
    try {
      patch = sanitizeListingPatch(JSON.parse(jsonStr));
    } catch {
      // Ignore invalid JSON inside patch block
    }
  }

  let fieldOptions: FieldOptionGroup[] | undefined;
  const optMatch = text.match(/<field_options>\s*([\s\S]*?)\s*<\/field_options>/i);
  if (optMatch) {
    text = text.replace(/<field_options>[\s\S]*?<\/field_options>/gi, '').trim();
    let jsonStr = optMatch[1].trim();
    const fence = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) jsonStr = fence[1].trim();
    try {
      const parsed = JSON.parse(jsonStr);
      if (Array.isArray(parsed)) {
        const groups: FieldOptionGroup[] = [];
        for (const entry of parsed) {
          if (!entry || typeof entry !== 'object') continue;
          const label = String(entry.label || entry.field || '').trim();
          const field = String(entry.field || label).trim();
          if (!label) continue;
          const options: FieldOptionChoice[] = [];
          if (Array.isArray(entry.options)) {
            for (const opt of entry.options) {
              if (!opt || typeof opt !== 'object') continue;
              const cleanPatch = sanitizeListingPatch(opt.patch);
              if (!cleanPatch) continue;
              options.push({
                label: String(opt.label || opt.value || 'Option').trim(),
                value: String(opt.value || opt.label || '').trim(),
                patch: cleanPatch,
              });
            }
          }
          const refineTip =
            typeof entry.refineTip === 'string' && entry.refineTip.trim()
              ? entry.refineTip.trim()
              : undefined;
          if (options.length > 0 || refineTip) {
            groups.push({ field, label, options, refineTip });
          }
        }
        if (groups.length > 0) fieldOptions = groups;
      }
    } catch {
      // Ignore invalid field_options JSON
    }
  }

  return {
    displayText:
      text ||
      (patch || fieldOptions
        ? 'I prepared options and updates below—pick what fits best or follow the refinement tips.'
        : raw),
    reasoning,
    patch,
    fieldOptions,
  };
}

export async function sendAgentChat(
  item: ListingItem,
  history: ChatMessage[],
  userMessage: string,
  config: LocalAgentConfig,
  setupStatus: LocalSetupStatus,
  signal?: AbortSignal
): Promise<{ reply: string; modelUsed: string }> {
  const systemPrompt = buildListingSystemPrompt(item);
  const messages = [
    { role: 'system' as const, content: systemPrompt },
    ...history.slice(-10).map((m) => ({ role: m.role, content: m.content })),
    { role: 'user' as const, content: userMessage },
  ];

  const bridgeHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
  if (config.bridgeToken.trim()) {
    bridgeHeaders['Authorization'] = `Bearer ${config.bridgeToken.trim()}`;
  }

  // 0. Antigravity Agent (agy CLI — local dev proxy OR remote/local Agent Bridge)
  if (config.backend === 'antigravity') {
    const agyModel = config.model || 'default';
    const preferRemoteBridge =
      Boolean(config.bridgeUrl.trim()) &&
      !config.bridgeUrl.includes('127.0.0.1:8787') &&
      !config.bridgeUrl.includes('localhost:8787');

    if (setupStatus.devProxyAvailable && !preferRemoteBridge) {
      const res = await fetch('/api/local/antigravity/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({ model: agyModel, messages }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `Antigravity CLI error (${res.status})`);
      return {
        reply: data.reply || '',
        modelUsed: agyModel === 'default' ? 'Antigravity (agy)' : `Antigravity (${agyModel})`,
      };
    }

    const cleanBridge = config.bridgeUrl.replace(/\/+$/, '');
    const res = await fetch(`${cleanBridge}/chat`, {
      method: 'POST',
      headers: bridgeHeaders,
      signal,
      body: JSON.stringify({ provider: 'antigravity', model: agyModel, messages }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || `Agent Bridge error (${res.status})`);
    return {
      reply: data.reply || '',
      modelUsed: agyModel === 'default' ? 'Antigravity (agy)' : `Antigravity (${agyModel})`,
    };
  }

  // 1. Local Ollama (prefers Vite dev proxy -> Local Bridge -> Direct Ollama)
  if (config.backend === 'local-ollama') {
    const model = config.model.trim() || 'llama3.2:latest';

    if (setupStatus.devProxyAvailable && setupStatus.devOllamaRunning) {
      const res = await fetch('/api/local/ollama/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          model,
          messages,
          stream: false,
          options: { temperature: 0.3, num_predict: 380 },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `Ollama error (${res.status})`);
      return { reply: data?.message?.content || '', modelUsed: `Ollama • ${model}` };
    }

    if (setupStatus.bridgeRunning && setupStatus.bridgeOllamaRunning) {
      const cleanBridge = config.bridgeUrl.replace(/\/+$/, '');
      const res = await fetch(`${cleanBridge}/chat`, {
        method: 'POST',
        headers: bridgeHeaders,
        signal,
        body: JSON.stringify({ provider: 'ollama', model, messages }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `Local Bridge error (${res.status})`);
      return { reply: data.reply || '', modelUsed: `Bridge • ${model}` };
    }

    // Direct Ollama fallback
    const res = await fetch('http://127.0.0.1:11434/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        model,
        messages,
        stream: false,
        options: { temperature: 0.3, num_predict: 380 },
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || `Ollama error (${res.status})`);
    return { reply: data?.message?.content || '', modelUsed: `Ollama • ${model}` };
  }

  // 2. Local/Remote Agent Bridge (explicitly chosen)
  if (config.backend === 'local-bridge') {
    const cleanBridge = config.bridgeUrl.replace(/\/+$/, '');
    const provider = config.model.startsWith('gemini')
      ? 'gemini'
      : config.model === 'default' || config.model === 'flash' || config.model === 'pro'
        ? 'antigravity'
        : 'ollama';
    const res = await fetch(`${cleanBridge}/chat`, {
      method: 'POST',
      headers: bridgeHeaders,
      signal,
      body: JSON.stringify({ provider, model: config.model, messages }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || `Agent Bridge error (${res.status})`);
    return { reply: data.reply || '', modelUsed: `Bridge • ${data.model || config.model}` };
  }

  // 3. OpenAI-compatible local server (LM Studio, Jan, vLLM, etc.)
  if (config.backend === 'openai-compat') {
    const base = config.openaiBaseUrl.replace(/\/+$/, '');
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (config.openaiApiKey.trim()) {
      headers['Authorization'] = `Bearer ${config.openaiApiKey.trim()}`;
    }
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: config.model || 'local-model',
        messages,
        temperature: 0.3,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || `Endpoint error (${res.status})`);
    const reply = data?.choices?.[0]?.message?.content || '';
    return { reply, modelUsed: config.model || 'Local OpenAI' };
  }

  // 4. Gemini API (via dev proxy or browser-saved API key)
  const geminiModel = config.model.startsWith('gemini') ? config.model : 'gemini-2.5-flash';
  const contents = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

  const payload = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents,
    tools: [{ google_search: {} }],
    generationConfig: { temperature: 0.3 },
  };

  let res: Response;
  if (setupStatus.devProxyAvailable && setupStatus.devHasGeminiKey) {
    res = await fetch('/api/ai/gemini', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: geminiModel, payload }),
    });
  } else {
    const key = getSavedGeminiKey();
    if (!key) {
      throw new Error('No Gemini API key found. Add one in AI Price & Spec Helper or switch to Local Ollama.');
    }
    res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
  }

  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || data?.error || `Gemini error (${res.status})`);
  const reply =
    data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || '').join('\n') || '';
  return { reply, modelUsed: `Gemini • ${geminiModel}` };
}
