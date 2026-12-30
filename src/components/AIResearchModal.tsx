import { useEffect, useState } from 'react';
import {
  Check,
  ClipboardCopy,
  ExternalLink,
  KeyRound,
  Loader2,
  Sparkles,
  Wand2,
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
import { formatCurrency } from '../utils/pricing';
import { ModalDialog } from './ModalDialog';

interface AIResearchModalProps {
  open: boolean;
  onClose: () => void;
  item: ListingItem;
  onApply: (result: AIResearchResult) => void;
  onToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

export function AIResearchModal({
  open,
  onClose,
  item,
  onApply,
  onToast,
}: AIResearchModalProps) {
  const [tab, setTab] = useState<'antigravity' | 'gemini'>('antigravity');
  const [pasteInput, setPasteInput] = useState('');
  const [apiKey, setApiKey] = useState(() => getSavedGeminiKey());
  const [hasServerKey, setHasServerKey] = useState(false);
  const [includePhotos, setIncludePhotos] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewResult, setPreviewResult] = useState<AIResearchResult | null>(null);

  useEffect(() => {
    if (open) {
      setError(null);
      setPreviewResult(null);
      void checkServerGeminiStatus().then(setHasServerKey);
    }
  }, [open]);

  const promptText = buildAntigravityPrompt(item);

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(promptText);
      onToast('Prompt copied! Paste it into Antigravity to research prices using your allotment.');
    } catch {
      onToast('Could not copy prompt automatically.', 'error');
    }
  };

  const handleParsePasted = () => {
    setError(null);
    try {
      const parsed = parseAIJsonResponse(pasteInput);
      setPreviewResult(parsed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not parse JSON from pasted text.');
    }
  };

  const handleRunGemini = async () => {
    setError(null);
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
      onToast('Gemini research complete! Review and apply below.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gemini request failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleApplyResult = () => {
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
      subtitle="Research used prices, auto-fill specs, and draft Slack copy."
      wide
    >
      <div className="ai-tabs" role="tablist" aria-label="AI connection method">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'antigravity'}
          className={`ai-tab${tab === 'antigravity' ? ' active' : ''}`}
          onClick={() => {
            setTab('antigravity');
            setError(null);
          }}
        >
          <Wand2 size={15} aria-hidden="true" />
          Antigravity Prompt Bridge
          <span className="pill-free">Uses your Antigravity allotment</span>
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
          <Sparkles size={15} aria-hidden="true" />
          Direct Gemini API
          <span className="pill-api">1-Click Search + Vision</span>
        </button>
      </div>

      {tab === 'antigravity' ? (
        <div className="ai-pane">
          <div className="info-banner">
            <strong>How this uses your Antigravity usage:</strong> Antigravity&apos;s subscription quota isn&apos;t exposed as a
            browser REST API key, so this 2-step bridge lets you copy a structured prompt straight into your Antigravity
            chat, then paste the JSON reply back here to auto-fill prices, comps, specs, and Slack copy.
          </div>

          <div className="ai-step">
            <div className="ai-step-head">
              <span>
                <strong>Step 1:</strong> Copy this pre-filled research prompt into Antigravity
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
      ) : (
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
              <span className="hint">
                Tip: You can also set <code>GEMINI_API_KEY=...</code> in a local <code>.env</code> file to proxy through
                the dev server.
              </span>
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
                  <Sparkles size={15} aria-hidden="true" /> Research Prices &amp; Fill Listing
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {error && <div className="error-banner">{error}</div>}

      {previewResult && (
        <div className="ai-result-card">
          <h3>Ready to Apply</h3>
          <div className="ai-result-grid">
            {previewResult.suggestedTitle && (
              <div>
                <span className="ai-res-label">Title</span>
                <strong>{previewResult.suggestedTitle}</strong>
              </div>
            )}
            {previewResult.suggestedPrice && (
              <div>
                <span className="ai-res-label">Suggested Slack Price</span>
                <strong>
                  {formatCurrency(previewResult.suggestedPrice)}
                  {previewResult.msrpPrice ? ` (MSRP ${formatCurrency(previewResult.msrpPrice)})` : ''}
                </strong>
              </div>
            )}
            {previewResult.comps && previewResult.comps.length > 0 && (
              <div>
                <span className="ai-res-label">Price Comps Found ({previewResult.comps.length})</span>
                <span>
                  {previewResult.comps.map((c) => `${c.source}: ${formatCurrency(c.price)}`).join(' • ')}
                </span>
              </div>
            )}
            {previewResult.specs && previewResult.specs.length > 0 && (
              <div>
                <span className="ai-res-label">Specs ({previewResult.specs.length})</span>
                <span>
                  {previewResult.specs
                    .slice(0, 4)
                    .map((s) => `${s.label}: ${s.value}`)
                    .join(' • ')}
                </span>
              </div>
            )}
          </div>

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
            <button type="button" className="btn btn-primary" onClick={handleApplyResult}>
              <Check size={15} aria-hidden="true" /> Apply to Listing
            </button>
          </div>
        </div>
      )}
    </ModalDialog>
  );
}
