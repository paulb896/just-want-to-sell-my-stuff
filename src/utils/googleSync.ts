import type { ListingImage, ListingItem, SyncConfig } from '../types';

const CONFIG_KEY = 'techstash-google-sync-config-v1';
const DELETED_KEY = 'techstash-deleted-ids-v1';
const SHEET_TAB = 'Listings';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

const HEADER_ROW = [
  'ID',
  'Title',
  'Status',
  'Category',
  'Asking Price',
  'MSRP',
  'OBO',
  'Condition',
  'Brand',
  'Model',
  'Updated At',
  'Payload JSON',
  'Photos JSON',
];

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface TokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (resp: TokenResponse) => void;
          }) => TokenClient;
        };
      };
    };
  }
}

let cachedAccessToken: string | null = null;
let tokenExpiresAt = 0;
let gisLoadPromise: Promise<void> | null = null;

export function loadSyncConfig(): SyncConfig {
  const defaults: SyncConfig = {
    clientId: '',
    spreadsheetId: '',
    photosFolderId: '',
    autoSync: true,
  };
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return defaults;
    return { ...defaults, ...JSON.parse(raw) };
  } catch {
    return defaults;
  }
}

export function saveSyncConfig(config: SyncConfig): void {
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Checks URL query parameters (?gcid=...&sheet=...&folder=...) so a user can
 * open a single setup link on their phone and inherit their laptop's Google Sync config.
 */
export function absorbSyncConfigFromUrl(): { imported: boolean; config: SyncConfig } {
  const current = loadSyncConfig();
  try {
    const url = new URL(window.location.href);
    const gcid = url.searchParams.get('gcid');
    const sheet = url.searchParams.get('sheet');
    const folder = url.searchParams.get('folder');

    if (!gcid && !sheet && !folder) {
      return { imported: false, config: current };
    }

    const updated: SyncConfig = {
      ...current,
      ...(gcid ? { clientId: gcid.trim() } : {}),
      ...(sheet ? { spreadsheetId: sheet.trim() } : {}),
      ...(folder ? { photosFolderId: folder.trim() } : {}),
    };
    saveSyncConfig(updated);

    url.searchParams.delete('gcid');
    url.searchParams.delete('sheet');
    url.searchParams.delete('folder');
    window.history.replaceState({}, '', url.toString());

    return { imported: true, config: updated };
  } catch {
    return { imported: false, config: current };
  }
}

export function buildPhoneSetupUrl(config: SyncConfig): string {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  if (config.clientId.trim()) url.searchParams.set('gcid', config.clientId.trim());
  if (config.spreadsheetId.trim()) url.searchParams.set('sheet', config.spreadsheetId.trim());
  if (config.photosFolderId.trim()) url.searchParams.set('folder', config.photosFolderId.trim());
  return url.toString();
}

export function getDeletedIds(): Record<string, string> {
  try {
    const raw = localStorage.getItem(DELETED_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function recordDeletedId(id: string): void {
  try {
    const map = getDeletedIds();
    map[id] = new Date().toISOString();
    localStorage.setItem(DELETED_KEY, JSON.stringify(map));
  } catch {
    // Ignore
  }
}

export function isSignedIn(): boolean {
  return Boolean(cachedAccessToken && Date.now() < tokenExpiresAt - 30_000);
}

export function signOutGoogle(): void {
  cachedAccessToken = null;
  tokenExpiresAt = 0;
}

function loadGisScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Failed to load Google Identity Services script. Check your network connection.'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

export async function requestGoogleAccessToken(
  clientId: string,
  interactive = true
): Promise<string> {
  if (!clientId.trim()) {
    throw new Error('Enter your Google OAuth Web Client ID first.');
  }
  if (isSignedIn() && cachedAccessToken) {
    return cachedAccessToken;
  }

  await loadGisScript();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google OAuth client failed to initialize.');
  }

  return await new Promise<string>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId.trim(),
      scope: DRIVE_SCOPE,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error_description || resp.error || 'Google sign-in was cancelled.'));
          return;
        }
        cachedAccessToken = resp.access_token;
        tokenExpiresAt = Date.now() + (resp.expires_in ?? 3500) * 1000;
        resolve(resp.access_token);
      },
    });
    client.requestAccessToken({ prompt: interactive ? '' : 'none' });
  });
}

async function googleFetch(url: string, token: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) {
    signOutGoogle();
    throw new Error('Google session expired. Please sign in again.');
  }
  return res;
}

async function createSpreadsheet(token: string): Promise<string> {
  const res = await googleFetch('https://sheets.googleapis.com/v4/spreadsheets', token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      properties: { title: 'TechStash Inventory' },
      sheets: [
        {
          properties: {
            title: SHEET_TAB,
            gridProperties: { frozenRowCount: 1 },
          },
        },
      ],
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || 'Failed to create Google Sheet. Ensure the Google Sheets API is enabled in your Google Cloud project.');
  }
  return data.spreadsheetId as string;
}

