import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { handleApiRequest } from './apiHandler';
import { VaultStore } from './vaultStore';

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const prefix = `${flag}=`;
  const inline = process.argv.find((a) => a.startsWith(prefix));
  return inline ? inline.slice(prefix.length) : undefined;
}

const PORT = Number.parseInt(getArg('--port') ?? process.env.PORT ?? '8080', 10);
const HOST = getArg('--host') ?? process.env.HOST ?? '0.0.0.0';
const VAULT_DIR = path.resolve(getArg('--vault') ?? process.env.VAULT_DIR ?? './vault-data');
const DIST_DIR = path.resolve(getArg('--dist') ?? process.env.DIST_DIR ?? './dist');

const STATIC_MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

const store = new VaultStore(VAULT_DIR);

async function serveStatic(pathname: string): Promise<Response> {
  const cleanRel = pathname.replace(/^\/+/, '');
  const candidate = cleanRel ? path.resolve(DIST_DIR, cleanRel) : path.join(DIST_DIR, 'index.html');
  const distRoot = DIST_DIR.endsWith(path.sep) ? DIST_DIR : `${DIST_DIR}${path.sep}`;

  if (candidate.startsWith(distRoot)) {
    try {
      const stat = await fs.stat(candidate);
      if (stat.isFile()) {
        const ext = path.extname(candidate).toLowerCase();
        const isImmutableAsset = cleanRel.startsWith('assets/');
        const cacheControl = isImmutableAsset
          ? 'public, max-age=31536000, immutable'
          : 'no-cache';

        return new Response(Bun.file(candidate), {
          headers: {
            'Content-Type': STATIC_MIME[ext] ?? 'application/octet-stream',
            'Cache-Control': cacheControl,
          },
        });
      }
    } catch {
      // Fall through to SPA fallback
    }
  }

  // SPA fallback to index.html for client-side routes (/view/*, /media/*, /search, /upload, /editor/*)
  const indexPath = path.join(DIST_DIR, 'index.html');
  try {
    await fs.stat(indexPath);
    return new Response(Bun.file(indexPath), {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache',
      },
    });
  } catch {
    return new Response(
      'Build del frontend no encontrado en dist/. Ejecuta "bun run build" primero.',
      { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
    );
  }
}

await store.ensureInitialized();
const initialManifest = await store.getManifest();

const server = Bun.serve({
  hostname: HOST,
  port: PORT,
  idleTimeout: 120,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      return handleApiRequest(req, store);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405 });
    }
    return serveStatic(url.pathname);
  },
});

console.log(
  `[Rekomendashi Monolith] http://${server.hostname}:${server.port} | VAULT_DIR=${VAULT_DIR} (${initialManifest.totalFiles} archivos, rev=${initialManifest.revision})`,
);
