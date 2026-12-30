import { useEffect, useState } from 'react';
import {
  Check,
  Cloud,
  ExternalLink,
  FolderOpen,
  Loader2,
  LogOut,
  RefreshCw,
  Smartphone,
  Table2,
} from 'lucide-react';
import type { SyncConfig } from '../types';
import {
  buildPhoneSetupUrl,
  isSignedIn,
  saveSyncConfig,
  signOutGoogle,
} from '../utils/googleSync';
import { ModalDialog } from './ModalDialog';

interface CloudSyncModalProps {
  open: boolean;
  onClose: () => void;
  config: SyncConfig;
  onConfigChange: (next: SyncConfig) => void;
  syncing: boolean;
  syncStatus: string;
  onSyncNow: (overrideConfig?: SyncConfig) => Promise<void>;
  onToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

export function CloudSyncModal({
  open,
  onClose,
  config,
  onConfigChange,
  syncing,
  syncStatus,
  onSyncNow,
  onToast,
}: CloudSyncModalProps) {
  const [draft, setDraft] = useState<SyncConfig>(config);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(config);
    }
  }, [open, config]);

  const signedIn = isSignedIn();
  const originUrl = typeof window !== 'undefined' ? window.location.origin : 'https://paulb896.github.io';

  const handleSaveAndSync = async () => {
    const cleaned: SyncConfig = {
      ...draft,
      clientId: draft.clientId.trim(),
      spreadsheetId: draft.spreadsheetId.trim(),
      photosFolderId: draft.photosFolderId.trim(),
    };
    saveSyncConfig(cleaned);
    onConfigChange(cleaned);
    await onSyncNow(cleaned);
  };

  const handleCopyPhoneLink = async () => {
    const url = buildPhoneSetupUrl(draft);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      onToast('Copied phone setup link! Open it on your phone to sync the same Sheet & Drive folder.');
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      onToast('Could not copy link automatically.', 'error');
    }
  };

  const handleSignOut = () => {
    signOutGoogle();
    onToast('Signed out of Google session (local data kept).', 'info');
    onClose();
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Google Sheets & Drive Cloud Sync"
      subtitle="Share your listings and photos between your phone and laptop using your own Google account."
      wide
    >
      <div className="info-banner">
        <strong>How it works:</strong> Listings are stored in a readable <strong>TechStash Inventory</strong> Google
        Sheet, and your EXIF-stripped photos are stored in a <strong>TechStash Photos</strong> folder in Google Drive.
        Uses only the restricted <code>drive.file</code> scope (this app can only access files it creates).
      </div>

      <details className="setup-guide">
        <summary>First-time setup guide (~2 minutes, free Google Cloud OAuth Client ID)</summary>
        <ol>
          <li>
            Open{' '}
            <a href="https://console.cloud.google.com/apis/dashboard" target="_blank" rel="noopener noreferrer">
              Google Cloud Console
            </a>{' '}
            and create (or select) a personal project.
          </li>
          <li>
            Enable both <strong>Google Sheets API</strong> and <strong>Google Drive API</strong> under{' '}
            <em>APIs &amp; Services → Library</em>.
          </li>
          <li>
            Go to <em>APIs &amp; Services → OAuth consent screen</em> (External), set your email as a Test User, and
            save.
          </li>
          <li>
            Go to <em>Credentials → Create Credentials → OAuth client ID → Web application</em>.
          </li>
          <li>
            Under <strong>Authorized JavaScript origins</strong>, add:
            <div className="origin-list">
              <code>{originUrl}</code>
              {originUrl !== 'http://localhost:5173' && <code>http://localhost:5173</code>}
            </div>
          </li>
          <li>Paste the generated Client ID below and click <strong>Sign in &amp; Sync</strong>.</li>
        </ol>
      </details>

      <div className="form-grid-2">
        <div className="field span-2">
          <label htmlFor="google-client-id">Google OAuth Web Client ID</label>
          <input
            id="google-client-id"
            type="text"
            placeholder="1234567890-xxxxxxxx.apps.googleusercontent.com"
            value={draft.clientId}
            onChange={(e) => setDraft({ ...draft, clientId: e.target.value })}
          />
        </div>

        <div className="field">
          <label htmlFor="google-sheet-id">Spreadsheet ID (auto-created if blank)</label>
          <input
            id="google-sheet-id"
            type="text"
            placeholder="Auto-created on first sync"
            value={draft.spreadsheetId}
            onChange={(e) => setDraft({ ...draft, spreadsheetId: e.target.value })}
          />
        </div>

        <div className="field">
          <label htmlFor="google-folder-id">Drive Photos Folder ID (auto-created if blank)</label>
          <input
            id="google-folder-id"
            type="text"
            placeholder="Auto-created on first sync"
            value={draft.photosFolderId}
            onChange={(e) => setDraft({ ...draft, photosFolderId: e.target.value })}
          />
        </div>
      </div>

      {draft.spreadsheetId && (
        <div className="cloud-links-bar">
          <a
            href={`https://docs.google.com/spreadsheets/d/${encodeURIComponent(draft.spreadsheetId)}/edit`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-xs btn-secondary"
          >
            <Table2 size={14} aria-hidden="true" /> Open Google Sheet <ExternalLink size={12} aria-hidden="true" />
          </a>

          {draft.photosFolderId && (
            <a
              href={`https://drive.google.com/drive/folders/${encodeURIComponent(draft.photosFolderId)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-xs btn-secondary"
            >
              <FolderOpen size={14} aria-hidden="true" /> Open Photos Folder{' '}
              <ExternalLink size={12} aria-hidden="true" />
            </a>
          )}

          <button
            type="button"
            className="btn btn-xs btn-ai"
            onClick={handleCopyPhoneLink}
            disabled={!draft.clientId.trim()}
          >
            {copiedLink ? (
              <>
                <Check size={14} aria-hidden="true" /> Copied Phone Link!
              </>
            ) : (
              <>
                <Smartphone size={14} aria-hidden="true" /> Copy Phone Setup Link
              </>
            )}
          </button>
        </div>
      )}

      {syncing && syncStatus && (
        <div className="sync-progress-banner">
          <Loader2 size={15} className="spin" aria-hidden="true" />
          <span>{syncStatus}</span>
        </div>
      )}

      <div className="dialog-footer-actions cloud-footer">
        {signedIn && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={handleSignOut}>
            <LogOut size={14} aria-hidden="true" /> Sign Out
          </button>
        )}

        <div className="cloud-footer-right">
          {draft.lastSyncedAt && (
            <span className="hint">
              Last synced: {new Date(draft.lastSyncedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
            </span>
          )}
          <button
            type="button"
            className="btn btn-primary"
            disabled={syncing || !draft.clientId.trim()}
            onClick={handleSaveAndSync}
          >
            {syncing ? (
              <>
                <Loader2 size={15} className="spin" aria-hidden="true" /> Syncing…
              </>
            ) : signedIn ? (
              <>
                <RefreshCw size={15} aria-hidden="true" /> Sync Now
              </>
            ) : (
              <>
                <Cloud size={15} aria-hidden="true" /> Sign in with Google &amp; Sync
              </>
            )}
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
