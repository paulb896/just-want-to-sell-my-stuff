import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Cloud,
  Copy,
  DollarSign,
  Download,
  FileText,
  Image as ImageIcon,
  Layers,
  Loader2,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { AIResearchModal } from './components/AIResearchModal';
import { BundleModal } from './components/BundleModal';
import { CloudSyncModal } from './components/CloudSyncModal';
import { DetailsPanel } from './components/DetailsPanel';
import { ImagesPanel } from './components/ImagesPanel';
import { ModalDialog } from './components/ModalDialog';
import { PricingPanel } from './components/PricingPanel';
import { SlackPreviewPanel } from './components/SlackPreviewPanel';
import { ToastRegion, type ToastItem } from './components/ToastRegion';
import {
  CATEGORY_MAP,
  createBlankListing,
  createId,
  createSampleListings,
} from './data/templates';
import type { AIResearchResult, ListingItem, ListingStatus, SyncConfig } from './types';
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

type EditorTab = 'details' | 'pricing' | 'photos';

function getSystemScheme(): 'light' | 'dark' {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function getEffectiveScheme(): 'light' | 'dark' {
  const meta = document.querySelector('meta[name="color-scheme"]')?.getAttribute('content');
  if (meta === 'light' || meta === 'dark') return meta;
  return getSystemScheme();
}

export function App() {
  const [items, setItems] = useState<ListingItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<EditorTab>('details');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ListingStatus>('all');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [bundleModalOpen, setBundleModalOpen] = useState(false);
  const [cloudModalOpen, setCloudModalOpen] = useState(false);
  const [syncConfig, setSyncConfig] = useState<SyncConfig>(() => absorbSyncConfigFromUrl().config);
  const [syncing, setSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ListingItem | null>(null);
  const [renderedScheme, setRenderedScheme] = useState<'light' | 'dark'>(() => getEffectiveScheme());
  const importInputRef = useRef<HTMLInputElement>(null);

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
    const totalValue = active.reduce((sum, i) => sum + (i.askingPrice ?? 0), 0);
    return { activeCount: active.length, totalValue };
  }, [items]);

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
          <div className="stash-pill" title="Estimated value of unsold items">
            <span>{stashSummary.activeCount} active</span>
            <span className="dot">•</span>
            <strong>{formatCurrency(stashSummary.totalValue)}</strong>
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setCloudModalOpen(true)}
            title="Sync listings and photos via Google Sheets & Drive"
          >
            {syncing ? (
              <Loader2 size={15} className="spin" aria-hidden="true" />
            ) : (
              <Cloud size={15} aria-hidden="true" />
            )}
            {syncing
              ? 'Syncing…'
              : syncConfig.spreadsheetId
                ? 'Google Sync'
                : 'Cloud Sync'}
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
          >
            <Layers size={15} aria-hidden="true" />
            Bundle Post
          </button>

          <button
            type="button"
            className="icon-btn"
            title="Export JSON backup"
            aria-label="Export JSON backup"
            onClick={() => {
              exportListingsJson(items);
              pushToast('Exported JSON backup');
            }}
          >
            <Download size={16} aria-hidden="true" />
          </button>

          <button
            type="button"
            className="icon-btn"
            title="Import JSON backup"
            aria-label="Import JSON backup"
            onClick={() => importInputRef.current?.click()}
          >
            <Upload size={16} aria-hidden="true" />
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
              <Sun size={16} aria-hidden="true" />
            ) : (
              <Moon size={16} aria-hidden="true" />
            )}
          </button>

          <button type="button" className="btn btn-primary btn-sm" onClick={handleCreateItem}>
            <Plus size={15} aria-hidden="true" /> New Item
          </button>
        </div>
      </header>

      {/* Main 3-Pane Workspace */}
      <div className="workspace-grid">
        {/* Left Sidebar: Inventory */}
        <aside className="sidebar" aria-label="Your tech inventory">
          <div className="sidebar-controls">
            <div className="search-wrap">
              <Search size={14} aria-hidden="true" className="search-icon" />
              <input
                type="search"
                aria-label="Filter items"
                placeholder="Search laptops, consoles…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div className="status-filter-row" role="group" aria-label="Filter by status">
              {(['all', 'draft', 'ready', 'posted', 'sold'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`filter-pill${statusFilter === st ? ' active' : ''}`}
                  onClick={() => setStatusFilter(st)}
                >
                  {st === 'all' ? 'All' : st.charAt(0).toUpperCase() + st.slice(1)}
                </button>
              ))}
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
                      className={`inventory-card${isSelected ? ' selected' : ''}`}
                      onClick={() => setSelectedId(item.id)}
                    >
                      <div className="inv-thumb">
                        {item.images[0] ? (
                          <img src={item.images[0].dataUrl} alt="" />
                        ) : (
                          <span aria-hidden="true">{cat.emoji}</span>
                        )}
                      </div>
                      <div className="inv-info">
                        <span className="inv-title">{item.title || 'Untitled Tech Item'}</span>
                        <div className="inv-meta">
                          <span className="inv-price">{formatCurrency(item.askingPrice)}</span>
                          <span className={`status-dot status-${item.status}`}>{item.status}</span>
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
                </div>

                <div className="editor-item-actions">
                  <button
                    type="button"
                    className="icon-btn"
                    title="AI Price & Spec Helper"
                    aria-label="Open AI Price and Spec Helper"
                    onClick={() => setAiModalOpen(true)}
                  >
                    <Sparkles size={15} aria-hidden="true" />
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

              <div className="editor-scroll">
                {activeTab === 'details' && (
                  <DetailsPanel
                    item={selectedItem}
                    onChange={updateSelected}
                    onOpenAI={() => setAiModalOpen(true)}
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
        {selectedItem && <SlackPreviewPanel item={selectedItem} onToast={pushToast} />}
      </div>

      {/* Modals */}
      {selectedItem && (
        <AIResearchModal
          open={aiModalOpen}
          onClose={() => setAiModalOpen(false)}
          item={selectedItem}
          onApply={handleApplyAI}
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
