import type { IncomingMessage, ServerResponse } from 'node:http';
import * as path from 'node:path';
import type { Plugin } from 'vite';
import { handleApiRequest } from './apiHandler';
import { VaultStore } from './vaultStore';

async function readNodeRequestBody(req: IncomingMessage): Promise<Buffer | undefined> {
  const method = (req.method ?? 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD') return undefined;

  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks);
}

function attachMiddleware(
  middlewares: {
    use: (
      handler: (req: IncomingMessage, res: ServerResponse, next: () => void) => void,
    ) => void;
  },
  store: VaultStore,
): void {
  middlewares.use((req, res, next) => {
    const rawUrl = req.url ?? '/';
    if (!rawUrl.startsWith('/api/')) {
      next();
      return;
    }

    void (async () => {
      try {
        const host = req.headers.host ?? 'localhost';
        const fullUrl = `http://${host}${rawUrl}`;
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) {
          if (typeof v === 'string') headers.set(k, v);
          else if (Array.isArray(v)) headers.set(k, v.join(', '));
        }

        const controller = new AbortController();
        req.on('close', () => controller.abort());

        const bodyBuf = await readNodeRequestBody(req);
        let bodyInit: ArrayBuffer | undefined;
        if (bodyBuf && bodyBuf.byteLength > 0) {
          const copy = new Uint8Array(bodyBuf.byteLength);
          copy.set(bodyBuf);
          bodyInit = copy.buffer;
        }
        const webReq = new Request(fullUrl, {
          method: req.method ?? 'GET',
          headers,
          body: bodyInit,
          signal: controller.signal,
        });

        const webRes = await handleApiRequest(webReq, store);
        res.statusCode = webRes.status;
        webRes.headers.forEach((value, key) => {
          res.setHeader(key, value);
        });

        if (!webRes.body) {
          res.end();
          return;
        }

        const reader = webRes.body.getReader();
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) res.write(value);
          }
        } catch {
          // Client closed stream (e.g. SSE disconnect)
        } finally {
          res.end();
        }
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(
          JSON.stringify({
            error: err instanceof Error ? err.message : 'Error en servidor monolítico dev',
          }),
        );
      }
    })();
  });
}

export function monolithApiPlugin(vaultDir?: string): Plugin {
  const resolvedDir = path.resolve(vaultDir ?? process.env.VAULT_DIR ?? './vault-data');
  const store = new VaultStore(resolvedDir);

  return {
    name: 'rekomendashi-monolith-api',
    configureServer(server) {
      attachMiddleware(server.middlewares, store);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares, store);
    },
  };
}
