import { useEffect, useRef, useState } from 'react';
import { renderMarkdown, type ParsedMarkdownResult } from '../plugins/markdownEngine';
import { pluginRegistry } from '../plugins/registry';
import { resolveRelativePath } from '../services/router';
import type { HeadingItem, VaultFile } from '../types/vault';

interface MarkdownViewerProps {
  file: VaultFile;
  allFilesMap: Map<string, VaultFile>;
  isDark: boolean;
  onNavigatePath: (path: string) => void;
  onHeadingsReady: (headings: HeadingItem[]) => void;
}

function findMatchingVaultPath(
  rawTarget: string,
  currentFilePath: string,
  allFilesMap: Map<string, VaultFile>,
): string | null {
  const clean = decodeURIComponent(rawTarget).split('#')[0].trim();
  if (!clean) return null;

  // 1. Direct exact path
  if (allFilesMap.has(clean)) return clean;
  if (allFilesMap.has(`${clean}.md`)) return `${clean}.md`;

  // 2. Relative to current document
  const rel = resolveRelativePath(currentFilePath, clean);
  if (allFilesMap.has(rel)) return rel;
  if (allFilesMap.has(`${rel}.md`)) return `${rel}.md`;

  // 3. Basename search (Obsidian-style [[evaluador]] or [[esquema.png]])
  const lower = clean.toLowerCase();
  const lowerMd = lower.endsWith('.md') ? lower : `${lower}.md`;
  for (const key of allFilesMap.keys()) {
    const base = key.split('/').pop()?.toLowerCase() ?? '';
    if (base === lower || base === lowerMd || key.toLowerCase().endsWith(`/${lower}`) || key.toLowerCase().endsWith(`/${lowerMd}`)) {
      return key;
    }
  }

  return null;
}

