import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Cpu,
  Globe,
  HelpCircle,
  Loader2,
  Mail,
  Plus,
  RefreshCw,
  Send,
  Settings2,
  Smartphone,
  Trash2,
  User,
  Zap,
} from 'lucide-react';
import { createId } from '../data/templates';
import type { ListingItem } from '../types';
import {
  absorbAgentConfigFromUrl,
  buildAutoFillGapsPrompt,
  buildRemoteAgentPairUrl,
  detectLocalSetup,
  getListingDetailAudit,
  parseAgentReply,
  saveAgentConfig,
  sendAgentChat,
  type AgentBackend,
  type ChatMessage,
  type ListingPatch,
  type LocalAgentConfig,
  type LocalSetupStatus,
} from '../utils/localAgent';
import { formatCurrency } from '../utils/pricing';

interface AgentChatPanelProps {
  item: ListingItem;
  messages: ChatMessage[];
  onMessagesChange: (next: ChatMessage[]) => void;
  onApplyPatch: (patch: ListingPatch) => void;
  onOpenReceipts: () => void;
  queuedPrompt?: string | null;
  onClearQueuedPrompt?: () => void;
  onToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

const QUICK_PROMPTS = [
  {
    label: 'Fill missing specs',
    text: 'Look at my current listing and fill in any missing standard tech specs and accessories for this model.',
  },
  {
    label: 'Suggest Slack price',
    text: 'Estimate current used market comps and suggest a fair Slack asking price (with OBO) for coworkers.',
  },
  {
    label: 'Polish Slack blurb',
    text: 'Rewrite the description so it sounds friendly, honest, and punchy for a company #for-sale Slack channel.',
  },
  {
    label: 'Interview me',
    text: 'Ask me 3 quick questions about this item so we can fill out every detail needed to sell it fast.',
  },
];

interface PatchRowItem {
  key: string;
  label: string;
  value: string;
  partial: ListingPatch;
}

function renderChatInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const re = /(\*\*[^*\n]+\*\*|`[^`\n]+`)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let k = 0;
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const tok = match[0];
    if (tok.startsWith('**')) {
      nodes.push(<strong key={k++}>{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith('`')) {
      nodes.push(<code key={k++}>{tok.slice(1, -1)}</code>);
    }
    last = re.lastIndex;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function summarizePatch(patch: ListingPatch): PatchRowItem[] {
  const rows: PatchRowItem[] = [];
  if (patch.title) rows.push({ key: 'title', label: 'Title', value: patch.title, partial: { title: patch.title } });
  if (patch.brand) rows.push({ key: 'brand', label: 'Brand', value: patch.brand, partial: { brand: patch.brand } });
  if (patch.model) rows.push({ key: 'model', label: 'Model', value: patch.model, partial: { model: patch.model } });
  if (patch.askingPrice) {
    rows.push({
      key: 'askingPrice',
      label: 'Asking Price',
      value: `${formatCurrency(patch.askingPrice)}${patch.obo ? ' OBO' : ''}`,
      partial: { askingPrice: patch.askingPrice, ...(typeof patch.obo === 'boolean' ? { obo: patch.obo } : {}) },
    });
  }
  if (patch.msrpPrice) {
    rows.push({
      key: 'msrpPrice',
      label: 'MSRP',
      value: formatCurrency(patch.msrpPrice),
      partial: { msrpPrice: patch.msrpPrice },
    });
  }
  if (patch.condition) {
    rows.push({
      key: 'condition',
      label: 'Condition',
      value: patch.condition,
      partial: { condition: patch.condition },
    });
  }
  if (patch.conditionNotes) {
    rows.push({
      key: 'conditionNotes',
      label: 'Condition Notes',
      value: patch.conditionNotes,
      partial: { conditionNotes: patch.conditionNotes },
    });
  }
  if (patch.description) {
    rows.push({
      key: 'description',
      label: 'Description',
      value: patch.description,
      partial: { description: patch.description },
    });
  }
  patch.specs?.forEach((s, idx) => {
    rows.push({
      key: `spec-${idx}-${s.label}`,
      label: `Spec • ${s.label}`,
      value: s.value,
      partial: { specs: [s] },
    });
  });
  patch.includes?.forEach((inc, idx) => {
    rows.push({
      key: `inc-${idx}-${inc}`,
      label: 'Include',
      value: inc,
      partial: { includes: [inc] },
    });
  });
  patch.comps?.forEach((c, idx) => {
    rows.push({
      key: `comp-${idx}-${c.source}`,
      label: `Comp • ${c.source}`,
      value: `${formatCurrency(c.price)}${c.condition ? ` (${c.condition})` : ''}`,
      partial: { comps: [c] },
    });
  });
  return rows;
}

