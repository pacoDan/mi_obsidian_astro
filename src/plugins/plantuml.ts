import pako from 'pako';
import { db } from '../db/vaultDb';
import { renderMermaidSvg } from './mermaid';
import { pluginRegistry } from './registry';

const PLANTUML_ALPHABET =
  '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';

function encode6bit(b: number): string {
  if (b < 0 || b > 63) return '?';
  return PLANTUML_ALPHABET[b];
}

function append3bytes(b1: number, b2: number, b3: number): string {
  const c1 = b1 >> 2;
  const c2 = ((b1 & 0x3) << 4) | (b2 >> 4);
  const c3 = ((b2 & 0xf) << 2) | (b3 >> 6);
  const c4 = b3 & 0x3f;
  return (
    encode6bit(c1 & 0x3f) +
    encode6bit(c2 & 0x3f) +
    encode6bit(c3 & 0x3f) +
    encode6bit(c4 & 0x3f)
  );
}

/**
 * Standard PlantUML DEFLATE + 6-bit ASCII encoding.
 */
export function encodePlantUml(source: string): string {
  const trimmed = source.trim();
  const wrapped = trimmed.startsWith('@start')
    ? trimmed
    : `@startuml\n${trimmed}\n@enduml`;
  const utf8 = new TextEncoder().encode(wrapped);
  const deflated = pako.deflateRaw(utf8, { level: 9 });

  let out = '';
  for (let i = 0; i < deflated.length; i += 3) {
    if (i + 2 === deflated.length) {
      out += append3bytes(deflated[i], deflated[i + 1], 0);
    } else if (i + 1 === deflated.length) {
      out += append3bytes(deflated[i], 0, 0);
    } else {
      out += append3bytes(deflated[i], deflated[i + 1], deflated[i + 2]);
    }
  }
  return out;
}

/**
 * Converts common PlantUML diagrams (class, sequence, state) into Mermaid syntax
 * so diagrams still render visually 100% offline with zero network dependency.
 */
