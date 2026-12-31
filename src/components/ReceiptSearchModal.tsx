import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  ClipboardPaste,
  Loader2,
  Mail,
  MessageSquare,
  Plus,
  Receipt,
  Search,
  Sparkles,
} from 'lucide-react';
import type { ListingItem, SyncConfig } from '../types';
import {
  buildReceiptExtractionPrompt,
  parseReceiptLocally,
  searchGmailReceipts,
  type GmailReceiptMessage,
} from '../utils/gmailReceipts';
import { saveSyncConfig } from '../utils/googleSync';
import type { ListingPatch } from '../utils/localAgent';
import { formatCurrency } from '../utils/pricing';
import { ModalDialog } from './ModalDialog';

interface ReceiptSearchModalProps {
  open: boolean;
  onClose: () => void;
  item: ListingItem;
  syncConfig: SyncConfig;
  onSyncConfigChange: (next: SyncConfig) => void;
  onApplyPatch: (patch: ListingPatch) => void;
  onSendToAgentChat: (prompt: string) => void;
  onToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

const SAMPLE_RECEIPT = `Razer Store Order #RZCAWP0000015120902
Order Date: October 27, 2019
Payment Method: MasterCard
Items:
The New Razer Blade 15 - Full HD 240Hz - RTX 2070 - 512GB - Black - Clicky Optical Switch (CA$3,599.99)
Razer Laptop Stand Chroma (CA$129.99)
Subtotal: CA$3,729.98
Tax: CA$447.60
Total Paid: CA$4,177.58`;

const QUICK_VENDORS = ['Razer', 'Apple', 'Amazon', 'Best Buy', 'Nintendo', 'Sony', 'Keychron'];

export function ReceiptSearchModal({
  open,
  onClose,
  item,
  syncConfig,
  onSyncConfigChange,
  onApplyPatch,
  onSendToAgentChat,
  onToast,
}: ReceiptSearchModalProps) {
  const [tab, setTab] = useState<'gmail' | 'paste'>('gmail');
  const [clientId, setClientId] = useState(syncConfig.clientId);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<GmailReceiptMessage[]>([]);
  const [selectedMsgId, setSelectedMsgId] = useState<string | null>(null);
  const [pastedText, setPastedText] = useState('');
  const [filledKeys, setFilledKeys] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setClientId(syncConfig.clientId);
      setError(null);
      const defaultQ = [item.brand, item.model].filter(Boolean).join(' ') || item.title.split(' ').slice(0, 3).join(' ');
      if (!query && defaultQ.trim()) {
        setQuery(defaultQ.trim());
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, syncConfig.clientId]);

  const selectedMessage = useMemo(
    () => results.find((m) => m.id === selectedMsgId) ?? null,
    [results, selectedMsgId]
  );

  const activeReceiptText = tab === 'gmail' ? selectedMessage?.bodyText || '' : pastedText;

  const parsedPatch = useMemo(() => {
    if (!activeReceiptText.trim()) return null;
    const p = parseReceiptLocally(activeReceiptText);
    return Object.keys(p).length > 0 ? p : null;
  }, [activeReceiptText]);

  // Reset per-field filled indicators whenever the active receipt changes
  useEffect(() => {
    setFilledKeys({});
  }, [activeReceiptText]);

  const fillField = (key: string, partial: ListingPatch) => {
    onApplyPatch(partial);
    setFilledKeys((prev) => ({ ...prev, [key]: true }));
  };

