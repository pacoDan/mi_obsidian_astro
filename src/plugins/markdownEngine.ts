import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkFrontmatter from 'remark-frontmatter';
import remarkMath from 'remark-math';
import remarkRehype from 'remark-rehype';
import rehypeSlug from 'rehype-slug';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import rehypeStringify from 'rehype-stringify';
import { visit } from 'unist-util-visit';
import { extractMarkdownMetadata } from '../db/vaultDb';
import type { HeadingItem } from '../types/vault';
import './mermaid';
import './plantuml';

export interface ParsedMarkdownResult {
  html: string;
  headings: HeadingItem[];
  frontmatter: Record<string, string>;
  title: string;
  wordCount: number;
}

interface HastElement {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastElement[];
  value?: string;
}

/**
 * Extracts simple key: value YAML frontmatter metadata for display badges/tags.
 */
export function parseFrontmatter(markdown: string): {
  frontmatter: Record<string, string>;
  body: string;
} {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) return { frontmatter: {}, body: markdown };

  const frontmatter: Record<string, string> = {};
  for (const line of match[1].split(/\r?\n/)) {
    const kv = line.match(/^([a-zA-Z0-9_-]+):\s*(.+)$/);
    if (kv) {
      frontmatter[kv[1].trim()] = kv[2].trim().replace(/^["']|["']$/g, '');
    }
  }
  return { frontmatter, body: markdown.slice(match[0].length) };
}

/**
 * Preprocesses Obsidian wikilinks:
 *  - ![[media/esquema.png]] -> ![esquema.png](media/esquema.png)
 *  - [[docs/arquitectura/evaluador|Evaluador Técnico]] -> [Evaluador Técnico](wikilink:docs/arquitectura/evaluador)
 */
export function preprocessObsidianSyntax(markdown: string): string {
  // Avoid touching fenced code blocks
  const parts = markdown.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/g);
  return parts
    .map((segment, index) => {
      if (index % 2 === 1) return segment; // code fence untouched

      // Embedded assets: ![[path/to/image.png|alt]]
      let transformed = segment.replace(
        /!\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g,
        (_m, target: string, alt?: string) => {
          const cleanTarget = target.trim();
          const label = (alt || cleanTarget.split('/').pop() || cleanTarget).trim();
          return `![${label}](${encodeURI(cleanTarget)})`;
        },
      );

      // Standard wikilinks: [[target|alias]] or [[target]]
      transformed = transformed.replace(
        /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g,
        (_m, target: string, alias?: string) => {
          const cleanTarget = target.trim();
          const label = (alias || cleanTarget.split('/').pop() || cleanTarget).trim();
          return `[${label}](wikilink:${encodeURIComponent(cleanTarget)})`;
        },
      );

      return transformed;
    })
    .join('');
}

/**
 * Rehype plugin to detect Obsidian Callouts: > [!NOTE], > [!TIP], > [!WARNING], > [!IMPORTANT], > [!CAUTION]
 */
function rehypeObsidianCallouts() {
  return (tree: HastElement) => {
    visit(tree as never, 'element', (node: HastElement) => {
      if (node.tagName !== 'blockquote' || !node.children?.length) return;

      const firstParagraph = node.children.find(
        (child) => child.type === 'element' && child.tagName === 'p',
      );
      if (!firstParagraph?.children?.length) return;

      const firstText = firstParagraph.children[0];
      if (firstText.type !== 'text' || typeof firstText.value !== 'string') return;

      const match = firstText.value.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION|INFO)\]\s*(.*)/i);
      if (!match) return;

      const calloutType = match[1].toLowerCase();
      const restOfFirstLine = match[2] ?? '';
      const lines = firstText.value.split('\n');
      const title = restOfFirstLine.split('\n')[0]?.trim() || calloutType.toUpperCase();

      if (lines.length > 1) {
        firstText.value = lines.slice(1).join('\n').trimStart();
      } else {
        firstParagraph.children.shift();
        if (
          firstParagraph.children[0]?.type === 'element' &&
          firstParagraph.children[0]?.tagName === 'br'
        ) {
          firstParagraph.children.shift();
        }
      }

      node.properties = {
        ...(node.properties ?? {}),
        className: ['callout', `callout-${calloutType}`],
        'data-callout': calloutType,
      };

      node.children.unshift({
        type: 'element',
        tagName: 'div',
        properties: { className: ['callout-title'] },
        children: [{ type: 'text', value: title }],
      });
    });
  };
}

/**
 * Rehype plugin to preserve PlantUML / Mermaid / Diagram code blocks as special hydration containers
 * before rehype-highlight mutates them.
 */
function rehypeMarkDiagramBlocks() {
  const DIAGRAM_LANGS = new Set(['plantuml', 'puml', 'uml', 'mermaid', 'mmd']);

  return (tree: HastElement) => {
    visit(tree as never, 'element', (node: HastElement) => {
      if (node.tagName !== 'pre' || !node.children?.length) return;
      const codeNode = node.children.find(
        (c) => c.type === 'element' && c.tagName === 'code',
      );
      if (!codeNode) return;

      const classList = Array.isArray(codeNode.properties?.className)
        ? (codeNode.properties?.className as string[])
        : [];
      const langClass = classList.find((c) => c.startsWith('language-'));
      if (!langClass) return;

      const lang = langClass.replace('language-', '').toLowerCase();
      if (!DIAGRAM_LANGS.has(lang)) return;

      const rawCode = (codeNode.children ?? [])
        .map((c) => (typeof c.value === 'string' ? c.value : ''))
        .join('');

      node.tagName = 'div';
      node.properties = {
        className: ['diagram-placeholder'],
        'data-diagram-lang': lang,
        'data-diagram-source': encodeURIComponent(rawCode),
      };
      node.children = [
        {
          type: 'element',
          tagName: 'pre',
          properties: { className: ['diagram-raw-code'] },
          children: [
            {
              type: 'element',
              tagName: 'code',
              properties: { className: [`nohighlight`] },
              children: [{ type: 'text', value: rawCode }],
            },
          ],
        },
      ];
    });
  };
}

const markdownProcessor = unified()
  .use(remarkParse)
  .use(remarkFrontmatter, ['yaml'])
  .use(remarkGfm)
  .use(remarkMath)
  .use(remarkRehype, { allowDangerousHtml: false })
  .use(rehypeSlug)
  .use(rehypeObsidianCallouts)
  .use(rehypeMarkDiagramBlocks)
  .use(rehypeKatex)
  .use(rehypeHighlight, { detect: true, ignoreMissing: true })
  .use(rehypeStringify);

export async function renderMarkdown(
  path: string,
  rawMarkdown: string,
): Promise<ParsedMarkdownResult> {
  const { frontmatter } = parseFrontmatter(rawMarkdown);
  const meta = extractMarkdownMetadata(path, rawMarkdown);
  const preprocessed = preprocessObsidianSyntax(rawMarkdown);

  const file = await markdownProcessor.process(preprocessed);
  const html = String(file);

  return {
    html,
    headings: meta.headings,
    frontmatter,
    title: meta.title,
    wordCount: meta.wordCount,
  };
}
