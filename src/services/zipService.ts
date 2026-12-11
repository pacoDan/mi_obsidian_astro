import { buildVaultFileRecord, classifyFile, getExtension, normalizePath } from '../db/vaultDb';
import type { VaultFile } from '../types/vault';
import type { UnpackedEntry, WorkerResponse, ZipPackItem } from '../workers/zipWorker';

export interface ZipProgress {
  current: number;
  total: number;
  file: string;
}

let sharedWorker: Worker | null = null;

function getZipWorker(): Worker {
  if (!sharedWorker) {
    sharedWorker = new Worker(new URL('../workers/zipWorker.ts', import.meta.url), {
      type: 'module',
    });
  }
  return sharedWorker;
}

export async function unpackZipFile(
  file: File,
  onProgress?: (p: ZipProgress) => void,
): Promise<VaultFile[]> {
  const buffer = await file.arrayBuffer();
  const id = crypto.randomUUID();
  const worker = getZipWorker();

  const entries = await new Promise<UnpackedEntry[]>((resolve, reject) => {
    const handleMessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      if (msg.id !== id) return;
      if (msg.type === 'progress') {
        onProgress?.({ current: msg.current, total: msg.total, file: msg.file });
      } else if (msg.type === 'unpacked') {
        worker.removeEventListener('message', handleMessage);
        resolve(msg.entries);
      } else if (msg.type === 'error') {
        worker.removeEventListener('message', handleMessage);
        reject(new Error(msg.message));
      }
    };
    worker.addEventListener('message', handleMessage);
    worker.postMessage({ type: 'unpack', id, buffer }, [buffer]);
  });

  return entries.map((entry) => {
    const ext = getExtension(entry.path);
    const { mimeType } = classifyFile(ext);
    return buildVaultFileRecord({
      path: entry.path,
      content: entry.isText ? entry.content : undefined,
      blob: !entry.isText && entry.buffer ? new Blob([entry.buffer], { type: mimeType }) : undefined,
      size: entry.size,
      updatedAt: entry.updatedAt,
    });
  });
}

export async function importFileList(
  fileList: FileList | File[],
  onProgress?: (p: ZipProgress) => void,
): Promise<VaultFile[]> {
  const files = Array.from(fileList).filter((f) => {
    const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
    if (rel.includes('/.git/') || rel.includes('/node_modules/')) return false;
    if (f.name === '.DS_Store' || f.name === 'Thumbs.db') return false;
    return true;
  });

  // Strip common top-level directory if picking a folder
  const relPaths = files.map((f) =>
    normalizePath((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name),
  );
  let commonPrefix = '';
  if (relPaths.length > 0 && relPaths.every((p) => p.includes('/'))) {
    const candidate = relPaths[0].split('/')[0];
    if (relPaths.every((p) => p.startsWith(`${candidate}/`))) {
      commonPrefix = `${candidate}/`;
    }
  }

  const records: VaultFile[] = [];
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const cleanPath = commonPrefix ? relPaths[i].slice(commonPrefix.length) : relPaths[i];
    const ext = getExtension(cleanPath);
    const { category, mimeType } = classifyFile(ext);
    const isText = category === 'markdown' || category === 'code' || category === 'text';

    if (isText) {
      const text = await file.text();
      records.push(
        buildVaultFileRecord({
          path: cleanPath,
          content: text,
          size: file.size,
          updatedAt: file.lastModified || Date.now(),
        }),
      );
    } else {
      const ab = await file.arrayBuffer();
      records.push(
        buildVaultFileRecord({
          path: cleanPath,
          blob: new Blob([ab], { type: file.type || mimeType }),
          size: file.size,
          updatedAt: file.lastModified || Date.now(),
        }),
      );
    }

    onProgress?.({ current: i + 1, total: files.length, file: cleanPath });
  }

  return records;
}

export async function packVaultToZipBlob(
  files: VaultFile[],
  onProgress?: (p: ZipProgress) => void,
): Promise<Blob> {
  const id = crypto.randomUUID();
  const worker = getZipWorker();
  const items: ZipPackItem[] = [];
  const transferables: Transferable[] = [];

  for (const file of files) {
    if (typeof file.content === 'string') {
      items.push({ path: file.path, content: file.content });
    } else if (file.blob) {
      const ab = await file.blob.arrayBuffer();
      transferables.push(ab);
      items.push({ path: file.path, buffer: ab });
    }
  }

  const zipBuffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const handleMessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      if (msg.id !== id) return;
      if (msg.type === 'progress') {
        onProgress?.({ current: msg.current, total: msg.total, file: msg.file });
      } else if (msg.type === 'packed') {
        worker.removeEventListener('message', handleMessage);
        resolve(msg.buffer);
      } else if (msg.type === 'error') {
        worker.removeEventListener('message', handleMessage);
        reject(new Error(msg.message));
      }
    };
    worker.addEventListener('message', handleMessage);
    worker.postMessage({ type: 'pack', id, items }, transferables);
  });

  return new Blob([zipBuffer], { type: 'application/zip' });
}

export async function exportVaultToZip(
  files: VaultFile[],
  vaultName = 'rekomendashi-vault',
  onProgress?: (p: ZipProgress) => void,
): Promise<void> {
  const blob = await packVaultToZipBlob(files, onProgress);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = vaultName
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-|-$/g, '') || 'rekomendashi-vault';
  a.href = url;
  a.download = `${safeName}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