  const handleSearchGmail = async (e?: FormEvent, queryOverride?: string) => {
    e?.preventDefault();
    const q = (queryOverride ?? query).trim();
    if (queryOverride !== undefined) setQuery(queryOverride);
    setError(null);

    const cleanedClientId = clientId.trim();
    if (!cleanedClientId) {
      setError(
        'Enter your Google OAuth Web Client ID below (same one used for Google Sheets Sync), or switch to "Paste Receipt Text".'
      );
      return;
    }

    if (cleanedClientId !== syncConfig.clientId) {
      const updated = { ...syncConfig, clientId: cleanedClientId };
      saveSyncConfig(updated);
      onSyncConfigChange(updated);
    }

    setSearching(true);
    try {
      const msgs = await searchGmailReceipts(cleanedClientId, q);
      setResults(msgs);
      setSelectedMsgId(msgs[0]?.id ?? null);
      if (msgs.length === 0) {
        onToast('No matching Gmail receipts found. Try a broader brand or store name.', 'info');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to search Gmail.');
    } finally {
      setSearching(false);
    }
  };

  const handleApplyParsed = () => {
    if (!parsedPatch) return;
    onApplyPatch(parsedPatch);
    onClose();
  };

  const handleRefineWithAgent = () => {
    if (!activeReceiptText.trim()) return;
    const prompt = buildReceiptExtractionPrompt(activeReceiptText, item);
    onSendToAgentChat(prompt);
    onClose();
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Gmail Receipt Finder & Variant Extractor"
      subtitle="Pull exact model variants, GPU/display specs, original MSRP, purchase date, and bundled accessories from receipts."
      wide
    >
      <div className="ai-tabs" role="tablist" aria-label="Receipt source">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'gmail'}
          className={`ai-tab${tab === 'gmail' ? ' active' : ''}`}
          onClick={() => {
            setTab('gmail');
            setError(null);
          }}
        >
          <Mail size={15} aria-hidden="true" />
          Search Gmail Receipts
          <span className="pill-api">Read-only OAuth</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'paste'}
          className={`ai-tab${tab === 'paste' ? ' active' : ''}`}
          onClick={() => {
            setTab('paste');
            setError(null);
          }}
        >
          <ClipboardPaste size={15} aria-hidden="true" />
          Paste Receipt Text
          <span className="pill-free">Instant • No OAuth</span>
        </button>
      </div>

