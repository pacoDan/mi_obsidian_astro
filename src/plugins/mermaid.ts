import mermaid from 'mermaid';
import { pluginRegistry } from './registry';

let initializedTheme: string | null = null;
let renderCounter = 0;

function ensureMermaidInitialized(isDark: boolean): void {
  const targetTheme = isDark ? 'dark' : 'default';
  if (initializedTheme === targetTheme) return;

  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: targetTheme,
    fontFamily: 'ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif',
    themeVariables: isDark
      ? {
          primaryColor: '#24283b',
          primaryTextColor: '#c0caf5',
          primaryBorderColor: '#7aa2f7',
          lineColor: '#7dcfff',
          secondaryColor: '#1f2335',
          tertiaryColor: '#292e42',
          background: '#1a1b26',
        }
      : undefined,
  });
  initializedTheme = targetTheme;
}

export async function renderMermaidSvg(
  source: string,
  isDark: boolean,
): Promise<{ svg: string }> {
  ensureMermaidInitialized(isDark);
  const id = `mermaid-svg-${++renderCounter}-${Date.now()}`;
  const { svg } = await mermaid.render(id, source.trim());
  return { svg };
}

pluginRegistry.registerCodeBlockPlugin({
  id: 'mermaid',
  name: 'Mermaid Offline SVG',
  languages: ['mermaid', 'mmd'],
  render: async (source, { isDark }) => {
    try {
      const { svg } = await renderMermaidSvg(source, isDark);
      return { svg, badge: 'Mermaid · Offline SVG' };
    } catch (err) {
      return {
        error: err instanceof Error ? err.message : 'Error renderizando diagrama Mermaid',
      };
    }
  },
});
