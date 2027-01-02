import { useRef, useState, type FormEvent } from 'react';
import { Bot, Check, Mail, Plus, Trash2 } from 'lucide-react';
import { CategoryIcon } from './CategoryIcon';
import {
  CATEGORIES,
  CATEGORY_MAP,
  CONDITIONS,
  DEFAULT_PAYMENT_METHODS,
  createId,
  createSpecsForCategory,
} from '../data/templates';
import type { ListingItem, ListingStatus, TechCategory } from '../types';

interface DetailsPanelProps {
  item: ListingItem;
  onChange: (patch: Partial<ListingItem>) => void;
  onOpenAI: () => void;
  onOpenReceipts: () => void;
}

export function DetailsPanel({ item, onChange, onOpenAI, onOpenReceipts }: DetailsPanelProps) {
  const [customInclude, setCustomInclude] = useState('');
  const specContainerRef = useRef<HTMLDivElement>(null);
  const catMeta = CATEGORY_MAP[item.category];

  const handleCategoryChange = (nextCategory: TechCategory) => {
    const hasFilledSpecs = item.specs.some((s) => s.value.trim().length > 0);
    onChange({
      category: nextCategory,
      // Only auto-swap template spec rows if the user hasn't typed values yet
      ...(hasFilledSpecs ? {} : { specs: createSpecsForCategory(nextCategory) }),
    });
  };

  const updateSpec = (id: string, field: 'label' | 'value', nextVal: string) => {
    onChange({
      specs: item.specs.map((s) => (s.id === id ? { ...s, [field]: nextVal } : s)),
    });
  };

  const addSpecRow = () => {
    onChange({
      specs: [...item.specs, { id: createId(), label: '', value: '' }],
    });
    requestAnimationFrame(() => {
      const inputs = specContainerRef.current?.querySelectorAll<HTMLInputElement>('.spec-label-input');
      inputs?.[inputs.length - 1]?.focus();
    });
  };

  const removeSpecRow = (id: string) => {
    onChange({
      specs: item.specs.filter((s) => s.id !== id),
    });
  };

  const toggleInclude = (label: string) => {
    const exists = item.includes.includes(label);
    onChange({
      includes: exists ? item.includes.filter((x) => x !== label) : [...item.includes, label],
    });
  };

  const addCustomInclude = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = customInclude.trim();
    if (!trimmed) return;
    if (!item.includes.includes(trimmed)) {
      onChange({ includes: [...item.includes, trimmed] });
    }
    setCustomInclude('');
  };

  const togglePayment = (method: string) => {
    const exists = item.paymentMethods.includes(method);
    onChange({
      paymentMethods: exists
        ? item.paymentMethods.filter((m) => m !== method)
        : [...item.paymentMethods, method],
    });
  };

  const allIncludeChips = Array.from(new Set([...catMeta.commonIncludes, ...item.includes]));

  return (
    <div className="panel-stack">
      {/* Basics */}
      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">Item Basics</h2>
            <p className="card-desc">Pick a tech category to load tailored spec fields and accessories.</p>
          </div>
          <div className="photo-header-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenReceipts}>
              <Mail size={14} aria-hidden="true" />
              Gmail Receipt
            </button>
            <button type="button" className="btn btn-ai btn-sm" onClick={onOpenAI}>
              <Bot size={14} aria-hidden="true" />
              Auto-Fill
            </button>
          </div>
        </div>

        <div className="category-grid" role="radiogroup" aria-label="Tech category">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              role="radio"
              aria-checked={item.category === cat.id}
              className={`category-tile${item.category === cat.id ? ' active' : ''}`}
              onClick={() => handleCategoryChange(cat.id)}
            >
              <span className={`cat-tile-icon cat-emblem cat-emblem-${cat.id}`}>
                <CategoryIcon category={cat.id} size={17} />
              </span>
              <span className="cat-label">{cat.shortLabel}</span>
            </button>
          ))}
        </div>

        <div className="form-grid-2">
          <div className="field span-2">
            <label htmlFor="item-title">Listing Title</label>
            <input
              id="item-title"
              type="text"
              required
              placeholder={catMeta.placeholderTitle}
              value={item.title}
              onChange={(e) => onChange({ title: e.target.value })}
            />
          </div>

          <div className="field">
            <label htmlFor="item-brand">Brand</label>
            <input
              id="item-brand"
              type="text"
              placeholder="e.g. Apple, Nintendo, Sony, Keychron"
              value={item.brand}
              onChange={(e) => onChange({ brand: e.target.value })}
            />
          </div>

          <div className="field">
            <label htmlFor="item-model">Model / Variant</label>
            <input
              id="item-model"
              type="text"
              placeholder="e.g. Switch OLED, MacBook Pro 14 M2 Pro"
              value={item.model}
              onChange={(e) => onChange({ model: e.target.value })}
            />
          </div>

          <div className="field">
            <label htmlFor="item-condition">Condition</label>
            <select
              id="item-condition"
              value={item.condition}
              onChange={(e) => onChange({ condition: e.target.value as ListingItem['condition'] })}
            >
              {CONDITIONS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <span className="hint">
              {CONDITIONS.find((c) => c.id === item.condition)?.hint}
            </span>
          </div>

          <div className="field">
            <label htmlFor="item-status">Listing Status</label>
            <select
              id="item-status"
              value={item.status}
              onChange={(e) => onChange({ status: e.target.value as ListingStatus })}
            >
              <option value="draft">Draft (Gathering info)</option>
              <option value="ready">Ready to Post</option>
              <option value="posted">Posted on Slack</option>
              <option value="sold">Sold</option>
            </select>
          </div>

          <div className="field span-2">
            <label htmlFor="item-condition-notes">Condition / Cosmetic Notes (optional)</label>
            <input
              id="item-condition-notes"
              type="text"
              placeholder="e.g. Screen spotless, minor scuff on bottom corner, zero stick drift…"
              value={item.conditionNotes}
              onChange={(e) => onChange({ conditionNotes: e.target.value })}
            />
          </div>

          <div className="field span-2">
            <label htmlFor="item-description">Short Blurb / Context</label>
            <textarea
              id="item-description"
              rows={3}
              placeholder="Why you're selling, how it's been used, anything a coworker or buyer should know…"
              value={item.description}
              onChange={(e) => onChange({ description: e.target.value })}
            />
          </div>
        </div>
      </section>

      {/* Tech Specs */}
      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">Tech Specs</h2>
            <p className="card-desc">Blank rows are automatically omitted from your Slack post.</p>
          </div>
          <button type="button" className="btn btn-xs btn-secondary" onClick={addSpecRow}>
            <Plus size={14} aria-hidden="true" /> Add Spec
          </button>
        </div>

        <div className="spec-table" ref={specContainerRef}>
          <div className="spec-table-head" aria-hidden="true">
            <span>Specification</span>
            <span>Value</span>
            <span />
          </div>
          <div className="spec-rows">
            {item.specs.map((spec) => (
              <div key={spec.id} className="spec-row">
                <input
                  type="text"
                  aria-label="Spec name"
                  className="spec-label-input"
                  placeholder="Spec (e.g. RAM)"
                  value={spec.label}
                  onChange={(e) => updateSpec(spec.id, 'label', e.target.value)}
                />
                <input
                  type="text"
                  aria-label={spec.label || 'Spec value'}
                  className="spec-val-input"
                  placeholder="Value (e.g. 16GB DDR5)"
                  value={spec.value}
                  onChange={(e) => updateSpec(spec.id, 'value', e.target.value)}
                />
                <button
                  type="button"
                  className="icon-btn icon-btn-danger"
                  aria-label={`Remove ${spec.label || 'spec'}`}
                  onClick={() => removeSpecRow(spec.id)}
                >
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Includes & Handoff */}
      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">What&apos;s Included &amp; Handoff</h2>
            <p className="card-desc">Toggle accessories and payment/pickup preferences.</p>
          </div>
        </div>

        <div className="chip-cloud">
          {allIncludeChips.map((chip) => {
            const active = item.includes.includes(chip);
            return (
              <button
                key={chip}
                type="button"
                className={`toggle-chip${active ? ' active' : ''}`}
                aria-pressed={active}
                onClick={() => toggleInclude(chip)}
              >
                {active ? <Check size={12} aria-hidden="true" /> : <Plus size={12} aria-hidden="true" />}
                <span>{chip}</span>
              </button>
            );
          })}
        </div>

        <form className="inline-add-form" onSubmit={addCustomInclude}>
          <input
            type="text"
            aria-label="Add custom included accessory"
            placeholder="Add another accessory (e.g. USB-C Dock, Extra Joy-Cons)…"
            value={customInclude}
            onChange={(e) => setCustomInclude(e.target.value)}
          />
          <button type="submit" className="btn btn-xs btn-secondary">
            <Plus size={14} aria-hidden="true" /> Add
          </button>
        </form>

        <div className="form-grid-2 handoff-grid">
          <div className="field">
            <label htmlFor="item-handoff">Handoff Preference</label>
            <select
              id="item-handoff"
              value={item.pickupOrShip}
              onChange={(e) =>
                onChange({ pickupOrShip: e.target.value as ListingItem['pickupOrShip'] })
              }
            >
              <option value="local">Local pickup / office handoff only</option>
              <option value="both">Local pickup or shipping</option>
              <option value="ship">Shipping only</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="item-location">Location / Pickup Note</label>
            <input
              id="item-location"
              type="text"
              placeholder="e.g. SF office, Austin downtown, or US shipping"
              value={item.location}
              onChange={(e) => onChange({ location: e.target.value })}
            />
          </div>
        </div>

        <div className="payment-row">
          <span className="payment-label">Payment:</span>
          {DEFAULT_PAYMENT_METHODS.map((method) => {
            const active = item.paymentMethods.includes(method);
            return (
              <button
                key={method}
                type="button"
                className={`toggle-chip${active ? ' active' : ''}`}
                aria-pressed={active}
                onClick={() => togglePayment(method)}
              >
                {active && <Check size={12} aria-hidden="true" />}
                <span>{method}</span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