export function MarkdownViewer({
  file,
  allFilesMap,
  isDark,
  onNavigatePath,
  onHeadingsReady,
}: MarkdownViewerProps) {
  const articleRef = useRef<HTMLElement | null>(null);
  const [parsed, setParsed] = useState<ParsedMarkdownResult | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setRenderError(null);

    renderMarkdown(file.path, file.content ?? '')
      .then((res) => {
        if (cancelled) return;
        setParsed(res);
        onHeadingsReady(res.headings);
      })
      .catch((err) => {
        if (cancelled) return;
        setRenderError(err instanceof Error ? err.message : 'Error al renderizar Markdown');
      });

    return () => {
      cancelled = true;
    };
  }, [file.path, file.content, onHeadingsReady]);

  // Hydrate diagrams (PlantUML / Mermaid), local images, and copy buttons after HTML commits
  useEffect(() => {
    const container = articleRef.current;
    if (!container || !parsed) return;

    let cancelled = false;
    const createdBlobUrls: string[] = [];

    // 1. Resolve local vault images to Object URLs
    const images = container.querySelectorAll<HTMLImageElement>('img');
    images.forEach((img) => {
      const rawSrc = img.getAttribute('src') ?? '';
      if (!rawSrc || /^https?:|^data:|^blob:/i.test(rawSrc)) return;

      const resolvedPath = findMatchingVaultPath(rawSrc, file.path, allFilesMap);
      if (!resolvedPath) return;

      const targetFile = allFilesMap.get(resolvedPath);
      if (!targetFile) return;

      let blob: Blob | null = targetFile.blob ?? null;
      if (!blob && targetFile.content) {
        blob = new Blob([targetFile.content], { type: targetFile.mimeType || 'image/svg+xml' });
      }
      if (blob) {
        const url = URL.createObjectURL(blob);
        createdBlobUrls.push(url);
        img.src = url;
        img.loading = 'lazy';
      }
    });

    // 2. Add Copy buttons & language labels to regular code blocks
    const codePres = container.querySelectorAll<HTMLPreElement>('pre:not(.diagram-raw-code)');
    codePres.forEach((pre) => {
      if (pre.dataset.enhanced === 'true') return;
      pre.dataset.enhanced = 'true';

      const codeEl = pre.querySelector('code');
      const langClass = Array.from(codeEl?.classList ?? []).find((c) => c.startsWith('language-'));
      const lang = langClass ? langClass.replace('language-', '') : 'code';

      const toolbar = document.createElement('div');
      toolbar.className = 'code-block-toolbar';

      const badge = document.createElement('span');
      badge.className = 'code-lang-badge';
      badge.textContent = lang;

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'code-copy-btn';
      copyBtn.textContent = 'Copiar';
      copyBtn.addEventListener('click', () => {
        const text = codeEl?.textContent ?? '';
        navigator.clipboard?.writeText(text).then(() => {
          copyBtn.textContent = '¡Copiado!';
          setTimeout(() => {
            copyBtn.textContent = 'Copiar';
          }, 1600);
        });
      });

      toolbar.appendChild(badge);
      toolbar.appendChild(copyBtn);
      pre.insertBefore(toolbar, pre.firstChild);
    });

    // 3. Hydrate PlantUML / Mermaid diagram blocks via Plugin Registry
    const placeholders = container.querySelectorAll<HTMLDivElement>('.diagram-placeholder');
    placeholders.forEach((el) => {
      const lang = el.dataset.diagramLang ?? '';
      const rawSource = decodeURIComponent(el.dataset.diagramSource ?? '');
      const plugin = pluginRegistry.getCodeBlockPlugin(lang);
      if (!plugin) return;

      const header = document.createElement('div');
      header.className = 'diagram-header';
      const titleSpan = document.createElement('span');
      titleSpan.className = 'diagram-badge';
      titleSpan.textContent = `${lang.toUpperCase()} · Renderizando…`;

      const controls = document.createElement('div');
      controls.className = 'diagram-controls';

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'diagram-toggle-btn';
      toggleBtn.textContent = 'Ver código';

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'diagram-toggle-btn';
      copyBtn.textContent = 'Copiar';
      copyBtn.addEventListener('click', () => {
        navigator.clipboard?.writeText(rawSource).then(() => {
          copyBtn.textContent = '¡Copiado!';
          setTimeout(() => {
            copyBtn.textContent = 'Copiar';
          }, 1500);
        });
      });

      controls.appendChild(toggleBtn);
      controls.appendChild(copyBtn);
      header.appendChild(titleSpan);
      header.appendChild(controls);

      const svgBox = document.createElement('div');
      svgBox.className = 'diagram-svg-box';
      svgBox.innerHTML = `<div class="diagram-loading">Generando SVG ${lang}…</div>`;

      const rawPre = el.querySelector<HTMLPreElement>('.diagram-raw-code');
      if (rawPre) {
        rawPre.classList.add('hidden');
      }

      let showingCode = false;
      toggleBtn.addEventListener('click', () => {
        showingCode = !showingCode;
        if (rawPre) rawPre.classList.toggle('hidden', !showingCode);
        svgBox.classList.toggle('hidden', showingCode);
        toggleBtn.textContent = showingCode ? 'Ver diagrama' : 'Ver código';
      });

      el.innerHTML = '';
      el.appendChild(header);
      el.appendChild(svgBox);
      if (rawPre) el.appendChild(rawPre);

      plugin.render(rawSource, { isDark }).then((result) => {
        if (cancelled) return;
        titleSpan.textContent = result.badge ?? plugin.name;
        if (result.svg) {
          svgBox.innerHTML = result.svg;
        } else if (result.error) {
          svgBox.innerHTML = `<div class="diagram-error">${result.error}</div>`;
          if (rawPre) {
            rawPre.classList.remove('hidden');
            showingCode = true;
            toggleBtn.textContent = 'Ver diagrama';
          }
        }
      });
    });

    return () => {
      cancelled = true;
      for (const url of createdBlobUrls) {
        URL.revokeObjectURL(url);
      }
    };
  }, [parsed, file.path, allFilesMap, isDark]);

  // Intercept internal links & wikilinks
  const handleArticleClick = (e: React.MouseEvent<HTMLElement>) => {
    const target = (e.target as HTMLElement).closest('a');
    if (!target) return;
    const href = target.getAttribute('href') ?? '';
    if (!href) return;

    // Hash anchor within same doc
    if (href.startsWith('#')) {
      e.preventDefault();
      const el = document.getElementById(href.slice(1));
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    // External URL
    if (/^https?:|^mailto:/i.test(href)) {
      target.setAttribute('target', '_blank');
      target.setAttribute('rel', 'noopener noreferrer');
      return;
    }

    // Obsidian wikilink or relative file link
    e.preventDefault();
    const rawTarget = href.startsWith('wikilink:') ? href.slice('wikilink:'.length) : href;
    const matched = findMatchingVaultPath(rawTarget, file.path, allFilesMap);
    if (matched) {
      onNavigatePath(matched);
    }
  };

  if (renderError) {
    return <div className="viewer-error">{renderError}</div>;
  }

  const frontmatterEntries = parsed
    ? Object.entries(parsed.frontmatter).filter(([k]) => k !== 'title')
    : [];

  return (
    <div className="markdown-viewer-shell">
      {frontmatterEntries.length > 0 && (
        <div className="frontmatter-bar">
          {frontmatterEntries.map(([key, value]) => (
            <span key={key} className="frontmatter-chip">
              <strong>{key}:</strong> {value}
            </span>
          ))}
        </div>
      )}
      <article
        ref={articleRef}
        className="markdown-body"
        id="markdown-viewer"
        onClick={handleArticleClick}
        dangerouslySetInnerHTML={{ __html: parsed?.html ?? '' }}
      />
    </div>
  );
}
