import { Palette, RotateCcw, X } from 'lucide-react';
import type { AppSettings, ThemePreset } from '../types/vault';

interface ThemeCssModalProps {
  open: boolean;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onClose: () => void;
}

const THEMES: Array<{ id: ThemePreset; label: string; desc: string; swatch: string[] }> = [
  {
    id: 'lazyvim',
    label: 'LazyVim Tokyo Night',
    desc: 'Estética Neovim minimalista, azul/cian y alto contraste suave',
    swatch: ['#16161e', '#1a1b26', '#7aa2f7', '#9ece6a'],
  },
  {
    id: 'obsidian',
    label: 'Obsidian Violet',
    desc: 'Oscuro profundo con acentos púrpura clásico de Obsidian',
    swatch: ['#141418', '#1e1e24', '#a78bfa', '#34d399'],
  },
  {
    id: 'docusaurus-light',
    label: 'Docusaurus Light',
    desc: 'Claro limpio ideal para lectura prolongada a luz de día',
    swatch: ['#f8fafc', '#ffffff', '#2563eb', '#059669'],
  },
  {
    id: 'high-contrast',
    label: 'Accesibilidad Alto Contraste',
    desc: 'Máxima legibilidad WCAG AAA para cualquier pantalla',
    swatch: ['#000000', '#0a0a0a', '#ffd60a', '#00f5d4'],
  },
];

export function ThemeCssModal({
  open,
  settings,
  onUpdateSettings,
  onClose,
}: ThemeCssModalProps) {
  if (!open) return null;

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Personalización de Tema y CSS"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card theme-modal-card">
        <div className="modal-card-header">
          <div>
            <span className="modal-eyebrow">EXTENSIBILIDAD VISUAL · PERSISTENCIA LOCAL</span>
            <h2>
              <Palette size={18} /> Temas, Lectura & CSS Personalizado
            </h2>
          </div>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Cerrar">
            <X size={16} />
          </button>
        </div>

        <div className="theme-grid">
          {THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`theme-card ${settings.theme === t.id ? 'is-selected' : ''}`}
              onClick={() => onUpdateSettings({ theme: t.id })}
            >
              <div className="theme-swatches">
                {t.swatch.map((color) => (
                  <span key={color} style={{ background: color }} />
                ))}
              </div>
              <strong>{t.label}</strong>
              <small>{t.desc}</small>
            </button>
          ))}
        </div>

        <div className="reading-sliders">
          <label>
            <span>Tamaño de fuente: {settings.fontSize}px</span>
            <input
              type="range"
              min={13}
              max={22}
              value={settings.fontSize}
              onChange={(e) => onUpdateSettings({ fontSize: Number(e.target.value) })}
            />
          </label>
          <label>
            <span>Ancho de lectura: {settings.contentMaxWidth}px</span>
            <input
              type="range"
              min={640}
              max={1300}
              step={20}
              value={settings.contentMaxWidth}
              onChange={(e) => onUpdateSettings({ contentMaxWidth: Number(e.target.value) })}
            />
          </label>
        </div>

        <div className="custom-css-section">
          <div className="custom-css-label-row">
            <label htmlFor="custom-css-textarea">CSS Personalizado (inyectado en vivo)</label>
            <button
              type="button"
              className="btn-ghost"
              onClick={() =>
                onUpdateSettings({
                  customCss: '',
                  fontSize: 16,
                  contentMaxWidth: 860,
                })
              }
            >
              <RotateCcw size={13} /> Resetear
            </button>
          </div>
          <textarea
            id="custom-css-textarea"
            className="custom-css-textarea"
            value={settings.customCss}
            onChange={(e) => onUpdateSettings({ customCss: e.target.value })}
            spellCheck={false}
            placeholder={`/* Ejemplo:\n.markdown-body h1 { color: #ff9e64; }\n.markdown-body p { line-height: 1.9; }\n*/`}
          />
        </div>

        <div className="modal-card-footer">
          <span className="modal-hint-text">Los cambios se guardan automáticamente en IndexedDB.</span>
          <button type="button" className="btn-primary" onClick={onClose}>
            Listo
          </button>
        </div>
      </div>
    </div>
  );
}
