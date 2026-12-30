import { createId } from '../data/templates';
import type { ListingImage } from '../types';

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image file.'));
    img.src = src;
  });
}

/**
 * Resizes an uploaded/pasted image to a Slack-friendly resolution and re-encodes
 * through canvas, automatically stripping EXIF/GPS metadata.
 */
export async function processImageFile(
  file: File | Blob,
  name = 'photo.jpg',
  maxDimension = 1600,
  quality = 0.86
): Promise<ListingImage> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadHtmlImage(objectUrl);
    let { naturalWidth: w, naturalHeight: h } = img;
    if (w > maxDimension || h > maxDimension) {
      const scale = maxDimension / Math.max(w, h);
      w = Math.round(w * scale);
      h = Math.round(h * scale);
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const sizeBytes = Math.round(((dataUrl.length - 'data:image/jpeg;base64,'.length) * 3) / 4);

    return {
      id: createId(),
      name: name.replace(/\.[^.]+$/, '') + '.jpg',
      dataUrl,
      width: w,
      height: h,
      sizeBytes,
      caption: '',
      exifStripped: true,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Copies any image dataUrl to the system clipboard as PNG (supported by Slack paste).
 */
export async function copyImageToClipboard(dataUrl: string): Promise<void> {
  if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
    throw new Error('Image clipboard copy is not supported in this browser. Use Download instead.');
  }

  const img = await loadHtmlImage(dataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.drawImage(img, 0, 0);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to encode PNG'))), 'image/png');
  });

  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}

export function downloadDataUrl(dataUrl: string, filename: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  a.click();
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.closePath();
}

/**
 * Generates a single clean Slack-ready contact sheet collage from 1-6 images
 * with an optional title + price banner at the top.
 */
export async function generateCollage(
  images: ListingImage[],
  title: string,
  priceLabel: string
): Promise<string> {
  const subset = images.slice(0, 6);
  if (subset.length === 0) {
    throw new Error('Add at least one photo to generate a collage.');
  }

  const loaded = await Promise.all(subset.map((item) => loadHtmlImage(item.dataUrl)));

  const cols = subset.length === 1 ? 1 : subset.length <= 4 ? 2 : 3;
  const rows = Math.ceil(subset.length / cols);

  const width = 1600;
  const pad = 28;
  const gap = 20;
  const headerH = title.trim() || priceLabel.trim() ? 88 : 0;
  const tileW = Math.floor((width - pad * 2 - gap * (cols - 1)) / cols);
  const tileH = Math.round(tileW * 0.72);
  const height = headerH + pad * 2 + rows * tileH + (rows - 1) * gap;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  // Clean slate background
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, width, height);

  // Header bar
  if (headerH > 0) {
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, width, headerH);

    ctx.font = '700 30px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.textBaseline = 'middle';
    const maxTitleW = width - pad * 2 - 240;
    let displayTitle = title.trim() || 'For Sale';
    while (ctx.measureText(displayTitle).width > maxTitleW && displayTitle.length > 10) {
      displayTitle = displayTitle.slice(0, -2) + '…';
    }
    ctx.fillText(displayTitle, pad, headerH / 2);

    if (priceLabel.trim()) {
      ctx.font = '700 28px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      const badgeText = priceLabel.trim();
      const textW = ctx.measureText(badgeText).width;
      const badgeW = textW + 38;
      const badgeH = 48;
      const badgeX = width - pad - badgeW;
      const badgeY = (headerH - badgeH) / 2;

      drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 12);
      ctx.fillStyle = '#10b981';
      ctx.fill();

      ctx.fillStyle = '#022c22';
      ctx.fillText(badgeText, badgeX + 19, headerH / 2 + 1);
    }
  }

  // Draw tiles (object-fit: cover)
  loaded.forEach((img, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = pad + col * (tileW + gap);
    const y = headerH + pad + row * (tileH + gap);

    ctx.save();
    drawRoundedRect(ctx, x, y, tileW, tileH, 16);
    ctx.clip();

    const imgRatio = img.naturalWidth / img.naturalHeight;
    const tileRatio = tileW / tileH;
    let sx = 0;
    let sy = 0;
    let sw = img.naturalWidth;
    let sh = img.naturalHeight;

    if (imgRatio > tileRatio) {
      sw = img.naturalHeight * tileRatio;
      sx = (img.naturalWidth - sw) / 2;
    } else {
      sh = img.naturalWidth / tileRatio;
      sy = (img.naturalHeight - sh) / 2;
    }

    ctx.drawImage(img, sx, sy, sw, sh, x, y, tileW, tileH);

    // Optional caption overlay
    const caption = subset[idx].caption.trim();
    if (caption) {
      const capH = 44;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.fillRect(x, y + tileH - capH, tileW, capH);
      ctx.font = '600 20px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#f8fafc';
      ctx.textBaseline = 'middle';
      ctx.fillText(caption, x + 16, y + tileH - capH / 2);
    }

    ctx.restore();
  });

  return canvas.toDataURL('image/jpeg', 0.9);
}