export function transpilePlantUmlToMermaid(source: string): string | null {
  const cleanedLines = source
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(
      (l) =>
        l &&
        !l.startsWith('@start') &&
        !l.startsWith('@end') &&
        !l.startsWith("'") &&
        !l.startsWith('skinparam') &&
        !l.startsWith('!theme') &&
        !l.startsWith('title '),
    );

  if (cleanedLines.length === 0) return null;

  const fullText = cleanedLines.join('\n');

  // 1. Class / Interface diagram detection
  if (/\b(class|interface|abstract\s+class|enum)\s+\w+/i.test(fullText)) {
    const out: string[] = ['classDiagram'];
    let insideBlock = false;
    let currentClass = '';

    for (const line of cleanedLines) {
      const classOpen = line.match(
        /^(?:abstract\s+)?(class|interface|enum)\s+["']?([\w.-]+)["']?\s*(\{)?/i,
      );
      if (classOpen) {
        const kind = classOpen[1].toLowerCase();
        currentClass = classOpen[2].replace(/[^\w]/g, '_');
        out.push(`  class ${currentClass} {`);
        if (kind === 'interface') out.push('    <<interface>>');
        if (kind === 'enum') out.push('    <<enumeration>>');
        if (classOpen[3]) {
          insideBlock = true;
        } else {
          out.push('  }');
        }
        continue;
      }

      if (insideBlock) {
        if (line === '}') {
          out.push('  }');
          insideBlock = false;
          currentClass = '';
        } else {
          out.push(`    ${line}`);
        }
        continue;
      }

      // Relations: A --|> B, A --> B : label, A *-- B, A o-- B, A ..|> B
      const rel = line.match(
        /^([\w.-]+)\s*(?:"[^"]*"\s*)?([<*o.]*[-.]+[*o>|<]*)\s*(?:"[^"]*"\s*)?([\w.-]+)(?:\s*:\s*(.+))?$/,
      );
      if (rel) {
        const left = rel[1].replace(/[^\w]/g, '_');
        const arrowRaw = rel[2];
        const right = rel[3].replace(/[^\w]/g, '_');
        const label = rel[4] ? ` : ${rel[4].trim()}` : '';
        let arrow = '-->';
        if (arrowRaw.includes('|>') && arrowRaw.includes('..')) arrow = '..|>';
        else if (arrowRaw.includes('<|') && arrowRaw.includes('..')) arrow = '<|..';
        else if (arrowRaw.includes('|>')) arrow = '--|>';
        else if (arrowRaw.includes('<|')) arrow = '<|--';
        else if (arrowRaw.includes('*')) arrow = '*--';
        else if (arrowRaw.includes('o')) arrow = 'o--';
        else if (arrowRaw.includes('..')) arrow = '..>';
        out.push(`  ${left} ${arrow} ${right}${label}`);
      }
    }

    if (insideBlock) out.push('  }');
    return out.join('\n');
  }

  // 2. Sequence diagram detection
  if (
    cleanedLines.some((l) => /^[\w"'.\s]+(?:->|-->|<-|<--)[\w"'.\s]+/.test(l)) ||
    /\b(participant|actor)\s+/i.test(fullText)
  ) {
    const out: string[] = ['sequenceDiagram'];
    for (const line of cleanedLines) {
      const part = line.match(/^(participant|actor)\s+["']?([^"'\n]+?)["']?(?:\s+as\s+(\w+))?$/i);
      if (part) {
        const kind = part[1].toLowerCase();
        const label = part[2].trim();
        const alias = part[3]?.trim();
        out.push(alias ? `  ${kind} ${alias} as ${label}` : `  ${kind} ${label}`);
        continue;
      }

      const msg = line.match(/^([\w.-]+)\s*(--?>|<--?)\s*([\w.-]+)\s*(?::\s*(.*))?$/);
      if (msg) {
        const arrow = msg[2].includes('--') ? '-->>' : '->>';
        const label = msg[4]?.trim() || 'call';
        out.push(`  ${msg[1]}${arrow}${msg[3]}: ${label}`);
      }
    }
    if (out.length > 1) return out.join('\n');
  }

  // 3. State / flowchart fallback
  if (cleanedLines.some((l) => l.includes('-->'))) {
    const out: string[] = ['flowchart LR'];
    for (const line of cleanedLines) {
      const edge = line.match(/^\[?([\w.*-]+)\]?\s*-->\s*\[?([\w.*-]+)\]?(?:\s*:\s*(.+))?$/);
      if (edge) {
        const from = edge[1] === '*' ? 'START((Inicio))' : edge[1].replace(/[^\w]/g, '_');
        const to = edge[2] === '*' ? 'END(((Fin)))' : edge[2].replace(/[^\w]/g, '_');
        const label = edge[3] ? `|${edge[3].trim()}|` : '';
        out.push(`  ${from} -->${label} ${to}`);
      }
    }
    if (out.length > 1) return out.join('\n');
  }

  return null;
}

export async function renderPlantUmlOfflineFirst(
  source: string,
  isDark: boolean,
): Promise<{ svg?: string; badge: string; error?: string }> {
  const encoded = encodePlantUml(source);
  const cacheKey = `plantuml:${isDark ? 'dark' : 'light'}:${encoded}`;

  // 1. Check IndexedDB SVG cache first (instant & 100% offline!)
  try {
    const cached = await db.diagrams.get(cacheKey);
    if (cached?.svg) {
      return { svg: cached.svg, badge: 'PlantUML · Cache IndexedDB' };
    }
  } catch {
    // Ignore IDB errors in test environments without IndexedDB
  }

  // 2. Try offline client-side transpiler via Mermaid FIRST if navigator is offline
  const tryLocalFallback = async () => {
    const mermaidCode = transpilePlantUmlToMermaid(source);
    if (mermaidCode) {
      const { svg } = await renderMermaidSvg(mermaidCode, isDark);
      return { svg, badge: 'PlantUML · Motor Offline Local' };
    }
    return null;
  };

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const local = await tryLocalFallback();
    if (local) return local;
    return {
      badge: 'PlantUML · Sin conexión',
      error: 'Sin conexión y el diagrama no está en caché local todavía.',
    };
  }

  // 3. When online, try PlantUML SVG renderer with a fast timeout and cache result in IndexedDB
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const darkPrefix = isDark
      ? `!theme toy\nskinparam backgroundColor transparent\n`
      : `skinparam backgroundColor transparent\n`;
    const styledEncoded = encodePlantUml(
      source.trim().startsWith('@start') ? source : `@startuml\n${darkPrefix}${source}\n@enduml`,
    );
    const res = await fetch(`https://www.plantuml.com/plantuml/svg/${styledEncoded}`, {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const svgText = await res.text();
      if (svgText.includes('<svg')) {
        try {
          await db.diagrams.put({
            key: cacheKey,
            kind: 'plantuml',
            svg: svgText,
            updatedAt: Date.now(),
          });
        } catch {
          // Ignore IDB errors
        }
        return { svg: svgText, badge: 'PlantUML · SVG (Cacheado Offline)' };
      }
    }
  } catch {
    // Fall back to local offline transpiler
  }

  // 4. Fallback to client-side local Mermaid transpiler
  try {
    const local = await tryLocalFallback();
    if (local) return local;
  } catch {
    // Fall through
  }

  return {
    badge: 'PlantUML · Código fuente',
    error: 'No se pudo renderizar el diagrama SVG; revisa la vista de código fuente.',
  };
}

pluginRegistry.registerCodeBlockPlugin({
  id: 'plantuml',
  name: 'PlantUML Offline-First SVG',
  languages: ['plantuml', 'puml', 'uml'],
  render: async (source, { isDark }) => renderPlantUmlOfflineFirst(source, isDark),
});
