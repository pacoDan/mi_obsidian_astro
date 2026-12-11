import JSZip from 'jszip';

export interface ZipUnpackRequest {
  type: 'unpack';
  id: string;
  buffer: ArrayBuffer;
}

export interface ZipPackItem {
  path: string;
  content?: string;
  buffer?: ArrayBuffer;
}

export interface ZipPackRequest {
  type: 'pack';
  id: string;
  items: ZipPackItem[];
}

export interface UnpackedEntry {
  path: string;
  isText: boolean;
  content?: string;
  buffer?: ArrayBuffer;
  size: number;
  updatedAt: number;
}

export type WorkerResponse =
  | { type: 'progress'; id: string; current: number; total: number; file: string }
  | { type: 'unpacked'; id: string; entries: UnpackedEntry[] }
  | { type: 'packed'; id: string; buffer: ArrayBuffer }
  | { type: 'error'; id: string; message: string };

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

function shouldIgnore(path: string): boolean {
  const normalized = path.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.endsWith('/')) return true;
  if (normalized.startsWith('__MACOSX/') || normalized.includes('/__MACOSX/')) return true;
  const base = normalized.split('/').pop() ?? '';
  if (base === '.DS_Store' || base === 'Thumbs.db') return true;
  if (normalized.split('/').some((seg) => seg === '.git' || seg === 'node_modules')) return true;
  return false;
}

function stripCommonRoot(paths: string[]): string {
  if (paths.length === 0) return '';
  const firstSegments = paths.map((p) => p.split('/')[0]);
  const candidate = firstSegments[0];
  const allHaveSubpath = paths.every((p) => p.includes('/') && p.startsWith(`${candidate}/`));
  return allHaveSubpath ? `${candidate}/` : '';
}

self.onmessage = async (event: MessageEvent<ZipUnpackRequest | ZipPackRequest>) => {
  const req = event.data;

  try {
    if (req.type === 'unpack') {
      const zip = await JSZip.loadAsync(req.buffer);
      const validFiles = Object.values(zip.files).filter(
        (entry) => !entry.dir && !shouldIgnore(entry.name),
      );

      const rawPaths = validFiles.map((e) => e.name.replace(/\\/g, '/').replace(/^\/+/, ''));
      const prefixToStrip = stripCommonRoot(rawPaths);

      const entries: UnpackedEntry[] = [];
      const transferables: Transferable[] = [];
      const total = validFiles.length;

      for (let i = 0; i < total; i++) {
        const fileObj = validFiles[i];
        const raw = rawPaths[i];
        const cleanPath = prefixToStrip && raw.startsWith(prefixToStrip)
          ? raw.slice(prefixToStrip.length)
          : raw;

        const ext = cleanPath.includes('.') ? cleanPath.split('.').pop()!.toLowerCase() : '';
        const isText = TEXT_EXTENSIONS.has(ext);

        if (isText) {
          const text = await fileObj.async('string');
          entries.push({
            path: cleanPath,
            isText: true,
            content: text,
            size: new TextEncoder().encode(text).byteLength,
            updatedAt: fileObj.date ? fileObj.date.getTime() : Date.now(),
          });
        } else {
          const ab = await fileObj.async('arraybuffer');
          transferables.push(ab);
          entries.push({
            path: cleanPath,
            isText: false,
            buffer: ab,
            size: ab.byteLength,
            updatedAt: fileObj.date ? fileObj.date.getTime() : Date.now(),
          });
        }

        if (i % 5 === 0 || i === total - 1) {
          const progressMsg: WorkerResponse = {
            type: 'progress',
            id: req.id,
            current: i + 1,
            total,
            file: cleanPath,
          };
          self.postMessage(progressMsg);
        }
      }

      const doneMsg: WorkerResponse = { type: 'unpacked', id: req.id, entries };
      self.postMessage(doneMsg, transferables);
    } else if (req.type === 'pack') {
      const zip = new JSZip();
      const total = req.items.length;

      for (let i = 0; i < total; i++) {
        const item = req.items[i];
        if (typeof item.content === 'string') {
          zip.file(item.path, item.content);
        } else if (item.buffer) {
          zip.file(item.path, item.buffer);
        }
        if (i % 10 === 0 || i === total - 1) {
          self.postMessage({
            type: 'progress',
            id: req.id,
            current: i + 1,
            total,
            file: item.path,
          } satisfies WorkerResponse);
        }
      }

      const buffer = await zip.generateAsync({
        type: 'arraybuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      const doneMsg: WorkerResponse = { type: 'packed', id: req.id, buffer };
      self.postMessage(doneMsg, [buffer]);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error procesando archivo ZIP';
    self.postMessage({ type: 'error', id: req.id, message } satisfies WorkerResponse);
  }
};
