import { useState, type FormEvent } from 'react';
import {
  Bot,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Plus,
  Trash2,
  TrendingDown,
  DollarSign,
  Check,
} from 'lucide-react';
import { createId } from '../data/templates';
import type { ListingItem, PriceComp } from '../types';
import {
  buildSearchQuery,
  computePriceStats,
  ebayEquivalentForNet,
  formatCurrency,
  getCompSearchLinks,
  type CompLinkGroup,
} from '../utils/pricing';

interface PricingPanelProps {
  item: ListingItem;
  onChange: (patch: Partial<ListingItem>) => void;
  onOpenAI: () => void;
  onToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

const COMP_SOURCES = [
  'eBay.ca Sold',
  'eBay.com Sold',
  'r/CanadianHardwareSwap',
  'r/hardwareswap',
  'Facebook Marketplace',
  'Kijiji',
  'Swappa',
  'PriceCharting',
  'Mercari Sold',
  'Jawa.gg',
  'Back Market',
  'Best Buy Open-Box',
  'Amazon Used',
  'Other',
];

export function PricingPanel({ item, onChange, onOpenAI, onToast }: PricingPanelProps) {
  const [source, setSource] = useState('eBay.ca Sold');
  const [sourceFilter, setSourceFilter] = useState<'all' | CompLinkGroup>('all');
  const [showAllSources, setShowAllSources] = useState(false);
  const [priceInput, setPriceInput] = useState('');
  const [conditionInput, setConditionInput] = useState('');
  const [noteInput, setNoteInput] = useState('');

  const searchLinks = getCompSearchLinks(item);
  const filteredLinks =
    sourceFilter === 'all' ? searchLinks : searchLinks.filter((l) => l.group === sourceFilter);
  const visibleLinks =
    sourceFilter === 'all' && !showAllSources ? filteredLinks.slice(0, 6) : filteredLinks;
  const queryPreview = buildSearchQuery(item);
  const stats = computePriceStats(item.comps);
  const ebayNetEq = item.askingPrice ? ebayEquivalentForNet(item.askingPrice) : 0;

  const priceSignal = (() => {
    if (!stats || !item.askingPrice || item.askingPrice <= 0) return null;
    const diffPct = Math.round(((item.askingPrice - stats.median) / stats.median) * 100);
    if (diffPct <= -5) {
      return { tone: 'good' as const, text: `${Math.abs(diffPct)}% below median — priced to move on Slack` };
    }
    if (diffPct >= 6) {
      return { tone: 'high' as const, text: `${diffPct}% above market median` };
    }
    return { tone: 'fair' as const, text: 'Right around market median' };
  })();

  const handleAddComp = (e: FormEvent) => {
    e.preventDefault();
    const numericPrice = Number(priceInput.replace(/[^0-9.]/g, ''));
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      onToast('Enter a valid price greater than $0.', 'error');
      return;
    }

    const newComp: PriceComp = {
      id: createId(),
      source: source.trim() || 'Comp',
      price: Math.round(numericPrice),
      condition: conditionInput.trim() || undefined,
      note: noteInput.trim() || undefined,
      dateAdded: new Date().toISOString(),
    };

    onChange({ comps: [...item.comps, newComp] });
    setPriceInput('');
    setConditionInput('');
    setNoteInput('');
    onToast(`Added ${formatCurrency(newComp.price)} comp from ${newComp.source}`);
  };

  const removeComp = (id: string) => {
    onChange({ comps: item.comps.filter((c) => c.id !== id) });
  };

  const applySuggested = (price: number, label: string) => {
    onChange({ askingPrice: price });
    onToast(`Set asking price to ${formatCurrency(price)} (${label})`);
  };

