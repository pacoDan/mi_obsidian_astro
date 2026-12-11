import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import JSZip from 'jszip';
import { handleApiRequest } from '../../server/apiHandler';
import { isSafeVaultPath, VaultStore } from '../../server/vaultStore';

describe('Monolithic Server VaultStore & Async Sync API', () => {
  let tempDir: string;
  let store: VaultStore;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rekomendashi-sync-test-'));
    store = new VaultStore(tempDir);
    await store.ensureInitialized();
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  test('blocks unsafe path traversal attempts', () => {
    expect(isSafeVaultPath('../etc/passwd')).toBe(false);
    expect(isSafeVaultPath('docs/../../secret.md')).toBe(false);
    expect(isSafeVaultPath('C:\\Windows\\win.ini')).toBe(false);
    expect(isSafeVaultPath('docs/arquitectura/nota.md')).toBe(true);
    expect(isSafeVaultPath('carpeta con espacios/sub/guía.pdf')).toBe(true);
  });

  test('accepts POST /api/v1/vault/sync/zip asynchronously (202) and unpacks into server dir', async () => {
    const zip = new JSZip();
    zip.file('mi-vault/README.md', '# Inicio\n\nContenido compartido.');
    zip.file('mi-vault/docs/anidada/arquitectura.md', '# Arquitectura\n\n## Sync\nHola mundo');
    zip.file('mi-vault/docs/media/manual.pdf', new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]));
    const zipBytes = await zip.generateAsync({ type: 'arraybuffer' });

    const req = new Request(
      'http://localhost/api/v1/vault/sync/zip?mode=replace&vaultName=ApuntesCompartidos',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/zip' },
        body: zipBytes,
      },
    );

    const res = await handleApiRequest(req, store);
    expect(res.status).toBe(202);
    const accepted = (await res.json()) as { jobId: string; status: string; statusUrl: string };
    expect(accepted.jobId).toBeTruthy();
    expect(accepted.status).toBe('queued');

    // Poll async job until completed
    let jobStatus = accepted.status;
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 25));
      const pollRes = await handleApiRequest(
        new Request(`http://localhost${accepted.statusUrl}`),
        store,
      );
      expect(pollRes.status).toBe(200);
      const job = (await pollRes.json()) as { status: string; processed: number; total: number };
      jobStatus = job.status;
      if (jobStatus === 'completed') {
        expect(job.processed).toBe(3);
        expect(job.total).toBe(3);
        break;
      }
    }
    expect(jobStatus).toBe('completed');

    // Verify files exist physically on the server filesystem (common root stripped)
    const readmeOnDisk = await fs.readFile(path.join(tempDir, 'README.md'), 'utf-8');
    expect(readmeOnDisk).toContain('Contenido compartido');

    const nestedOnDisk = await fs.readFile(
      path.join(tempDir, 'docs', 'anidada', 'arquitectura.md'),
      'utf-8',
    );
    expect(nestedOnDisk).toContain('## Sync');

    // Verify manifest reflects vaultName and headings
    const manifestRes = await handleApiRequest(
      new Request('http://localhost/api/v1/vault/manifest'),
      store,
    );
    expect(manifestRes.status).toBe(200);
    const etag = manifestRes.headers.get('etag');
    expect(etag).toBeTruthy();

    const manifest = (await manifestRes.json()) as {
      vaultName: string;
      totalFiles: number;
      files: Array<{ path: string; category: string; sha256: string }>;
    };
    expect(manifest.vaultName).toBe('ApuntesCompartidos');
    expect(manifest.totalFiles).toBe(3);
    expect(manifest.files.map((f) => f.path)).toContain('docs/anidada/arquitectura.md');

    // Verify conditional ETag returns 304 Not Modified
    const cachedRes = await handleApiRequest(
      new Request('http://localhost/api/v1/vault/manifest', {
        headers: { 'If-None-Match': etag! },
      }),
      store,
    );
    expect(cachedRes.status).toBe(304);
  });

  test('supports PUT/GET/Range/batch/export for multi-user edits and background prefetch', async () => {
    const putRes = await handleApiRequest(
      new Request('http://localhost/api/v1/files/docs/notas/compartida.md', {
        method: 'PUT',
        headers: { 'Content-Type': 'text/markdown' },
        body: '# Nota Compartida\n\nEditada desde el navegador.',
      }),
      store,
    );
    expect(putRes.status).toBe(200);

    // Binary file for Range + base64 batch test
    const putPdf = await handleApiRequest(
      new Request('http://localhost/api/v1/files/docs/guia%20final.pdf', {
        method: 'PUT',
        body: new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
      }),
      store,
    );
    expect(putPdf.status).toBe(200);

    // Range request (206 Partial Content)
    const rangeRes = await handleApiRequest(
      new Request('http://localhost/api/v1/files/docs/guia%20final.pdf', {
        headers: { Range: 'bytes=2-5' },
      }),
      store,
    );
    expect(rangeRes.status).toBe(206);
    expect(new Uint8Array(await rangeRes.arrayBuffer())).toEqual(new Uint8Array([2, 3, 4, 5]));

    // Background batch download endpoint
    const batchRes = await handleApiRequest(
      new Request('http://localhost/api/v1/files/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paths: ['docs/notas/compartida.md', 'docs/guia final.pdf'],
        }),
      }),
      store,
    );
    expect(batchRes.status).toBe(200);
    const batchData = (await batchRes.json()) as {
      files: Array<{ path: string; encoding: string; data: string }>;
    };
    expect(batchData.files.length).toBe(2);
    const mdItem = batchData.files.find((f) => f.path === 'docs/notas/compartida.md');
    const pdfItem = batchData.files.find((f) => f.path === 'docs/guia final.pdf');
    expect(mdItem?.encoding).toBe('utf8');
    expect(mdItem?.data).toContain('Editada desde el navegador');
    expect(pdfItem?.encoding).toBe('base64');

    // Export server vault back as ZIP
    const exportRes = await handleApiRequest(
      new Request('http://localhost/api/v1/vault/export'),
      store,
    );
    expect(exportRes.status).toBe(200);
    const exportedZip = await JSZip.loadAsync(await exportRes.arrayBuffer());
    expect(await exportedZip.file('docs/notas/compartida.md')?.async('string')).toContain(
      'Nota Compartida',
    );
  });
});
