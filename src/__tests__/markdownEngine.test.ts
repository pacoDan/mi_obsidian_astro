import { describe, expect, test } from 'bun:test';
import {
  parseFrontmatter,
  preprocessObsidianSyntax,
  renderMarkdown,
} from '../plugins/markdownEngine';

describe('Unified Markdown Engine', () => {
  test('extracts frontmatter metadata and strips YAML header', () => {
    const { frontmatter, body } = parseFrontmatter(
      '---\ntitle: Arquitectura\nstatus: activo\n---\n\n# Arquitectura\nHola',
    );
    expect(frontmatter.title).toBe('Arquitectura');
    expect(frontmatter.status).toBe('activo');
    expect(body.trim().startsWith('# Arquitectura')).toBe(true);
  });

  test('transforms Obsidian wikilinks and embeds outside code fences', () => {
    const out = preprocessObsidianSyntax(
      'Ver [[docs/evaluador|Evaluador]] y ![[media/esquema.png]]\n\n```md\n[[no-tocar]]\n```',
    );
    expect(out).toContain('[Evaluador](wikilink:docs%2Fevaluador)');
    expect(out).toContain('![esquema.png](media/esquema.png)');
    expect(out).toContain('[[no-tocar]]');
  });

  test('renders callouts, headings TOC, and PlantUML hydration placeholders', async () => {
    const md = `---
title: Test Doc
---

# Introducción

> [!TIP] Consejo
> Usa Ctrl+K para buscar.

## Diagrama

\`\`\`plantuml
class Demo {
  + run(): void
}
\`\`\`
`;
    const res = await renderMarkdown('docs/test.md', md);
    expect(res.title).toBe('Test Doc');
    expect(res.headings.map((h) => h.text)).toEqual(['Introducción', 'Diagrama']);
    expect(res.html).toContain('callout-tip');
    expect(res.html).toContain('data-diagram-lang="plantuml"');
  });
});
