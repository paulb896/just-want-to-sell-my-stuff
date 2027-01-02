import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Bot,
  Camera,
  CheckCircle2,
  Circle,
  Cloud,
  Copy,
  DollarSign,
  Download,
  FileText,
  Hash,
  Image as ImageIcon,
  Layers,
  Loader2,
  Mail,
  MessageSquare,
  Moon,
  Package,
  Plus,
  RefreshCw,
  Search,
  Sun,
  Trash2,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { AgentChatPanel } from './components/AgentChatPanel';
import { AIResearchModal } from './components/AIResearchModal';
import { BundleModal } from './components/BundleModal';
import { CategoryIcon } from './components/CategoryIcon';
import { CloudSyncModal } from './components/CloudSyncModal';
import { DetailsPanel } from './components/DetailsPanel';
import { ImagesPanel } from './components/ImagesPanel';
import { ModalDialog } from './components/ModalDialog';
import { PricingPanel } from './components/PricingPanel';
import { ReceiptSearchModal } from './components/ReceiptSearchModal';
import { SlackPreviewPanel } from './components/SlackPreviewPanel';
import { ToastRegion, type ToastItem } from './components/ToastRegion';
import {
  CATEGORY_MAP,
  createBlankListing,
  createId,
  createSampleListings,
} from './data/templates';
import type { AIResearchResult, ListingItem, ListingStatus, SyncConfig } from './types';
import type { ChatMessage, ListingPatch } from './utils/localAgent';
import {
  absorbSyncConfigFromUrl,
  isSignedIn,
  recordDeletedId,
  syncWithGoogle,
} from './utils/googleSync';
import { formatCurrency } from './utils/pricing';
import {
  exportListingsJson,
  loadListings,
  parseImportedJson,
  saveAllListings,
} from './utils/storage';

type EditorTab = 'details' | 'pricing' | 'photos' | 'chat';
type MobilePane = 'inventory' | 'editor' | 'preview';

