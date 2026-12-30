import type { ListingItem } from '../types';

const DB_NAME = 'techstash-seller-db';
const DB_VERSION = 1;
const STORE_NAME = 'listings';
const FALLBACK_KEY = 'techstash-listings-v1';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

export async function loadListings(): Promise<ListingItem[] | null> {
  try {
    const db = await openDB();
    return await new Promise<ListingItem[] | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = (req.result as ListingItem[]) || [];
        if (rows.length === 0) {
          const initialized = localStorage.getItem('techstash-initialized');
          resolve(initialized ? [] : null);
        } else {
          rows.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
          resolve(rows);
        }
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    try {
      const raw = localStorage.getItem(FALLBACK_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as ListingItem[];
    } catch {
      return null;
    }
  }
}

export async function saveAllListings(items: ListingItem[]): Promise<void> {
  try {
    localStorage.setItem('techstash-initialized', '1');
  } catch {
    // Ignore storage quota errors on marker
  }

  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.clear();
      for (const item of items) {
        store.put(item);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    try {
      localStorage.setItem(FALLBACK_KEY, JSON.stringify(items));
    } catch {
      // Best effort fallback
    }
  }
}

export function exportListingsJson(items: ListingItem[]): void {
  const payload = {
    app: 'TechStash',
    version: 1,
    exportedAt: new Date().toISOString(),
    listings: items,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `techstash-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function parseImportedJson(text: string): ListingItem[] {
  const parsed = JSON.parse(text);
  const list = Array.isArray(parsed) ? parsed : parsed?.listings;
  if (!Array.isArray(list)) {
    throw new Error('JSON must contain an array of listings.');
  }
  return list.filter((item) => item && typeof item.id === 'string' && typeof item.title === 'string');
}