  return (
    <div className="panel-stack">
      {/* Asking Price & MSRP */}
      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">Your Listing Price</h2>
            <p className="card-desc">Set your target Slack price, currency, and optional original retail price.</p>
          </div>
          <div className="photo-header-actions">
            <div className="segmented-mini" role="group" aria-label="Listing currency">
              {(['CAD', 'USD'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  className={`seg-btn${(item.currency ?? 'CAD') === code ? ' active' : ''}`}
                  onClick={() => onChange({ currency: code })}
                >
                  {code}
                </button>
              ))}
            </div>
            <button type="button" className="btn btn-ai btn-sm" onClick={onOpenAI}>
              <Bot size={14} aria-hidden="true" />
              Research Prices
            </button>
          </div>
        </div>

        <div className="price-inputs-grid">
          <div className="field">
            <label htmlFor="asking-price">Asking Price ({item.currency ?? 'CAD'})</label>
            <div className="input-prefix-wrap">
              <DollarSign size={15} aria-hidden="true" className="input-prefix-icon" />
              <input
                id="asking-price"
                type="number"
                min={0}
                step={1}
                placeholder="e.g. 450"
                value={item.askingPrice ?? ''}
                onChange={(e) => {
                  const val = e.target.value;
                  onChange({ askingPrice: val === '' ? null : Math.max(0, Math.round(Number(val))) });
                }}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="msrp-price">Original Retail / MSRP (optional)</label>
            <div className="input-prefix-wrap">
              <DollarSign size={15} aria-hidden="true" className="input-prefix-icon" />
              <input
                id="msrp-price"
                type="number"
                min={0}
                step={1}
                placeholder="e.g. 899"
                value={item.msrpPrice ?? ''}
                onChange={(e) => {
                  const val = e.target.value;
                  onChange({ msrpPrice: val === '' ? null : Math.max(0, Math.round(Number(val))) });
                }}
              />
            </div>
          </div>

          <div className="field field-checkbox-end">
            <label className="checkbox-pill">
              <input
                type="checkbox"
                checked={item.obo}
                onChange={(e) => onChange({ obo: e.target.checked })}
              />
              <span>Include &ldquo;OBO&rdquo; (Or Best Offer)</span>
            </label>
          </div>
        </div>

        {item.askingPrice != null && item.askingPrice > 0 && (
          <div className="net-callout">
            <TrendingDown size={16} aria-hidden="true" />
            <span>
              <strong>Slack Advantage:</strong> Selling for <strong>{formatCurrency(item.askingPrice)}</strong> on Slack
              nets you roughly the same as selling for <strong>~{formatCurrency(ebayNetEq)}</strong> on eBay
              (after ~13.25% fees &amp; shipping).
              {item.msrpPrice && item.msrpPrice > item.askingPrice && (
                <>
                  {' '}
                  That&apos;s{' '}
                  <strong>{Math.round(((item.msrpPrice - item.askingPrice) / item.msrpPrice) * 100)}% off</strong>{' '}
                  MSRP.
                </>
              )}
              {priceSignal && (
                <span className={`price-signal-inline signal-${priceSignal.tone}`}>
                  {priceSignal.text}
                </span>
              )}
            </span>
          </div>
        )}
      </section>

      {/* One-Click Market Comps Search */}
      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">Gather Market Comps ({searchLinks.length} Sources)</h2>
            <p className="card-desc">
              One-click searches pre-filled for{' '}
              <strong className="mono-inline">{queryPreview || 'your item'}</strong> — compare sold, local P2P, and refurb prices.
            </p>
          </div>
          <div className="status-filter-row" role="group" aria-label="Filter price sources">
            {(
              [
                ['all', 'All'],
                ['canada', 'Canada'],
                ['sold', 'Sold'],
                ['p2p', 'Local / P2P'],
                ['retail', 'Refurb'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`filter-pill${sourceFilter === id ? ' active' : ''}`}
                onClick={() => setSourceFilter(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="comp-links-grid">
          {visibleLinks.map((link) => (
            <a
              key={link.id}
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="comp-link-card"
            >
              <div className="comp-link-top">
                <span className="comp-link-name">{link.name}</span>
                <span className="comp-link-badge">{link.badge}</span>
              </div>
              <span className="comp-link-desc">{link.description}</span>
              <span className="comp-link-action">
                Search <ExternalLink size={12} aria-hidden="true" />
              </span>
            </a>
          ))}
        </div>

        {sourceFilter === 'all' && searchLinks.length > 6 && (
          <div className="comp-expand-row">
            <button
              type="button"
              className="btn btn-xs btn-ghost"
              onClick={() => setShowAllSources((v) => !v)}
            >
              {showAllSources ? (
                <>
                  <ChevronUp size={13} aria-hidden="true" /> Show fewer sources
                </>
              ) : (
                <>
                  <ChevronDown size={13} aria-hidden="true" /> Show all {searchLinks.length} sources
                </>
              )}
            </button>
          </div>
        )}
      </section>

      {/* Logged Comps & Suggested Price */}
      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">Price Comps Tracker</h2>
            <p className="card-desc">Record comparable sold listings to calculate a fair Slack asking price.</p>
          </div>
        </div>

        {stats && (
          <>
            <div className="stats-banner">
              <div className="stat-box">
                <span className="stat-label">Market Range ({stats.count})</span>
                <span className="stat-value">
                  {formatCurrency(stats.min)} – {formatCurrency(stats.max)}
                </span>
              </div>
              <div className="stat-box">
                <span className="stat-label">Median / Avg</span>
                <span className="stat-value">
                  {formatCurrency(stats.median)} <span className="stat-sub">/ {formatCurrency(stats.avg)}</span>
                </span>
              </div>
              <div className="stat-box stat-box-highlight">
                <span className="stat-label">Suggested Slack Price (~10% off)</span>
                <div className="stat-action-row">
                  <span className="stat-value">{formatCurrency(stats.suggestedSlackPrice)}</span>
                  <button
                    type="button"
                    className="btn btn-xs btn-primary"
                    onClick={() => applySuggested(stats.suggestedSlackPrice, 'Suggested Slack')}
                  >
                    <Check size={12} aria-hidden="true" /> Use
                  </button>
                </div>
              </div>
              <div className="stat-box">
                <span className="stat-label">Quick Sale (~18% off)</span>
                <div className="stat-action-row">
                  <span className="stat-value">{formatCurrency(stats.suggestedQuickSale)}</span>
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost"
                    onClick={() => applySuggested(stats.suggestedQuickSale, 'Quick Sale')}
                  >
                    Use
                  </button>
                </div>
              </div>
            </div>

            {stats.max > stats.min && item.askingPrice != null && item.askingPrice > 0 && (() => {
              const rawPct = ((item.askingPrice - stats.min) / (stats.max - stats.min)) * 100;
              const clampedPct = Math.min(100, Math.max(0, rawPct));
              const alignClass =
                clampedPct < 16 ? ' pin-left' : clampedPct > 84 ? ' pin-right' : '';
              const pinLabel =
                rawPct < 0
                  ? `← You: ${formatCurrency(item.askingPrice)}`
                  : rawPct > 100
                    ? `You: ${formatCurrency(item.askingPrice)} →`
                    : `You: ${formatCurrency(item.askingPrice)}`;
              return (
                <div className="price-gauge" aria-label="Asking price position relative to market comps">
                  <div className="price-gauge-labels">
                    <span>Low {formatCurrency(stats.min)}</span>
                    <span>Median {formatCurrency(stats.median)}</span>
                    <span>High {formatCurrency(stats.max)}</span>
                  </div>
                  <div className="price-gauge-track">
                    <div
                      className="price-gauge-median"
                      style={{
                        left: `${Math.min(100, Math.max(0, ((stats.median - stats.min) / (stats.max - stats.min)) * 100))}%`,
                      }}
                      title={`Market Median: ${formatCurrency(stats.median)}`}
                    />
                    <div
                      className={`price-gauge-pin${alignClass}`}
                      style={{ left: `${clampedPct}%` }}
                      title={`Your Asking Price: ${formatCurrency(item.askingPrice)}`}
                    >
                      <span className="price-gauge-pin-tag">{pinLabel}</span>
                    </div>
                  </div>
                </div>
              );
            })()}
          </>
        )}

        <form className="add-comp-form" onSubmit={handleAddComp}>
          <select
            aria-label="Comp source"
            value={source}
            onChange={(e) => setSource(e.target.value)}
          >
            {COMP_SOURCES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <input
            type="number"
            aria-label="Comp price"
            placeholder="Price"
            min={1}
            step={1}
            required
            value={priceInput}
            onChange={(e) => setPriceInput(e.target.value)}
          />
          <input
            type="text"
            aria-label="Comp condition"
            placeholder="Condition"
            value={conditionInput}
            onChange={(e) => setConditionInput(e.target.value)}
          />
          <input
            type="text"
            aria-label="Comp note"
            placeholder="Note"
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
          />
          <button type="submit" className="btn btn-secondary">
            <Plus size={15} aria-hidden="true" /> Add Comp
          </button>
        </form>

        {item.comps.length === 0 ? (
          <p className="empty-hint">
            No comps logged yet. Click a search link above or use the AI Price Helper to pull recent sold prices.
          </p>
        ) : (
          <ul className="comp-list">
            {item.comps.map((comp) => (
              <li key={comp.id} className="comp-row">
                <div className="comp-row-main">
                  <span className="comp-price">{formatCurrency(comp.price)}</span>
                  <span className="comp-source-pill">{comp.source}</span>
                  {comp.condition && <span className="comp-meta">{comp.condition}</span>}
                  {comp.note && <span className="comp-note">— {comp.note}</span>}
                </div>
                <div className="comp-row-actions">
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost"
                    title="Set asking price to match this comp"
                    onClick={() => applySuggested(comp.price, comp.source)}
                  >
                    Match
                  </button>
                  <button
                    type="button"
                    className="icon-btn icon-btn-danger"
                    aria-label={`Remove ${comp.source} comp`}
                    onClick={() => removeComp(comp.id)}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
