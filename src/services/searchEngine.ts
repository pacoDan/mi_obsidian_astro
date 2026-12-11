import FlexSearch from 'flexsearch';
import type { SearchHit, SearchParams, VaultFile } from '../types/vault';

interface IndexedRecord {
  file: VaultFile;
  headingsJoined: string;
  normalizedPath: string;
}

function normalizeForSnippet(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractSnippet(text: string, query: string): string {
  const clean = normalizeForSnippet(text);
  if (!clean) return '';
  const lower = clean.toLowerCase();
  const terms = query
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 0);

  let matchIdx = -1;
  for (const term of terms) {
    const idx = lower.indexOf(term);
    if (idx !== -1 && (matchIdx === -1 || idx < matchIdx)) {
      matchIdx = idx;
    }
  }

  if (matchIdx === -1) {
    return clean.slice(0, 140) + (clean.length > 140 ? '…' : '');
  }

  const start = Math.max(0, matchIdx - 48);
  const end = Math.min(clean.length, matchIdx + 110);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return `${prefix}${clean.slice(start, end)}${suffix}`;
}

export class VaultSearchEngine {
  private filenameIndex: FlexSearch.Index;
  private titlesIndex: FlexSearch.Index;
  private contentIndex: FlexSearch.Index;
  private records = new Map<string, IndexedRecord>();

  constructor() {
    this.filenameIndex = new FlexSearch.Index({
      tokenize: 'full',
      cache: 100,
    });
    this.titlesIndex = new FlexSearch.Index({
      tokenize: 'forward',
      cache: 100,
    });
    this.contentIndex = new FlexSearch.Index({
      tokenize: 'forward',
      cache: 100,
    });
  }

  public rebuild(files: VaultFile[]): void {
    this.filenameIndex = new FlexSearch.Index({ tokenize: 'full', cache: 100 });
    this.titlesIndex = new FlexSearch.Index({ tokenize: 'forward', cache: 100 });
    this.contentIndex = new FlexSearch.Index({ tokenize: 'forward', cache: 100 });
    this.records.clear();

    for (const file of files) {
      this.upsert(file);
    }
  }

  public upsert(file: VaultFile): void {
    const headingsJoined = [file.title, ...file.headings.map((h) => h.text)]
      .filter(Boolean)
      .join(' · ');

    this.records.set(file.path, {
      file,
      headingsJoined,
      normalizedPath: `${file.name} ${file.path}`,
    });

    this.filenameIndex.add(file.path, `${file.name} ${file.path}`);
    if (headingsJoined) {
      this.titlesIndex.add(file.path, headingsJoined);
    }
    if (file.content) {
      this.contentIndex.add(file.path, file.content);
    }
  }

  public remove(path: string): void {
    this.records.delete(path);
    this.filenameIndex.remove(path);
    this.titlesIndex.remove(path);
    this.contentIndex.remove(path);
  }

  public search(params: SearchParams, limit = 40): SearchHit[] {
    const query = params.q.trim();
    if (!query) {
      // Return recent markdown/media docs when query is empty
      return Array.from(this.records.values())
        .sort((a, b) => {
          if (a.file.category === 'markdown' && b.file.category !== 'markdown') return -1;
          if (a.file.category !== 'markdown' && b.file.category === 'markdown') return 1;
          return a.file.path.localeCompare(b.file.path);
        })
        .slice(0, Math.min(limit, 12))
        .map(({ file }) => ({
          path: file.path,
          name: file.name,
          title: file.title,
          category: file.category,
          matchedIn: [],
          snippet: file.headings[0]?.text
            ? `# ${file.headings[0].text}`
            : file.content
              ? normalizeForSnippet(file.content).slice(0, 110)
              : `${file.mimeType} · ${(file.size / 1024).toFixed(1)} KB`,
          score: 0,
        }));
    }

    const scoreMap = new Map<
      string,
      { score: number; matchedIn: Set<'filename' | 'titles' | 'fulltext'> }
    >();

    const addMatch = (
      id: string | number,
      field: 'filename' | 'titles' | 'fulltext',
      weight: number,
      rank: number,
    ) => {
      const key = String(id);
      if (!this.records.has(key)) return;
      const entry = scoreMap.get(key) ?? { score: 0, matchedIn: new Set() };
      entry.score += weight + Math.max(0, 20 - rank);
      entry.matchedIn.add(field);
      scoreMap.set(key, entry);
    };

    if (params.filename) {
      const hits = this.filenameIndex.search(query, { limit });
      hits.forEach((id, i) => addMatch(id, 'filename', 100, i));
    }

    if (params.titles) {
      const hits = this.titlesIndex.search(query, { limit });
      hits.forEach((id, i) => addMatch(id, 'titles', 70, i));
    }

    if (params.fulltext) {
      const hits = this.contentIndex.search(query, { limit });
      hits.forEach((id, i) => addMatch(id, 'fulltext', 40, i));
    }

    // Fallback substring match for symbols/punctuation/accents FlexSearch might split
    const lowerQ = query.toLowerCase();
    for (const [path, rec] of this.records.entries()) {
      if (params.filename && rec.normalizedPath.toLowerCase().includes(lowerQ)) {
        addMatch(path, 'filename', 90, 0);
      }
      if (params.titles && rec.headingsJoined.toLowerCase().includes(lowerQ)) {
        addMatch(path, 'titles', 60, 0);
      }
      if (params.fulltext && rec.file.content?.toLowerCase().includes(lowerQ)) {
        addMatch(path, 'fulltext', 35, 0);
      }
    }

    const results: SearchHit[] = [];
    for (const [path, meta] of scoreMap.entries()) {
      const rec = this.records.get(path);
      if (!rec) continue;
      const { file } = rec;
      let snippet = '';

      if (meta.matchedIn.has('titles')) {
        const matchedHeading = file.headings.find((h) =>
          h.text.toLowerCase().includes(lowerQ),
        );
        if (matchedHeading) {
          snippet = `${'#'.repeat(matchedHeading.level)} ${matchedHeading.text}`;
        }
      }
      if (!snippet && file.content) {
        snippet = extractSnippet(file.content, query);
      }
      if (!snippet) {
        snippet = file.headings[0]
          ? `# ${file.headings[0].text}`
          : `${file.mimeType} · ${(file.size / 1024).toFixed(1)} KB`;
      }

      results.push({
        path: file.path,
        name: file.name,
        title: file.title,
        category: file.category,
        matchedIn: Array.from(meta.matchedIn),
        snippet,
        score: meta.score,
      });
    }

    results.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
    return results.slice(0, limit);
  }
}

export const searchEngine = new VaultSearchEngine();
