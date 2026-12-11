import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import JSZip from 'jszip';

export type ServerFileCategory = 'markdown' | 'image' | 'pdf' | 'code' | 'text' | 'binary';

export interface ServerHeadingItem {
  id: string;
  text: string;
  level: number;
}

export interface ManifestFileEntry {
  path: string;
  name: string;
  folder: string;
  ext: string;
  category: ServerFileCategory;
  mimeType: string;
  size: number;
  sha256: string;
  updatedAt: number;
  title: string;
  headings: ServerHeadingItem[];
  wordCount: number;
}

export interface VaultManifest {
  revision: string;
  vaultName: string;
  updatedAt: number;
  totalFiles: number;
  files: ManifestFileEntry[];
}

export interface SyncJobStatus {
  jobId: string;
  kind: 'zip' | 'files';
  mode: 'replace' | 'merge';
  status: 'queued' | 'processing' | 'completed' | 'failed';
  processed: number;
  total: number;
  currentFile?: string;
  revision?: string;
  error?: string;
  createdAt: number;
  updatedAt: number;
}

export interface VaultEvent {
  type: 'vault-updated' | 'job-progress';
  revision: string;
  vaultName: string;
  totalFiles: number;
  jobId?: string;
  timestamp: number;
}

interface PersistedMeta {
  vaultName: string;
  revision: string;
  updatedAt: number;
}

const META_FILENAME = '.vault-meta.json';

const TEXT_EXTENSIONS = new Set([
  'md',
  'markdown',
  'mdx',
  'txt',
  'json',
  'yaml',
  'yml',
  'ts',
  'tsx',
  'js',
  'jsx',
  'py',
  'java',
  'go',
  'rs',
  'c',
  'cpp',
  'cs',
  'css',
  'html',
  'xml',
  'sql',
  'sh',
  'csv',
  'log',
  'puml',
  'plantuml',
  'mmd',
]);

export function normalizeVaultPath(rawPath: string): string {
  return rawPath
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/^\.\//, '')
    .replace(/\/+/g, '/')
    .trim();
}

export function isSafeVaultPath(relPath: string): boolean {
  if (!relPath || relPath.includes('\0')) return false;
  if (/^[a-zA-Z]:/.test(relPath)) return false;
  const normalized = normalizeVaultPath(relPath);
  if (!normalized || normalized.startsWith('/')) return false;
  const segments = normalized.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') return false;
  }
  return true;
}

function shouldIgnoreEntry(relPath: string): boolean {
  const normalized = normalizeVaultPath(relPath);
  if (!normalized || normalized.endsWith('/')) return true;
  if (normalized === META_FILENAME) return true;
  if (normalized.startsWith('__MACOSX/') || normalized.includes('/__MACOSX/')) return true;
  const segments = normalized.split('/');
  const base = segments[segments.length - 1] ?? '';
  if (base === '.DS_Store' || base === 'Thumbs.db' || base === META_FILENAME) return true;
  if (segments.some((s) => s === '.git' || s === 'node_modules')) return true;
  return false;
}

function stripCommonRoot(paths: string[]): string {
  if (paths.length === 0) return '';
  const candidate = paths[0].split('/')[0];
  const allHaveSubpath = paths.every((p) => p.includes('/') && p.startsWith(`${candidate}/`));
  return allHaveSubpath ? `${candidate}/` : '';
}

function getExtension(filePath: string): string {
  const base = filePath.split('/').pop() ?? '';
  const idx = base.lastIndexOf('.');
  return idx > 0 ? base.slice(idx + 1).toLowerCase() : '';
}

export function classifyServerFile(ext: string): { category: ServerFileCategory; mimeType: string } {
  switch (ext) {
    case 'md':
    case 'markdown':
    case 'mdx':
      return { category: 'markdown', mimeType: 'text/markdown; charset=utf-8' };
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
      return { category: 'code', mimeType: 'application/json; charset=utf-8' };
    case 'yaml':
    case 'yml':
      return { category: 'code', mimeType: 'text/yaml; charset=utf-8' };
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
      return { category: 'code', mimeType: 'text/plain; charset=utf-8' };
    case 'txt':
    case 'csv':
    case 'log':
      return { category: 'text', mimeType: 'text/plain; charset=utf-8' };
    default:
      return { category: 'binary', mimeType: 'application/octet-stream' };
  }
}

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

