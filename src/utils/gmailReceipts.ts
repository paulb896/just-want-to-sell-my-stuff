import type { ListingItem, TechCategory } from '../types';
import type { ListingPatch } from './localAgent';

const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';

let cachedGmailToken: string | null = null;
let gmailTokenExpiresAt = 0;
let gisLoadPromise: Promise<void> | null = null;

export interface GmailReceiptMessage {
  id: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
  bodyText: string;
}

function loadGisScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Failed to load Google Identity Services script.'));
    };
    document.head.appendChild(script);
  });
  return gisLoadPromise;
}

export function isGmailSignedIn(): boolean {
  return Boolean(cachedGmailToken && Date.now() < gmailTokenExpiresAt - 30_000);
}

export async function requestGmailToken(clientId: string): Promise<string> {
  if (!clientId.trim()) {
    throw new Error('Enter your Google OAuth Web Client ID first (same Client ID used for Google Sheets Sync).');
  }
  if (isGmailSignedIn() && cachedGmailToken) {
    return cachedGmailToken;
  }

  await loadGisScript();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) throw new Error('Google OAuth client failed to initialize.');

  return await new Promise<string>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId.trim(),
      scope: GMAIL_SCOPE,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error_description || resp.error || 'Gmail sign-in cancelled.'));
          return;
        }
        cachedGmailToken = resp.access_token;
        gmailTokenExpiresAt = Date.now() + (resp.expires_in ?? 3500) * 1000;
        resolve(resp.access_token);
      },
    });
    client.requestAccessToken({ prompt: '' });
  });
}

function decodeBase64Url(input: string): string {
  try {
    const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
    const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
    const bin = atob(normalized + pad);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return '';
  }
}

function stripHtmlToText(html: string): string {
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('script, style, head').forEach((el) => el.remove());
    return (doc.body.textContent || '')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  } catch {
    return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
}

interface GmailPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPart[];
}

function extractBodyFromPayload(payload: GmailPart | undefined): string {
  if (!payload) return '';
  let plain = '';
  let html = '';

  const walk = (part: GmailPart) => {
    if (part.mimeType === 'text/plain' && part.body?.data && !plain) {
      plain = decodeBase64Url(part.body.data);
    } else if (part.mimeType === 'text/html' && part.body?.data && !html) {
      html = decodeBase64Url(part.body.data);
    }
    if (Array.isArray(part.parts)) {
      for (const child of part.parts) walk(child);
    }
  };

  walk(payload);
  if (plain.trim()) return plain.trim().slice(0, 6000);
  if (html.trim()) return stripHtmlToText(html).slice(0, 6000);
  if (payload.body?.data) return decodeBase64Url(payload.body.data).slice(0, 6000);
  return '';
}

