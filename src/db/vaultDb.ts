import Dexie, { type Table } from 'dexie';
import type {
  AppSettings,
  DiagramCacheEntry,
  FileCategory,
  HeadingItem,
  SyncQueueItem,
  TreeNode,
  VaultFile,
} from '../types/vault';

export class RekomendashiDB extends Dexie {
  files!: Table<VaultFile, string>;
  diagrams!: Table<DiagramCacheEntry, string>;
  settings!: Table<AppSettings, string>;
  syncQueue!: Table<SyncQueueItem, string>;

  constructor() {
    super('RekomendashiVaultDB');
    this.version(1).stores({
      files: 'path, name, folder, ext, category, updatedAt',
      diagrams: 'key, kind, updatedAt',
      settings: 'id',
    });
    this.version(2).stores({
      files: 'path, name, folder, ext, category, updatedAt',
      diagrams: 'key, kind, updatedAt',
      settings: 'id',
      syncQueue: 'id, kind, path, createdAt',
    });
  }
}

export const db = new RekomendashiDB();

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'default',
  theme: 'lazyvim',
  customCss: '',
  fontSize: 16,
  contentMaxWidth: 860,
  vaultName: 'Rekomendashi Docs',
  lastOpenedPath: null,
};

export function normalizePath(rawPath: string): string {
  return rawPath
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/^\.\//, '')
    .replace(/\/+/g, '/')
    .trim();
}

export function getExtension(path: string): string {
  const base = path.split('/').pop() ?? '';
  const idx = base.lastIndexOf('.');
  return idx > 0 ? base.slice(idx + 1).toLowerCase() : '';
}

export function classifyFile(ext: string): { category: FileCategory; mimeType: string } {
  switch (ext) {
    case 'md':
    case 'markdown':
    case 'mdx':
      return { category: 'markdown', mimeType: 'text/markdown' };
    case 'png':
      return { category: 'image', mimeType: 'image/png' };
    case 'jpg':
    case 'jpeg':
      return { category: 'image', mimeType: 'image/jpeg' };
    case 'gif':
      return { category: 'image', mimeType: 'image/gif' };
    case 'webp':
      return { category: 'image', mimeType: 'image/webp' };
    case 'svg':
      return { category: 'image', mimeType: 'image/svg+xml' };
    case 'bmp':
    case 'avif':
      return { category: 'image', mimeType: `image/${ext}` };
    case 'pdf':
      return { category: 'pdf', mimeType: 'application/pdf' };
    case 'json':
      return { category: 'code', mimeType: 'application/json' };
    case 'yaml':
    case 'yml':
      return { category: 'code', mimeType: 'text/yaml' };
    case 'ts':
    case 'tsx':
    case 'js':
    case 'jsx':
    case 'py':
    case 'java':
    case 'go':
    case 'rs':
    case 'c':
    case 'cpp':
    case 'cs':
    case 'css':
    case 'html':
    case 'xml':
    case 'sql':
    case 'sh':
    case 'puml':
    case 'plantuml':
    case 'mmd':
      return { category: 'code', mimeType: 'text/plain' };
    case 'txt':
    case 'csv':
    case 'log':
      return { category: 'text', mimeType: 'text/plain' };
    default:
      return { category: 'binary', mimeType: 'application/octet-stream' };
  }
}

export function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

