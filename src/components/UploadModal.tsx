import { useRef, useState } from 'react';
import { Archive, FolderUp, FilePlus2, RotateCcw, UploadCloud, X } from 'lucide-react';
import { importFileList, unpackZipFile, type ZipProgress } from '../services/zipService';
import type { VaultFile } from '../types/vault';

interface UploadModalProps {
  open: boolean;
  onImportComplete: (
    files: VaultFile[],
    mode: 'replace' | 'merge',
    vaultName?: string,
    rawZipFile?: File,
  ) => Promise<void>;
  onRestoreDemo: () => Promise<void>;
  onClose: () => void;
}

export function UploadModal({
  open,
  onImportComplete,
  onRestoreDemo,
  onClose,
}: UploadModalProps) {
  const zipInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<'replace' | 'merge'>('replace');
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ZipProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const processZip = async (file: File) => {
    setBusy(true);
    setError(null);
    setProgress({ current: 0, total: 1, file: file.name });
    try {
      const records = await unpackZipFile(file, (p) => setProgress(p));
      if (records.length === 0) {
        throw new Error('El archivo ZIP no contiene documentos compatibles.');
      }
      const cleanName = file.name.replace(/\.zip$/i, '');
      await onImportComplete(records, mode, cleanName, file);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error descomprimiendo archivo ZIP');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const processFileList = async (list: FileList | File[]) => {
    setBusy(true);
    setError(null);
    try {
      const filesArr = Array.from(list);
      if (filesArr.length === 1 && filesArr[0].name.toLowerCase().endsWith('.zip')) {
        await processZip(filesArr[0]);
        return;
      }
      const records = await importFileList(filesArr, (p) => setProgress(p));
      if (records.length === 0) {
        throw new Error('No se encontraron archivos válidos para importar.');
      }
      await onImportComplete(records, mode);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error importando archivos');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (busy) return;
    if (e.dataTransfer.files?.length) {
      void processFileList(e.dataTransfer.files);
    }
  };

  const pct =
    progress && progress.total > 0
      ? Math.round((progress.current / progress.total) * 100)
      : 0;

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Importar Vault ZIP o Carpeta"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="modal-card upload-modal-card">
        <div className="modal-card-header">
          <div>
            <span className="modal-eyebrow">
              JSZip Web Worker → IndexedDB + Sync Async al Servidor
            </span>
            <h2>Importar Documentos / Vault</h2>
          </div>
          <button
            type="button"
            className="btn-icon"
            onClick={onClose}
            disabled={busy}
            aria-label="Cerrar modal de carga"
          >
            <X size={16} />
          </button>
        </div>

        <div className="upload-mode-selector">
          <label className={mode === 'replace' ? 'is-active' : ''}>
            <input
              type="radio"
              name="importMode"
              checked={mode === 'replace'}
              onChange={() => setMode('replace')}
            />
            <span>Reemplazar vault actual</span>
          </label>
          <label className={mode === 'merge' ? 'is-active' : ''}>
            <input
              type="radio"
              name="importMode"
              checked={mode === 'merge'}
              onChange={() => setMode('merge')}
            />
            <span>Combinar (agregar archivos)</span>
          </label>
        </div>

        <div
          className={`dropzone ${dragging ? 'is-dragging' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
        >
          <UploadCloud size={36} className="dropzone-icon" />
          <p className="dropzone-title">Arrastra aquí tu archivo .ZIP o archivos Markdown / PDF</p>
          <p className="dropzone-sub">
            Descompresión inmediata en navegador (Web Worker + IndexedDB) y sincronización
            asíncrona en 2do plano con el servidor compartido
          </p>

          <div className="dropzone-actions">
            <button
              type="button"
              className="btn-primary"
              disabled={busy}
              onClick={() => zipInputRef.current?.click()}
            >
              <Archive size={15} /> Seleccionar .ZIP
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => folderInputRef.current?.click()}
            >
              <FolderUp size={15} /> Carpeta local
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => filesInputRef.current?.click()}
            >
              <FilePlus2 size={15} /> Archivos sueltos
            </button>
          </div>
        </div>

        <input
          ref={zipInputRef}
          type="file"
          accept=".zip,application/zip"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.[0]) void processZip(e.target.files[0]);
            e.target.value = '';
          }}
        />
        <input
          ref={folderInputRef}
          type="file"
          multiple
          webkitdirectory=""
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) void processFileList(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          ref={filesInputRef}
          type="file"
          multiple
          accept=".md,.markdown,.txt,.pdf,.png,.jpg,.jpeg,.svg,.webp,.json,.yaml,.yml,.puml"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) void processFileList(e.target.files);
            e.target.value = '';
          }}
        />

        {progress && (
          <div className="upload-progress">
            <div className="progress-bar-track">
              <div className="progress-bar-fill" style={{ width: `${pct}%` }} />
            </div>
            <div className="progress-meta">
              <span>Procesando: {progress.file}</span>
              <span>
                {progress.current} / {progress.total} ({pct}%)
              </span>
            </div>
          </div>
        )}

        {error && <div className="viewer-error">{error}</div>}

        <div className="modal-card-footer">
          <button
            type="button"
            className="btn-ghost"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onRestoreDemo();
                onClose();
              } finally {
                setBusy(false);
              }
            }}
          >
            <RotateCcw size={14} /> Restaurar Vault Demo
          </button>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
