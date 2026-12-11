export type FileCategory = 'markdown' | 'image' | 'pdf' | 'code' | 'text' | 'binary';

export interface HeadingItem {
  id: string;
  text: string;
  level: number;
}

export interface VaultFile {
  /** Normalized POSIX path without leading slash, e.g. "docs/arquitectura/evaluador.md" */
  path: string;
  /** Basename, e.g. "evaluador.md" */
  name: string;
  /** Parent directory path, e.g. "docs/arquitectura" or "" for root */
  folder: string;
  /** Lowercase extension without dot, e.g. "md", "pdf", "png" */
  ext: string;
  category: FileCategory;
  mimeType: string;
  size: number;
  updatedAt: number;
  /** UTF-8 text content for markdown/text/code files */
  content?: string;
  /** Raw binary payload for images/PDFs/other assets */
  blob?: Blob;
  /** Extracted title (from frontmatter, H1, or filename) */
  title: string;
  /** Extracted markdown headings for fast TOC & title search */
  headings: HeadingItem[];
  /** Word count for status bar */
  wordCount: number;
}

export interface DiagramCacheEntry {
  key: string;
  kind: 'plantuml' | 'mermaid';
  svg: string;
  updatedAt: number;
}

export interface AppSettings {
  id: 'default';
  theme: ThemePreset;
  customCss: string;
  fontSize: number;
  contentMaxWidth: number;
  vaultName: string;
  lastOpenedPath: string | null;
}

export type ThemePreset = 'lazyvim' | 'obsidian' | 'docusaurus-light' | 'high-contrast';

export interface TreeNode {
  name: string;
  path: string;
  isFolder: boolean;
  category?: FileCategory;
  ext?: string;
  children: TreeNode[];
}

export interface SearchParams {
  q: string;
  filename: boolean;
  titles: boolean;
  fulltext: boolean;
}

export interface SearchHit {
  path: string;
  name: string;
  title: string;
  category: FileCategory;
  matchedIn: Array<'filename' | 'titles' | 'fulltext'>;
  snippet: string;
  score: number;
}

export type AppMode = 'NORMAL' | 'INSERT' | 'SEARCH' | 'UPLOAD' | 'VISUAL';

export type RouteState =
  | { view: 'home' }
  | { view: 'document'; filepath: string }
  | { view: 'media'; filepath: string }
  | { view: 'editor'; filepath: string }
  | { view: 'search'; params: SearchParams }
  | { view: 'upload' };
