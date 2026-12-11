import { buildVaultFileRecord, db, getAppSettings, updateAppSettings } from '../db/vaultDb';
import type { SyncQueueItem, SyncState, VaultFile } from '../types/vault';
import { encodeFilePath } from './router';
import { packVaultToZipBlob } from './zipService';

interface ServerManifestFile {
  path: string;
  name: string;
  folder: string;
  ext: string;
  category: VaultFile['category'];
  mimeType: string;
  size: number;
  sha256: string;
  updatedAt: number;
  title: string;
  headings: VaultFile['headings'];
  wordCount: number;
}

interface ServerManifest {
  revision: string;
  vaultName: string;
  updatedAt: number;
  totalFiles: number;
  files: ServerManifestFile[];
}

interface ServerSyncJob {
  jobId: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  processed: number;
  total: number;
  currentFile?: string;
  revision?: string;
  error?: string;
}

interface BatchFilePayload {
  path: string;
  sha256: string;
  mimeType: string;
  size: number;
  updatedAt: number;
  encoding: 'utf8' | 'base64';
  data: string;
}

type SyncListener = (state: SyncState) => void;

const BATCH_SIZE = 8;

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function isJsonResponse(res: Response): boolean {
  const ct = res.headers.get('content-type') ?? '';
  return ct.includes('application/json');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class VaultSyncService {
  private state: SyncState = {
    phase: 'idle',
    pendingCount: 0,
    progressCurrent: 0,
    progressTotal: 0,
    message: 'Local IndexedDB',
    serverRevision: null,
    lastSyncedAt: null,
    serverAvailable: false,
  };

  private listeners = new Set<SyncListener>();
  private flushInFlight: Promise<boolean> | null = null;
  private pullInFlight: Promise<boolean> | null = null;
  private eventSource: EventSource | null = null;
  private onFilesChangedCb: (() => void) | null = null;
  private onSettingsChangedCb: ((vaultName: string, revision: string) => void) | null = null;

  public getState(): SyncState {
    return { ...this.state };
  }

  public subscribe(listener: SyncListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public setCallbacks(callbacks: {
    onFilesChanged?: () => void;
    onSettingsChanged?: (vaultName: string, revision: string) => void;
  }): void {
    this.onFilesChangedCb = callbacks.onFilesChanged ?? null;
    this.onSettingsChangedCb = callbacks.onSettingsChanged ?? null;
  }

  private patchState(patch: Partial<SyncState>): void {
    this.state = { ...this.state, ...patch };
    const snapshot = this.getState();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  private async refreshPendingCount(): Promise<number> {
    const count = await db.syncQueue.count();
    this.patchState({ pendingCount: count });
    return count;
  }

  /**
   * Enqueues a ZIP blob to be asynchronously uploaded & unpacked on the server container.
   * Returns immediately so local browser reading is never blocked.
   */
  public async enqueueZipSync(
    zipBlob: Blob,
    mode: 'replace' | 'merge',
    vaultName?: string,
  ): Promise<void> {
    if (mode === 'replace') {
      await db.syncQueue.clear();
    }

    const item: SyncQueueItem = {
      id: crypto.randomUUID(),
      kind: 'zip',
      mode,
      vaultName,
      blob: zipBlob,
      createdAt: Date.now(),
      retries: 0,
    };

    await db.syncQueue.put(item);
    const pendingCount = await this.refreshPendingCount();

    this.patchState({
      phase: navigator.onLine ? 'uploading' : 'offline',
      pendingCount,
      message: navigator.onLine
        ? 'Sincronizando ZIP con el servidor en 2do plano…'
        : 'ZIP en cola (se sincronizará al reconectar)',
    });

    // Fire-and-forget asynchronous background flush
    if (navigator.onLine) {
      void this.flushQueue();
    }
  }

  /**
   * Packs locally imported folder / loose files into a ZIP in Web Worker
   * and enqueues asynchronous server sync in the background.
   */
  public enqueueFilesSyncInBackground(
    files: VaultFile[],
    mode: 'replace' | 'merge',
    vaultName?: string,
  ): void {
    if (files.length === 0) return;

    this.patchState({
      phase: 'uploading',
      message: 'Empaquetando archivos para sync en 2do plano…',
    });

    void packVaultToZipBlob(files)
      .then((zipBlob) => this.enqueueZipSync(zipBlob, mode, vaultName))
      .catch((err) => {
        this.patchState({
          phase: 'error',
          message: err instanceof Error ? err.message : 'Error preparando sync al servidor',
        });
      });
  }

  /**
   * Enqueues an edited or newly created Markdown file to sync asynchronously to the server.
   */
  public async enqueueFilePut(path: string, content: string): Promise<void> {
    const existing = await db.syncQueue
      .where('path')
      .equals(path)
      .filter((item) => item.kind === 'file-put')
      .toArray();

    for (const old of existing) {
      await db.syncQueue.delete(old.id);
    }

    const item: SyncQueueItem = {
      id: crypto.randomUUID(),
      kind: 'file-put',
      path,
      content,
      createdAt: Date.now(),
      retries: 0,
    };

    await db.syncQueue.put(item);
    const pendingCount = await this.refreshPendingCount();

    this.patchState({
      phase: navigator.onLine ? 'uploading' : 'offline',
      pendingCount,
      message: navigator.onLine
        ? `Sincronizando ${path} con el servidor…`
        : `${path} guardado local (sync pendiente)`,
    });

    if (navigator.onLine) {
      void this.flushQueue();
    }
  }

  /**
   * Flushes all queued uploads (ZIPs and edited notes) asynchronously to the server.
   */
  public flushQueue(): Promise<boolean> {
    if (this.flushInFlight) return this.flushInFlight;
    this.flushInFlight = this.flushQueueInternal().finally(() => {
      this.flushInFlight = null;
    });
    return this.flushInFlight;
  }

  private async flushQueueInternal(): Promise<boolean> {
    const items = await db.syncQueue.orderBy('createdAt').toArray();
    if (items.length === 0) {
      await this.refreshPendingCount();
      return true;
    }

    if (!navigator.onLine) {
      this.patchState({
        phase: 'offline',
        pendingCount: items.length,
        message: `Offline (${items.length} pendiente${items.length === 1 ? '' : 's'})`,
      });
      return false;
    }

    for (const item of items) {
      try {
        if (item.kind === 'zip' && item.blob) {
          await this.pushZipItem(item);
        } else if (item.kind === 'file-put' && item.path && typeof item.content === 'string') {
          await this.pushFilePutItem(item);
        }
        await db.syncQueue.delete(item.id);
        await this.refreshPendingCount();
      } catch (err) {
        if (err instanceof ServerUnavailableError) {
          this.patchState({
            phase: 'local-only',
            serverAvailable: false,
            pendingCount: items.length,
            message: 'Solo navegador (servidor sin API de sync)',
          });
          return false;
        }

        const msg = err instanceof Error ? err.message : 'Error de red al sincronizar';
        await db.syncQueue.update(item.id, {
          retries: item.retries + 1,
          lastError: msg,
        });

        this.patchState({
          phase: navigator.onLine ? 'pending' : 'offline',
          pendingCount: await db.syncQueue.count(),
          message: navigator.onLine ? `Sync pendiente: ${msg}` : 'Offline (sync en cola)',
        });
        return false;
      }
    }

    const now = Date.now();
    this.patchState({
      phase: 'synced',
      pendingCount: 0,
      progressCurrent: 0,
      progressTotal: 0,
      serverAvailable: true,
      lastSyncedAt: now,
      message: 'Sincronizado con el servidor',
    });
    return true;
  }

  private async pushZipItem(item: SyncQueueItem): Promise<void> {
    if (!item.blob) return;

    this.patchState({
      phase: 'uploading',
      progressCurrent: 0,
      progressTotal: 1,
      message: 'Subiendo .ZIP al servidor en 2do plano…',
    });

    const qs = new URLSearchParams();
    qs.set('mode', item.mode ?? 'replace');
    if (item.vaultName) qs.set('vaultName', item.vaultName);

    const res = await fetch(`/api/v1/vault/sync/zip?${qs.toString()}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/zip',
      },
      body: item.blob,
    });

    if (res.status === 404 || (res.ok && !isJsonResponse(res))) {
      throw new ServerUnavailableError();
    }

    if (!res.ok) {
      throw new Error(`Servidor respondió ${res.status}`);
    }

    const accepted = (await res.json()) as ServerSyncJob & { statusUrl?: string };
    const statusUrl = accepted.statusUrl || `/api/v1/sync/jobs/${accepted.jobId}`;

    this.patchState({
      phase: 'server-unpacking',
      serverAvailable: true,
      progressCurrent: accepted.processed ?? 0,
      progressTotal: accepted.total ?? 0,
      message: 'Servidor descomprimiendo .ZIP en 2do plano…',
    });

    // Poll async job status until server finishes unpacking into VAULT_DIR
    let finalRevision = accepted.revision ?? null;
    for (let attempt = 0; attempt < 600; attempt++) {
      await sleep(250);
      const pollRes = await fetch(statusUrl, { cache: 'no-store' });
      if (!pollRes.ok) {
        throw new Error(`Error consultando job (${pollRes.status})`);
      }
      const job = (await pollRes.json()) as ServerSyncJob;

      this.patchState({
        phase: 'server-unpacking',
        progressCurrent: job.processed,
        progressTotal: job.total,
        message:
          job.total > 0
            ? `Servidor descomprimiendo ${job.processed}/${job.total}…`
            : 'Servidor descomprimiendo .ZIP…',
      });

      if (job.status === 'completed') {
        finalRevision = job.revision ?? finalRevision;
        break;
      }
      if (job.status === 'failed') {
        throw new Error(job.error || 'Fallo al descomprimir .ZIP en servidor');
      }
    }

    // Stamp local IndexedDB files with server SHA-256 hashes from manifest so future pulls are zero-cost
    await this.stampLocalHashesFromServer(finalRevision);
  }

  private async pushFilePutItem(item: SyncQueueItem): Promise<void> {
    if (!item.path || typeof item.content !== 'string') return;

    this.patchState({
      phase: 'uploading',
      message: `Sincronizando ${item.path}…`,
    });

    const url = `/api/v1/files/${encodeFilePath(item.path)}`;
    const res = await fetch(url, {
      method: 'PUT',
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
      },
      body: item.content,
    });

    if (res.status === 404 || (res.ok && !isJsonResponse(res))) {
      throw new ServerUnavailableError();
    }
    if (!res.ok) {
      throw new Error(`Error guardando archivo (${res.status})`);
    }

    const payload = (await res.json()) as {
      entry?: { sha256?: string; updatedAt?: number };
      revision?: string;
    };

    if (payload.entry?.sha256) {
      const local = await db.files.get(item.path);
      if (local) {
        await db.files.put({
          ...local,
          sha256: payload.entry.sha256,
          updatedAt: payload.entry.updatedAt ?? local.updatedAt,
        });
      }
    }

    if (payload.revision) {
      this.patchState({ serverRevision: payload.revision, serverAvailable: true });
      await updateAppSettings({ serverRevision: payload.revision });
    }
  }

  private async stampLocalHashesFromServer(fallbackRevision: string | null): Promise<void> {
    try {
      const res = await fetch('/api/v1/vault/manifest', { cache: 'no-store' });
      if (!res.ok || !isJsonResponse(res)) return;
      const manifest = (await res.json()) as ServerManifest;
      const shaMap = new Map(manifest.files.map((f) => [f.path, f.sha256]));

      const localFiles = await db.files.toArray();
      const updated: VaultFile[] = [];
      for (const file of localFiles) {
        const sha = shaMap.get(file.path);
        if (sha && file.sha256 !== sha) {
          updated.push({ ...file, sha256: sha });
        }
      }
      if (updated.length > 0) {
        await db.files.bulkPut(updated);
      }

      this.patchState({ serverRevision: manifest.revision });
      await updateAppSettings({ serverRevision: manifest.revision });
    } catch {
      if (fallbackRevision) {
        this.patchState({ serverRevision: fallbackRevision });
        await updateAppSettings({ serverRevision: fallbackRevision });
      }
    }
  }

  /**
   * Synchronizes with the server on startup, reconnection, manual click, or SSE remote update:
   * 1) Flushes any pending local uploads first.
   * 2) Fetches server manifest and downloads priority document first, then remaining files in background batches.
   */
  public syncWithServer(options?: { priorityPath?: string | null }): Promise<boolean> {
    if (this.pullInFlight) return this.pullInFlight;
    this.pullInFlight = this.syncWithServerInternal(options).finally(() => {
      this.pullInFlight = null;
    });
    return this.pullInFlight;
  }

  private async syncWithServerInternal(options?: { priorityPath?: string | null }): Promise<boolean> {
    const pendingCount = await this.refreshPendingCount();

    if (!navigator.onLine) {
      this.patchState({
        phase: 'offline',
        pendingCount,
        message: pendingCount > 0 ? `Offline (${pendingCount} pendiente)` : 'Modo Offline',
      });
      return false;
    }

    // 1. Push any queued local uploads first
    if (pendingCount > 0) {
      const flushed = await this.flushQueue();
      if (!flushed) return false;
    }

    this.patchState({
      phase: 'checking',
      message: 'Comprobando cambios en servidor…',
    });

    let manifest: ServerManifest;
    try {
      const res = await fetch('/api/v1/vault/manifest', { cache: 'no-store' });
      if (res.status === 404 || (res.ok && !isJsonResponse(res))) {
        this.patchState({
          phase: 'local-only',
          serverAvailable: false,
          message: 'Solo navegador (sin servidor API)',
        });
        return false;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      manifest = (await res.json()) as ServerManifest;
    } catch {
      this.patchState({
        phase: navigator.onLine ? 'local-only' : 'offline',
        serverAvailable: false,
        message: navigator.onLine ? 'Servidor no disponible (modo local)' : 'Modo Offline',
      });
      return false;
    }

    this.patchState({ serverAvailable: true });

    // Server has no files yet — keep local browser vault intact (demo or local)
    if (manifest.files.length === 0) {
      this.patchState({
        phase: 'synced',
        serverRevision: manifest.revision,
        lastSyncedAt: Date.now(),
        message: 'Servidor listo (sube un .ZIP para compartir)',
      });
      return true;
    }

    const localFiles = await db.files.toArray();
    const localMap = new Map(localFiles.map((f) => [f.path, f]));
    const serverPaths = new Set(manifest.files.map((f) => f.path));

    // Delete local files removed on server (skip if somehow queued)
    const pendingItems = await db.syncQueue.toArray();
    const pendingPaths = new Set(pendingItems.map((p) => p.path).filter(Boolean) as string[]);
    const toDelete = localFiles
      .filter((f) => !serverPaths.has(f.path) && !pendingPaths.has(f.path))
      .map((f) => f.path);

    if (toDelete.length > 0) {
      await db.files.bulkDelete(toDelete);
      this.onFilesChangedCb?.();
    }

    // Find missing or outdated files compared by SHA-256
    const missingEntries = manifest.files.filter((remote) => {
      const local = localMap.get(remote.path);
      if (!local) return true;
      if (local.sha256 && local.sha256 === remote.sha256) return false;
      return true;
    });

    if (missingEntries.length === 0) {
      const settings = await getAppSettings();
      if (
        settings.vaultName !== manifest.vaultName ||
        settings.serverRevision !== manifest.revision
      ) {
        await updateAppSettings({
          vaultName: manifest.vaultName,
          serverRevision: manifest.revision,
        });
        this.onSettingsChangedCb?.(manifest.vaultName, manifest.revision);
      }

      this.patchState({
        phase: 'synced',
        serverRevision: manifest.revision,
        lastSyncedAt: Date.now(),
        progressCurrent: 0,
        progressTotal: 0,
        message: 'Sincronizado con el servidor',
      });
      return true;
    }

    // Prioritize current document or README.md first so reading is immediate, then download rest in background
    const priorityIdx = missingEntries.findIndex(
      (f) =>
        (options?.priorityPath && f.path === options.priorityPath) ||
        f.path.toLowerCase() === 'readme.md' ||
        f.path.toLowerCase() === 'index.md',
    );
    const ordered = [...missingEntries];
    if (priorityIdx > 0) {
      const [first] = ordered.splice(priorityIdx, 1);
      ordered.unshift(first);
    }

    const totalToDownload = ordered.length;
    let downloaded = 0;

    this.patchState({
      phase: 'downloading',
      progressCurrent: 0,
      progressTotal: totalToDownload,
      message: `Descargando 2do plano 0/${totalToDownload}…`,
    });

    // Fetch first priority document immediately (batch of 1) for instant render
    const chunks: ServerManifestFile[][] = [[ordered[0]]];
    for (let i = 1; i < ordered.length; i += BATCH_SIZE) {
      chunks.push(ordered.slice(i, i + BATCH_SIZE));
    }

    for (const chunk of chunks) {
      const batchRes = await fetch('/api/v1/files/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths: chunk.map((c) => c.path) }),
      });

      if (!batchRes.ok || !isJsonResponse(batchRes)) {
        this.patchState({
          phase: 'error',
          message: `Error descargando lote (${batchRes.status})`,
        });
        return false;
      }

      const batchData = (await batchRes.json()) as { files: BatchFilePayload[] };
      const records: VaultFile[] = batchData.files.map((item) =>
        buildVaultFileRecord({
          path: item.path,
          content: item.encoding === 'utf8' ? item.data : undefined,
          blob:
            item.encoding === 'base64' ? base64ToBlob(item.data, item.mimeType) : undefined,
          size: item.size,
          updatedAt: item.updatedAt,
          sha256: item.sha256,
        }),
      );

      if (records.length > 0) {
        await db.files.bulkPut(records);
      }

      downloaded += chunk.length;
      this.patchState({
        phase: 'downloading',
        progressCurrent: downloaded,
        progressTotal: totalToDownload,
        message: `Descargando 2do plano ${downloaded}/${totalToDownload}…`,
      });

      this.onFilesChangedCb?.();
    }

    await updateAppSettings({
      vaultName: manifest.vaultName,
      serverRevision: manifest.revision,
    });
    this.onSettingsChangedCb?.(manifest.vaultName, manifest.revision);

    this.patchState({
      phase: 'synced',
      serverRevision: manifest.revision,
      lastSyncedAt: Date.now(),
      progressCurrent: totalToDownload,
      progressTotal: totalToDownload,
      message: 'Sincronizado con el servidor',
    });

    return true;
  }

  /**
   * Subscribes to Server-Sent Events (/api/v1/sync/events) so multi-user / multi-device
   * changes on the server automatically trigger background pull.
   */
  public startRealtimeSync(getPriorityPath: () => string | null): void {
    if (typeof EventSource === 'undefined') return;
    if (this.eventSource) return;

    try {
      const es = new EventSource('/api/v1/sync/events');
      this.eventSource = es;

      es.addEventListener('vault-updated', (event) => {
        try {
          const data = JSON.parse((event as MessageEvent).data) as { revision?: string };
          if (data.revision && data.revision !== this.state.serverRevision) {
            void this.syncWithServer({ priorityPath: getPriorityPath() });
          }
        } catch {
          // ignore malformed SSE payload
        }
      });

      es.onerror = () => {
        // Browser EventSource retries automatically; if offline we stay silent
      };
    } catch {
      // Ignore if SSE unsupported
    }
  }

  public stopRealtimeSync(): void {
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
  }
}

class ServerUnavailableError extends Error {
  constructor() {
    super('API de sincronización no disponible');
  }
}

export const syncService = new VaultSyncService();