export function extractMarkdownMetadata(
  path: string,
  content: string,
): { title: string; headings: HeadingItem[]; wordCount: number } {
  const headings: HeadingItem[] = [];
  const slugCounts = new Map<string, number>();

  let body = content;
  let frontmatterTitle: string | null = null;

  const fmMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (fmMatch) {
    const fmBlock = fmMatch[1];
    const titleMatch = fmBlock.match(/^title:\s*["']?(.+?)["']?\s*$/m);
    if (titleMatch) {
      frontmatterTitle = titleMatch[1].trim();
    }
    body = content.slice(fmMatch[0].length);
  }

  let inCodeFence = false;
  const lines = body.split(/\r?\n/);
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;

    const match = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (match) {
      const level = match[1].length;
      const rawText = match[2]
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/[*_~]/g, '')
        .trim();
      const baseSlug = slugifyHeading(rawText) || `section-${headings.length + 1}`;
      const count = slugCounts.get(baseSlug) ?? 0;
      slugCounts.set(baseSlug, count + 1);
      const id = count === 0 ? baseSlug : `${baseSlug}-${count}`;
      headings.push({ id, text: rawText, level });
    }
  }

  const baseName = path.split('/').pop() ?? path;
  const fallbackTitle = baseName.replace(/\.[^.]+$/, '');
  const title = frontmatterTitle || headings.find((h) => h.level === 1)?.text || fallbackTitle;

  const plainWords = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`[\]()\-|]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  return {
    title,
    headings,
    wordCount: plainWords.length,
  };
}

export function buildVaultFileRecord(params: {
  path: string;
  content?: string;
  blob?: Blob;
  size?: number;
  updatedAt?: number;
  sha256?: string;
}): VaultFile {
  const path = normalizePath(params.path);
  const parts = path.split('/');
  const name = parts.pop() ?? path;
  const folder = parts.join('/');
  const ext = getExtension(path);
  const { category, mimeType } = classifyFile(ext);

  let title = name.replace(/\.[^.]+$/, '') || name;
  let headings: HeadingItem[] = [];
  let wordCount = 0;

  if (category === 'markdown' && typeof params.content === 'string') {
    const meta = extractMarkdownMetadata(path, params.content);
    title = meta.title;
    headings = meta.headings;
    wordCount = meta.wordCount;
  } else if (typeof params.content === 'string') {
    wordCount = params.content.trim().split(/\s+/).filter(Boolean).length;
  }

  const size =
    params.size ??
    (params.blob ? params.blob.size : params.content ? new Blob([params.content]).size : 0);

  return {
    path,
    name,
    folder,
    ext,
    category,
    mimeType,
    size,
    updatedAt: params.updatedAt ?? Date.now(),
    content: params.content,
    blob: params.blob,
    title,
    headings,
    wordCount,
    sha256: params.sha256,
  };
}

export function buildFileTree(files: VaultFile[]): TreeNode[] {
  const root: TreeNode[] = [];
  const folderMap = new Map<string, TreeNode>();

  const ensureFolder = (folderPath: string): TreeNode => {
    const existing = folderMap.get(folderPath);
    if (existing) return existing;

    const parts = folderPath.split('/');
    const name = parts[parts.length - 1];
    const node: TreeNode = {
      name,
      path: folderPath,
      isFolder: true,
      children: [],
    };
    folderMap.set(folderPath, node);

    if (parts.length === 1) {
      root.push(node);
    } else {
      const parentPath = parts.slice(0, -1).join('/');
      const parent = ensureFolder(parentPath);
      parent.children.push(node);
    }
    return node;
  };

  for (const file of files) {
    const node: TreeNode = {
      name: file.name,
      path: file.path,
      isFolder: false,
      category: file.category,
      ext: file.ext,
      children: [],
    };
    if (!file.folder) {
      root.push(node);
    } else {
      const parent = ensureFolder(file.folder);
      parent.children.push(node);
    }
  }

  const sortNodes = (nodes: TreeNode[]): TreeNode[] => {
    nodes.sort((a, b) => {
      if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1;
      return a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
    });
    for (const node of nodes) {
      if (node.isFolder) sortNodes(node.children);
    }
    return nodes;
  };

  return sortNodes(root);
}

export async function getAppSettings(): Promise<AppSettings> {
  const existing = await db.settings.get('default');
  if (existing) return existing;
  await db.settings.put(DEFAULT_SETTINGS);
  return DEFAULT_SETTINGS;
}

export async function updateAppSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const current = await getAppSettings();
  const next: AppSettings = { ...current, ...patch, id: 'default' };
  await db.settings.put(next);
  return next;
}

export async function saveMarkdownDocument(path: string, content: string): Promise<VaultFile> {
  const record = buildVaultFileRecord({ path, content, updatedAt: Date.now() });
  await db.files.put(record);
  return record;
}

export async function replaceVaultFiles(records: VaultFile[]): Promise<void> {
  await db.transaction('rw', db.files, async () => {
    await db.files.clear();
    await db.files.bulkPut(records);
  });
}

export async function mergeVaultFiles(records: VaultFile[]): Promise<void> {
  await db.files.bulkPut(records);
}