function extractMarkdownMeta(
  filePath: string,
  content: string,
): { title: string; headings: ServerHeadingItem[]; wordCount: number } {
  const headings: ServerHeadingItem[] = [];
  const slugCounts = new Map<string, number>();

  let body = content;
  let frontmatterTitle: string | null = null;

  const fmMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (fmMatch) {
    const titleMatch = fmMatch[1].match(/^title:\s*["']?(.+?)["']?\s*$/m);
    if (titleMatch) frontmatterTitle = titleMatch[1].trim();
    body = content.slice(fmMatch[0].length);
  }

  let inCodeFence = false;
  for (const line of body.split(/\r?\n/)) {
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

  const baseName = filePath.split('/').pop() ?? filePath;
  const fallbackTitle = baseName.replace(/\.[^.]+$/, '');
  const title = frontmatterTitle || headings.find((h) => h.level === 1)?.text || fallbackTitle;
  const wordCount = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`[\]()\-|]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;

  return { title, headings, wordCount };
}

function sha256Hex(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

export class VaultStore {
  public readonly rootDir: string;
  private manifest: VaultManifest;
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private jobs = new Map<string, SyncJobStatus>();
  private subscribers = new Set<(event: VaultEvent) => void>();
  private writeChain: Promise<void> = Promise.resolve();

  constructor(rootDir: string) {
    this.rootDir = path.resolve(rootDir);
    this.manifest = {
      revision: 'rev-0',
      vaultName: 'Rekomendashi Docs',
      updatedAt: Date.now(),
      totalFiles: 0,
      files: [],
    };
  }

  public async ensureInitialized(): Promise<void> {
    if (this.initialized) return;
    if (!this.initPromise) {
      this.initPromise = this.initializeInternal();
    }
    await this.initPromise;
  }

  private async initializeInternal(): Promise<void> {
    await fs.mkdir(this.rootDir, { recursive: true });
    const meta = await this.readMetaFile();
    if (meta) {
      this.manifest.vaultName = meta.vaultName || this.manifest.vaultName;
      this.manifest.revision = meta.revision || this.manifest.revision;
      this.manifest.updatedAt = meta.updatedAt || Date.now();
    }
    await this.rebuildManifest(false);
    this.initialized = true;
  }

  private resolveAbsolute(relPath: string): string {
    const normalized = normalizeVaultPath(relPath);
    if (!isSafeVaultPath(normalized)) {
      throw new Error(`Ruta inválida o insegura: ${relPath}`);
    }
    const target = path.resolve(this.rootDir, normalized);
    const rootWithSep = this.rootDir.endsWith(path.sep)
      ? this.rootDir
      : `${this.rootDir}${path.sep}`;
    if (target !== this.rootDir && !target.startsWith(rootWithSep)) {
      throw new Error(`Acceso fuera de VAULT_DIR bloqueado: ${relPath}`);
    }
    return target;
  }

  private async readMetaFile(): Promise<PersistedMeta | null> {
    try {
      const raw = await fs.readFile(path.join(this.rootDir, META_FILENAME), 'utf-8');
      return JSON.parse(raw) as PersistedMeta;
    } catch {
      return null;
    }
  }

  private async writeMetaFile(meta: PersistedMeta): Promise<void> {
    await fs.writeFile(
      path.join(this.rootDir, META_FILENAME),
      JSON.stringify(meta, null, 2),
      'utf-8',
    );
  }

  private computeNextRevision(files: ManifestFileEntry[]): string {
    const digest = createHash('sha256');
    for (const f of files) {
      digest.update(`${f.path}:${f.sha256}\n`);
    }
    const shortHash = digest.digest('hex').slice(0, 12);
    return `rev-${Date.now()}-${shortHash}`;
  }

  private async buildEntryFromFile(relPath: string, absPath: string): Promise<ManifestFileEntry> {
    const [stat, rawBuf] = await Promise.all([fs.stat(absPath), fs.readFile(absPath)]);
    const bytes = new Uint8Array(rawBuf.buffer, rawBuf.byteOffset, rawBuf.byteLength);
    const parts = relPath.split('/');
    const name = parts.pop() ?? relPath;
    const folder = parts.join('/');
    const ext = getExtension(relPath);
    const { category, mimeType } = classifyServerFile(ext);

    let title = name.replace(/\.[^.]+$/, '') || name;
    let headings: ServerHeadingItem[] = [];
    let wordCount = 0;

    if (category === 'markdown') {
      const text = rawBuf.toString('utf-8');
      const mdMeta = extractMarkdownMeta(relPath, text);
      title = mdMeta.title;
      headings = mdMeta.headings;
      wordCount = mdMeta.wordCount;
    } else if (TEXT_EXTENSIONS.has(ext)) {
      const text = rawBuf.toString('utf-8');
      wordCount = text.trim().split(/\s+/).filter(Boolean).length;
    }

    return {
      path: relPath,
      name,
      folder,
      ext,
      category,
      mimeType,
      size: bytes.byteLength,
      sha256: sha256Hex(bytes),
      updatedAt: Math.round(stat.mtimeMs || Date.now()),
      title,
      headings,
      wordCount,
    };
  }

  private async walkDirectory(dir: string, prefix = ''): Promise<ManifestFileEntry[]> {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const results: ManifestFileEntry[] = [];

    for (const entry of entries) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '__MACOSX') {
          continue;
        }
        const nested = await this.walkDirectory(path.join(dir, entry.name), rel);
        results.push(...nested);
      } else if (entry.isFile()) {
        if (shouldIgnoreEntry(rel)) continue;
        const abs = path.join(dir, entry.name);
        results.push(await this.buildEntryFromFile(rel, abs));
      }
    }

    return results;
  }

  public async rebuildManifest(bumpRevision = true, vaultName?: string): Promise<VaultManifest> {
    const files = await this.walkDirectory(this.rootDir);
    files.sort((a, b) => a.path.localeCompare(b.path, 'es', { sensitivity: 'base' }));

    const nextVaultName = vaultName?.trim() || this.manifest.vaultName;
    const nextRevision =
      bumpRevision || this.manifest.revision === 'rev-0'
        ? this.computeNextRevision(files)
        : this.manifest.revision;
    const now = Date.now();

    this.manifest = {
      revision: nextRevision,
      vaultName: nextVaultName,
      updatedAt: now,
      totalFiles: files.length,
      files,
    };

    if (bumpRevision || files.length > 0) {
      await this.writeMetaFile({
        vaultName: nextVaultName,
        revision: nextRevision,
        updatedAt: now,
      });
    }

    return this.manifest;
  }

  public async getManifest(): Promise<VaultManifest> {
    await this.ensureInitialized();
    return this.manifest;
  }

  public getJob(jobId: string): SyncJobStatus | undefined {
    return this.jobs.get(jobId);
  }

  public subscribe(listener: (event: VaultEvent) => void): () => void {
    this.subscribers.add(listener);
    return () => {
      this.subscribers.delete(listener);
    };
  }

  private emit(event: VaultEvent): void {
    for (const listener of this.subscribers) {
      try {
        listener(event);
      } catch {
        // Ignore broken SSE subscriber
      }
    }
  }

  private runSerialized<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.writeChain.then(fn, fn);
    this.writeChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private async clearVaultFiles(): Promise<void> {
    const entries = await fs.readdir(this.rootDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === META_FILENAME) continue;
      await fs.rm(path.join(this.rootDir, entry.name), { recursive: true, force: true });
    }
  }

  public async readFile(relPath: string): Promise<{
    bytes: Uint8Array;
    entry: ManifestFileEntry;
  } | null> {
    await this.ensureInitialized();
    const normalized = normalizeVaultPath(relPath);
    if (!isSafeVaultPath(normalized)) return null;

    const abs = this.resolveAbsolute(normalized);
    try {
      const raw = await fs.readFile(abs);
      const bytes = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
      const existing = this.manifest.files.find((f) => f.path === normalized);
      const entry = existing ?? (await this.buildEntryFromFile(normalized, abs));
      return { bytes, entry };
    } catch {
      return null;
    }
  }

  public async writeFile(
    relPath: string,
    bytes: Uint8Array,
  ): Promise<{ entry: ManifestFileEntry; revision: string }> {
    await this.ensureInitialized();
    const normalized = normalizeVaultPath(relPath);
    const abs = this.resolveAbsolute(normalized);

    return this.runSerialized(async () => {
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, bytes);
      const updated = await this.buildEntryFromFile(normalized, abs);

      const others = this.manifest.files.filter((f) => f.path !== normalized);
      const nextFiles = [...others, updated].sort((a, b) =>
        a.path.localeCompare(b.path, 'es', { sensitivity: 'base' }),
      );

      const nextRevision = this.computeNextRevision(nextFiles);
      const now = Date.now();
      this.manifest = {
        ...this.manifest,
        revision: nextRevision,
        updatedAt: now,
        totalFiles: nextFiles.length,
        files: nextFiles,
      };

      await this.writeMetaFile({
        vaultName: this.manifest.vaultName,
        revision: nextRevision,
        updatedAt: now,
      });

      this.emit({
        type: 'vault-updated',
        revision: nextRevision,
        vaultName: this.manifest.vaultName,
        totalFiles: nextFiles.length,
        timestamp: now,
      });

      return { entry: updated, revision: nextRevision };
    });
  }

  public async deleteFile(relPath: string): Promise<{ deleted: boolean; revision: string }> {
    await this.ensureInitialized();
    const normalized = normalizeVaultPath(relPath);
    const abs = this.resolveAbsolute(normalized);

    return this.runSerialized(async () => {
      try {
        await fs.unlink(abs);
      } catch {
        return { deleted: false, revision: this.manifest.revision };
      }

      const nextFiles = this.manifest.files.filter((f) => f.path !== normalized);
      const nextRevision = this.computeNextRevision(nextFiles);
      const now = Date.now();
      this.manifest = {
        ...this.manifest,
        revision: nextRevision,
        updatedAt: now,
        totalFiles: nextFiles.length,
        files: nextFiles,
      };

      await this.writeMetaFile({
        vaultName: this.manifest.vaultName,
        revision: nextRevision,
        updatedAt: now,
      });

      this.emit({
        type: 'vault-updated',
        revision: nextRevision,
        vaultName: this.manifest.vaultName,
        totalFiles: nextFiles.length,
        timestamp: now,
      });

      return { deleted: true, revision: nextRevision };
    });
  }

  /**
   * Enqueues an asynchronous background ZIP unpack job on the server container.
   * Returns immediately (202 Accepted) while unpacking runs out-of-band.
   */
  public async enqueueZipSync(
    zipBytes: Uint8Array,
    mode: 'replace' | 'merge',
    vaultName?: string,
  ): Promise<SyncJobStatus> {
    await this.ensureInitialized();

    const jobId = randomUUID();
    const now = Date.now();
    const job: SyncJobStatus = {
      jobId,
      kind: 'zip',
      mode,
      status: 'queued',
      processed: 0,
      total: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.jobs.set(jobId, job);

    // Keep job history bounded
    if (this.jobs.size > 100) {
      const oldestKey = this.jobs.keys().next().value;
      if (oldestKey) this.jobs.delete(oldestKey);
    }

    // Run unpacking asynchronously in the background
    setTimeout(() => {
      void this.runSerialized(async () => {
        job.status = 'processing';
        job.updatedAt = Date.now();

        try {
          const zip = await JSZip.loadAsync(zipBytes);
          const validEntries = Object.values(zip.files).filter(
            (entry) => !entry.dir && !shouldIgnoreEntry(entry.name),
          );

          const rawPaths = validEntries.map((e) => normalizeVaultPath(e.name));
          const commonPrefix = stripCommonRoot(rawPaths);

          job.total = validEntries.length;
          job.updatedAt = Date.now();

          if (mode === 'replace') {
            await this.clearVaultFiles();
          }

          for (let i = 0; i < validEntries.length; i++) {
            const entry = validEntries[i];
            const raw = rawPaths[i];
            const cleanPath =
              commonPrefix && raw.startsWith(commonPrefix) ? raw.slice(commonPrefix.length) : raw;

            if (!isSafeVaultPath(cleanPath)) continue;

            const abs = this.resolveAbsolute(cleanPath);
            await fs.mkdir(path.dirname(abs), { recursive: true });
            const contentBuf = await entry.async('uint8array');
            await fs.writeFile(abs, contentBuf);

            job.processed = i + 1;
            job.currentFile = cleanPath;
            job.updatedAt = Date.now();
          }

          const updatedManifest = await this.rebuildManifest(
            true,
            mode === 'replace' && vaultName ? vaultName : undefined,
          );

          job.status = 'completed';
          job.revision = updatedManifest.revision;
          job.updatedAt = Date.now();

          this.emit({
            type: 'vault-updated',
            revision: updatedManifest.revision,
            vaultName: updatedManifest.vaultName,
            totalFiles: updatedManifest.totalFiles,
            jobId,
            timestamp: Date.now(),
          });
        } catch (err) {
          job.status = 'failed';
          job.error = err instanceof Error ? err.message : 'Error descomprimiendo ZIP en servidor';
          job.updatedAt = Date.now();
        }
      });
    }, 0);

    return { ...job };
  }

  public async exportZipBytes(): Promise<Uint8Array> {
    await this.ensureInitialized();
    const zip = new JSZip();

    for (const file of this.manifest.files) {
      const abs = this.resolveAbsolute(file.path);
      try {
        const data = await fs.readFile(abs);
        zip.file(file.path, data);
      } catch {
        // Skip files removed concurrently
      }
    }

    return zip.generateAsync({
      type: 'uint8array',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    });
  }
}
