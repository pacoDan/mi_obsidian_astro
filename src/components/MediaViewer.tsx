import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Maximize2,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { VaultFile } from '../types/vault';

interface MediaViewerProps {
  file: VaultFile;
}

function PdfCanvasViewer({ blob, fileName }: { blob: Blob; fileName: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [scale, setScale] = useState(1.25);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const pdfDocRef = useRef<unknown>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPageNumber(1);

    (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          'pdfjs-dist/build/pdf.worker.min.mjs',
          import.meta.url,
        ).toString();

        const data = await blob.arrayBuffer();
        const loadingTask = pdfjs.getDocument({ data });
        const doc = await loadingTask.promise;
        if (cancelled) return;
        pdfDocRef.current = doc;
        setNumPages(doc.numPages);
        setLoading(false);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'No se pudo cargar el documento PDF.');
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [blob]);

  useEffect(() => {
    let cancelled = false;
    const doc = pdfDocRef.current as {
      getPage: (n: number) => Promise<{
        getViewport: (opts: { scale: number }) => { width: number; height: number };
        render: (opts: {
          canvasContext: CanvasRenderingContext2D;
          viewport: { width: number; height: number };
        }) => { promise: Promise<void>; cancel: () => void };
      }>;
    } | null;

    if (!doc || !canvasRef.current || loading) return;

    let renderTask: { cancel: () => void } | null = null;

    (async () => {
      try {
        const page = await doc.getPage(pageNumber);
        if (cancelled || !canvasRef.current) return;
        const dpr = window.devicePixelRatio || 1;
        const viewport = page.getViewport({ scale: scale * dpr });
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = viewport.width;
        canvas.height = viewport.height;
        canvas.style.width = `${viewport.width / dpr}px`;
        canvas.style.height = `${viewport.height / dpr}px`;

        const task = page.render({ canvasContext: ctx, viewport });
        renderTask = task;
        await task.promise;
      } catch {
        // Ignore cancelled renders on rapid zoom/page switch
      }
    })();

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pageNumber, scale, loading, numPages]);

  const handleDownload = () => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="media-stage">
      <div className="media-toolbar">
        <div className="media-toolbar-group">
          <FileText size={16} />
          <span className="media-title">{fileName}</span>
          {numPages > 0 && (
            <span className="media-badge">
              Pág. {pageNumber} / {numPages}
            </span>
          )}
        </div>
        <div className="media-toolbar-group">
          <button
            type="button"
            className="btn-icon"
            onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
            disabled={pageNumber <= 1}
            title="Página anterior"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            className="btn-icon"
            onClick={() => setPageNumber((p) => Math.min(numPages || 1, p + 1))}
            disabled={pageNumber >= numPages}
            title="Página siguiente"
          >
            <ChevronRight size={16} />
          </button>
          <span className="toolbar-divider" />
          <button
            type="button"
            className="btn-icon"
            onClick={() => setScale((s) => Math.max(0.5, Number((s - 0.2).toFixed(2))))}
            title="Alejar"
          >
            <ZoomOut size={16} />
          </button>
          <span className="media-zoom-label">{Math.round(scale * 100)}%</span>
          <button
            type="button"
            className="btn-icon"
            onClick={() => setScale((s) => Math.min(3, Number((s + 0.2).toFixed(2))))}
            title="Acercar"
          >
            <ZoomIn size={16} />
          </button>
          <button
            type="button"
            className="btn-icon"
            onClick={() => setScale(1.25)}
            title="Restablecer zoom"
          >
            <Maximize2 size={15} />
          </button>
          <button type="button" className="btn-secondary" onClick={handleDownload}>
            <Download size={14} /> Descargar
          </button>
        </div>
      </div>

      <div className="pdf-canvas-wrapper">
        {loading && <div className="viewer-empty">Renderizando PDF con PDF.js offline…</div>}
        {error && <div className="viewer-error">Error cargando PDF: {error}</div>}
        <canvas ref={canvasRef} className={loading || error ? 'hidden' : 'pdf-canvas'} />
      </div>
    </div>
  );
}

