import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Check,
  ClipboardCopy,
  Cpu,
  ExternalLink,
  KeyRound,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import type { AIResearchResult, ListingItem } from '../types';
import {
  buildAntigravityPrompt,
  checkServerGeminiStatus,
  getSavedGeminiKey,
  parseAIJsonResponse,
  runGeminiResearch,
  saveGeminiKey,
} from '../utils/ai';
import {
  detectLocalSetup,
  loadAgentConfig,
  parseAgentReply,
  saveAgentConfig,
  sendAgentChat,
  type AgentBackend,
  type ListingPatch,
  type LocalAgentConfig,
  type LocalSetupStatus,
} from '../utils/localAgent';
import { formatCurrency } from '../utils/pricing';
import { ModalDialog } from './ModalDialog';

interface AIResearchModalProps {
  open: boolean;
  onClose: () => void;
  item: ListingItem;
  onApply: (result: AIResearchResult) => void;
  onApplyPatch: (patch: ListingPatch) => void;
  onOpenChat: (prompt?: string) => void;
  onToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

export function AIResearchModal({
  open,
  onClose,
  item,
  onApply,
  onApplyPatch,
  onOpenChat,
  onToast,
}: AIResearchModalProps) {
  const [tab, setTab] = useState<'local-agent' | 'gemini' | 'manual'>('local-agent');
  const [agentConfig, setAgentConfig] = useState<LocalAgentConfig>(() => loadAgentConfig());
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
  const [checkingLocal, setCheckingLocal] = useState(false);

  const [pasteInput, setPasteInput] = useState('');
  const [apiKey, setApiKey] = useState(() => getSavedGeminiKey());
  const [hasServerKey, setHasServerKey] = useState(false);
  const [includePhotos, setIncludePhotos] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewResult, setPreviewResult] = useState<AIResearchResult | null>(null);
  const [filledKeys, setFilledKeys] = useState<Record<string, boolean>>({});
  const abortRef = useRef<AbortController | null>(null);

  const availableOllamaModels = useMemo(() => {
    const merged = [
      ...setupStatus.devOllamaModels,
      ...setupStatus.bridgeModels,
      ...setupStatus.directOllamaModels,
    ].filter((m) => !m.includes('embed'));
    return Array.from(new Set(merged));
  }, [setupStatus]);

  const agyOnline = setupStatus.devAgyAvailable || setupStatus.bridgeAgyAvailable;
  const ollamaOnline =
    setupStatus.devOllamaRunning || setupStatus.bridgeOllamaRunning || setupStatus.directOllamaRunning;

  const refreshLocal = async (cfg = loadAgentConfig()) => {
    setCheckingLocal(true);
    setAgentConfig(cfg);
    const detected = await detectLocalSetup(cfg.bridgeUrl, cfg.bridgeToken);
    setSetupStatus(detected);

    // If current backend is Antigravity but agy isn't installed while local Ollama IS running,
    // offer Ollama seamlessly without breaking explicit bridge config.
    const ollamaModels = [
      ...detected.devOllamaModels,
      ...detected.bridgeModels,
      ...detected.directOllamaModels,
    ].filter((m) => !m.includes('embed'));

    const hasAgy = detected.devAgyAvailable || detected.bridgeAgyAvailable;
    if (cfg.backend === 'antigravity' && !hasAgy && ollamaModels.length > 0) {
      const preferred =
        ollamaModels.find((m) => m.startsWith('llama3.2:latest')) ||
        ollamaModels.find((m) => m.startsWith('llama3.1')) ||
        ollamaModels[0];
      const next: LocalAgentConfig = { ...cfg, backend: 'local-ollama', model: preferred };
      setAgentConfig(next);
      saveAgentConfig(next);
    }

    setCheckingLocal(false);
  };