export function AgentChatPanel({
  item,
  messages,
  onMessagesChange,
  onApplyPatch,
  onOpenReceipts,
  queuedPrompt,
  onClearQueuedPrompt,
  onToast,
}: AgentChatPanelProps) {
  const [config, setConfig] = useState<LocalAgentConfig>(() => absorbAgentConfigFromUrl().config);
  const [setupStatus, setSetupStatus] = useState<LocalSetupStatus>({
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
  });
  const [checking, setChecking] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [detailsExpanded, setDetailsExpanded] = useState(true);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filledPatchRows, setFilledPatchRows] = useState<Record<string, boolean>>({});
  const [recentlyUpdatedKeys, setRecentlyUpdatedKeys] = useState<Record<string, boolean>>({});
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const detailAudit = useMemo(() => getListingDetailAudit(item), [item]);
  const missingGaps = useMemo(() => detailAudit.filter((d) => !d.filled), [detailAudit]);
  const filledCount = detailAudit.length - missingGaps.length;

  // Reset recently-updated highlights when switching to another listing
  useEffect(() => {
    setRecentlyUpdatedKeys({});
  }, [item.id]);

  const markPatchedKeys = (patch: ListingPatch) => {
    const keys: Record<string, boolean> = {};
    if (patch.title) keys.title = true;
    if (patch.brand) keys.brand = true;
    if (patch.model) keys.model = true;
    if (patch.askingPrice) keys.askingPrice = true;
    if (patch.msrpPrice) keys.msrpPrice = true;
    if (patch.conditionNotes !== undefined) keys.conditionNotes = true;
    if (patch.description) keys.description = true;
    if (patch.includes?.length) keys.includes = true;
    if (patch.comps?.length) keys.comps = true;
    patch.specs?.forEach((s) => {
      keys[`spec:${s.label}`] = true;
    });
    setRecentlyUpdatedKeys((prev) => ({ ...prev, ...keys }));
  };

  const applyPatchTracked = (patch: ListingPatch) => {
    onApplyPatch(patch);
    markPatchedKeys(patch);
  };

  const availableOllamaModels = useMemo(() => {
    const merged = [
      ...setupStatus.devOllamaModels,
      ...setupStatus.bridgeModels,
      ...setupStatus.directOllamaModels,
    ].filter((m) => !m.includes('embed'));
    return Array.from(new Set(merged));
  }, [setupStatus]);

  const refreshConnection = async (
    bridgeUrl = config.bridgeUrl,
    bridgeToken = config.bridgeToken
  ) => {
    setChecking(true);
    const detected = await detectLocalSetup(bridgeUrl, bridgeToken);
    setSetupStatus(detected);

    // Smartly pick an installed chat model if current model isn't in the discovered list
    const models = [
      ...detected.devOllamaModels,
      ...detected.bridgeModels,
      ...detected.directOllamaModels,
    ].filter((m) => !m.includes('embed'));

    if (models.length > 0 && config.backend === 'local-ollama' && !models.includes(config.model)) {
      const preferred =
        models.find((m) => m.startsWith('llama3.2:latest')) ||
        models.find((m) => m.startsWith('llama3.1')) ||
        models[0];
      const next = { ...config, model: preferred };
      setConfig(next);
      saveAgentConfig(next);
    }

    // If running statically (GitHub Pages) and bridge is up, prefer bridge automatically
    if (!detected.devProxyAvailable && detected.bridgeRunning && config.backend === 'local-ollama') {
      const next: LocalAgentConfig = { ...config, backend: 'local-bridge' };
      setConfig(next);
      saveAgentConfig(next);
    }

    setChecking(false);
  };

  useEffect(() => {
    void refreshConnection();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  useEffect(() => {
    if (queuedPrompt && queuedPrompt.trim()) {
      setInput(queuedPrompt);
      onClearQueuedPrompt?.();
      textareaRef.current?.focus();
    }
  }, [queuedPrompt, onClearQueuedPrompt]);

  // Auto-resize composer textarea cleanly up to ~5 lines so pre-filled prompts never clip
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(136, Math.max(44, el.scrollHeight))}px`;
  }, [input]);

  const updateConfig = (patch: Partial<LocalAgentConfig>) => {
    const next = { ...config, ...patch };
    setConfig(next);
    saveAgentConfig(next);
  };

  const agyOnline = setupStatus.devAgyAvailable || setupStatus.bridgeAgyAvailable;

  const connectionSummary = useMemo(() => {
    if (checking) return { online: false, label: 'Detecting local AI…' };
    if (config.backend === 'antigravity') {
      if (agyOnline) {
        return {
          online: true,
          label: `Antigravity Agent (agy${config.model && config.model !== 'default' ? ` • ${config.model}` : ''})`,
        };
      }
      if (!setupStatus.devProxyAvailable && !setupStatus.bridgeRunning) {
        return { online: false, label: 'Antigravity Bridge offline — run npm run agent on your laptop' };
      }
      return { online: false, label: 'Antigravity CLI (agy) not installed yet' };
    }
    if (config.backend === 'local-ollama') {
      if (setupStatus.devOllamaRunning) {
        return { online: true, label: `Local Ollama (${config.model})` };
      }
      if (setupStatus.bridgeRunning && setupStatus.bridgeOllamaRunning) {
        return { online: true, label: `Local Bridge → Ollama (${config.model})` };
      }
      if (setupStatus.directOllamaRunning) {
        return { online: true, label: `Direct Ollama (${config.model})` };
      }
      return { online: false, label: 'Local Ollama not detected — run npm run agent or start Ollama' };
    }
    if (config.backend === 'local-bridge') {
      return setupStatus.bridgeRunning
        ? { online: true, label: `Local Bridge (${config.model})` }
        : { online: false, label: `Bridge offline at ${config.bridgeUrl} — run npm run agent` };
    }
    if (config.backend === 'openai-compat') {
      return { online: true, label: `OpenAI-Compatible (${config.model || 'local-model'})` };
    }
    return { online: true, label: `Gemini API (${config.model.startsWith('gemini') ? config.model : 'gemini-2.5-flash'})` };
  }, [agyOnline, checking, config, setupStatus]);

  const handleSend = async (promptOverride?: string) => {
    const text = (promptOverride ?? input).trim();
    if (!text || sending) return;

    setError(null);
    if (!promptOverride) setInput('');

    const userMsg: ChatMessage = {
      id: createId(),
      role: 'user',
      content: text,
      timestamp: new Date().toISOString(),
    };

    const nextHistory = [...messages, userMsg];
    onMessagesChange(nextHistory);
    setSending(true);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const { reply, modelUsed } = await sendAgentChat(
        item,
        messages,
        text,
        config,
        setupStatus,
        controller.signal
      );
      const parsed = parseAgentReply(reply);

      const autoApplied = Boolean(parsed.patch && config.autoApply);
      if (autoApplied && parsed.patch) {
        applyPatchTracked(parsed.patch);
      }

      const assistantMsg: ChatMessage = {
        id: createId(),
        role: 'assistant',
        content: parsed.displayText,
        reasoning: parsed.reasoning,
        patch: parsed.patch,
        fieldOptions: parsed.fieldOptions,
        patchApplied: autoApplied,
        modelUsed,
        timestamp: new Date().toISOString(),
      };

      onMessagesChange([...nextHistory, assistantMsg]);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        onToast('Cancelled agent request', 'info');
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Could not reach your local AI setup. Check connection settings.'
        );
      }
    } finally {
      abortRef.current = null;
      setSending(false);
    }
  };

  const handleApplyMessagePatch = (msgId: string, patch: ListingPatch) => {
    applyPatchTracked(patch);
    onMessagesChange(
      messages.map((m) => (m.id === msgId ? { ...m, patchApplied: true } : m))
    );
  };

  const handleAutoFillGaps = () => {
    const prompt = buildAutoFillGapsPrompt(item);
    void handleSend(prompt);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void handleSend();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  return (
    <div className="agent-chat-shell">
      {/* Connection Bar */}
      <div className="agent-conn-bar">
        <div className="agent-conn-status">
          <span className={`conn-dot${connectionSummary.online ? ' online' : ''}`} aria-hidden="true" />
          <Cpu size={14} aria-hidden="true" className="conn-icon" />
          <span className="conn-label">{connectionSummary.label}</span>
        </div>

        <div className="agent-conn-controls">
          {config.backend === 'antigravity' && (
            <select
              aria-label="Antigravity model"
              className="agent-model-select"
              value={config.model || 'default'}
              onChange={(e) => updateConfig({ model: e.target.value })}
            >
              <option value="default">Default (Your Plan)</option>
              <option value="flash">Flash (Fast)</option>
              <option value="pro">Pro (Deep Research)</option>
            </select>
          )}

          {availableOllamaModels.length > 0 &&
            (config.backend === 'local-ollama' || config.backend === 'local-bridge') && (
              <select
                aria-label="Local model"
                className="agent-model-select"
                value={config.model}
                onChange={(e) => updateConfig({ model: e.target.value })}
              >
                {availableOllamaModels.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
                {(setupStatus.bridgeHasGeminiKey || setupStatus.devHasGeminiKey) && (
                  <option value="gemini-2.5-flash">gemini-2.5-flash (via local .env)</option>
                )}
              </select>
            )}

          <button
            type="button"
            className="btn btn-xs btn-secondary"
            onClick={onOpenReceipts}
            title="Search Gmail receipts or paste an order email to extract exact variant specs"
          >
            <Mail size={13} aria-hidden="true" /> Receipts
          </button>

          <button
            type="button"
            className="icon-btn"
            title="Re-detect local/remote AI setup"
            aria-label="Re-detect local or remote AI setup"
            onClick={() => void refreshConnection()}
          >
            <RefreshCw size={14} className={checking ? 'spin' : undefined} aria-hidden="true" />
          </button>

          <button
            type="button"
            className={`icon-btn${showSettings ? ' active-icon-btn' : ''}`}
            title="Local AI connection settings"
            aria-label="Local AI connection settings"
            aria-expanded={showSettings}
            onClick={() => setShowSettings((v) => !v)}
          >
            <Settings2 size={14} aria-hidden="true" />
          </button>

          {messages.length > 0 && (
            <button
              type="button"
              className="icon-btn icon-btn-danger"
              title="Clear chat history for this item"
              aria-label="Clear chat history"
              onClick={() => {
                onMessagesChange([]);
                onToast('Cleared chat history for this listing', 'info');
              }}
            >
              <Trash2 size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Expandable Local Connection Settings */}
      {showSettings && (
        <div className="agent-settings-drawer">
          <div className="form-grid-2">
            <div className="field">
              <label htmlFor="agent-backend">Local AI Backend</label>
              <select
                id="agent-backend"
                value={config.backend}
                onChange={(e) => {
                  const backend = e.target.value as AgentBackend;
                  const nextModel =
                    backend === 'antigravity'
                      ? 'default'
                      : backend === 'gemini'
                        ? 'gemini-2.5-flash'
                        : availableOllamaModels[0] || config.model;
                  updateConfig({ backend, model: nextModel });
                }}
              >
                <option value="antigravity">Antigravity Agent (agy CLI — uses your allotment)</option>
                <option value="local-ollama">Local Ollama (auto-detected)</option>
                <option value="local-bridge">Local Agent Bridge (npm run agent)</option>
                <option value="openai-compat">OpenAI-Compatible (LM Studio / Jan / vLLM)</option>
                <option value="gemini">Direct Gemini API (with Search)</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="agent-model-input">Model Name</label>
              <input
                id="agent-model-input"
                type="text"
                value={config.model}
                onChange={(e) => updateConfig({ model: e.target.value })}
                placeholder="e.g. llama3.2:latest, deepseek-r1:7b"
              />
            </div>

            {(config.backend === 'antigravity' || config.backend === 'local-bridge') && (
              <>
                <div className="field">
                  <label htmlFor="agent-bridge-url">
                    <Globe size={13} aria-hidden="true" /> Local or Remote Bridge URL
                  </label>
                  <input
                    id="agent-bridge-url"
                    type="url"
                    value={config.bridgeUrl}
                    onChange={(e) => updateConfig({ bridgeUrl: e.target.value })}
                    placeholder="http://127.0.0.1:8787 or https://xxx.trycloudflare.com"
                  />
                </div>
                <div className="field">
                  <label htmlFor="agent-bridge-token">Remote Auth Token (from npm run agent:remote)</label>
                  <input
                    id="agent-bridge-token"
                    type="password"
                    value={config.bridgeToken}
                    onChange={(e) => updateConfig({ bridgeToken: e.target.value })}
                    placeholder="Optional for localhost; required for remote"
                  />
                </div>
                <div className="field span-2">
                  <span className="hint">
                    <strong>Remote access from phone / GitHub Pages:</strong> Run <code>npm run agent:remote</code> on
                    your laptop (prints an Auth Token), then expose it over HTTPS with{' '}
                    <code>cloudflared tunnel --url http://127.0.0.1:8787</code> or Tailscale Serve.
                  </span>
                  <div className="remote-pair-row">
                    <button
                      type="button"
                      className="btn btn-xs btn-secondary"
                      onClick={() => void refreshConnection(config.bridgeUrl, config.bridgeToken)}
                    >
                      Test Bridge Connection
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-ai"
                      disabled={!config.bridgeUrl.trim()}
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(buildRemoteAgentPairUrl(config));
                          onToast('Copied remote agent pair link! Open on your phone to connect.');
                        } catch {
                          onToast('Could not copy link.', 'error');
                        }
                      }}
                    >
                      <Smartphone size={13} aria-hidden="true" /> Copy Phone Agent Pair Link
                    </button>
                  </div>
                </div>
              </>
            )}

            {config.backend === 'openai-compat' && (
              <>
                <div className="field">
                  <label htmlFor="agent-openai-url">Base URL</label>
                  <input
                    id="agent-openai-url"
                    type="url"
                    value={config.openaiBaseUrl}
                    onChange={(e) => updateConfig({ openaiBaseUrl: e.target.value })}
                    placeholder="http://127.0.0.1:1234/v1"
                  />
                </div>
                <div className="field">
                  <label htmlFor="agent-openai-key">API Key (optional)</label>
                  <input
                    id="agent-openai-key"
                    type="password"
                    value={config.openaiApiKey}
                    onChange={(e) => updateConfig({ openaiApiKey: e.target.value })}
                    placeholder="lm-studio or blank"
                  />
                </div>
              </>
            )}
          </div>

          <label className="checkbox-pill">
            <input
              type="checkbox"
              checked={config.autoApply}
              onChange={(e) => updateConfig({ autoApply: e.target.checked })}
            />
            <span>Auto-apply proposed listing edits immediately (skip confirmation click)</span>
          </label>
        </div>
      )}

      {/* Antigravity CLI Setup Helper when agy isn't detected yet */}
      {!checking && config.backend === 'antigravity' && !agyOnline && (
        <div className="agy-setup-banner">
          <div className="agy-setup-text">
            <strong>Connect your local Antigravity agent (uses your Antigravity allotment):</strong>
            <ol>
              <li>
                Install Antigravity CLI:{' '}
                <code>curl -fsSL https://antigravity.google/cli/install.sh | bash</code>
              </li>
              <li>
                Run <code>agy</code> once in your terminal to sign in with your Google account.
              </li>
              {!setupStatus.devProxyAvailable && (
                <li>
                  Run <code>npm run agent</code> on your laptop so GitHub Pages can reach your local <code>agy</code>.
                </li>
              )}
            </ol>
          </div>
          <div className="agy-setup-actions">
            <button
              type="button"
              className="btn btn-xs btn-primary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(
                    'curl -fsSL https://antigravity.google/cli/install.sh | bash'
                  );
                  onToast('Copied Antigravity CLI install command!');
                } catch {
                  onToast('Could not copy command.', 'error');
                }
              }}
            >
              Copy Install Command
            </button>
            <button
              type="button"
              className="btn btn-xs btn-secondary"
              onClick={() => void refreshConnection()}
            >
              Re-check
            </button>
            {availableOllamaModels.length > 0 && (
              <button
                type="button"
                className="btn btn-xs btn-ghost"
                onClick={() =>
                  updateConfig({ backend: 'local-ollama', model: availableOllamaModels[0] })
                }
              >
                Use Local Ollama ({availableOllamaModels[0]})
              </button>
            )}
          </div>
        </div>
      )}

      {/* Minimizable Live Listing Details & Gaps Drawer */}
      <section className="live-details-drawer" aria-label="Live listing details and missing gaps">
        <div className="live-details-head">
          <button
            type="button"
            className="live-details-toggle"
            aria-expanded={detailsExpanded}
            onClick={() => setDetailsExpanded((v) => !v)}
          >
            {detailsExpanded ? (
              <ChevronUp size={15} aria-hidden="true" />
            ) : (
              <ChevronDown size={15} aria-hidden="true" />
            )}
            <span className="live-details-title">Live Listing Details</span>
            <span className="live-details-count">
              {filledCount}/{detailAudit.length} filled
            </span>
            {missingGaps.length > 0 ? (
              <span className="gap-count-pill">
                <AlertCircle size={11} aria-hidden="true" />
                {missingGaps.length} gap{missingGaps.length === 1 ? '' : 's'}
              </span>
            ) : (
              <span className="gap-done-pill">
                <CheckCircle2 size={11} aria-hidden="true" /> Complete
              </span>
            )}
          </button>

          <button
            type="button"
            className="btn btn-xs btn-ai"
            disabled={sending}
            onClick={handleAutoFillGaps}
            title="Ask your AI agent to fetch remaining missing details and return selectable options or refinement steps"
          >
            <Zap size={12} aria-hidden="true" />
            {missingGaps.length > 0
              ? `Auto-Fill ${missingGaps.length} Gap${missingGaps.length === 1 ? '' : 's'}`
              : 'Auto-Refine Details'}
          </button>
        </div>

        {detailsExpanded && (
          <div className="live-details-body">
            {missingGaps.length > 0 && (
              <div className="gap-pills-section">
                <span className="gap-section-label">Missing details — click to ask AI:</span>
                <div className="gap-pill-cloud">
                  {missingGaps.map((row) => (
                    <button
                      key={row.key}
                      type="button"
                      className="gap-action-pill"
                      disabled={sending}
                      onClick={() =>
                        void handleSend(
                          `Help me fill in the missing "${row.label}" detail for this item. Provide 2-3 likely options in <field_options> or clear instructions on how to find/verify it.`
                        )
                      }
                    >
                      <Plus size={11} aria-hidden="true" />
                      <span>{row.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {filledCount > 0 && (
              <div className="live-details-grid">
                {detailAudit
                  .filter((row) => row.filled)
                  .map((row) => {
                    const justUpdated = Boolean(recentlyUpdatedKeys[row.key]);
                    return (
                      <div
                        key={row.key}
                        className={`live-detail-chip filled${justUpdated ? ' just-updated' : ''}`}
                      >
                        <div className="live-detail-top">
                          <span className="live-detail-label">
                            <CheckCircle2 size={11} aria-hidden="true" className="detail-ok-icon" />
                            {row.label}
                          </span>
                          {justUpdated && <span className="updated-badge">Updated</span>}
                        </div>
                        <div className="live-detail-val">{row.value}</div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Messages Feed */}
      <div className="agent-messages">
        {messages.length === 0 ? (
          <div className="agent-empty-state">
            <div className="agent-empty-icon" aria-hidden="true">
              <Bot size={20} />
            </div>
            <h3>Chat with your local agent</h3>
            <p>
              Describe what you&apos;re selling in plain English—your agent will ask follow-ups, fill in specs,
              suggest Slack pricing, and polish your listing live.
            </p>
            <div className="quick-prompt-grid">
              {QUICK_PROMPTS.map((qp) => (
                <button
                  key={qp.label}
                  type="button"
                  className="quick-prompt-chip"
                  disabled={sending}
                  onClick={() => void handleSend(qp.text)}
                >
                  <ArrowUpRight size={13} aria-hidden="true" />
                  {qp.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const patchRows = msg.patch ? summarizePatch(msg.patch) : [];
            return (
              <div key={msg.id} className={`chat-bubble-row chat-${msg.role}`}>
                <div className="chat-avatar" aria-hidden="true">
                  {msg.role === 'user' ? <User size={15} /> : <Bot size={15} />}
                </div>
                <div className="chat-bubble-col">
                  <div className="chat-bubble">
                    {msg.reasoning && (
                      <details className="chat-thinking">
                        <summary>Model reasoning</summary>
                        <p>{msg.reasoning}</p>
                      </details>
                    )}
                    <div className="chat-text">
                      {msg.role === 'assistant' ? renderChatInline(msg.content) : msg.content}
                    </div>

                    {msg.fieldOptions && msg.fieldOptions.length > 0 && (
                      <div className="field-options-card">
                        <div className="chat-patch-head">
                          <span>
                            <Zap size={13} aria-hidden="true" /> Options &amp; Refinement Guide
                          </span>
                        </div>
                        <div className="field-options-groups">
                          {msg.fieldOptions.map((group, gIdx) => (
                            <div key={`${group.field}-${gIdx}`} className="field-option-group">
                              <div className="field-option-group-head">
                                <strong>{group.label}</strong>
                                <button
                                  type="button"
                                  className="btn-link-toggle"
                                  onClick={() =>
                                    setInput(`Help me refine "${group.label}": `)
                                  }
                                >
                                  Refine in chat
                                </button>
                              </div>
                              {group.options.length > 0 && (
                                <div className="field-option-pills">
                                  {group.options.map((opt, oIdx) => {
                                    const optKey = `${msg.id}:opt:${gIdx}:${oIdx}`;
                                    const applied = Boolean(filledPatchRows[optKey]);
                                    return (
                                      <button
                                        key={optKey}
                                        type="button"
                                        className={`option-choice-btn${applied ? ' applied' : ''}`}
                                        onClick={() => {
                                          applyPatchTracked(opt.patch);
                                          setFilledPatchRows((prev) => ({ ...prev, [optKey]: true }));
                                        }}
                                      >
                                        <span className="opt-choice-title">
                                          {applied ? (
                                            <Check size={12} aria-hidden="true" />
                                          ) : (
                                            <Plus size={12} aria-hidden="true" />
                                          )}
                                          {opt.label}
                                        </span>
                                        {opt.value && opt.value !== opt.label && (
                                          <span className="opt-choice-val">{opt.value}</span>
                                        )}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                              {group.refineTip && (
                                <div className="refine-tip-box">
                                  <HelpCircle size={13} aria-hidden="true" />
                                  <span>{group.refineTip}</span>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {msg.patch && patchRows.length > 0 && (
                      <div className="chat-patch-card">
                        <div className="chat-patch-head">
                          <span>
                            <ClipboardList size={13} aria-hidden="true" /> Proposed Listing Updates
                          </span>
                          {msg.patchApplied ? (
                            <span className="patch-applied-pill">
                              <Check size={12} aria-hidden="true" /> Applied
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-xs btn-primary"
                              onClick={() => handleApplyMessagePatch(msg.id, msg.patch!)}
                            >
                              <Check size={12} aria-hidden="true" /> Apply to Listing
                            </button>
                          )}
                        </div>
                        <ul className="chat-patch-list">
                          {patchRows.map((row) => {
                            const rowKey = `${msg.id}:${row.key}`;
                            const isDone = Boolean(msg.patchApplied || filledPatchRows[rowKey]);
                            return (
                              <li key={row.key} className="chat-patch-row">
                                <div className="chat-patch-row-text">
                                  <strong>{row.label}:</strong> <span>{row.value}</span>
                                </div>
                                <button
                                  type="button"
                                  className={`btn btn-xs ${isDone ? 'btn-filled' : 'btn-ghost'}`}
                                  onClick={() => {
                                    applyPatchTracked(row.partial);
                                    setFilledPatchRows((prev) => ({ ...prev, [rowKey]: true }));
                                  }}
                                >
                                  {isDone ? (
                                    <>
                                      <Check size={11} aria-hidden="true" /> Filled
                                    </>
                                  ) : (
                                    <>
                                      <Plus size={11} aria-hidden="true" /> Fill
                                    </>
                                  )}
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}
                  </div>
                  {msg.modelUsed && <span className="chat-meta">{msg.modelUsed}</span>}
                </div>
              </div>
            );
          })
        )}

        {sending && (
          <div className="chat-bubble-row chat-assistant">
            <div className="chat-avatar" aria-hidden="true">
              <Bot size={15} />
            </div>
            <div className="chat-bubble chat-bubble-loading">
              <Loader2 size={14} className="spin" aria-hidden="true" />
              <span>Thinking with {config.model}…</span>
              <button
                type="button"
                className="btn btn-xs btn-ghost"
                onClick={() => abortRef.current?.abort()}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="error-banner">
            {error}{' '}
            {!connectionSummary.online && (
              <span>
                — Tip: start Ollama locally or run <code>npm run agent</code> in your terminal.
              </span>
            )}
          </div>
        )}

        <div ref={scrollEndRef} />
      </div>

      {/* Composer */}
      <form className="agent-composer" onSubmit={handleSubmit}>
        <button
          type="button"
          className="btn btn-ai agent-auto-btn"
          disabled={sending}
          onClick={handleAutoFillGaps}
          title={
            missingGaps.length > 0
              ? `Auto-fetch options & refinement instructions for ${missingGaps.length} remaining gap(s)`
              : 'Ask agent for refinement options across your listing'
          }
        >
          <Zap size={15} aria-hidden="true" />
          <span>Auto</span>
        </button>
        <textarea
          ref={textareaRef}
          rows={1}
          aria-label="Message your local AI agent"
          placeholder='e.g. "This is a 2023 MacBook Air 15 M2 16GB/512GB in Midnight, mint condition with box. Fill specs & suggest a Slack price."'
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={sending}
        />
        <button
          type="submit"
          className="btn btn-primary agent-send-btn"
          disabled={sending || !input.trim()}
          aria-label="Send message"
        >
          {sending ? <Loader2 size={16} className="spin" aria-hidden="true" /> : <Send size={16} aria-hidden="true" />}
        </button>
      </form>
    </div>
  );
}
