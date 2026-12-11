import { describe, expect, test } from 'bun:test';
import { buildRouteUrl, parseRoute, resolveRelativePath } from '../services/router';

describe('SPA Client-Side Router', () => {
  test('parses root route', () => {
    expect(parseRoute('/')).toEqual({ view: 'home' });
  });

  test('parses nested /view/:filepath routes', () => {
    const route = parseRoute('/view/docs/arquitectura/evaluador.md');
    expect(route).toEqual({
      view: 'document',
      filepath: 'docs/arquitectura/evaluador.md',
    });
    expect(buildRouteUrl(route)).toBe('/view/docs/arquitectura/evaluador.md');
  });

  test('parses /media/:filepath with spaces and special chars', () => {
    const url = buildRouteUrl({ view: 'media', filepath: 'assets/mi esquema final.pdf' });
    expect(url).toBe('/media/assets/mi%20esquema%20final.pdf');
    expect(parseRoute(url)).toEqual({
      view: 'media',
      filepath: 'assets/mi esquema final.pdf',
    });
  });

  test('parses /search with query parameters', () => {
    const route = parseRoute('/search', '?q=evaluador&filename=true&titles=false&fulltext=true');
    expect(route).toEqual({
      view: 'search',
      params: {
        q: 'evaluador',
        filename: true,
        titles: false,
        fulltext: true,
      },
    });
  });

  test('parses /upload and /editor/:filepath', () => {
    expect(parseRoute('/upload')).toEqual({ view: 'upload' });
    expect(parseRoute('/editor/docs/notas/ejemplo.md')).toEqual({
      view: 'editor',
      filepath: 'docs/notas/ejemplo.md',
    });
  });

  test('resolves relative asset & document links accurately', () => {
    expect(resolveRelativePath('docs/arquitectura/evaluador.md', '../finales/final_siee.md')).toBe(
      'docs/finales/final_siee.md',
    );
    expect(resolveRelativePath('docs/finales/final_siee.md', '../../media/resumen.pdf')).toBe(
      'media/resumen.pdf',
    );
  });
});
