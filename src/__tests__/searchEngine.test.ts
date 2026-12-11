import { describe, expect, test } from 'bun:test';
import { buildVaultFileRecord } from '../db/vaultDb';
import { VaultSearchEngine } from '../services/searchEngine';

describe('FlexSearch VaultSearchEngine', () => {
  const engine = new VaultSearchEngine();
  engine.rebuild([
    buildVaultFileRecord({
      path: 'docs/arquitectura/evaluador.md',
      content: '# Módulo Evaluador Técnico\n\nConecta sincrónicamente por REST con tolerancia offline.',
    }),
    buildVaultFileRecord({
      path: 'docs/finales/final_siee.md',
      content: '# Caso Evaluador de Respuestas\n\nResumen del sistema integral SIEE.',
    }),
    buildVaultFileRecord({
      path: 'docs/notas/privado.md',
      content: '# Notas Varias\n\nContiene la palabra clave secreta: kubernetes_cluster.',
    }),
  ]);

  test('matches by filename only when configured', () => {
    const hits = engine.search({
      q: 'final_siee',
      filename: true,
      titles: false,
      fulltext: false,
    });
    expect(hits.length).toBe(1);
    expect(hits[0].path).toBe('docs/finales/final_siee.md');
    expect(hits[0].matchedIn).toContain('filename');
  });

  test('matches headings (# H1/H2) when titles enabled', () => {
    const hits = engine.search({
      q: 'Evaluador',
      filename: false,
      titles: true,
      fulltext: false,
    });
    expect(hits.length).toBe(2);
    expect(hits.every((h) => h.matchedIn.includes('titles'))).toBe(true);
  });

  test('does not match body text unless fulltext is enabled', () => {
    const withoutFulltext = engine.search({
      q: 'kubernetes_cluster',
      filename: true,
      titles: true,
      fulltext: false,
    });
    expect(withoutFulltext.length).toBe(0);

    const withFulltext = engine.search({
      q: 'kubernetes_cluster',
      filename: false,
      titles: false,
      fulltext: true,
    });
    expect(withFulltext.length).toBe(1);
    expect(withFulltext[0].path).toBe('docs/notas/privado.md');
  });
});
