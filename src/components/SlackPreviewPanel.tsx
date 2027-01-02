import { useState, type ReactNode } from 'react';
import { Check, CheckCheck, ClipboardCopy, Code2, Eye, Image as ImageIcon, Hash, Send } from 'lucide-react';
import type { ExportFormat, ListingItem, ListingStatus, SlackStyle } from '../types';
import { formatSingleListing } from '../utils/formatter';
import { copyImageToClipboard } from '../utils/images';

interface SlackPreviewPanelProps {
  item: ListingItem;
  onStatusChange: (status: ListingStatus) => void;
  onToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

/**
 * Lightweight safe renderer for Slack mrkdwn (*bold*, _italic_, ~strike~)
 * so the user sees an authentic #for-sale preview without dangerouslySetInnerHTML.
 */
function renderSlackInline(line: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRe = /(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tokenRe.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    const inner = token.slice(1, -1);
    if (token.startsWith('*')) {
      nodes.push(<strong key={key++}>{renderSlackInline(inner)}</strong>);
    } else if (token.startsWith('_')) {
      nodes.push(<em key={key++}>{renderSlackInline(inner)}</em>);
    } else if (token.startsWith('~')) {
      nodes.push(<del key={key++}>{renderSlackInline(inner)}</del>);
    }
    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }
  return nodes;
}

export function SlackPreviewPanel({ item, onStatusChange, onToast }: SlackPreviewPanelProps) {
  const [format, setFormat] = useState<ExportFormat>('slack');
  const [slackStyle, setSlackStyle] = useState<SlackStyle>('detailed');
  const [showRaw, setShowRaw] = useState(false);
  const [justCopied, setJustCopied] = useState(false);

  const formattedText = formatSingleListing(item, format, slackStyle);

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(formattedText);
      setJustCopied(true);
      onToast(
        format === 'slack'
          ? 'Copied Slack post! Paste straight into your #for-sale channel.'
          : `Copied ${format === 'markdown' ? 'Markdown' : 'Plain Text'} listing!`
      );
      setTimeout(() => setJustCopied(false), 1800);
    } catch {
      onToast('Clipboard access failed — select and copy from the Raw view.', 'error');
    }
  };

  const handleCopyCover = async () => {
    if (item.images.length === 0) return;
    try {
      await copyImageToClipboard(item.images[0].dataUrl);
      onToast('Cover photo copied! Paste into Slack with Ctrl+V / Cmd+V.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to copy photo.', 'error');
    }
  };

  return (
    <aside className="preview-pane" aria-label="Copy and Slack Preview">
      <div className="preview-header">
        <div className="preview-title-row">
          <span className="slack-channel-pill">
            <Hash size={13} aria-hidden="true" /> for-sale
          </span>
          <div className="segmented-mini" role="group" aria-label="Output format">
            {(
              [
                ['slack', 'Slack'],
                ['plain', 'Plain'],
                ['markdown', 'Markdown'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`seg-btn${format === id ? ' active' : ''}`}
                onClick={() => setFormat(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {format === 'slack' && (
          <div className="style-row">
            <span className="style-label">Style:</span>
            {(
              [
                ['detailed', 'Detailed'],
                ['compact', 'Compact'],
                ['casual', 'Casual'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`chip-btn${slackStyle === id ? ' active' : ''}`}
                onClick={() => setSlackStyle(id)}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              className="btn-link-toggle"
              onClick={() => setShowRaw((v) => !v)}
              title={showRaw ? 'Show Slack preview' : 'Show raw copyable text'}
            >
              {showRaw ? (
                <>
                  <Eye size={13} aria-hidden="true" /> Preview
                </>
              ) : (
                <>
                  <Code2 size={13} aria-hidden="true" /> Raw
                </>
              )}
            </button>
          </div>
        )}
      </div>

      <div className="preview-body">
        {format === 'slack' && !showRaw ? (
          <div className="slack-window-frame">
            <div className="slack-window-bar" aria-hidden="true">
              <span className="slack-window-channel">
                <Hash size={12} /> for-sale
              </span>
              <span className="slack-window-hint">Live preview</span>
            </div>
            <div className="slack-mock">
              <div className="slack-avatar" aria-hidden="true">
                TS
                <span className="slack-presence-dot" />
              </div>
              <div className="slack-msg-col">
                <div className="slack-msg-meta">
                  <strong>You</strong>
                  <span className="slack-time">Just now</span>
                </div>
                <div className="slack-msg-content">
                  {formattedText.split('\n').map((line, idx) =>
                    line.trim() === '' ? (
                      <div key={idx} className="slack-spacer" />
                    ) : line.startsWith('• ') ? (
                      <p key={idx} className="slack-line slack-bullet-line">
                        <span className="slack-bullet-dot" aria-hidden="true">
                          •
                        </span>
                        <span>{renderSlackInline(line.slice(2))}</span>
                      </p>
                    ) : (
                      <p key={idx} className="slack-line">
                        {renderSlackInline(line)}
                      </p>
                    )
                  )}
                </div>

                {item.images.length > 0 && (
                  <div
                    className={`slack-attachments${item.images.length === 1 ? ' slack-attachments-single' : ''}`}
                  >
                    {item.images.slice(0, 4).map((img, i) => (
                      <div key={img.id} className="slack-att-thumb">
                        <img src={img.dataUrl} alt={img.caption || `Attachment ${i + 1}`} />
                      </div>
                    ))}
                    {item.images.length > 4 && (
                      <span className="slack-att-more">+{item.images.length - 4} more photos</span>
                    )}
                  </div>
                )}

                <div className="slack-reactions" aria-hidden="true">
                  <span className="slack-reaction">🔥 2</span>
                  <span className="slack-reaction">👀 3</span>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <textarea
            className="raw-output-area"
            aria-label="Formatted listing text"
            readOnly
            value={formattedText}
            onFocus={(e) => e.currentTarget.select()}
          />
        )}
      </div>

      <div className="preview-footer-wrap">
        <div className="preview-meta-bar">
          <span className="preview-char-count">
            {formattedText.length} chars • {item.images.length} photo{item.images.length === 1 ? '' : 's'}
          </span>
          {(item.status === 'draft' || item.status === 'ready') && (
            <button
              type="button"
              className="btn-link-toggle"
              onClick={() => {
                onStatusChange('posted');
                onToast('Marked as Posted on Slack!');
              }}
            >
              <Send size={12} aria-hidden="true" /> Mark Posted
            </button>
          )}
          {item.status === 'posted' && (
            <button
              type="button"
              className="btn-link-toggle preview-sold-btn"
              onClick={() => {
                onStatusChange('sold');
                onToast('Nice! Marked item as Sold.');
              }}
            >
              <CheckCheck size={13} aria-hidden="true" /> Mark Sold
            </button>
          )}
        </div>

        <div className="preview-footer">
          <button type="button" className="btn btn-primary btn-copy-main" onClick={handleCopyText}>
            {justCopied ? (
              <>
                <Check size={16} aria-hidden="true" /> Copied!
              </>
            ) : (
              <>
                <ClipboardCopy size={16} aria-hidden="true" />
                {format === 'slack'
                  ? 'Copy for Slack'
                  : format === 'markdown'
                    ? 'Copy Markdown'
                    : 'Copy Plain Text'}
              </>
            )}
          </button>

          {item.images.length > 0 && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleCopyCover}
              title="Copy the cover photo to clipboard so you can paste it right after the text"
            >
              <ImageIcon size={15} aria-hidden="true" /> Copy Cover
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
