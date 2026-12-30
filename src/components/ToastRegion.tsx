import { useEffect, useRef } from 'react';
import { X, CheckCircle2, AlertCircle, Info } from 'lucide-react';

export interface ToastItem {
  id: string;
  message: string;
  tone?: 'success' | 'error' | 'info';
}

interface ToastRegionProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

function ToastPopover({ toast, onDismiss }: { toast: ToastItem; onDismiss: (id: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    try {
      if ('showPopover' in el && typeof el.showPopover === 'function') {
        el.showPopover();
      }
    } catch {
      // Ignore if already open or unsupported
    }
    return () => {
      try {
        if ('hidePopover' in el && typeof el.hidePopover === 'function' && el.matches(':popover-open')) {
          el.hidePopover();
        }
      } catch {
        // Ignore
      }
    };
  }, []);

  const Icon =
    toast.tone === 'error' ? AlertCircle : toast.tone === 'info' ? Info : CheckCircle2;

  return (
    <div
      ref={ref}
      id={`toast-${toast.id}`}
      {...({ popover: 'manual' } as Record<string, string>)}
      className={`toast-item toast-${toast.tone ?? 'success'}`}
    >
      <Icon size={16} aria-hidden="true" className="toast-icon" />
      <span className="toast-message">{toast.message}</span>
      <button
        type="button"
        className="toast-close"
        aria-label="Dismiss notification"
        onClick={() => onDismiss(toast.id)}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

export function ToastRegion({ toasts, onDismiss }: ToastRegionProps) {
  const latestMessage = toasts.length > 0 ? toasts[toasts.length - 1].message : '';

  useEffect(() => {
    if (!latestMessage) return;
    const doc = document as Document & { ariaNotify?: (msg: string) => void };
    if (typeof doc.ariaNotify === 'function') {
      doc.ariaNotify(latestMessage);
    }
  }, [latestMessage]);

  return (
    <>
      <div role="region" aria-label="Notifications" className="toast-region">
        {toasts.map((toast) => (
          <ToastPopover key={toast.id} toast={toast} onDismiss={onDismiss} />
        ))}
      </div>
      <div className="visually-hidden" aria-live="polite" aria-atomic="true">
        {latestMessage}
      </div>
    </>
  );
}