function getSystemScheme(): 'light' | 'dark' {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function getEffectiveScheme(): 'light' | 'dark' {
  const meta = document.querySelector('meta[name="color-scheme"]')?.getAttribute('content');
  if (meta === 'light' || meta === 'dark') return meta;
  return getSystemScheme();
}

const CHAT_STORAGE_KEY = 'techstash-agent-chat-v1';

function loadSavedChats(): Record<string, ChatMessage[]> {
  try {
    const raw = localStorage.getItem(CHAT_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, ChatMessage[]>) : {};
  } catch {
    return {};
  }
}

export function App() {
  const [items, setItems] = useState<ListingItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<EditorTab>('details');
  const [mobilePane, setMobilePane] = useState<MobilePane>('editor');
  const [searchQuery, setSearchQuery] = useState('');
  const [chatByItem, setChatByItem] = useState<Record<string, ChatMessage[]>>(() => loadSavedChats());
  const [statusFilter, setStatusFilter] = useState<'all' | ListingStatus>('all');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [bundleModalOpen, setBundleModalOpen] = useState(false);
  const [cloudModalOpen, setCloudModalOpen] = useState(false);
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [queuedChatPrompt, setQueuedChatPrompt] = useState<string | null>(null);
  const [syncConfig, setSyncConfig] = useState<SyncConfig>(() => absorbSyncConfigFromUrl().config);
  const [syncing, setSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ListingItem | null>(null);
  const [renderedScheme, setRenderedScheme] = useState<'light' | 'dark'>(() => getEffectiveScheme());
  const importInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const pushToast = useCallback((message: string, tone: 'success' | 'error' | 'info' = 'success') => {
    const id = createId();
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Load persisted listings from IndexedDB on mount
  useEffect(() => {
    let active = true;
    void loadListings().then((stored) => {
      if (!active) return;
      const initial = stored === null ? createSampleListings() : stored;
      setItems(initial);
      setSelectedId(initial[0]?.id ?? null);
      setLoaded(true);
    });
    return () => {
      active = false;
    };
  }, []);

  // Notify if a phone setup link was just imported from URL params
  useEffect(() => {
    const url = new URL(window.location.href);
    if (syncConfig.clientId && syncConfig.spreadsheetId && !url.searchParams.has('gcid')) {
      // No-op on regular loads
    }
  }, [syncConfig.clientId, syncConfig.spreadsheetId]);

  const handleSyncNow = useCallback(
    async (overrideConfig?: SyncConfig) => {
      const cfg = overrideConfig ?? syncConfig;
      if (!cfg.clientId.trim()) {
        setCloudModalOpen(true);
        return;
      }
      setSyncing(true);
      setSyncStatus('Starting Google sync…');
      try {
        const outcome = await syncWithGoogle(items, cfg, setSyncStatus);
        setItems(outcome.items);
        setSyncConfig(outcome.config);
        if (!selectedId && outcome.items[0]) {
          setSelectedId(outcome.items[0].id);
        }
        const photoNote =
          outcome.uploadedPhotos || outcome.downloadedPhotos
            ? ` (${outcome.uploadedPhotos}↑ / ${outcome.downloadedPhotos}↓ photos)`
            : '';
        pushToast(`Synced ${outcome.pushedRows} listings with Google Sheets${photoNote}`);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Google sync failed.', 'error');
      } finally {
        setSyncing(false);
        setSyncStatus('');
      }
    },
    [items, pushToast, selectedId, syncConfig]
  );

  // Persist listings whenever they change
  useEffect(() => {
    if (!loaded) return;
    const timer = window.setTimeout(() => {
      void saveAllListings(items);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [items, loaded]);

  // Persist AI chat conversations locally (capped at 30 messages per listing)
  useEffect(() => {
    try {
      const trimmed: Record<string, ChatMessage[]> = {};
      for (const [id, msgs] of Object.entries(chatByItem)) {
        if (msgs.length > 0) trimmed[id] = msgs.slice(-30);
      }
      localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
      // Ignore storage quota errors
    }
  }, [chatByItem]);

  // Global Cmd/Ctrl + K shortcut to focus inventory search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setMobilePane('inventory');
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Sync color scheme across tabs and OS changes
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setRenderedScheme(getEffectiveScheme());
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'color-scheme') {
        const meta = document.querySelector('meta[name="color-scheme"]');
        if (meta) {
          meta.setAttribute('content', e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : 'light dark');
        }
        setRenderedScheme(getEffectiveScheme());
      }
    };
    mq.addEventListener('change', onChange);
    window.addEventListener('storage', onStorage);
    return () => {
      mq.removeEventListener('change', onChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const toggleColorScheme = () => {
    const current = getEffectiveScheme();
    const target: 'light' | 'dark' = current === 'dark' ? 'light' : 'dark';
    const sys = getSystemScheme();
    const meta = document.querySelector('meta[name="color-scheme"]');
    try {
      if (target === sys) {
        localStorage.removeItem('color-scheme');
        meta?.setAttribute('content', 'light dark');
      } else {
        localStorage.setItem('color-scheme', target);
        meta?.setAttribute('content', target);
      }
    } catch {
      meta?.setAttribute('content', target);
    }
    setRenderedScheme(target);
  };

  const selectedItem = useMemo(
    () => items.find((i) => i.id === selectedId) ?? items[0] ?? null,
    [items, selectedId]
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.brand.toLowerCase().includes(q) ||
        item.model.toLowerCase().includes(q) ||
        CATEGORY_MAP[item.category].label.toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery, statusFilter]);

  const stashSummary = useMemo(() => {
    const active = items.filter((i) => i.status !== 'sold');
    const readyCount = items.filter((i) => i.status === 'ready').length;
    const soldValue = items
      .filter((i) => i.status === 'sold')
      .reduce((sum, i) => sum + (i.askingPrice ?? 0), 0);
    const totalValue = active.reduce((sum, i) => sum + (i.askingPrice ?? 0), 0);
    return { activeCount: active.length, readyCount, totalValue, soldValue };
  }, [items]);

  const readiness = useMemo(() => {
    if (!selectedItem) return null;
    const checks: Array<{ key: string; label: string; done: boolean; tab: EditorTab }> = [
      { key: 'title', label: 'Title', done: selectedItem.title.trim().length >= 3, tab: 'details' },
      {
        key: 'specs',
        label: 'Specs',
        done: selectedItem.specs.some((s) => s.label.trim() && s.value.trim()),
        tab: 'details',
      },
      {
        key: 'price',
        label: 'Price',
        done: selectedItem.askingPrice != null && selectedItem.askingPrice > 0,
        tab: 'pricing',
      },
      { key: 'comps', label: 'Comps', done: selectedItem.comps.length > 0, tab: 'pricing' },
      { key: 'photos', label: 'Photos', done: selectedItem.images.length > 0, tab: 'photos' },
    ];
    const doneCount = checks.filter((c) => c.done).length;
    const pct = Math.round((doneCount / checks.length) * 100);
    return { checks, doneCount, total: checks.length, pct };
  }, [selectedItem]);

  const updateSelected = useCallback(
    (patch: Partial<ListingItem>) => {
      if (!selectedItem) return;
      const targetId = selectedItem.id;
      setItems((prev) =>
        prev.map((item) =>
          item.id === targetId ? { ...item, ...patch, updatedAt: new Date().toISOString() } : item
        )
      );
    },
    [selectedItem]
  );

  const handleCreateItem = () => {
    const fresh = createBlankListing('laptop');
    setItems((prev) => [fresh, ...prev]);
    setSelectedId(fresh.id);
    setActiveTab('details');
    setMobilePane('editor');
    pushToast('Created new listing draft');
  };

  const handleDuplicateItem = () => {
    if (!selectedItem) return;
    const now = new Date().toISOString();
    const copy: ListingItem = {
      ...selectedItem,
      id: createId(),
      title: selectedItem.title ? `${selectedItem.title} (Copy)` : 'Untitled Copy',
      status: 'draft',
      specs: selectedItem.specs.map((s) => ({ ...s, id: createId() })),
      comps: selectedItem.comps.map((c) => ({ ...c, id: createId() })),
      images: selectedItem.images.map((img) => ({ ...img, id: createId() })),
      createdAt: now,
      updatedAt: now,
    };
    setItems((prev) => [copy, ...prev]);
    setSelectedId(copy.id);
    pushToast('Duplicated listing');
  };

  const confirmDeleteItem = () => {
    if (!deleteTarget) return;
    recordDeletedId(deleteTarget.id);
    const remaining = items.filter((i) => i.id !== deleteTarget.id);
    setItems(remaining);
    if (selectedId === deleteTarget.id) {
      setSelectedId(remaining[0]?.id ?? null);
    }
    pushToast(`Deleted "${deleteTarget.title || 'Untitled Item'}"`, 'info');
    setDeleteTarget(null);
  };

  const handleApplyAgentPatch = useCallback(
    (patch: ListingPatch) => {
      if (!selectedItem) return;
      const next: Partial<ListingItem> = {};
      if (patch.title) next.title = patch.title;
      if (patch.brand) next.brand = patch.brand;
      if (patch.model) next.model = patch.model;
      if (patch.category) next.category = patch.category;
      if (patch.condition) next.condition = patch.condition;
      if (patch.conditionNotes !== undefined) next.conditionNotes = patch.conditionNotes;
      if (patch.askingPrice) next.askingPrice = patch.askingPrice;
      if (patch.msrpPrice) next.msrpPrice = patch.msrpPrice;
      if (typeof patch.obo === 'boolean') next.obo = patch.obo;
      if (patch.description) next.description = patch.description;
      if (patch.location) next.location = patch.location;
      if (patch.pickupOrShip) next.pickupOrShip = patch.pickupOrShip;
      if (patch.includes && patch.includes.length > 0) {
        next.includes = Array.from(new Set([...selectedItem.includes, ...patch.includes]));
      }
      if (patch.specs && patch.specs.length > 0) {
        // Merge updated specs by label (case-insensitive), appending any new ones
        const mergedSpecs = [...selectedItem.specs];
        for (const incoming of patch.specs) {
          const idx = mergedSpecs.findIndex(
            (s) => s.label.trim().toLowerCase() === incoming.label.trim().toLowerCase()
          );
          if (idx >= 0) {
            mergedSpecs[idx] = { ...mergedSpecs[idx], value: incoming.value };
          } else {
            mergedSpecs.push({ id: createId(), label: incoming.label, value: incoming.value });
          }
        }
        next.specs = mergedSpecs;
      }
      if (patch.comps && patch.comps.length > 0) {
        const now = new Date().toISOString();
        next.comps = [
          ...selectedItem.comps,
          ...patch.comps.map((c) => ({
            id: createId(),
            source: c.source,
            price: c.price,
            condition: c.condition,
            note: c.note,
            dateAdded: now,
          })),
        ];
      }
      updateSelected(next);
      pushToast('Applied agent updates to listing!');
    },
    [pushToast, selectedItem, updateSelected]
  );

  const handleApplyAI = (res: AIResearchResult) => {
    if (!selectedItem) return;
    const patch: Partial<ListingItem> = {};
    if (res.suggestedTitle && !selectedItem.title.trim()) patch.title = res.suggestedTitle;
    else if (res.suggestedTitle) patch.title = res.suggestedTitle;
    if (res.brand) patch.brand = res.brand;
    if (res.model) patch.model = res.model;
    if (res.suggestedPrice) patch.askingPrice = res.suggestedPrice;
    if (res.msrpPrice) patch.msrpPrice = res.msrpPrice;
    if (res.conditionNotes) patch.conditionNotes = res.conditionNotes;
    if (res.description) patch.description = res.description;
    if (res.includes && res.includes.length > 0) {
      patch.includes = Array.from(new Set([...selectedItem.includes, ...res.includes]));
    }
    if (res.specs && res.specs.length > 0) {
      patch.specs = res.specs.map((s) => ({ id: createId(), label: s.label, value: s.value }));
    }
    if (res.comps && res.comps.length > 0) {
      const now = new Date().toISOString();
      patch.comps = [
        ...selectedItem.comps,
        ...res.comps.map((c) => ({
          id: createId(),
          source: c.source,
          price: c.price,
          condition: c.condition,
          note: c.note,
          url: c.url,
          dateAdded: now,
        })),
      ];
    }
    updateSelected(patch);
    pushToast('Applied AI research to your listing!');
  };

  const handleImportJson = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const imported = parseImportedJson(text);
      if (imported.length === 0) {
        pushToast('No valid listings found in that file.', 'error');
        return;
      }
      const existingIds = new Set(items.map((i) => i.id));
      const merged = [
        ...imported.filter((i) => !existingIds.has(i.id)),
        ...items,
      ];
      setItems(merged);
      setSelectedId(imported[0].id);
      pushToast(`Imported ${imported.length} listing(s)`);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to import JSON backup.', 'error');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="app-shell">
      {/* Top Bar */}
      <header className="topbar">
        <div className="brand-group">
          <div className="brand-logo" aria-hidden="true">
            TS
          </div>
          <div>
            <span className="brand-name">TechStash</span>
            <span className="brand-tagline">Tech Seller Prep &amp; Slack Studio</span>
          </div>
        </div>

        <div className="topbar-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setCloudModalOpen(true)}
            title="Sync listings and photos via Google Sheets & Drive"
          >
            {syncing ? (
              <Loader2 size={14} className="spin" aria-hidden="true" />
            ) : (
              <Cloud size={14} aria-hidden="true" />
            )}
            <span className="btn-label-mobile-hide">
              {syncing
                ? 'Syncing…'
                : syncConfig.spreadsheetId
                  ? 'Google Sync'
                  : 'Cloud Sync'}
            </span>
          </button>

          {syncConfig.clientId && syncConfig.spreadsheetId && isSignedIn() && (
            <button
              type="button"
              className="icon-btn"
              disabled={syncing}
              title="Sync now with Google Sheets & Drive"
              aria-label="Sync now with Google Sheets and Drive"
              onClick={() => void handleSyncNow()}
            >
              <RefreshCw size={15} className={syncing ? 'spin' : undefined} aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={items.length === 0}
            onClick={() => setBundleModalOpen(true)}
            title="Create multi-item Slack bundle post"
          >
            <Layers size={14} aria-hidden="true" />
            <span className="btn-label-mobile-hide">Bundle Post</span>
          </button>

          <span className="topbar-divider" aria-hidden="true" />

          <button
            type="button"
            className="icon-btn mobile-hide-btn"
            title="Export JSON backup"
            aria-label="Export JSON backup"
            onClick={() => {
              exportListingsJson(items);
              pushToast('Exported JSON backup');
            }}
          >
            <Download size={15} aria-hidden="true" />
          </button>

          <button
            type="button"
            className="icon-btn mobile-hide-btn"
            title="Import JSON backup"
            aria-label="Import JSON backup"
            onClick={() => importInputRef.current?.click()}
          >
            <Upload size={15} aria-hidden="true" />
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept="application/json"
            className="visually-hidden"
            onChange={handleImportJson}
          />

          <button
            type="button"
            className="icon-btn"
            onClick={toggleColorScheme}
            aria-label={renderedScheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={renderedScheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {renderedScheme === 'dark' ? (
              <Sun size={15} aria-hidden="true" />
            ) : (
              <Moon size={15} aria-hidden="true" />
            )}
          </button>

          <button type="button" className="btn btn-primary btn-sm" onClick={handleCreateItem}>
            <Plus size={15} aria-hidden="true" /> New Item
          </button>
        </div>
      </header>

      {/* Main 3-Pane Workspace */}
      <div className={`workspace-grid mobile-pane-${mobilePane}`}>
        {/* Left Sidebar: Inventory */}
        <aside className="sidebar" aria-label="Your tech inventory">
          <div className="sidebar-summary-card">
            <div className="summary-top">
              <span className="summary-kicker">Active Stash</span>
              <span className="summary-ready-pill">{stashSummary.readyCount} ready</span>
            </div>
            <div className="summary-amount">{formatCurrency(stashSummary.totalValue)}</div>
            <div className="summary-metrics">
              <span className="summary-metric">
                <strong>{stashSummary.activeCount}</strong> active
              </span>
              <span className="summary-sep" aria-hidden="true" />
              <span className="summary-metric">
                <strong>{formatCurrency(stashSummary.soldValue)}</strong> sold
              </span>
            </div>
          </div>

          <div className="sidebar-controls">
            <div className="search-wrap">
              <Search size={14} aria-hidden="true" className="search-icon" />
              <input
                ref={searchInputRef}
                type="search"
                aria-label="Filter items (Ctrl+K or Cmd+K)"
                placeholder="Search stash… (⌘K)"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div className="status-filter-row" role="group" aria-label="Filter by status">
              {(['all', 'draft', 'ready', 'posted', 'sold'] as const).map((st) => {
                const count =
                  st === 'all' ? items.length : items.filter((i) => i.status === st).length;
                return (
                  <button
                    key={st}
                    type="button"
                    className={`filter-pill${statusFilter === st ? ' active' : ''}`}
                    onClick={() => setStatusFilter(st)}
                  >
                    <span>{st === 'all' ? 'All' : st.charAt(0).toUpperCase() + st.slice(1)}</span>
                    {count > 0 && <span className="filter-count">{count}</span>}
                  </button>
                );
              })}
            </div>
          </div>

          <ul className="inventory-list">
            {filteredItems.length === 0 ? (
              <li className="inventory-empty">
                <p>No items match your filter.</p>
                <button type="button" className="btn btn-xs btn-primary" onClick={handleCreateItem}>
                  <Plus size={13} aria-hidden="true" /> Add Item
                </button>
              </li>
            ) : (
              filteredItems.map((item) => {
                const cat = CATEGORY_MAP[item.category];
                const isSelected = selectedItem?.id === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={`inventory-card${isSelected ? ' selected' : ''}${item.status === 'sold' ? ' is-sold' : ''}`}
                      onClick={() => {
                        setSelectedId(item.id);
                        setMobilePane('editor');
                      }}
                    >
                      <div className={`inv-thumb${item.images[0] ? '' : ` cat-emblem cat-emblem-${item.category}`}`}>
                        {item.images[0] ? (
                          <img src={item.images[0].dataUrl} alt="" />
                        ) : (
                          <CategoryIcon category={item.category} size={18} />
                        )}
                      </div>
                      <div className="inv-info">
                        <span className="inv-title">{item.title || 'Untitled Tech Item'}</span>
                        <div className="inv-meta">
                          <span className="inv-price">{formatCurrency(item.askingPrice)}</span>
                          <div className="inv-badges">
                            {item.images.length > 0 && (
                              <span className="inv-mini-stat" title={`${item.images.length} photos`}>
                                <Camera size={10} aria-hidden="true" />
                                {item.images.length}
                              </span>
                            )}
                            {item.comps.length > 0 && (
                              <span className="inv-mini-stat" title={`${item.comps.length} price comps`}>
                                <TrendingUp size={10} aria-hidden="true" />
                                {item.comps.length}
                              </span>
                            )}
                            <span className={`status-dot status-${item.status}`}>{item.status}</span>
                          </div>
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </aside>

        {/* Center: Active Listing Editor */}
        <main className="editor-pane">
          {selectedItem ? (
            <>
              {/* Integrated Hero + Readiness Header */}
              <div className="editor-hero-wrap">
                <div className="editor-hero">
                  <div className="hero-left">
                    <button
                      type="button"
                      className={`hero-avatar hero-avatar-btn${selectedItem.images[0] ? '' : ` cat-emblem cat-emblem-${selectedItem.category}`}`}
                      title="Manage photos"
                      aria-label="Open Photos tab"
                      onClick={() => setActiveTab('photos')}
                    >
                      {selectedItem.images[0] ? (
                        <img src={selectedItem.images[0].dataUrl} alt="" />
                      ) : (
                        <CategoryIcon category={selectedItem.category} size={22} />
                      )}
                    </button>
                    <div className="hero-meta">
                      <div className="hero-title-row">
                        <h1 className="hero-title">
                          {selectedItem.title.trim() || 'Untitled Tech Item'}
                        </h1>
                        <select
                          aria-label="Quick change listing status"
                          className={`hero-status-select status-${selectedItem.status}`}
                          value={selectedItem.status}
                          onChange={(e) => {
                            const nextStatus = e.target.value as ListingStatus;
                            updateSelected({ status: nextStatus });
                            pushToast(`Status updated to ${nextStatus}`, 'info');
                          }}
                        >
                          <option value="draft">Draft</option>
                          <option value="ready">Ready</option>
                          <option value="posted">Posted</option>
                          <option value="sold">Sold</option>
                        </select>
                      </div>
                      <div className="hero-sub-row">
                        <span>{CATEGORY_MAP[selectedItem.category].label}</span>
                        {(selectedItem.brand || selectedItem.model) && (
                          <>
                            <span className="dot">•</span>
                            <span>{[selectedItem.brand, selectedItem.model].filter(Boolean).join(' ')}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="hero-price-box hero-price-btn"
                    title="Edit price & comps"
                    aria-label="Edit asking price and market comps"
                    onClick={() => setActiveTab('pricing')}
                  >
                    <div className="hero-price-main">
                      <span className="hero-price-val">{formatCurrency(selectedItem.askingPrice)}</span>
                      {selectedItem.askingPrice != null && selectedItem.currency && (
                        <span className="hero-obo-tag">{selectedItem.currency}</span>
                      )}
                      {selectedItem.obo && selectedItem.askingPrice != null && (
                        <span className="hero-obo-tag">OBO</span>
                      )}
                    </div>
                    {selectedItem.msrpPrice &&
                      selectedItem.askingPrice &&
                      selectedItem.msrpPrice > selectedItem.askingPrice && (
                        <div className="hero-msrp-row">
                          <del>{formatCurrency(selectedItem.msrpPrice)}</del>
                          <span className="hero-discount-pill">
                            {Math.round(
                              ((selectedItem.msrpPrice - selectedItem.askingPrice) /
                                selectedItem.msrpPrice) *
                                100
                            )}
                            % off
                          </span>
                        </div>
                      )}
                  </button>
                </div>

                {readiness && (
                  <>
                    <div className="readiness-bar" aria-label="Listing readiness checklist">
                      <span className="readiness-label">
                        {readiness.doneCount === readiness.total ? (
                          <strong className="readiness-complete">Ready to post</strong>
                        ) : (
                          <>
                            Checklist <strong>{readiness.doneCount}/{readiness.total}</strong>
                          </>
                        )}
                      </span>
                      <div className="readiness-pills">
                        {readiness.checks.map((chk) => (
                          <button
                            key={chk.key}
                            type="button"
                            className={`readiness-pill${chk.done ? ' done' : ''}`}
                            onClick={() => setActiveTab(chk.tab)}
                          >
                            {chk.done ? (
                              <CheckCircle2 size={11} aria-hidden="true" />
                            ) : (
                              <Circle size={11} aria-hidden="true" />
                            )}
                            {chk.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="hero-progress-edge" aria-hidden="true">
                      <div
                        className="hero-progress-edge-fill"
                        style={{ width: `${readiness.pct}%` }}
                      />
                    </div>
                  </>
                )}
              </div>

              <div className="editor-header">
                <div className="editor-tabs" role="tablist" aria-label="Listing sections">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'details'}
                    className={`editor-tab${activeTab === 'details' ? ' active' : ''}`}
                    onClick={() => setActiveTab('details')}
                  >
                    <FileText size={15} aria-hidden="true" />
                    Details &amp; Specs
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'pricing'}
                    className={`editor-tab${activeTab === 'pricing' ? ' active' : ''}`}
                    onClick={() => setActiveTab('pricing')}
                  >
                    <DollarSign size={15} aria-hidden="true" />
                    Price &amp; Comps
                    {selectedItem.comps.length > 0 && (
                      <span className="tab-count">{selectedItem.comps.length}</span>
                    )}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'photos'}
                    className={`editor-tab${activeTab === 'photos' ? ' active' : ''}`}
                    onClick={() => setActiveTab('photos')}
                  >
                    <ImageIcon size={15} aria-hidden="true" />
                    Photos
                    {selectedItem.images.length > 0 && (
                      <span className="tab-count">{selectedItem.images.length}</span>
                    )}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'chat'}
                    className={`editor-tab editor-tab-ai${activeTab === 'chat' ? ' active' : ''}`}
                    onClick={() => setActiveTab('chat')}
                  >
                    <MessageSquare size={15} aria-hidden="true" />
                    AI Agent
                    {(chatByItem[selectedItem.id]?.length ?? 0) > 0 && (
                      <span className="tab-count">{chatByItem[selectedItem.id].length}</span>
                    )}
                  </button>
                </div>

                <div className="editor-item-actions">
                  <button
                    type="button"
                    className="icon-btn"
                    title="Find Gmail Receipt & Extract Specs"
                    aria-label="Search Gmail receipts to extract product specs"
                    onClick={() => setReceiptModalOpen(true)}
                  >
                    <Mail size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    title="Price & Spec Research"
                    aria-label="Open Price and Spec Research"
                    onClick={() => setAiModalOpen(true)}
                  >
                    <Bot size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    title="Duplicate listing"
                    aria-label="Duplicate listing"
                    onClick={handleDuplicateItem}
                  >
                    <Copy size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="icon-btn icon-btn-danger"
                    title="Delete listing"
                    aria-label="Delete listing"
                    onClick={() => setDeleteTarget(selectedItem)}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className={`editor-scroll${activeTab === 'chat' ? ' editor-scroll-chat' : ''}`}>
                {activeTab === 'details' && (
                  <DetailsPanel
                    item={selectedItem}
                    onChange={updateSelected}
                    onOpenAI={() => setAiModalOpen(true)}
                    onOpenReceipts={() => setReceiptModalOpen(true)}
                  />
                )}
                {activeTab === 'pricing' && (
                  <PricingPanel
                    item={selectedItem}
                    onChange={updateSelected}
                    onOpenAI={() => setAiModalOpen(true)}
                    onToast={pushToast}
                  />
                )}
                {activeTab === 'photos' && (
                  <ImagesPanel
                    item={selectedItem}
                    onChange={updateSelected}
                    onToast={pushToast}
                  />
                )}
                {activeTab === 'chat' && (
                  <AgentChatPanel
                    item={selectedItem}
                    messages={chatByItem[selectedItem.id] ?? []}
                    onMessagesChange={(next) =>
                      setChatByItem((prev) => ({ ...prev, [selectedItem.id]: next }))
                    }
                    onApplyPatch={handleApplyAgentPatch}
                    onOpenReceipts={() => setReceiptModalOpen(true)}
                    queuedPrompt={queuedChatPrompt}
                    onClearQueuedPrompt={() => setQueuedChatPrompt(null)}
                    onToast={pushToast}
                  />
                )}
              </div>
            </>
          ) : (
            <div className="empty-workspace">
              <h2>Start prepping your tech stash</h2>
              <p>Create a listing to gather price comps, prep EXIF-stripped photos, and copy-paste straight into Slack.</p>
              <button type="button" className="btn btn-primary" onClick={handleCreateItem}>
                <Plus size={16} aria-hidden="true" /> Create First Listing
              </button>
            </div>
          )}
        </main>

        {/* Right Pane: Live Slack Preview & One-Click Copy */}
        {selectedItem && (
          <SlackPreviewPanel
            item={selectedItem}
            onStatusChange={(status) => updateSelected({ status })}
            onToast={pushToast}
          />
        )}
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="mobile-bottom-nav" aria-label="Workspace sections">
        <button
          type="button"
          className={`mobile-nav-btn${mobilePane === 'inventory' ? ' active' : ''}`}
          onClick={() => setMobilePane('inventory')}
        >
          <Package size={18} aria-hidden="true" />
          <span>Stash ({items.length})</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn${mobilePane === 'editor' ? ' active' : ''}`}
          onClick={() => setMobilePane('editor')}
        >
          <FileText size={18} aria-hidden="true" />
          <span>Edit</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn${mobilePane === 'preview' ? ' active' : ''}`}
          onClick={() => setMobilePane('preview')}
        >
          <Hash size={18} aria-hidden="true" />
          <span>Slack</span>
        </button>
      </nav>

      {/* Modals */}
      {selectedItem && (
        <AIResearchModal
          open={aiModalOpen}
          onClose={() => setAiModalOpen(false)}
          item={selectedItem}
          onApply={handleApplyAI}
          onApplyPatch={handleApplyAgentPatch}
          onOpenChat={(prompt) => {
            if (prompt) setQueuedChatPrompt(prompt);
            setActiveTab('chat');
          }}
          onToast={pushToast}
        />
      )}

      {selectedItem && (
        <ReceiptSearchModal
          open={receiptModalOpen}
          onClose={() => setReceiptModalOpen(false)}
          item={selectedItem}
          syncConfig={syncConfig}
          onSyncConfigChange={setSyncConfig}
          onApplyPatch={handleApplyAgentPatch}
          onSendToAgentChat={(prompt) => {
            setQueuedChatPrompt(prompt);
            setActiveTab('chat');
          }}
          onToast={pushToast}
        />
      )}

      <BundleModal
        open={bundleModalOpen}
        onClose={() => setBundleModalOpen(false)}
        items={items}
        onToast={pushToast}
      />

      <CloudSyncModal
        open={cloudModalOpen}
        onClose={() => setCloudModalOpen(false)}
        config={syncConfig}
        onConfigChange={setSyncConfig}
        syncing={syncing}
        syncStatus={syncStatus}
        onSyncNow={handleSyncNow}
        onToast={pushToast}
      />

      <ModalDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete listing?"
        subtitle={
          deleteTarget
            ? `This will permanently remove "${deleteTarget.title || 'Untitled Tech Item'}" and its photos.`
            : undefined
        }
      >
        <div className="dialog-footer-actions">
          <button
            type="button"
            className="btn btn-secondary"
            autoFocus
            onClick={() => setDeleteTarget(null)}
          >
            Cancel
          </button>
          <button type="button" className="btn btn-danger" onClick={confirmDeleteItem}>
            <Trash2 size={14} aria-hidden="true" /> Delete Listing
          </button>
        </div>
      </ModalDialog>

      <ToastRegion toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default App;
