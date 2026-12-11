import { Download } from 'lucide-react';
import type { AppMode, SyncState, VaultFile } from '../types/vault';

interface StatusBarProps {
  mode: AppMode;
  activeFile: VaultFile | null;
  totalFiles: number;
  syncState: SyncState;
  pwaState: 'installed' | 'installable' | 'offline-ready' | 'browser';
  canInstallPwa: boolean;
  onInstallPwa: () => void;
}

export function StatusBar({
  mode,
  activeFile,
  totalFiles,
  syncState,
  pwaState,
  canInstallPwa,
  onInstallPwa,
}: StatusBarProps) {
  const fileType = activeFile ? activeFile.category : 'dashboard';
  const wordsLabel =
    activeFile && activeFile.wordCount > 0
      ? `${activeFile.wordCount.toLocaleString('es-ES')} palabras`
      : `${totalFiles} archivos`;

  const pwaLabel =
    pwaState === 'installed'
      ? 'PWA: Instalado'
      : pwaState === 'installable'
        ? 'PWA: Instalable'
        : pwaState === 'offline-ready'
          ? 'PWA: Offline Ready'
          : 'PWA: Web';

  return (
    <footer className="app-statusbar" role="status">
      <div className="status-left">
        <span className={`status-mode mode-${mode.toLowerCase()}`}>{mode}</span>
        <span className="status-segment hide-xs">utf-8</span>
        <span className="status-segment">{fileType}</span>
        <span className="status-file-info" id="status-info" title={activeFile?.path ?? 'Inicio'}>
          {activeFile?.path ?? 'README.md'}
        </span>
      </div>

      <div className="status-right">
        <span className="status-segment">{wordsLabel}</span>
        <span
          className={`status-segment hide-sm status-sync-${syncState.phase}`}
          title={syncState.message}
        >
          Sync: {syncState.message}
        </span>
        {canInstallPwa ? (
          <button
            type="button"
            className="status-install-btn"
            onClick={onInstallPwa}
            title="Instalar Rekomendashi como aplicación PWA"
          >
            <Download size={12} /> Instalar PWA
          </button>
        ) : (
          <span className="status-pwa-state" id="pwa-status">
            {pwaLabel}
          </span>
        )}
      </div>
    </footer>
  );
}
