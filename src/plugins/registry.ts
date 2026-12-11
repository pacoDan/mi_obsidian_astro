export interface CodeBlockPluginResult {
  svg?: string;
  html?: string;
  badge?: string;
  error?: string;
}

export interface CodeBlockPlugin {
  /** Unique plugin identifier */
  id: string;
  /** Human-readable name */
  name: string;
  /** Fence languages handled (lowercase), e.g. ['plantuml', 'puml'] */
  languages: string[];
  /** Render a diagram/widget from raw code source */
  render: (source: string, context: { isDark: boolean }) => Promise<CodeBlockPluginResult>;
}

class ViewerPluginRegistry {
  private codeBlockPlugins = new Map<string, CodeBlockPlugin>();

  public registerCodeBlockPlugin(plugin: CodeBlockPlugin): void {
    for (const lang of plugin.languages) {
      this.codeBlockPlugins.set(lang.toLowerCase(), plugin);
    }
  }

  public getCodeBlockPlugin(language: string): CodeBlockPlugin | undefined {
    return this.codeBlockPlugins.get(language.toLowerCase());
  }

  public listCodeBlockPlugins(): CodeBlockPlugin[] {
    const seen = new Set<string>();
    const list: CodeBlockPlugin[] = [];
    for (const plugin of this.codeBlockPlugins.values()) {
      if (!seen.has(plugin.id)) {
        seen.add(plugin.id);
        list.push(plugin);
      }
    }
    return list;
  }
}

export const pluginRegistry = new ViewerPluginRegistry();