export async function searchGmailReceipts(
  clientId: string,
  query: string,
  maxResults = 8
): Promise<GmailReceiptMessage[]> {
  const token = await requestGmailToken(clientId);
  const trimmed = query.trim();
  const gmailQuery = trimmed
    ? `(receipt OR order OR invoice OR confirmation OR shipped) (${trimmed})`
    : '(receipt OR order OR invoice) (laptop OR console OR keyboard OR mouse OR monitor OR apple OR razer OR nintendo OR sony)';

  const listRes = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent(gmailQuery)}&maxResults=${maxResults}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const listData = await listRes.json();
  if (!listRes.ok) {
    if (listRes.status === 401) {
      cachedGmailToken = null;
      gmailTokenExpiresAt = 0;
    }
    throw new Error(
      listData?.error?.message ||
        'Gmail search failed. Make sure the Gmail API is enabled in your Google Cloud project.'
    );
  }

  const ids: string[] = Array.isArray(listData.messages)
    ? listData.messages.map((m: { id: string }) => m.id)
    : [];

  if (ids.length === 0) return [];

  const details = await Promise.all(
    ids.map(async (id) => {
      const msgRes = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=full`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!msgRes.ok) return null;
      const data = await msgRes.json();
      const headers: Array<{ name: string; value: string }> = data?.payload?.headers || [];
      const getHeader = (name: string) =>
        headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';

      return {
        id,
        subject: getHeader('Subject') || '(No subject)',
        from: getHeader('From') || 'Unknown sender',
        date: getHeader('Date') || '',
        snippet: data.snippet || '',
        bodyText: extractBodyFromPayload(data.payload) || data.snippet || '',
      } satisfies GmailReceiptMessage;
    })
  );

  return details.filter((m): m is GmailReceiptMessage => Boolean(m));
}

const KNOWN_BRANDS = [
  'Razer',
  'Apple',
  'Nintendo',
  'Sony',
  'Microsoft',
  'Valve',
  'ASUS',
  'ROG',
  'Lenovo',
  'Dell',
  'HP',
  'MSI',
  'Acer',
  'LG',
  'Samsung',
  'Keychron',
  'Logitech',
  'Corsair',
  'SteelSeries',
  'HyperX',
  'NVIDIA',
  'AMD',
  'Bose',
  'Sennheiser',
  'Elgato',
  'Anker',
  'Framework',
];

function detectCategory(text: string): TechCategory | undefined {
  const lower = text.toLowerCase();
  if (/(blade|macbook|thinkpad|xps|zenbook|laptop|notebook|chromebook)/.test(lower)) return 'laptop';
  if (/(switch|playstation|ps5|ps4|xbox|steam deck|gameboy|console|nintendo)/.test(lower)) return 'console';
  if (/(keyboard|mouse|headset|controller|stand|dock|webcam|microphone|keycap|optical switch)/.test(lower)) {
    return 'peripheral';
  }
  if (/(iphone|ipad|galaxy|pixel|tablet|phone)/.test(lower)) return 'mobile';
  if (/(monitor|headphones|earbuds|camera|lens|wh-1000|airpods|oled tv)/.test(lower)) return 'audio-video';
  if (/(rtx\s*\d|gtx\s*\d|radeon|ryzen|core i\d|motherboard|psu|ssd|nvme|ram)/.test(lower)) return 'component';
  return undefined;
}

/**
 * Fast, offline heuristic parser for tech purchase receipts (Razer, Apple, Amazon, Best Buy, etc.).
 * Extracts exact variant specs, retail MSRP, purchase date, brand/model, and extra bundled items.
 */
export function parseReceiptLocally(receiptText: string): ListingPatch {
  const lines = receiptText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const patch: ListingPatch = {};
  const specs: Array<{ label: string; value: string }> = [];
  const includes: string[] = [];

  // Extract Order Date
  const dateMatch = receiptText.match(/(?:Order Date|Date|Purchased on|Placed on)\s*[:\-]\s*([^\n]+)/i);
  if (dateMatch) {
    specs.push({ label: 'Purchase Date', value: dateMatch[1].trim() });
  }

  // Extract line items with prices like "Item Name (CA$3,599.99)" or "Item Name - $1,299.00"
  const itemLines: Array<{ name: string; price?: number }> = [];
  for (const line of lines) {
    if (/^(subtotal|tax|total|shipping|discount|order\s*#|payment method|here are the receipt)/i.test(line)) {
      continue;
    }
    const priceParen = line.match(/^(.+?)\s*\(\s*(?:CA\$|US\$|\$|€|£)\s*([\d,]+(?:\.\d{1,2})?)\s*\)\s*$/i);
    if (priceParen) {
      itemLines.push({
        name: priceParen[1].replace(/^[-•*\d.)\s]+/, '').trim(),
        price: Math.round(Number(priceParen[2].replace(/,/g, ''))),
      });
      continue;
    }
    const priceDash = line.match(/^(.+?)\s+[-–—]\s*(?:CA\$|US\$|\$|€|£)\s*([\d,]+(?:\.\d{1,2})?)\s*$/i);
    if (priceDash) {
      itemLines.push({
        name: priceDash[1].replace(/^[-•*\d.)\s]+/, '').trim(),
        price: Math.round(Number(priceDash[2].replace(/,/g, ''))),
      });
    }
  }

  // Sort items by price descending so primary hardware (e.g. Razer Blade 15) comes first, accessories second
  itemLines.sort((a, b) => (b.price ?? 0) - (a.price ?? 0));

  const primary = itemLines[0];
  const fullTextForSpecs = primary ? primary.name : receiptText;

  if (primary) {
    patch.title = primary.name.replace(/^The New\s+/i, '').trim();
    if (primary.price && primary.price > 0) {
      patch.msrpPrice = primary.price;
    }
    for (const extra of itemLines.slice(1)) {
      if (extra.name && extra.name.length <= 80) {
        includes.push(extra.name);
      }
    }
  }

  // Detect brand
  for (const brand of KNOWN_BRANDS) {
    if (new RegExp(`\\b${brand}\\b`, 'i').test(fullTextForSpecs)) {
      patch.brand = brand;
      break;
    }
  }

  // Extract model from primary title (first segment before " - ")
  if (primary) {
    const segments = primary.name
      .replace(/^The New\s+/i, '')
      .split(/\s+[-–—]\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (segments.length > 0) {
      patch.model = patch.brand
        ? segments[0].replace(new RegExp(`^${patch.brand}\\s+`, 'i'), '').trim() || segments[0]
        : segments[0];
    }

    // Parse remaining dash-separated variant tokens
    for (const seg of segments.slice(1)) {
      if (/(rtx|gtx|radeon|rx\s*\d|m[1-4]\s*(pro|max|ultra)?|intel|ryzen|core\s+i\d)/i.test(seg)) {
        specs.push({ label: /(rtx|gtx|radeon|rx\s*\d)/i.test(seg) ? 'GPU' : 'CPU / Chip', value: seg });
      } else if (/(hz|oled|fhd|full hd|qhd|4k|retina|ips|mini-led|display|inch|")/i.test(seg)) {
        specs.push({ label: 'Display', value: seg });
      } else if (/^\d+\s*(gb|tb)(\s*(ssd|nvme|storage|emmc))?$/i.test(seg)) {
        const num = parseInt(seg, 10);
        const isRam = /gb/i.test(seg) && num <= 64 && !/ssd|nvme|storage/i.test(seg);
        specs.push({ label: isRam ? 'RAM' : 'Storage', value: seg });
      } else if (/(switch|optical|mechanical|tactile|linear|clicky|keyboard)/i.test(seg)) {
        specs.push({ label: 'Keyboard / Switches', value: seg });
      } else if (/^(black|white|silver|space gray|space grey|mercury|midnight|starlight|quartz|pink|blue|green|red|graphite)$/i.test(seg)) {
        specs.push({ label: 'Color', value: seg });
      }
    }
  } else {
    // Fallback regex extraction across whole receipt text
    const gpuMatch = receiptText.match(/\b((?:NVIDIA\s+)?(?:GeForce\s+)?(?:RTX|GTX)\s*\d{4}(?:\s*(?:Ti|Super|Max-Q))?)\b/i);
    if (gpuMatch) specs.push({ label: 'GPU', value: gpuMatch[1] });
    const storageMatch = receiptText.match(/\b((?:128|256|512)\s*GB|(?:1|2|4)\s*TB)(?:\s*(?:SSD|NVMe))?\b/i);
    if (storageMatch) specs.push({ label: 'Storage', value: storageMatch[0] });
    const displayMatch = receiptText.match(/\b((?:Full HD|FHD|QHD|4K|OLED)\s*\d{2,3}Hz|\d{2,3}Hz\s*(?:OLED|IPS|FHD|QHD)?)\b/i);
    if (displayMatch) specs.push({ label: 'Display', value: displayMatch[1] });
  }

  const cat = detectCategory(fullTextForSpecs);
  if (cat) patch.category = cat;

  if (specs.length > 0) patch.specs = specs;
  if (includes.length > 0) patch.includes = includes;

  return patch;
}

export function buildReceiptExtractionPrompt(receiptText: string, item: ListingItem): string {
  return `Extract the exact product variant, specs, original MSRP/price, purchase date, and any bundled accessories from this Gmail receipt and fill out my "${item.title || 'tech'}" listing. Suggest a realistic used Slack asking price based on the age and specs.

Receipt:
${receiptText.trim()}`;
}