async function createPhotosFolder(token: string): Promise<string> {
  const res = await googleFetch('https://www.googleapis.com/drive/v3/files', token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'TechStash Photos',
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || 'Failed to create TechStash Photos folder in Drive.');
  }
  return data.id as string;
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, b64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+);base64/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read downloaded image blob'));
    reader.readAsDataURL(blob);
  });
}

async function uploadPhotoToDrive(
  token: string,
  folderId: string,
  image: ListingImage
): Promise<string> {
  const blob = dataUrlToBlob(image.dataUrl);
  const metadata = {
    name: image.name || `${image.id}.jpg`,
    mimeType: blob.type || 'image/jpeg',
    parents: folderId ? [folderId] : undefined,
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', blob);

  const res = await googleFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
    token,
    {
      method: 'POST',
      body: form,
    }
  );

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || 'Failed to upload photo to Google Drive.');
  }
  return data.id as string;
}

async function downloadPhotoFromDrive(token: string, fileId: string): Promise<string> {
  const res = await googleFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    token
  );
  if (!res.ok) {
    throw new Error(`Could not download photo ${fileId} from Drive.`);
  }
  const blob = await res.blob();
  return await blobToDataUrl(blob);
}

interface RemotePhotoMeta {
  id: string;
  name: string;
  width: number;
  height: number;
  sizeBytes: number;
  caption: string;
  exifStripped: boolean;
  driveFileId: string;
}

function serializeListingRow(item: ListingItem): (string | number | boolean)[] {
  const { images, ...rest } = item;
  const photoRefs: RemotePhotoMeta[] = images
    .filter((img) => Boolean(img.driveFileId))
    .map((img) => ({
      id: img.id,
      name: img.name,
      width: img.width,
      height: img.height,
      sizeBytes: img.sizeBytes,
      caption: img.caption,
      exifStripped: img.exifStripped,
      driveFileId: img.driveFileId!,
    }));

  return [
    item.id,
    item.title,
    item.status,
    item.category,
    item.askingPrice ?? '',
    item.msrpPrice ?? '',
    item.obo ? 'Yes' : 'No',
    item.condition,
    item.brand,
    item.model,
    item.updatedAt,
    JSON.stringify(rest),
    JSON.stringify(photoRefs),
  ];
}

interface RemoteParsedRow {
  item: Omit<ListingItem, 'images'>;
  photoRefs: RemotePhotoMeta[];
}

function parseRemoteRows(values: string[][] | undefined): RemoteParsedRow[] {
  if (!values || values.length <= 1) return [];
  const parsed: RemoteParsedRow[] = [];

  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (!row || !row[0]) continue;
    const payloadRaw = row[11];
    const photosRaw = row[12];
    if (!payloadRaw) continue;
    try {
      const base = JSON.parse(payloadRaw) as Omit<ListingItem, 'images'>;
      // Allow manual edits made directly in Google Sheets for Title/Status/Price to take effect
      if (row[1]) base.title = row[1];
      if (row[2] && ['draft', 'ready', 'posted', 'sold'].includes(row[2])) {
        base.status = row[2] as ListingItem['status'];
      }
      if (row[4] !== undefined && row[4] !== '') {
        const num = Number(String(row[4]).replace(/[^0-9.]/g, ''));
        if (Number.isFinite(num)) base.askingPrice = Math.round(num);
      }

      const photoRefs: RemotePhotoMeta[] = photosRaw ? JSON.parse(photosRaw) : [];
      parsed.push({ item: base, photoRefs: Array.isArray(photoRefs) ? photoRefs : [] });
    } catch {
      // Skip malformed row
    }
  }
  return parsed;
}

export interface SyncOutcome {
  items: ListingItem[];
  config: SyncConfig;
  uploadedPhotos: number;
  downloadedPhotos: number;
  pushedRows: number;
  pulledRows: number;
}

/**
 * Performs a full two-way sync between local IndexedDB listings and Google Sheets + Drive:
 * 1. Ensures TechStash Inventory spreadsheet and TechStash Photos Drive folder exist.
 * 2. Reads remote rows from Google Sheets.
 * 3. Merges local and remote listings (last-write-wins by updatedAt, respecting local deletions).
 * 4. Uploads any new local photos to Drive and downloads any missing remote photos from Drive.
 * 5. Writes the merged table back to Google Sheets.
 */
