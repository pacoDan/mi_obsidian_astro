import { normalizePath } from '../db/vaultDb';
import type { RouteState, SearchParams } from '../types/vault';

export function encodeFilePath(filepath: string): string {
  return normalizePath(filepath)
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

export function decodeFilePath(encodedPath: string): string {
  return normalizePath(
    encodedPath
      .split('/')
      .map((segment) => {
        try {
          return decodeURIComponent(segment);
        } catch {
          return segment;
        }
      })
      .join('/'),
  );
}

export function parseRoute(pathname: string, search = ''): RouteState {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';

  if (cleanPath === '/' || cleanPath === '') {
    return { view: 'home' };
  }

  if (cleanPath === '/upload') {
    return { view: 'upload' };
  }

  if (cleanPath === '/search') {
    const query = new URLSearchParams(search);
    const params: SearchParams = {
      q: query.get('q') ?? '',
      filename: query.get('filename') !== 'false',
      titles: query.get('titles') !== 'false',
      fulltext: query.get('fulltext') === 'true',
    };
    return { view: 'search', params };
  }

  if (cleanPath.startsWith('/view/')) {
    const raw = cleanPath.slice('/view/'.length);
    if (raw) {
      return { view: 'document', filepath: decodeFilePath(raw) };
    }
  }

  if (cleanPath.startsWith('/media/')) {
    const raw = cleanPath.slice('/media/'.length);
    if (raw) {
      return { view: 'media', filepath: decodeFilePath(raw) };
    }
  }

  if (cleanPath.startsWith('/editor/')) {
    const raw = cleanPath.slice('/editor/'.length);
    if (raw) {
      return { view: 'editor', filepath: decodeFilePath(raw) };
    }
  }

  return { view: 'home' };
}

export function buildRouteUrl(route: RouteState): string {
  switch (route.view) {
    case 'home':
      return '/';
    case 'upload':
      return '/upload';
    case 'document':
      return `/view/${encodeFilePath(route.filepath)}`;
    case 'media':
      return `/media/${encodeFilePath(route.filepath)}`;
    case 'editor':
      return `/editor/${encodeFilePath(route.filepath)}`;
    case 'search': {
      const qs = new URLSearchParams();
      if (route.params.q) qs.set('q', route.params.q);
      qs.set('filename', String(route.params.filename));
      qs.set('titles', String(route.params.titles));
      qs.set('fulltext', String(route.params.fulltext));
      return `/search?${qs.toString()}`;
    }
  }
}

export function navigateTo(route: RouteState, replace = false): void {
  const url = buildRouteUrl(route);
  const current = window.location.pathname + window.location.search;
  if (current === url) return;
  if (replace) {
    window.history.replaceState(null, '', url);
  } else {
    window.history.pushState(null, '', url);
  }
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/**
 * Resolves a relative link or asset path from a source markdown document path.
 * Example: resolveRelativePath("docs/arq/modulo.md", "../media/esquema.png") -> "docs/media/esquema.png"
 */
export function resolveRelativePath(fromFilePath: string, target: string): string {
  const cleanTarget = target.split('#')[0].split('?')[0].trim();
  if (!cleanTarget) return normalizePath(fromFilePath);
  if (cleanTarget.startsWith('/')) {
    return normalizePath(cleanTarget);
  }

  const baseParts = normalizePath(fromFilePath).split('/');
  baseParts.pop(); // remove filename

  const targetParts = cleanTarget.replace(/\\/g, '/').split('/');
  for (const part of targetParts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      baseParts.pop();
    } else {
      baseParts.push(part);
    }
  }

  return normalizePath(baseParts.join('/'));
}