export function MediaViewer({ file }: MediaViewerProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [dimensions, setDimensions] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    setZoom(1);
    setRotation(0);
    setDimensions(null);

    if (file.blob) {
      const url = URL.createObjectURL(file.blob);
      setObjectUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    if (file.category === 'image' && file.content) {
      const blob = new Blob([file.content], { type: file.mimeType || 'image/svg+xml' });
      const url = URL.createObjectURL(blob);
      setObjectUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    setObjectUrl(null);
  }, [file]);

  const handleDownload = () => {
    const blob =
      file.blob ?? new Blob([file.content ?? ''], { type: file.mimeType || 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (file.category === 'pdf' && file.blob) {
    return (
      <section className="media-viewer-container" id="media-viewer">
        <PdfCanvasViewer blob={file.blob} fileName={file.name} />
      </section>
    );
  }

  if (file.category === 'image' && objectUrl) {
    return (
      <section className="media-viewer-container" id="media-viewer">
        <div className="media-stage">
          <div className="media-toolbar">
            <div className="media-toolbar-group">
              <span className="media-title">{file.name}</span>
              <span className="media-badge">
                {(file.size / 1024).toFixed(1)} KB
                {dimensions ? ` · ${dimensions.w}×${dimensions.h}px` : ''}
              </span>
            </div>
            <div className="media-toolbar-group">
              <button
                type="button"
                className="btn-icon"
                onClick={() => setZoom((z) => Math.max(0.25, Number((z - 0.25).toFixed(2))))}
                title="Alejar"
              >
                <ZoomOut size={16} />
              </button>
              <span className="media-zoom-label">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                className="btn-icon"
                onClick={() => setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))))}
                title="Acercar"
              >
                <ZoomIn size={16} />
              </button>
              <button
                type="button"
                className="btn-icon"
                onClick={() => setRotation((r) => (r + 90) % 360)}
                title="Rotar 90°"
              >
                <RotateCw size={15} />
              </button>
              <button
                type="button"
                className="btn-icon"
                onClick={() => {
                  setZoom(1);
                  setRotation(0);
                }}
                title="Restablecer vista"
              >
                <Maximize2 size={15} />
              </button>
              <button type="button" className="btn-secondary" onClick={handleDownload}>
                <Download size={14} /> Descargar
              </button>
            </div>
          </div>

          <div className="image-canvas-wrapper">
            <img
              src={objectUrl}
              alt={file.name}
              onLoad={(e) => {
                const img = e.currentTarget;
                setDimensions({ w: img.naturalWidth, h: img.naturalHeight });
              }}
              style={{
                transform: `scale(${zoom}) rotate(${rotation}deg)`,
              }}
              className="media-image-preview"
            />
          </div>
        </div>
      </section>
    );
  }

  if (typeof file.content === 'string') {
    return (
      <section className="media-viewer-container" id="media-viewer">
        <div className="media-stage">
          <div className="media-toolbar">
            <div className="media-toolbar-group">
              <span className="media-title">{file.name}</span>
              <span className="media-badge">{file.ext || 'txt'}</span>
            </div>
            <button type="button" className="btn-secondary" onClick={handleDownload}>
              <Download size={14} /> Descargar
            </button>
          </div>
          <pre className="raw-file-viewer">
            <code>{file.content}</code>
          </pre>
        </div>
      </section>
    );
  }

  return (
    <section className="media-viewer-container" id="media-viewer">
      <div className="viewer-empty">
        <p>Archivo binario ({file.mimeType}) — {(file.size / 1024).toFixed(1)} KB</p>
        <button type="button" className="btn-primary" onClick={handleDownload}>
          <Download size={15} /> Descargar {file.name}
        </button>
      </div>
    </section>
  );
}
