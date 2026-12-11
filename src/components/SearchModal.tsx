import { useEffect, useMemo, useRef, useState } from 'react';
import { FileCode, FileImage, FileText, Search, X } from 'lucide-react';
import { searchEngine } from '../services/searchEngine';
import type { SearchHit, SearchParams } from '../types/vault';

interface SearchModalProps {
  open: boolean;
  params: SearchParams;
  indexVersion: number;
  onChangeParams: (next: SearchParams) => void;
  onOpenResult: (path: string) => void;
  onClose: () => void;
}

function highlightText(text: string, query: string): React.ReactNode {
  const clean = query.trim();
  if (!clean) return text;
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
  return parts.map((part, idx) =>
    part.toLowerCase() === clean.toLowerCase() ? (
      <mark key={idx} className="search-highlight">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

export function SearchModal({
  open,
  params,
  indexVersion,
  onChangeParams,
  onOpenResult,
  onClose,
}: SearchModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);

  const results: SearchHit[] = useMemo(() => {
    void indexVersion;
    return searchEngine.search(params, 35);
  }, [params, indexVersion]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [params.q, params.filename, params.titles, params.fulltext]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 20);
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(results.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = results[selectedIndex];
      if (target) {
        onOpenResult(target.path);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  const renderIcon = (category: SearchHit['category']) => {
    if (category === 'image') return <FileImage size={16} className="icon-image" />;
    if (category === 'pdf') return <FileText size={16} className="icon-pdf" />;
    if (category === 'code') return <FileCode size={16} className="icon-code" />;
    return <FileText size={16} className="icon-md" />;
  };

  return (
    <dialog
      ref={dialogRef}
      className="search-modal"
      id="search-modal"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      onKeyDown={handleKeyDown}
    >
      <div className="search-modal-inner">
        <div className="search-modal-header">
          <span className="modal-eyebrow">MODAL DE BÚSQUEDA · FlexSearch</span>
          <button
            type="button"
            className="btn-icon"
            onClick={onClose}
            aria-label="Cerrar búsqueda"
          >
            <X size={16} />
          </button>
        </div>

        <form
          method="dialog"
          className="search-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (results[selectedIndex]) onOpenResult(results[selectedIndex].path);
          }}
        >
          <div className="search-input-box">
            <Search size={18} className="search-input-icon" />
            <input
              ref={inputRef}
              type="search"
              id="search-input"
              value={params.q}
              onChange={(e) => onChangeParams({ ...params, q: e.target.value })}
              placeholder="Escribe para buscar archivos, títulos o contenido..."
              autoComplete="off"
            />
          </div>

          <fieldset className="search-params">
            <span className="search-params-label">Parametrización:</span>
            <label>
              <input
                type="checkbox"
                id="param-filename"
                checked={params.filename}
                onChange={(e) => onChangeParams({ ...params, filename: e.target.checked })}
              />
              Nombre de Archivo
            </label>
            <label>
              <input
                type="checkbox"
                id="param-titles"
                checked={params.titles}
                onChange={(e) => onChangeParams({ ...params, titles: e.target.checked })}
              />
              Títulos (# H1/H2)
            </label>
            <label>
              <input
                type="checkbox"
                id="param-content"
                checked={params.fulltext}
                onChange={(e) => onChangeParams({ ...params, fulltext: e.target.checked })}
              />
              Contenido Completo
            </label>
          </fieldset>
        </form>

        <div className="search-results-meta">
          RESULTADOS ({results.length} {results.length === 1 ? 'encontrado' : 'encontrados'})
        </div>

        <ul className="search-results-list" id="search-results" role="listbox">
          {results.length === 0 ? (
            <li className="search-empty">
              No se encontraron documentos para «{params.q}». Prueba activar{' '}
              <strong>Contenido Completo</strong>.
            </li>
          ) : (
            results.map((hit, idx) => (
              <li
                key={hit.path}
                role="option"
                aria-selected={idx === selectedIndex}
                className={`search-result-item ${idx === selectedIndex ? 'is-selected' : ''}`}
                onClick={() => setSelectedIndex(idx)}
                onDoubleClick={() => onOpenResult(hit.path)}
              >
                <div className="search-result-top">
                  {renderIcon(hit.category)}
                  <span className="search-result-name">
                    {highlightText(hit.name, params.q)}
                  </span>
                  <span className="search-result-path">({hit.path})</span>
                  <div className="search-match-tags">
                    {hit.matchedIn.map((m) => (
                      <span key={m} className="match-pill">
                        {m === 'filename' ? 'archivo' : m === 'titles' ? 'título' : 'texto'}
                      </span>
                    ))}
                  </div>
                </div>
                {hit.snippet && (
                  <p className="search-result-snippet">
                    {highlightText(hit.snippet, params.q)}
                  </p>
                )}
              </li>
            ))
          )}
        </ul>

        <div className="search-modal-footer">
          <span>[↑ ↓ Navegar]</span>
          <span>[Enter o Doble Clic Abrir]</span>
          <span>[Esc Cerrar]</span>
        </div>
      </div>
    </dialog>
  );
}
