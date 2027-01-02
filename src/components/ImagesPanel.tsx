import { useEffect, useRef, useState, type DragEvent, type ChangeEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  ClipboardCopy,
  Cloud,
  Download,
  ImagePlus,
  LayoutGrid,
  Maximize2,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ListingImage, ListingItem } from '../types';
import {
  copyImageToClipboard,
  downloadDataUrl,
  formatBytes,
  generateCollage,
  processImageFile,
} from '../utils/images';
import { formatCurrency } from '../utils/pricing';
import { ModalDialog } from './ModalDialog';

interface ImagesPanelProps {
  item: ListingItem;
  onChange: (patch: Partial<ListingItem>) => void;
  onToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

export function ImagesPanel({ item, onChange, onToast }: ImagesPanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [collageUrl, setCollageUrl] = useState<string | null>(null);
  const [collageOpen, setCollageOpen] = useState(false);
  const [lightboxImg, setLightboxImg] = useState<ListingImage | null>(null);

  const ingestFiles = async (files: FileList | File[]) => {
    const imageFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length === 0) {
      onToast('No supported image files found.', 'error');
      return;
    }

    setProcessing(true);
    try {
      const processed: ListingImage[] = [];
      for (const file of imageFiles) {
        const img = await processImageFile(file, file.name || 'pasted-photo.jpg');
        processed.push(img);
      }
      onChange({ images: [...item.images, ...processed] });
      onToast(
        `Added ${processed.length} photo${processed.length > 1 ? 's' : ''} (resized & EXIF/GPS stripped)`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to process image.', 'error');
    } finally {
      setProcessing(false);
    }
  };

  // Support Ctrl+V / Cmd+V pasting screenshots or copied photos directly into the photo tab
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      const items = e.clipboardData?.items;
      if (!items) return;
      const files: File[] = [];
      for (const clipItem of items) {
        if (clipItem.type.startsWith('image/')) {
          const f = clipItem.getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        void ingestFiles(files);
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  });

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) {
      void ingestFiles(e.dataTransfer.files);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) {
      void ingestFiles(e.target.files);
      e.target.value = '';
    }
  };

  const moveImage = (index: number, delta: number) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= item.images.length) return;
    const copy = [...item.images];
    const [moved] = copy.splice(index, 1);
    copy.splice(nextIdx, 0, moved);
    onChange({ images: copy });
  };

  const setAsCover = (index: number) => {
    if (index === 0) return;
    const copy = [...item.images];
    const [moved] = copy.splice(index, 1);
    copy.unshift(moved);
    onChange({ images: copy });
    onToast('Updated cover photo');
  };

  const updateCaption = (id: string, caption: string) => {
    onChange({
      images: item.images.map((img) => (img.id === id ? { ...img, caption } : img)),
    });
  };

  const removeImage = (id: string) => {
    onChange({ images: item.images.filter((img) => img.id !== id) });
  };

  const handleCopyPhoto = async (img: ListingImage) => {
    try {
      await copyImageToClipboard(img.dataUrl);
      onToast('Photo copied! Press Ctrl+V / Cmd+V directly in Slack.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not copy photo.', 'error');
    }
  };

  const handleBuildCollage = async () => {
    try {
      const priceLabel =
        item.askingPrice != null
          ? `${formatCurrency(item.askingPrice)}${item.obo ? ' OBO' : ''}`
          : '';
      const url = await generateCollage(item.images, item.title || 'For Sale', priceLabel);
      setCollageUrl(url);
      setCollageOpen(true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not build collage.', 'error');
    }
  };

  const slug = (item.title || 'item')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);

  return (
    <div className="panel-stack">
      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">Photos &amp; Slack Media Prep</h2>
            <p className="card-desc">
              Drop photos, browse files, or press <kbd>Ctrl+V</kbd> / <kbd>Cmd+V</kbd> to paste from clipboard.
            </p>
          </div>
          <div className="photo-header-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => cameraInputRef.current?.click()}
            >
              <Camera size={15} aria-hidden="true" />
              Take Photo
            </button>
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="visually-hidden"
              onChange={handleFileChange}
            />
            {item.images.length >= 2 && (
              <>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    item.images.forEach((img, i) => {
                      window.setTimeout(() => {
                        downloadDataUrl(img.dataUrl, `${slug}-${i + 1}.jpg`);
                      }, i * 160);
                    });
                    onToast(`Downloading ${item.images.length} EXIF-stripped photos…`);
                  }}
                >
                  <Download size={14} aria-hidden="true" />
                  Download All
                </button>
                <button type="button" className="btn btn-primary btn-sm" onClick={handleBuildCollage}>
                  <LayoutGrid size={14} aria-hidden="true" />
                  Slack Collage ({Math.min(item.images.length, 6)})
                </button>
              </>
            )}
          </div>
        </div>

        <div
          className={`dropzone${dragging ? ' dropzone-active' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="visually-hidden"
            onChange={handleFileChange}
          />
          <div className="dropzone-icon">
            {processing ? <Upload size={22} aria-hidden="true" /> : <ImagePlus size={22} aria-hidden="true" />}
          </div>
          <div className="dropzone-text">
            <strong>{processing ? 'Optimizing photos…' : 'Click to add photos or drag & drop here'}</strong>
            <span>Supports PNG, JPG, WebP, or clipboard paste. Auto-resized to 1600px max.</span>
          </div>
          <span className="privacy-pill">
            <ShieldCheck size={14} aria-hidden="true" /> EXIF &amp; GPS auto-stripped
          </span>
        </div>

        {item.images.length > 0 && (
          <div className="photo-grid">
            {item.images.map((img, idx) => (
              <div key={img.id} className="photo-card">
                <div className="photo-thumb-wrap">
                  <button
                    type="button"
                    className="photo-thumb-btn"
                    aria-label={`Inspect photo ${idx + 1} full size`}
                    onClick={() => setLightboxImg(img)}
                  >
                    <img src={img.dataUrl} alt={img.caption || `Item photo ${idx + 1}`} className="photo-thumb" />
                    <span className="photo-zoom-hint" aria-hidden="true">
                      <Maximize2 size={13} />
                    </span>
                  </button>
                  {idx === 0 && <span className="cover-badge">Cover</span>}
                  {img.driveFileId && (
                    <span className="drive-badge" title="Synced to Google Drive">
                      <Cloud size={11} aria-hidden="true" />
                    </span>
                  )}
                  <span className="size-badge">
                    {img.width}×{img.height} • {formatBytes(img.sizeBytes)}
                  </span>
                </div>

                <div className="photo-card-body">
                  <input
                    type="text"
                    className="photo-caption-input"
                    aria-label={`Caption for photo ${idx + 1}`}
                    placeholder="Optional caption (e.g. Screen on, ports, box)…"
                    value={img.caption}
                    onChange={(e) => updateCaption(img.id, e.target.value)}
                  />

                  <div className="photo-actions">
                    <button
                      type="button"
                      className="btn btn-xs btn-primary"
                      title="Copy image to clipboard to paste directly into Slack"
                      onClick={() => handleCopyPhoto(img)}
                    >
                      <ClipboardCopy size={13} aria-hidden="true" /> Copy
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost"
                      title="Download EXIF-stripped image"
                      onClick={() => downloadDataUrl(img.dataUrl, `${slug}-${idx + 1}.jpg`)}
                    >
                      <Download size={13} aria-hidden="true" />
                    </button>
                    {idx > 0 && (
                      <button
                        type="button"
                        className="btn btn-xs btn-ghost"
                        title="Set as cover photo"
                        onClick={() => setAsCover(idx)}
                      >
                        <Star size={13} aria-hidden="true" />
                      </button>
                    )}
                    <div className="photo-order-btns">
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label="Move photo left"
                        disabled={idx === 0}
                        onClick={() => moveImage(idx, -1)}
                      >
                        <ArrowLeft size={13} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label="Move photo right"
                        disabled={idx === item.images.length - 1}
                        onClick={() => moveImage(idx, 1)}
                      >
                        <ArrowRight size={13} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn-danger"
                        aria-label="Delete photo"
                        onClick={() => removeImage(img.id)}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <ModalDialog
        open={Boolean(lightboxImg)}
        onClose={() => setLightboxImg(null)}
        title={lightboxImg?.caption || lightboxImg?.name || 'Photo Preview'}
        subtitle={
          lightboxImg
            ? `${lightboxImg.width}×${lightboxImg.height} • ${formatBytes(lightboxImg.sizeBytes)} • EXIF & GPS stripped`
            : undefined
        }
        wide
      >
        {lightboxImg && (
          <div className="collage-preview-wrap">
            <img
              src={lightboxImg.dataUrl}
              alt={lightboxImg.caption || 'Full-size photo preview'}
              className="lightbox-preview-img"
            />
            <div className="dialog-footer-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleCopyPhoto(lightboxImg)}
              >
                <ClipboardCopy size={15} aria-hidden="true" /> Copy Image for Slack
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => downloadDataUrl(lightboxImg.dataUrl, lightboxImg.name)}
              >
                <Download size={15} aria-hidden="true" /> Download JPG
              </button>
            </div>
          </div>
        )}
      </ModalDialog>

      <ModalDialog
        open={collageOpen}
        onClose={() => setCollageOpen(false)}
        title="Slack Contact Sheet Collage"
        subtitle="One clean composite image with your title & price — copy and paste straight into Slack."
        wide
      >
        {collageUrl && (
          <div className="collage-preview-wrap">
            <img src={collageUrl} alt="Generated listing photo collage" className="collage-preview-img" />
            <div className="dialog-footer-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={async () => {
                  try {
                    await copyImageToClipboard(collageUrl);
                    onToast('Collage copied! Paste directly into Slack with Ctrl+V / Cmd+V.');
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Copy failed.', 'error');
                  }
                }}
              >
                <ClipboardCopy size={15} aria-hidden="true" /> Copy Collage to Clipboard
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => downloadDataUrl(collageUrl, `${slug}-collage.jpg`)}
              >
                <Download size={15} aria-hidden="true" /> Download JPG
              </button>
            </div>
          </div>
        )}
      </ModalDialog>
    </div>
  );
}