      {tab === 'gmail' ? (
        <div className="ai-pane">
          <div className="info-banner">
            <strong>Uses your Google OAuth Client ID</strong> (enable <strong>Gmail API</strong> in the same Google
            Cloud project used for Sheets Sync). Requests read-only <code>gmail.readonly</code> access directly in your
            browser—nothing is sent to any third-party server.
          </div>

          {!syncConfig.clientId && (
            <div className="field">
              <label htmlFor="gmail-client-id">Google OAuth Web Client ID</label>
              <input
                id="gmail-client-id"
                type="text"
                placeholder="1234567890-xxxxxxxx.apps.googleusercontent.com"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
              />
            </div>
          )}

          <form className="receipt-search-bar" onSubmit={handleSearchGmail}>
            <div className="search-wrap receipt-search-input">
              <Search size={14} aria-hidden="true" className="search-icon" />
              <input
                type="search"
                aria-label="Search Gmail receipts"
                placeholder="e.g. Razer Blade, MacBook, Nintendo Switch, Keychron…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={searching}>
              {searching ? (
                <>
                  <Loader2 size={14} className="spin" aria-hidden="true" /> Searching…
                </>
              ) : (
                <>
                  <Search size={14} aria-hidden="true" /> Search Gmail
                </>
              )}
            </button>
          </form>

          <div className="chip-cloud">
            {QUICK_VENDORS.map((vendor) => (
              <button
                key={vendor}
                type="button"
                className="toggle-chip"
                onClick={() => void handleSearchGmail(undefined, vendor)}
              >
                {vendor}
              </button>
            ))}
          </div>

          {results.length > 0 && (
            <div className="receipt-results-grid">
              <ul className="receipt-list">
                {results.map((msg) => (
                  <li key={msg.id}>
                    <button
                      type="button"
                      className={`receipt-row${selectedMsgId === msg.id ? ' selected' : ''}`}
                      onClick={() => setSelectedMsgId(msg.id)}
                    >
                      <span className="receipt-subject">{msg.subject}</span>
                      <span className="receipt-meta">
                        {msg.from.replace(/<[^>]+>/g, '').trim()} • {msg.date.slice(0, 16)}
                      </span>
                      <span className="receipt-snippet">{msg.snippet}</span>
                    </button>
                  </li>
                ))}
              </ul>

              {selectedMessage && (
                <div className="receipt-body-preview">
                  <div className="receipt-body-head">
                    <strong>{selectedMessage.subject}</strong>
                    <span>{selectedMessage.date}</span>
                  </div>
                  <pre className="receipt-pre">{selectedMessage.bodyText}</pre>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="ai-pane">
          <div className="ai-step-head">
            <label htmlFor="receipt-paste-area">
              <strong>Paste an order email or receipt summary:</strong>
            </label>
            <button
              type="button"
              className="btn btn-xs btn-ghost"
              onClick={() => setPastedText(SAMPLE_RECEIPT)}
            >
              <Receipt size={13} aria-hidden="true" /> Load Sample Razer Receipt
            </button>
          </div>
          <textarea
            id="receipt-paste-area"
            rows={7}
            placeholder="Paste receipt text from Gmail (e.g. Razer Store Order, Apple receipt, Amazon order details)..."
            value={pastedText}
            onChange={(e) => setPastedText(e.target.value)}
          />
        </div>
      )}

      {error && <div className="error-banner">{error}</div>}

      {parsedPatch && (
        <div className="ai-result-card">
          <h3>
            <Sparkles size={14} aria-hidden="true" /> Extracted Variant &amp; Receipt Details
          </h3>
          <ul className="extracted-detail-list">
            {parsedPatch.title && (
              <li className="extracted-detail-row">
                <div className="extracted-detail-info">
                  <span className="ai-res-label">Title</span>
                  <strong>{parsedPatch.title}</strong>
                </div>
                <button
                  type="button"
                  className={`btn btn-xs ${filledKeys.title ? 'btn-filled' : 'btn-secondary'}`}
                  onClick={() => fillField('title', { title: parsedPatch.title })}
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

            {parsedPatch.brand && (
              <li className="extracted-detail-row">
                <div className="extracted-detail-info">
                  <span className="ai-res-label">Brand</span>
                  <strong>{parsedPatch.brand}</strong>
                </div>
                <button
                  type="button"
                  className={`btn btn-xs ${filledKeys.brand ? 'btn-filled' : 'btn-secondary'}`}
                  onClick={() => fillField('brand', { brand: parsedPatch.brand })}
                >
                  {filledKeys.brand ? (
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

            {parsedPatch.model && (
              <li className="extracted-detail-row">
                <div className="extracted-detail-info">
                  <span className="ai-res-label">Model</span>
                  <strong>{parsedPatch.model}</strong>
                </div>
                <button
                  type="button"
                  className={`btn btn-xs ${filledKeys.model ? 'btn-filled' : 'btn-secondary'}`}
                  onClick={() => fillField('model', { model: parsedPatch.model })}
                >
                  {filledKeys.model ? (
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

            {parsedPatch.category && (
              <li className="extracted-detail-row">
                <div className="extracted-detail-info">
                  <span className="ai-res-label">Category</span>
                  <strong>{parsedPatch.category}</strong>
                </div>
                <button
                  type="button"
                  className={`btn btn-xs ${filledKeys.category ? 'btn-filled' : 'btn-secondary'}`}
                  onClick={() => fillField('category', { category: parsedPatch.category })}
                >
                  {filledKeys.category ? (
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

            {parsedPatch.msrpPrice && (
              <li className="extracted-detail-row">
                <div className="extracted-detail-info">
                  <span className="ai-res-label">Original Retail / MSRP</span>
                  <strong>{formatCurrency(parsedPatch.msrpPrice)}</strong>
                </div>
                <button
                  type="button"
                  className={`btn btn-xs ${filledKeys.msrpPrice ? 'btn-filled' : 'btn-secondary'}`}
                  onClick={() => fillField('msrpPrice', { msrpPrice: parsedPatch.msrpPrice })}
                >
                  {filledKeys.msrpPrice ? (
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

            {parsedPatch.specs?.map((spec, idx) => {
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
                    onClick={() => fillField(key, { specs: [spec] })}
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

            {parsedPatch.includes?.map((inc, idx) => {
              const key = `inc-${idx}-${inc}`;
              return (
                <li key={key} className="extracted-detail-row">
                  <div className="extracted-detail-info">
                    <span className="ai-res-label">Included Accessory</span>
                    <strong>{inc}</strong>
                  </div>
                  <button
                    type="button"
                    className={`btn btn-xs ${filledKeys[key] ? 'btn-filled' : 'btn-secondary'}`}
                    onClick={() => fillField(key, { includes: [inc] })}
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

          <div className="dialog-footer-actions">
            <button type="button" className="btn btn-secondary" onClick={handleRefineWithAgent}>
              <MessageSquare size={14} aria-hidden="true" /> Send to AI Agent Chat
            </button>
            <button type="button" className="btn btn-primary" onClick={handleApplyParsed}>
              <Check size={14} aria-hidden="true" /> Fill All Details
            </button>
          </div>
        </div>
      )}

      {!parsedPatch && activeReceiptText.trim().length > 20 && (
        <div className="dialog-footer-actions">
          <button type="button" className="btn btn-primary" onClick={handleRefineWithAgent}>
            <MessageSquare size={14} aria-hidden="true" /> Extract Details with AI Agent
          </button>
        </div>
      )}
    </ModalDialog>
  );
}
