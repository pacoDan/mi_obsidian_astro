import {
  Cloud,
  CloudOff,
  Download,
  Edit3,
  Eye,
  Menu,
  Palette,
  RefreshCw,
  Search,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { SyncState } from '../types/vault';

interface HeaderProps {
  vaultName: string;
  currentPath: string | null;
  canEdit: boolean;
  isEditing: boolean;
  isOnline: boolean;
  sidebarOpen: boolean;
  exporting: boolean;
  syncState: SyncState;
  onToggleSidebar: () => void;
  onOpenSearch: () => void;
  onOpenUpload: () => void;
  onToggleEdit: () => void;
  onOpenThemeCss: () => void;
  onExportZip: () => void;
  onSyncNow: () => void;
  onGoHome: () => void;
}

export function Header({
  vaultName,
  currentPath,
  canEdit,
  isEditing,
  isOnline,
  sidebarOpen,
  exporting,
  syncState,
  onToggleSidebar,
  onOpenSearch,
  onOpenUpload,
  onToggleEdit,
  onOpenThemeCss,
  onExportZip,
  onSyncNow,
  onGoHome,
}: HeaderProps) {
  const isSyncBusy =
    syncState.phase === 'checking' ||
    syncState.phase === 'uploading' ||
    syncState.phase === 'server-unpacking' ||
    syncState.phase === 'downloading';

  const syncLabel =
    syncState.phase === 'uploading'
      ? 'Subiendo'
      : syncState.phase === 'server-unpacking'
        ? 'Descomp.'
        : syncState.phase === 'downloading'
          ? `${syncState.progressCurrent}/${syncState.progressTotal}`
          : syncState.phase === 'checking'
            ? 'Sync…'
            : syncState.pendingCount > 0
              ? `Pend(${syncState.pendingCount})`
              : syncState.phase === 'synced'
                ? 'Sync'
                : syncState.phase === 'local-only'
                  ? 'Local'
                  : 'Sync';

  return (
    <header className="app-header">
      <div className="header-left">
        <button
          id="toggle-sidebar-btn"
          type="button"
          className="btn-icon header-menu-btn"
          aria-label="Ocultar/Mostrar panel"
          aria-expanded={sidebarOpen}
          title="Alternar panel navegable (Ctrl+B)"
          onClick={onToggleSidebar}
        >
          <Menu size={18} />
        </button>
        <button
          type="button"
          className="brand-btn"
          onClick={onGoHome}
          title="Ir al inicio / README"
        >
          <span className="brand-dot" aria-hidden="true" />
          <span className="brand-title">{vaultName}</span>
        </button>
      </div>

      <button
        id="open-search-btn"
        type="button"
        className="search-trigger"
        onClick={onOpenSearch}
        title="Buscar documentos (Ctrl+K)"
      >
        <Search size={15} />
        <span className="search-trigger-label">Buscar documentos…</span>
        <kbd className="kbd-hint">Ctrl+K</kbd>
      </button>

      <div className="header-actions">
        <button
          type="button"
          className="header-action-btn"
          onClick={onOpenUpload}
          title="Importar archivo .ZIP o carpeta local (/upload)"
        >
          <Upload size={15} />
          <span className="action-label">ZIP</span>
        </button>

        {canEdit && currentPath && (
          <button
            type="button"
            className={`header-action-btn ${isEditing ? 'is-active' : ''}`}
            onClick={onToggleEdit}
            title={isEditing ? 'Volver a vista lectura' : 'Editar documento Markdown'}
          >
            {isEditing ? <Eye size={15} /> : <Edit3 size={15} />}
            <span className="action-label">{isEditing ? 'Ver' : 'Editar'}</span>
          </button>
        )}

        <button
          id="theme-toggle-btn"
          type="button"
          className="header-action-btn"
          onClick={onOpenThemeCss}
          title="Temas y CSS personalizado"
        >
          <Palette size={15} />
          <span className="action-label">CSS</span>
        </button>

        <button
          type="button"
          className="header-action-btn"
          onClick={onExportZip}
          disabled={exporting}
          title="Exportar vault completo como .ZIP"
        >
          <Download size={15} />
          <span className="action-label">{exporting ? '…' : 'Export'}</span>
        </button>

        <button
          type="button"
          className={`header-action-btn sync-action-btn sync-${syncState.phase}`}
          onClick={onSyncNow}
          disabled={isSyncBusy}
          title={`${syncState.message} — Clic para sincronizar con el servidor`}
        >
          {isSyncBusy ? (
            <RefreshCw size={15} className="spin-icon" />
          ) : syncState.phase === 'offline' || syncState.phase === 'local-only' ? (
            <CloudOff size={15} />
          ) : (
            <Cloud size={15} />
          )}
          <span className="action-label">{syncLabel}</span>
        </button>

        <span
          className={`network-pill ${isOnline ? 'online' : 'offline'}`}
          title={
            isOnline
              ? `Conectado — ${syncState.message}`
              : 'Modo Offline activo — Sirviendo desde IndexedDB y Service Worker'
          }
        >
          {isOnline ? <Wifi size={14} /> : <WifiOff size={14} />}
          <span className="action-label">{isOnline ? 'On' : 'Off'}</span>
        </span>
      </div>
    </header>
  );
}