export async function syncWithGoogle(
  localItems: ListingItem[],
  config: SyncConfig,
  onProgress?: (status: string) => void
): Promise<SyncOutcome> {
  onProgress?.('Connecting to Google…');
  const token = await requestGoogleAccessToken(config.clientId, true);

  let spreadsheetId = config.spreadsheetId.trim();
  let photosFolderId = config.photosFolderId.trim();

  if (!spreadsheetId) {
    onProgress?.('Creating TechStash Inventory Google Sheet…');
    spreadsheetId = await createSpreadsheet(token);
  }
  if (!photosFolderId) {
    onProgress?.('Creating TechStash Photos folder in Drive…');
    photosFolderId = await createPhotosFolder(token);
  }

  onProgress?.('Reading listings from Google Sheets…');
  const getRes = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(SHEET_TAB)}!A:M`,
    token
  );
  const getData = await getRes.json();
  if (!getRes.ok) {
    throw new Error(
      getData?.error?.message ||
        'Could not read Google Sheet. Verify the Spreadsheet ID and that this app created it.'
    );
  }

  const remoteRows = parseRemoteRows(getData.values as string[][] | undefined);
  const deletedMap = getDeletedIds();

  // Build lookup of local photos by id or driveFileId so we never re-download cached images
  const localPhotoCache = new Map<string, ListingImage>();
  for (const item of localItems) {
    for (const img of item.images) {
      localPhotoCache.set(img.id, img);
      if (img.driveFileId) localPhotoCache.set(img.driveFileId, img);
    }
  }

  const localMap = new Map(localItems.map((i) => [i.id, i]));
  const remoteMap = new Map(remoteRows.map((r) => [r.item.id, r]));
  const allIds = new Set([...localMap.keys(), ...remoteMap.keys()]);

  const merged: ListingItem[] = [];
  let uploadedPhotos = 0;
  let downloadedPhotos = 0;
  let pulledRows = 0;

  for (const id of allIds) {
    const local = localMap.get(id);
    const remote = remoteMap.get(id);
    const deletedAt = deletedMap[id];

    // If deleted locally after remote's updatedAt, drop it
    if (!local && remote && deletedAt) {
      if (new Date(deletedAt).getTime() >= new Date(remote.item.updatedAt).getTime()) {
        continue;
      }
    }

    if (local && !remote) {
      merged.push({ ...local, images: [...local.images] });
      continue;
    }

    if (!local && remote) {
      pulledRows++;
      const images: ListingImage[] = [];
      for (const ref of remote.photoRefs) {
        const cached = localPhotoCache.get(ref.driveFileId) || localPhotoCache.get(ref.id);
        if (cached) {
          images.push({ ...cached, caption: ref.caption, driveFileId: ref.driveFileId });
        } else {
          onProgress?.(`Downloading photo ${ref.name} from Drive…`);
          try {
            const dataUrl = await downloadPhotoFromDrive(token, ref.driveFileId);
            images.push({ ...ref, dataUrl });
            downloadedPhotos++;
          } catch {
            // Skip unreachable image rather than failing whole sync
          }
        }
      }
      merged.push({ ...remote.item, images });
      continue;
    }

    if (local && remote) {
      const localTime = new Date(local.updatedAt).getTime();
      const remoteTime = new Date(remote.item.updatedAt).getTime();

      if (remoteTime > localTime) {
        pulledRows++;
        const images: ListingImage[] = [];
        for (const ref of remote.photoRefs) {
          const cached = localPhotoCache.get(ref.driveFileId) || localPhotoCache.get(ref.id);
          if (cached) {
            images.push({ ...cached, caption: ref.caption, driveFileId: ref.driveFileId });
          } else {
            onProgress?.(`Downloading photo ${ref.name} from Drive…`);
            try {
              const dataUrl = await downloadPhotoFromDrive(token, ref.driveFileId);
              images.push({ ...ref, dataUrl });
              downloadedPhotos++;
            } catch {
              // Skip
            }
          }
        }
        merged.push({ ...remote.item, images });
      } else {
        merged.push({ ...local, images: [...local.images] });
      }
    }
  }

  // Upload any local photos that don't yet have a driveFileId
  for (const item of merged) {
    for (let i = 0; i < item.images.length; i++) {
      const img = item.images[i];
      if (!img.driveFileId && img.dataUrl) {
        onProgress?.(`Uploading ${img.name} to Google Drive…`);
        const driveFileId = await uploadPhotoToDrive(token, photosFolderId, img);
        item.images[i] = { ...img, driveFileId };
        uploadedPhotos++;
      }
    }
  }

  merged.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

  // Write full merged table back to Google Sheets
  onProgress?.('Updating Google Sheet…');
  const rows = [HEADER_ROW, ...merged.map(serializeListingRow)];

  // Clear old trailing rows first
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(SHEET_TAB)}!A:M:clear`,
    token,
    { method: 'POST' }
  );

  const putRes = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(SHEET_TAB)}!A1?valueInputOption=RAW`,
    token,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: rows }),
    }
  );
  if (!putRes.ok) {
    const errData = await putRes.json();
    throw new Error(errData?.error?.message || 'Failed to write rows to Google Sheet.');
  }

  const nextConfig: SyncConfig = {
    ...config,
    spreadsheetId,
    photosFolderId,
    lastSyncedAt: new Date().toISOString(),
  };
  saveSyncConfig(nextConfig);

  return {
    items: merged,
    config: nextConfig,
    uploadedPhotos,
    downloadedPhotos,
    pushedRows: merged.length,
    pulledRows,
  };
}