  useEffect(() => {
    if (open) {
      setError(null);
      setPreviewResult(null);
      setFilledKeys({});
      void checkServerGeminiStatus().then(setHasServerKey);
      void refreshLocal(loadAgentConfig());
    }
    return () => {
      abortRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const updateAgentConfig = (patch: Partial<LocalAgentConfig>) => {
    const next = { ...agentConfig, ...patch };
    setAgentConfig(next);
    saveAgentConfig(next);
  };

  const agentReady = useMemo(() => {
    if (agentConfig.backend === 'antigravity') return agyOnline;
    if (agentConfig.backend === 'local-ollama') return ollamaOnline;
    if (agentConfig.backend === 'local-bridge') return setupStatus.bridgeRunning;
    return true;
  }, [agentConfig.backend, agyOnline, ollamaOnline, setupStatus.bridgeRunning]);

  const promptText = buildAntigravityPrompt(item);

  const handleRunLocalAgent = async () => {
    setError(null);
    setPreviewResult(null);
    setFilledKeys({});
    setLoading(true);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const { reply, modelUsed } = await sendAgentChat(
        item,
        [],
        promptText,
        agentConfig,
        setupStatus,
        controller.signal
      );

      // Try strict JSON research format first, fallback to <listing_patch> parser
      let result: AIResearchResult | null = null;
      try {
        result = parseAIJsonResponse(reply);
      } catch {
        const parsed = parseAgentReply(reply);
        if (parsed.patch) {
          result = {
            suggestedTitle: parsed.patch.title,
            brand: parsed.patch.brand,
            model: parsed.patch.model,
            suggestedPrice: parsed.patch.askingPrice,
            msrpPrice: parsed.patch.msrpPrice,
            conditionNotes: parsed.patch.conditionNotes,
            description: parsed.patch.description,
            includes: parsed.patch.includes,
            specs: parsed.patch.specs,
            comps: parsed.patch.comps,
          };
        }
      }

      if (!result || Object.keys(result).length === 0) {
        throw new Error(
          `Received reply from ${modelUsed}, but couldn't extract structured JSON fields. Try opening this in AI Agent Chat instead.`
        );
      }

      setPreviewResult(result);
      onToast(`Research complete via ${modelUsed}! Fill individual fields or apply all.`);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        onToast('Cancelled agent research', 'info');
      } else {
        setError(err instanceof Error ? err.message : 'Local agent request failed.');
      }
    } finally {
      abortRef.current = null;
      setLoading(false);
    }
  };

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(promptText);
      onToast('Prompt copied! Paste it into Antigravity to research prices.');
    } catch {
      onToast('Could not copy prompt automatically.', 'error');
    }
  };

  const handleParsePasted = () => {
    setError(null);
    setFilledKeys({});
    try {
      const parsed = parseAIJsonResponse(pasteInput);
      setPreviewResult(parsed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not parse JSON from pasted text.');
    }
  };

  const handleRunGemini = async () => {
    setError(null);
    setPreviewResult(null);
    setFilledKeys({});
    setLoading(true);
    try {
      if (!hasServerKey) {
        saveGeminiKey(apiKey);
      }
      const res = await runGeminiResearch(item, {
        apiKey: hasServerKey ? undefined : apiKey,
        useServerProxy: hasServerKey,
        includePhotos,
      });
      setPreviewResult(res);
      onToast('Gemini research complete! Review and fill below.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gemini request failed.');
    } finally {
      setLoading(false);
    }
  };

  const fillOne = (key: string, patch: ListingPatch) => {
    onApplyPatch(patch);
    setFilledKeys((prev) => ({ ...prev, [key]: true }));
  };

  const handleApplyAll = () => {
    if (!previewResult) return;
    onApply(previewResult);
    setPasteInput('');
    setPreviewResult(null);
    onClose();
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="AI Price & Spec Assistant"
      subtitle="Uses your connected Antigravity / local AI agent setup to research prices, fill specs, and draft Slack copy."
      wide
    >
      <div className="ai-tabs ai-tabs-3" role="tablist" aria-label="AI connection method">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'local-agent'}
          className={`ai-tab${tab === 'local-agent' ? ' active' : ''}`}
          onClick={() => {
            setTab('local-agent');
            setError(null);
          }}
        >
          <Cpu size={15} aria-hidden="true" />
          Local / Antigravity Agent
          <span className="pill-free">{agentReady ? 'Connected' : 'Setup'}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'gemini'}
          className={`ai-tab${tab === 'gemini' ? ' active' : ''}`}
          onClick={() => {
            setTab('gemini');
            setError(null);
          }}
        >
          <Search size={15} aria-hidden="true" />
          Direct Gemini API
          <span className="pill-api">Search + Vision</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'manual'}
          className={`ai-tab${tab === 'manual' ? ' active' : ''}`}
          onClick={() => {
            setTab('manual');
            setError(null);
          }}
        >
          <ClipboardCopy size={15} aria-hidden="true" />
          Copy / Paste Bridge
          <span className="pill-api">Manual</span>
        </button>
      </div>

      {tab === 'local-agent' && (
        <div className="ai-pane">
          <div className="modal-agent-bar">
            <div className="agent-conn-status">
              <span className={`conn-dot${agentReady ? ' online' : ''}`} aria-hidden="true" />
              <span>
                {checkingLocal
                  ? 'Detecting local agents…'
                  : agentReady
                    ? `Connected: ${agentConfig.backend === 'antigravity' ? 'Antigravity (agy)' : agentConfig.backend === 'local-ollama' ? `Local Ollama (${agentConfig.model})` : agentConfig.backend}`
                    : 'Selected local agent not detected yet'}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-xs btn-ghost"
              onClick={() => void refreshLocal(agentConfig)}
            >
              <RefreshCw size={12} className={checkingLocal ? 'spin' : undefined} aria-hidden="true" /> Re-check
            </button>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label htmlFor="modal-agent-backend">Agent Backend (synced with AI Agent tab)</label>
              <select
                id="modal-agent-backend"
                value={agentConfig.backend}
                onChange={(e) => {
                  const backend = e.target.value as AgentBackend;
                  const nextModel =
                    backend === 'antigravity'
                      ? 'default'
                      : backend === 'gemini'
                        ? 'gemini-2.5-flash'
                        : availableOllamaModels[0] || agentConfig.model;
                  updateAgentConfig({ backend, model: nextModel });
                }}
              >
                <option value="antigravity">
                  Antigravity Agent (agy CLI){agyOnline ? ' (connected)' : ' (not installed)'}
                </option>
                <option value="local-ollama">
                  Local Ollama{ollamaOnline ? ` (${availableOllamaModels.length} models)` : ''}
                </option>
                <option value="local-bridge">
                  Local / Remote Agent Bridge{setupStatus.bridgeRunning ? ' (connected)' : ''}
                </option>
                <option value="openai-compat">OpenAI-Compatible (LM Studio / Jan / vLLM)</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="modal-agent-model">Model</label>
              {agentConfig.backend === 'antigravity' ? (
                <select
                  id="modal-agent-model"
                  value={agentConfig.model || 'default'}
                  onChange={(e) => updateAgentConfig({ model: e.target.value })}
                >
                  <option value="default">Default (Your Antigravity Plan)</option>
                  <option value="flash">Flash (Fast)</option>
                  <option value="pro">Pro (Deep Research)</option>
                </select>
              ) : availableOllamaModels.length > 0 &&
                (agentConfig.backend === 'local-ollama' || agentConfig.backend === 'local-bridge') ? (
                <select
                  id="modal-agent-model"
                  value={agentConfig.model}
                  onChange={(e) => updateAgentConfig({ model: e.target.value })}
                >
                  {availableOllamaModels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="modal-agent-model"
                  type="text"
                  value={agentConfig.model}
                  onChange={(e) => updateAgentConfig({ model: e.target.value })}
                />
              )}
            </div>
          </div>

          {!agentReady && agentConfig.backend === 'antigravity' && (
            <div className="info-banner">
              <strong>Antigravity CLI (`agy`) not detected:</strong> Install with{' '}
              <code>curl -fsSL https://antigravity.google/cli/install.sh | bash</code> and run <code>agy</code> once
              to sign in (or run <code>npm run agent:remote</code> for remote access).
              {ollamaOnline && ' Or switch the dropdown above to Local Ollama to run right now.'}
            </div>
          )}

          <div className="modal-agent-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                onClose();
                onOpenChat(
                  `Research current used prices, fill missing specs, and suggest a fair Slack price for my ${item.title || 'item'}.`
                );
              }}
            >
              <MessageSquare size={14} aria-hidden="true" /> Open in AI Agent Chat
            </button>

            <div className="modal-agent-run-group">
              {loading && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => abortRef.current?.abort()}
                >
                  Cancel
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary"
                disabled={loading || !agentReady}
                onClick={handleRunLocalAgent}
              >
                {loading ? (
                  <>
                    <Loader2 size={15} className="spin" aria-hidden="true" /> Researching with{' '}
                    {agentConfig.backend === 'antigravity' ? 'Antigravity' : agentConfig.model}…
                  </>
                ) : (
                  <>
                    <Bot size={15} aria-hidden="true" /> Research Prices &amp; Auto-Fill
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {tab === 'gemini' && (
        <div className="ai-pane">
          <div className="info-banner">
            <strong>Direct Gemini 2.5 Flash (with Google Search Grounding):</strong> Runs live web price research and
            optionally inspects your uploaded photos. Note: Gemini API keys come from{' '}
            <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">
              Google AI Studio
            </a>{' '}
            (free tier available) and use a separate quota from your Antigravity plan.
          </div>

          {hasServerKey ? (
            <div className="server-key-badge">
              <Check size={15} aria-hidden="true" /> Connected via local <code>GEMINI_API_KEY</code> in{' '}
              <code>.env</code>
            </div>
          ) : (
            <div className="field">
              <label htmlFor="gemini-api-key">
                <KeyRound size={14} aria-hidden="true" /> Gemini API Key (saved only in your local browser)
              </label>
              <input
                id="gemini-api-key"
                type="password"
                placeholder="AIza..."
                autoComplete="off"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
            </div>
          )}

          {item.images.length > 0 && (
            <label className="checkbox-pill">
              <input
                type="checkbox"
                checked={includePhotos}
                onChange={(e) => setIncludePhotos(e.target.checked)}
              />
              <span>
                Include up to {Math.min(item.images.length, 2)} uploaded photo(s) so Gemini Vision can check condition &amp;
                accessories
              </span>
            </label>
          )}

          <div className="ai-step-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={loading || (!hasServerKey && !apiKey.trim())}
              onClick={handleRunGemini}
            >
              {loading ? (
                <>
                  <Loader2 size={15} className="spin" aria-hidden="true" /> Researching live prices…
                </>
              ) : (
                <>
                  <Search size={15} aria-hidden="true" /> Research Prices &amp; Fill Listing
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {tab === 'manual' && (
        <div className="ai-pane">
          <div className="ai-step">
            <div className="ai-step-head">
              <span>
                <strong>Step 1:</strong> Copy this pre-filled research prompt into Antigravity App
              </span>
              <button type="button" className="btn btn-sm btn-primary" onClick={handleCopyPrompt}>
                <ClipboardCopy size={14} aria-hidden="true" /> Copy Prompt
              </button>
            </div>
            <pre className="prompt-preview">{promptText}</pre>
          </div>

          <div className="ai-step">
            <label htmlFor="ai-json-paste">
              <strong>Step 2:</strong> Paste Antigravity&apos;s JSON response here
            </label>
            <textarea
              id="ai-json-paste"
              rows={5}
              placeholder='Paste the ```json { ... } ``` block returned by Antigravity...'
              value={pasteInput}
              onChange={(e) => setPasteInput(e.target.value)}
            />
            <div className="ai-step-actions">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={!pasteInput.trim()}
                onClick={handleParsePasted}
              >
                Parse &amp; Preview Fields
              </button>
            </div>
          </div>
        </div>
      )}

      {error && <div className="error-banner">{error}</div>}

      {previewResult && (
        <div className="ai-result-card">
          <h3>Ready to Fill</h3>
          <ul className="extracted-detail-list">
            {previewResult.suggestedTitle && (
              <li className="extracted-detail-row">
                <div className="extracted-detail-info">
                  <span className="ai-res-label">Title</span>
                  <strong>{previewResult.suggestedTitle}</strong>
                </div>
                <button
                  type="button"
                  className={`btn btn-xs ${filledKeys.title ? 'btn-filled' : 'btn-secondary'}`}
                  onClick={() => fillOne('title', { title: previewResult.suggestedTitle })}
                >
                  {filledKeys.title ? (
                    <>
                      <Check size={12} aria-hidden="true" /> Filled
                    </>
                  ) : (
                    <>
                      <Plus size={12} aria-hidden="true" /> Fill
                    </>
                  )}
                </button>
              </li>
            )}

            {previewResult.suggestedPrice && (
              <li className="extracted-detail-row">
                <div className="extracted-detail-info">
                  <span className="ai-res-label">Suggested Slack Price</span>
                  <strong>{formatCurrency(previewResult.suggestedPrice)}</strong>
                </div>
                <button
                  type="button"
                  className={`btn btn-xs ${filledKeys.price ? 'btn-filled' : 'btn-secondary'}`}
                  onClick={() => fillOne('price', { askingPrice: previewResult.suggestedPrice })}
                >
                  {filledKeys.price ? (
                    <>
                      <Check size={12} aria-hidden="true" /> Filled
                    </>
                  ) : (
                    <>
                      <Plus size={12} aria-hidden="true" /> Fill
                    </>
                  )}
                </button>
              </li>
            )}

            {previewResult.msrpPrice && (
              <li className="extracted-detail-row">
                <div className="extracted-detail-info">
                  <span className="ai-res-label">Original Retail / MSRP</span>
                  <strong>{formatCurrency(previewResult.msrpPrice)}</strong>
                </div>
                <button
                  type="button"
                  className={`btn btn-xs ${filledKeys.msrp ? 'btn-filled' : 'btn-secondary'}`}
                  onClick={() => fillOne('msrp', { msrpPrice: previewResult.msrpPrice })}
                >
                  {filledKeys.msrp ? (
                    <>
                      <Check size={12} aria-hidden="true" /> Filled
                    </>
                  ) : (
                    <>
                      <Plus size={12} aria-hidden="true" /> Fill
                    </>
                  )}
                </button>
              </li>
            )}

            {previewResult.description && (
              <li className="extracted-detail-row">
                <div className="extracted-detail-info">
                  <span className="ai-res-label">Slack Description</span>
                  <strong>{previewResult.description}</strong>
                </div>
                <button
                  type="button"
                  className={`btn btn-xs ${filledKeys.desc ? 'btn-filled' : 'btn-secondary'}`}
                  onClick={() => fillOne('desc', { description: previewResult.description })}
                >
                  {filledKeys.desc ? (
                    <>
                      <Check size={12} aria-hidden="true" /> Filled
                    </>
                  ) : (
                    <>
                      <Plus size={12} aria-hidden="true" /> Fill
                    </>
                  )}
                </button>
              </li>
            )}

            {previewResult.specs?.map((spec, idx) => {
              const key = `spec-${idx}-${spec.label}`;
              return (
                <li key={key} className="extracted-detail-row">
                  <div className="extracted-detail-info">
                    <span className="ai-res-label">Spec • {spec.label}</span>
                    <strong>{spec.value}</strong>
                  </div>
                  <button
                    type="button"
                    className={`btn btn-xs ${filledKeys[key] ? 'btn-filled' : 'btn-secondary'}`}
                    onClick={() => fillOne(key, { specs: [spec] })}
                  >
                    {filledKeys[key] ? (
                      <>
                        <Check size={12} aria-hidden="true" /> Filled
                      </>
                    ) : (
                      <>
                        <Plus size={12} aria-hidden="true" /> Fill
                      </>
                    )}
                  </button>
                </li>
              );
            })}

            {previewResult.comps?.map((comp, idx) => {
              const key = `comp-${idx}-${comp.source}`;
              return (
                <li key={key} className="extracted-detail-row">
                  <div className="extracted-detail-info">
                    <span className="ai-res-label">Price Comp • {comp.source}</span>
                    <strong>
                      {formatCurrency(comp.price)}
                      {comp.condition ? ` (${comp.condition})` : ''}
                      {comp.note ? ` — ${comp.note}` : ''}
                    </strong>
                  </div>
                  <button
                    type="button"
                    className={`btn btn-xs ${filledKeys[key] ? 'btn-filled' : 'btn-secondary'}`}
                    onClick={() => fillOne(key, { comps: [comp] })}
                  >
                    {filledKeys[key] ? (
                      <>
                        <Check size={12} aria-hidden="true" /> Added
                      </>
                    ) : (
                      <>
                        <Plus size={12} aria-hidden="true" /> Add
                      </>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>

          {previewResult.groundingSources && previewResult.groundingSources.length > 0 && (
            <div className="grounding-sources">
              <span className="ai-res-label">Sources</span>
              <div className="grounding-chips">
                {previewResult.groundingSources.map((src, i) => (
                  <a key={i} href={src.uri} target="_blank" rel="noopener noreferrer" className="source-chip">
                    {src.title} <ExternalLink size={11} aria-hidden="true" />
                  </a>
                ))}
              </div>
            </div>
          )}

          <div className="dialog-footer-actions">
            <button type="button" className="btn btn-primary" onClick={handleApplyAll}>
              <Check size={15} aria-hidden="true" /> Fill All to Listing
            </button>
          </div>
        </div>
      )}
    </ModalDialog>
  );
}
