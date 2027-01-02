import { useEffect, useState } from 'react';
import { Check, ClipboardCopy } from 'lucide-react';
import { CategoryIcon } from './CategoryIcon';
import type { ExportFormat, ListingItem } from '../types';
import { formatBundlePost } from '../utils/formatter';
import { formatCurrency } from '../utils/pricing';
import { ModalDialog } from './ModalDialog';

interface BundleModalProps {
  open: boolean;
  onClose: () => void;
  items: ListingItem[];
  onToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

export function BundleModal({ open, onClose, items, onToast }: BundleModalProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [headline, setHeadline] = useState('Tech Clearout — Laptops, Gaming & Peripherals');
  const [format, setFormat] = useState<ExportFormat>('slack');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) {
      const defaults = items.filter((i) => i.status === 'ready' || i.status === 'draft').map((i) => i.id);
      setSelectedIds(defaults.length > 0 ? defaults : items.map((i) => i.id));
    }
  }, [open, items]);

  const toggleId = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const chosen = items.filter((i) => selectedIds.includes(i.id));
  const output = formatBundlePost(chosen, headline, format);

  const handleCopy = async () => {
    if (!output) return;
    try {
      await navigator.clipboard.writeText(output);
      setCopied(true);
      onToast(`Copied ${chosen.length}-item bundle post for ${format === 'slack' ? 'Slack' : 'clipboard'}!`);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onToast('Clipboard copy failed.', 'error');
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Multi-Item Slack Clearout Post"
      subtitle="Combine multiple listings into a single clean message for #for-sale."
      wide
    >
      <div className="bundle-layout">
        <div className="bundle-left">
          <div className="field">
            <label htmlFor="bundle-headline">Post Headline</label>
            <input
              id="bundle-headline"
              type="text"
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
            />
          </div>

          <div className="bundle-select-header">
            <span>Select items ({chosen.length} of {items.length})</span>
            <button
              type="button"
              className="btn-link-toggle"
              onClick={() =>
                setSelectedIds(selectedIds.length === items.length ? [] : items.map((i) => i.id))
              }
            >
              {selectedIds.length === items.length ? 'Clear all' : 'Select all'}
            </button>
          </div>

          <ul className="bundle-item-list">
            {items.map((item) => {
              const checked = selectedIds.includes(item.id);
              return (
                <li key={item.id}>
                  <label className={`bundle-item-row${checked ? ' checked' : ''}`}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleId(item.id)}
                    />
                    <span className={`bundle-item-icon cat-emblem cat-emblem-${item.category}`}>
                      <CategoryIcon category={item.category} size={14} />
                    </span>
                    <span className="bundle-item-title">{item.title || 'Untitled Item'}</span>
                    <span className="bundle-item-price">{formatCurrency(item.askingPrice)}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="bundle-right">
          <div className="bundle-right-head">
            <span>Preview</span>
            <div className="segmented-mini">
              <button
                type="button"
                className={`seg-btn${format === 'slack' ? ' active' : ''}`}
                onClick={() => setFormat('slack')}
              >
                Slack
              </button>
              <button
                type="button"
                className={`seg-btn${format === 'plain' ? ' active' : ''}`}
                onClick={() => setFormat('plain')}
              >
                Plain
              </button>
            </div>
          </div>
          <textarea
            className="bundle-textarea"
            readOnly
            aria-label="Generated multi-item post"
            value={output || 'Select at least one item to generate a combined post.'}
          />
          <div className="dialog-footer-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={chosen.length === 0}
              onClick={handleCopy}
            >
              {copied ? (
                <>
                  <Check size={15} aria-hidden="true" /> Copied!
                </>
              ) : (
                <>
                  <ClipboardCopy size={15} aria-hidden="true" /> Copy Bundle Post
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </ModalDialog>
  );
}
