import { isSafeVaultPath, normalizeVaultPath, type VaultStore } from './vaultStore';

const TEXT_CATEGORIES = new Set(['markdown', 'code', 'text']);

function jsonResponse(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-cache',
      ...extraHeaders,
    },
  });
}

function decodeWildcardPath(rawSubpath: string): string {
  return normalizeVaultPath(
    rawSubpath
      .split('/')
      .map((seg) => {
        try {
          return decodeURIComponent(seg);
        } catch {
          return seg;
        }
      })
      .join('/'),
  );
}

function uint8ToBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function parseByteRange(
  rangeHeader: string,
  totalLength: number,
): { start: number; end: number } | null {
  const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
  if (!match) return null;
  const startRaw = match[1];
  const endRaw = match[2];

  let start = startRaw ? Number.parseInt(startRaw, 10) : 0;
  let end = endRaw ? Number.parseInt(endRaw, 10) : totalLength - 1;

  if (!startRaw && endRaw) {
    const suffixLength = Number.parseInt(endRaw, 10);
    start = Math.max(0, totalLength - suffixLength);
    end = totalLength - 1;
  }

  if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || end >= totalLength || start > end) {
    return null;
  }
  return { start, end };
}

export async function handleApiRequest(req: Request, store: VaultStore): Promise<Response> {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;
  const method = req.method.toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, If-None-Match, If-Match, Range',
      },
    });
  }

  try {
    // GET /api/v1/health
    if (pathname === '/api/v1/health' && method === 'GET') {
      const manifest = await store.getManifest();
      return jsonResponse({
        ok: true,
        vaultDir: store.rootDir,
        vaultName: manifest.vaultName,
        revision: manifest.revision,
        totalFiles: manifest.totalFiles,
      });
    }

    // GET /api/v1/vault/manifest
    if (pathname === '/api/v1/vault/manifest' && method === 'GET') {
      const manifest = await store.getManifest();
      const etag = `"${manifest.revision}"`;
      const ifNoneMatch = req.headers.get('if-none-match');
      if (ifNoneMatch && ifNoneMatch.replace(/^W\//, '') === etag) {
        return new Response(null, {
          status: 304,
          headers: { ETag: etag, 'Cache-Control': 'no-cache' },
        });
      }
      return jsonResponse(manifest, 200, { ETag: etag });
    }

    // POST /api/v1/vault/sync/zip?mode=replace|merge&vaultName=...
    if (pathname === '/api/v1/vault/sync/zip' && method === 'POST') {
      const modeParam = url.searchParams.get('mode');
      const mode: 'replace' | 'merge' = modeParam === 'merge' ? 'merge' : 'replace';
      let vaultName = url.searchParams.get('vaultName') ?? undefined;
      let zipBytes: Uint8Array | null = null;

      const contentType = req.headers.get('content-type') ?? '';
      if (contentType.includes('multipart/form-data')) {
        const form = await req.formData();
        const fileField = form.get('file');
        const nameField = form.get('vaultName');
        if (typeof nameField === 'string' && nameField.trim()) {
          vaultName = nameField.trim();
        }
        if (fileField instanceof Blob) {
          zipBytes = new Uint8Array(await fileField.arrayBuffer());
        }
      } else {
        const ab = await req.arrayBuffer();
        if (ab.byteLength > 0) {
          zipBytes = new Uint8Array(ab);
        }
      }

      if (!zipBytes || zipBytes.byteLength === 0) {
        return jsonResponse({ error: 'No se recibió contenido .ZIP válido.' }, 400);
      }

      const job = await store.enqueueZipSync(zipBytes, mode, vaultName);
      return jsonResponse(
        {
          ...job,
          statusUrl: `/api/v1/sync/jobs/${job.jobId}`,
        },
        202,
      );
    }

    // GET /api/v1/sync/jobs/:jobId
    if (pathname.startsWith('/api/v1/sync/jobs/') && method === 'GET') {
      const jobId = pathname.slice('/api/v1/sync/jobs/'.length).trim();
      const job = store.getJob(jobId);
      if (!job) {
        return jsonResponse({ error: 'Job de sincronización no encontrado.' }, 404);
      }
      return jsonResponse(job, 200);
    }

    // GET /api/v1/sync/events (Server-Sent Events for multi-user / multi-device sync)
    if (pathname === '/api/v1/sync/events' && method === 'GET') {
      await store.ensureInitialized();
      const manifest = await store.getManifest();
      const encoder = new TextEncoder();

      let cleanup: (() => void) | null = null;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          const send = (event: string, data: unknown) => {
            controller.enqueue(
              encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
            );
          };

          send('connected', {
            revision: manifest.revision,
            vaultName: manifest.vaultName,
            totalFiles: manifest.totalFiles,
          });

          const unsubscribe = store.subscribe((ev) => {
            send(ev.type, ev);
          });

          const heartbeat = setInterval(() => {
            try {
              controller.enqueue(encoder.encode(': keepalive\n\n'));
            } catch {
              cleanup?.();
            }
          }, 25000);

          cleanup = () => {
            clearInterval(heartbeat);
            unsubscribe();
          };

          req.signal.addEventListener('abort', () => {
            cleanup?.();
            try {
              controller.close();
            } catch {
              // already closed
            }
          });
        },
        cancel() {
          cleanup?.();
        },
      });

      return new Response(stream, {
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        },
      });
    }

    // GET /api/v1/vault/export
    if (pathname === '/api/v1/vault/export' && method === 'GET') {
      const manifest = await store.getManifest();
      const zipBytes = await store.exportZipBytes();
      const safeName =
        manifest.vaultName
          .toLowerCase()
          .replace(/[^a-z0-9-_]+/g, '-')
          .replace(/^-|-$/g, '') || 'rekomendashi-vault';

      return new Response(toArrayBuffer(zipBytes), {
        status: 200,
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${safeName}.zip"`,
          'Content-Length': String(zipBytes.byteLength),
          'Cache-Control': 'no-cache',
        },
      });
    }

    // POST /api/v1/files/batch (background prefetch in batches)
    if (pathname === '/api/v1/files/batch' && method === 'POST') {
      const body = (await req.json().catch(() => null)) as { paths?: unknown } | null;
      if (!body || !Array.isArray(body.paths)) {
        return jsonResponse({ error: 'Se requiere { paths: string[] }.' }, 400);
      }

      const manifest = await store.getManifest();
      const requested = body.paths
        .filter((p): p is string => typeof p === 'string')
        .slice(0, 60);

      const files: Array<{
        path: string;
        sha256: string;
        mimeType: string;
        size: number;
        updatedAt: number;
        encoding: 'utf8' | 'base64';
        data: string;
      }> = [];

      for (const rawPath of requested) {
        const clean = normalizeVaultPath(rawPath);
        if (!isSafeVaultPath(clean)) continue;
        const found = await store.readFile(clean);
        if (!found) continue;

        const isText = TEXT_CATEGORIES.has(found.entry.category);
        files.push({
          path: found.entry.path,
          sha256: found.entry.sha256,
          mimeType: found.entry.mimeType,
          size: found.entry.size,
          updatedAt: found.entry.updatedAt,
          encoding: isText ? 'utf8' : 'base64',
          data: isText
            ? new TextDecoder().decode(found.bytes)
            : uint8ToBase64(found.bytes),
        });
      }

      return jsonResponse({
        revision: manifest.revision,
        vaultName: manifest.vaultName,
        files,
      });
    }

    // /api/v1/files/*filepath
    if (pathname.startsWith('/api/v1/files/')) {
      const rawSubpath = pathname.slice('/api/v1/files/'.length);
      const relPath = decodeWildcardPath(rawSubpath);
      if (!isSafeVaultPath(relPath)) {
        return jsonResponse({ error: 'Ruta de archivo inválida.' }, 400);
      }

      if (method === 'GET') {
        const found = await store.readFile(relPath);
        if (!found) {
          return jsonResponse({ error: `Archivo no encontrado: ${relPath}` }, 404);
        }

        const etag = `"${found.entry.sha256}"`;
        const ifNoneMatch = req.headers.get('if-none-match');
        if (ifNoneMatch && ifNoneMatch.replace(/^W\//, '') === etag) {
          return new Response(null, {
            status: 304,
            headers: { ETag: etag, 'Cache-Control': 'no-cache' },
          });
        }

        const rangeHeader = req.headers.get('range');
        if (rangeHeader) {
          const parsedRange = parseByteRange(rangeHeader, found.bytes.byteLength);
          if (!parsedRange) {
            return new Response(null, {
              status: 416,
              headers: { 'Content-Range': `bytes */${found.bytes.byteLength}` },
            });
          }
          const slice = found.bytes.subarray(parsedRange.start, parsedRange.end + 1);
          return new Response(toArrayBuffer(slice), {
            status: 206,
            headers: {
              'Content-Type': found.entry.mimeType,
              'Content-Length': String(slice.byteLength),
              'Content-Range': `bytes ${parsedRange.start}-${parsedRange.end}/${found.bytes.byteLength}`,
              'Accept-Ranges': 'bytes',
              ETag: etag,
              'Cache-Control': 'no-cache',
            },
          });
        }

        return new Response(toArrayBuffer(found.bytes), {
          status: 200,
          headers: {
            'Content-Type': found.entry.mimeType,
            'Content-Length': String(found.bytes.byteLength),
            'Accept-Ranges': 'bytes',
            ETag: etag,
            'X-Vault-Sha256': found.entry.sha256,
            'Cache-Control': 'no-cache',
          },
        });
      }

      if (method === 'PUT') {
        const ab = await req.arrayBuffer();
        const bytes = new Uint8Array(ab);
        const result = await store.writeFile(relPath, bytes);
        return jsonResponse(result, 200, { ETag: `"${result.entry.sha256}"` });
      }

      if (method === 'DELETE') {
        await store.deleteFile(relPath);
        return new Response(null, { status: 204 });
      }
    }

    return jsonResponse({ error: `Ruta API no encontrada: ${method} ${pathname}` }, 404);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error interno del servidor';
    const status = message.includes('inválida') || message.includes('bloqueado') ? 400 : 500;
    return jsonResponse({ error: message }, status);
  }
}
