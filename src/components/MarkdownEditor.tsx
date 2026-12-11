import { useEffect, useState } from 'react';
import { Columns, Eye, Save, X } from 'lucide-react';
import { renderMarkdown } from '../plugins/markdownEngine';
import type { VaultFile } from '../types/vault';

interface MarkdownEditorProps {
  file: VaultFile;
  onSave: (path: string, content: string) => Promise<void>;
  onClose: () => void;
}

export function MarkdownEditor({ file, onSave, onClose }: MarkdownEditorProps) {
  const [draft, setDraft] = useState(file.content ?? '');
  const [splitPreview, setSplitPreview] = useState(true);
  const [previewHtml, setPreviewHtml] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  useEffect(() => {
    setDraft(file.content ?? '');
    setSavedAt(null);
  }, [file.path, file.content]);

  useEffect(() => {
    if (!splitPreview) return;
    const timer = setTimeout(() => {
      renderMarkdown(file.path, draft).then((res) => setPreviewHtml(res.html));
    }, 180);
    return () => clearTimeout(timer);
  }, [draft, file.path, splitPreview]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(file.path, draft);
      setSavedAt(new Date().toLocaleTimeString('es-ES'));
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const isDirty = draft !== (file.content ?? '');

  return (
    <section className="editor-container" aria-label="Editor Markdown local">
      <div className="editor-toolbar">
        <div className="editor-toolbar-left">
          <span className="editor-badge">PUT /editor/save</span>
          <span className="editor-file-path">{file.path}</span>
          {isDirty && <span className="editor-dirty-dot">● Sin guardar</span>}
          {savedAt && !isDirty && (
            <span className="editor-saved-tag">Guardado en IndexedDB · {savedAt}</span>
          )}
        </div>
        <div className="editor-toolbar-right">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setSplitPreview((s) => !s)}
            title="Alternar vista dividida"
          >
            {splitPreview ? <Eye size={14} /> : <Columns size={14} />}
            <span>{splitPreview ? 'Solo editor' : 'Vista dividida'}</span>
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={handleSave}
            disabled={saving}
            title="Guardar en IndexedDB (Ctrl+S)"
          >
            <Save size={14} />
            <span>{saving ? 'Guardando…' : 'Guardar (Ctrl+S)'}</span>
          </button>
          <button type="button" className="btn-icon" onClick={onClose} title="Cerrar editor">
            <X size={16} />
          </button>
        </div>
      </div>

      <div className={`editor-panes ${splitPreview ? 'is-split' : ''}`}>
        <textarea
          className="editor-textarea"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          spellCheck={false}
          aria-label="Contenido Markdown"
          placeholder="# Escribe tu documento Markdown aquí..."
        />
        {splitPreview && (
          <div className="editor-preview-pane">
            <article
              className="markdown-body"
              dangerouslySetInnerHTML={{ __html: previewHtml }}
            />
          </div>
        )}
      </div>
    </section>
  );
}
