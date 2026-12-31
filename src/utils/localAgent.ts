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

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  patch?: ListingPatch;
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

export function buildListingSystemPrompt(item: ListingItem): string {
  const cat = CATEGORY_MAP[item.category];
  const filledSpecs = item.specs
    .filter((s) => s.label.trim() && s.value.trim())
    .map((s) => `${s.label}: ${s.value}`)
    .join(', ');

  return `You are TechStash Assistant helping sell a ${cat.shortLabel} on Slack (#for-sale).
Current listing:
- Title: ${item.title || '(blank)'}
- Brand/Model: ${[item.brand, item.model].filter(Boolean).join(' ') || '(blank)'}
- Price: ${item.askingPrice ?? 'TBD'} (MSRP: ${item.msrpPrice ?? 'none'}, OBO: ${item.obo})
- Condition: ${item.condition}${item.conditionNotes ? ` (${item.conditionNotes})` : ''}
- Specs: ${filledSpecs || '(none)'}
- Includes: ${item.includes.join(', ') || '(none)'}
- Description: ${item.description || '(blank)'}

Reply concisely (2-4 sentences). Whenever you propose listing field updates, end your reply with ONE valid JSON block inside <listing_patch>...</listing_patch> containing ONLY changed fields from: title, brand, model, category, condition, conditionNotes, askingPrice (number), msrpPrice (number), obo (boolean), description, includes (string[]), specs ([{label,value}]), comps ([{source,price,condition,note}]).`;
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

export function parseAgentReply(raw: string): {
  displayText: string;
  reasoning?: string;
  patch?: ListingPatch;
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
      const parsed = JSON.parse(jsonStr);
      if (parsed && typeof parsed === 'object') {
        const clean: ListingPatch = {};
        if (typeof parsed.title === 'string' && parsed.title.trim()) clean.title = parsed.title.trim();
        if (typeof parsed.brand === 'string' && parsed.brand.trim()) clean.brand = parsed.brand.trim();
        if (typeof parsed.model === 'string' && parsed.model.trim()) clean.model = parsed.model.trim();
        if (typeof parsed.category === 'string' && VALID_CATEGORIES.has(parsed.category as TechCategory)) {
          clean.category = parsed.category as TechCategory;
        }
        if (typeof parsed.condition === 'string' && VALID_CONDITIONS.has(parsed.condition as ItemCondition)) {
          clean.condition = parsed.condition as ItemCondition;
        }
        if (typeof parsed.conditionNotes === 'string') clean.conditionNotes = parsed.conditionNotes.trim();
        if (typeof parsed.askingPrice === 'number' && parsed.askingPrice > 0) {
          clean.askingPrice = Math.round(parsed.askingPrice);
        }
        if (typeof parsed.msrpPrice === 'number' && parsed.msrpPrice > 0) {
          clean.msrpPrice = Math.round(parsed.msrpPrice);
        }
        if (typeof parsed.obo === 'boolean') clean.obo = parsed.obo;
        if (typeof parsed.description === 'string' && parsed.description.trim()) {
          clean.description = parsed.description.trim();
        }
        if (typeof parsed.location === 'string' && parsed.location.trim()) {
          clean.location = parsed.location.trim();
        }
        if (parsed.pickupOrShip === 'local' || parsed.pickupOrShip === 'ship' || parsed.pickupOrShip === 'both') {
          clean.pickupOrShip = parsed.pickupOrShip;
        }
        if (Array.isArray(parsed.includes)) {
          const inc = parsed.includes.filter((x: unknown) => typeof x === 'string' && x.trim());
          if (inc.length > 0) clean.includes = inc;
        }
        if (Array.isArray(parsed.specs)) {
          const sp = parsed.specs
            .filter((s: unknown) => s && typeof (s as { label?: string }).label === 'string')
            .map((s: { label: string; value?: string }) => ({
              label: s.label.trim(),
              value: String(s.value ?? '').trim(),
            }))
            .filter((s: { label: string; value: string }) => s.label && s.value);
          if (sp.length > 0) clean.specs = sp;
        }
        if (Array.isArray(parsed.comps)) {
          const cmps = parsed.comps
            .filter((c: unknown) => c && typeof (c as { price?: number }).price === 'number' && (c as { price: number }).price > 0)
            .map((c: { source?: string; price: number; condition?: string; note?: string }) => ({
              source: String(c.source || 'Market Comp').trim(),
              price: Math.round(c.price),
              condition: c.condition ? String(c.condition) : undefined,
              note: c.note ? String(c.note) : undefined,
            }));
          if (cmps.length > 0) clean.comps = cmps;
        }

        if (Object.keys(clean).length > 0) {
          patch = clean;
        }
      }
    } catch {
      // Ignore invalid JSON inside patch block; user still sees the text reply
    }
  }

  return {
    displayText: text || (patch ? 'I prepared listing updates below—review and apply whenever ready.' : raw),
    reasoning,
    patch,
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
