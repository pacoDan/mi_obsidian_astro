import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildFileTree,
  buildVaultFileRecord,
  db,
  DEFAULT_SETTINGS,
  getAppSettings,
  mergeVaultFiles,
  replaceVaultFiles,
  saveMarkdownDocument,
  updateAppSettings,
} from './db/vaultDb';
import { createDemoVaultFiles } from './services/demoVault';
import { navigateTo, parseRoute } from './services/router';
import { searchEngine } from './services/searchEngine';
import { syncService } from './services/syncService';
import { exportVaultToZip } from './services/zipService';
import type {
  AppMode,
  AppSettings,
  HeadingItem,
  RouteState,
  SearchParams,
  SyncState,
  VaultFile,
} from './types/vault';
import { Header } from './components/Header';
import { SidebarTree } from './components/SidebarTree';
import { MarkdownViewer } from './components/MarkdownViewer';
import { MarkdownEditor } from './components/MarkdownEditor';
import { MediaViewer } from './components/MediaViewer';
import { TableOfContents } from './components/TableOfContents';
import { SearchModal } from './components/SearchModal';
import { UploadModal } from './components/UploadModal';
import { ThemeCssModal } from './components/ThemeCssModal';
import { StatusBar } from './components/StatusBar';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DEFAULT_SEARCH_PARAMS: SearchParams = {
  q: '',
  filename: true,
  titles: true,
  fulltext: false,
};

function findHomeFile(files: VaultFile[]): VaultFile | null {
  if (files.length === 0) return null;
  return (
    files.find((f) => f.path.toLowerCase() === 'readme.md') ??
    files.find((f) => f.path.toLowerCase() === 'index.md') ??
    files.find((f) => f.category === 'markdown') ??
    files[0]
  );
}

export function App() {
  const [files, setFiles] = useState<VaultFile[]>([]);
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [route, setRoute] = useState<RouteState>(() =>
    parseRoute(window.location.pathname, window.location.search),
  );

  const [isMobile, setIsMobile] = useState(() => window.innerWidth <= 900);
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth > 900);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [headings, setHeadings] = useState<HeadingItem[]>([]);
  const [indexVersion, setIndexVersion] = useState(0);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchParams, setSearchParams] = useState<SearchParams>(DEFAULT_SEARCH_PARAMS);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [themeModalOpen, setThemeModalOpen] = useState(false);

  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [syncState, setSyncState] = useState<SyncState>(() => syncService.getState());
  const activePathRef = useRef<string | null>(null);

  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [pwaState, setPwaState] = useState<
    'installed' | 'installable' | 'offline-ready' | 'browser'
  >('browser');

  const showToast = useCallback((message: string) => {
    setToast(message);
    setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 3200);
  }, []);

  const refreshFilesFromDb = useCallback(async () => {
    const loadedFiles = await db.files.toArray();
    searchEngine.rebuild(loadedFiles);
    setFiles(loadedFiles);
    setIndexVersion((v) => v + 1);
  }, []);

  // Load IndexedDB vault + settings on startup, then asynchronously sync with deployed server
  const reloadFromDb = useCallback(async () => {
    const [loadedSettings, loadedFiles] = await Promise.all([
      getAppSettings(),
      db.files.toArray(),
    ]);

    let vaultFiles = loadedFiles;
    if (vaultFiles.length === 0) {
      vaultFiles = createDemoVaultFiles();
      await replaceVaultFiles(vaultFiles);
    }

    searchEngine.rebuild(vaultFiles);
    setSettings(loadedSettings);
    setFiles(vaultFiles);
    setIndexVersion((v) => v + 1);
    setReady(true);

    // Background sync with deployed server (never blocks initial render)
    void syncService.syncWithServer({
      priorityPath: loadedSettings.lastOpenedPath,
    });
  }, []);

  useEffect(() => {
    void reloadFromDb();
  }, [reloadFromDb]);

  // Subscribe to background sync service + SSE multi-user server events
  useEffect(() => {
    syncService.setCallbacks({
      onFilesChanged: () => {
        void refreshFilesFromDb();
      },
      onSettingsChanged: (vaultName, revision) => {
        setSettings((prev) => ({ ...prev, vaultName, serverRevision: revision }));
      },
    });

    const unsub = syncService.subscribe(setSyncState);
    syncService.startRealtimeSync(() => activePathRef.current);

    return () => {
      unsub();
      syncService.stopRealtimeSync();
    };
  }, [refreshFilesFromDb]);

  // Apply theme, typography tokens, and custom CSS live
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
    document.documentElement.style.setProperty('--reading-font-size', `${settings.fontSize}px`);
    document.documentElement.style.setProperty(
      '--reading-max-width',
      `${settings.contentMaxWidth}px`,
    );

    const styleId = 'rekomendashi-custom-css';
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = settings.customCss || '';
  }, [settings]);

  // Sync browser URL changes (History API)
  useEffect(() => {
    const syncRoute = () => {
      const parsed = parseRoute(window.location.pathname, window.location.search);
      setRoute(parsed);
      if (parsed.view === 'search') {
        setSearchParams(parsed.params);
        setSearchOpen(true);
        setUploadOpen(false);
      } else if (parsed.view === 'upload') {
        setUploadOpen(true);
        setSearchOpen(false);
      } else {
        setSearchOpen(false);
        setUploadOpen(false);
      }
    };

    syncRoute();
    window.addEventListener('popstate', syncRoute);
    return () => window.removeEventListener('popstate', syncRoute);
  }, []);

  // Responsive auto-collapse listener
  useEffect(() => {
    const onResize = () => {
      const mobile = window.innerWidth <= 900;
      setIsMobile(mobile);
      if (mobile) setSidebarOpen(false);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Online/Offline & PWA installation detection
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void syncService.syncWithServer({ priorityPath: activePathRef.current });
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (isStandalone) {
      setPwaState('installed');
    } else if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready.then(() => {
        setPwaState((prev) => (prev === 'browser' ? 'offline-ready' : prev));
      });
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setPwaState('installable');
    };
    const onInstalled = () => {
      setDeferredPrompt(null);
      setPwaState('installed');
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  // Global keyboard shortcuts (Ctrl+K search, Ctrl+B toggle sidebar)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setSidebarOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const filesMap = useMemo(() => {
    const map = new Map<string, VaultFile>();
    for (const f of files) map.set(f.path, f);
    return map;
  }, [files]);

  const fileTree = useMemo(() => buildFileTree(files), [files]);

  // Resolve currently active file based on route or last opened / README
  const activeFile: VaultFile | null = useMemo(() => {
    if (route.view === 'document' || route.view === 'media' || route.view === 'editor') {
      const exact = filesMap.get(route.filepath);
      if (exact) return exact;
    }
    if (settings.lastOpenedPath && filesMap.has(settings.lastOpenedPath) && route.view !== 'home') {
      return filesMap.get(settings.lastOpenedPath) ?? findHomeFile(files);
    }
    return findHomeFile(files);
  }, [route, filesMap, files, settings.lastOpenedPath]);

  useEffect(() => {
    activePathRef.current = activeFile?.path ?? null;
  }, [activeFile?.path]);

  const openFileByPath = useCallback(
    (path: string) => {
      const target = filesMap.get(path);
      if (!target) return;
      setSelectedPath(path);
      setSearchOpen(false);
      setUploadOpen(false);
      if (target.category === 'markdown') {
        navigateTo({ view: 'document', filepath: path });
      } else {
        navigateTo({ view: 'media', filepath: path });
      }
      void updateAppSettings({ lastOpenedPath: path }).then(setSettings);
    },
    [filesMap],
  );

  const handleSaveMarkdown = useCallback(
    async (path: string, content: string) => {
      const saved = await saveMarkdownDocument(path, content);
      setFiles((prev) => {
        const exists = prev.some((f) => f.path === saved.path);
        return exists ? prev.map((f) => (f.path === saved.path ? saved : f)) : [...prev, saved];
      });
      searchEngine.upsert(saved);
      setIndexVersion((v) => v + 1);
      // Asynchronous background sync to server
      void syncService.enqueueFilePut(saved.path, content);
      showToast(`Guardado local y sincronizando: ${path}`);
    },
    [showToast],
  );

  const handleCreateNote = useCallback(async () => {
    const rawName = window.prompt(
      'Ruta de la nueva nota Markdown (ej. docs/notas/nueva-idea.md):',
      'docs/notas/nueva-nota.md',
    );
    if (!rawName) return;
    const normalized = rawName.endsWith('.md') ? rawName : `${rawName}.md`;
    const title = normalized.split('/').pop()?.replace(/\.md$/i, '') || 'Nueva Nota';
    const initialContent = `---\ntitle: ${title}\n---\n\n# ${title}\n\nEscribe tu contenido aquí...\n`;
    const record = buildVaultFileRecord({
      path: normalized,
      content: initialContent,
    });
    await db.files.put(record);
    setFiles((prev) => {
      const filtered = prev.filter((f) => f.path !== record.path);
      return [...filtered, record];
    });
    searchEngine.upsert(record);
    setIndexVersion((v) => v + 1);
    void syncService.enqueueFilePut(record.path, initialContent);
    navigateTo({ view: 'editor', filepath: record.path });
    showToast(`Nota creada: ${record.path}`);
  }, [showToast]);

  const handleImportComplete = useCallback(
    async (
      imported: VaultFile[],
      mode: 'replace' | 'merge',
      newVaultName?: string,
      rawZipFile?: File,
    ) => {
      if (mode === 'replace') {
        await replaceVaultFiles(imported);
      } else {
        await mergeVaultFiles(imported);
      }
      const nextFiles = await db.files.toArray();
      searchEngine.rebuild(nextFiles);
      setFiles(nextFiles);
      setIndexVersion((v) => v + 1);

      if (newVaultName && mode === 'replace') {
        const updated = await updateAppSettings({
          vaultName: newVaultName,
          lastOpenedPath: null,
        });
        setSettings(updated);
      }

      const entry = findHomeFile(imported) ?? findHomeFile(nextFiles);
      if (entry) {
        if (entry.category === 'markdown') {
          navigateTo({ view: 'document', filepath: entry.path });
        } else {
          navigateTo({ view: 'media', filepath: entry.path });
        }
      } else {
        navigateTo({ view: 'home' });
      }

      // Immediately after local load completes, sync asynchronously to deployed server in background
      if (rawZipFile) {
        void syncService.enqueueZipSync(rawZipFile, mode, newVaultName);
      } else {
        syncService.enqueueFilesSyncInBackground(imported, mode, newVaultName);
      }

      showToast(
        `Importados ${imported.length} archivos en navegador · Sincronizando con servidor en 2do plano…`,
      );
    },
    [showToast],
  );

  const handleRestoreDemo = useCallback(async () => {
    const demo = createDemoVaultFiles();
    await replaceVaultFiles(demo);
    searchEngine.rebuild(demo);
    setFiles(demo);
    setIndexVersion((v) => v + 1);
    const updated = await updateAppSettings({
      vaultName: 'Rekomendashi Docs',
      lastOpenedPath: 'README.md',
    });
    setSettings(updated);
    navigateTo({ view: 'home' });
    syncService.enqueueFilesSyncInBackground(demo, 'replace', 'Rekomendashi Docs');
    showToast('Vault demo restaurado · Sincronizando con servidor en 2do plano…');
  }, [showToast]);

  const handleSyncNow = useCallback(async () => {
    const ok = await syncService.syncWithServer({ priorityPath: activePathRef.current });
    const latest = syncService.getState();
    showToast(ok ? latest.message : `Sync: ${latest.message}`);
  }, [showToast]);

  const handleExportZip = useCallback(async () => {
    if (files.length === 0 || exporting) return;
    setExporting(true);
    try {
      await exportVaultToZip(files, settings.vaultName);
      showToast(`Vault exportado (${files.length} archivos)`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al exportar ZIP');
    } finally {
      setExporting(false);
    }
  }, [files, exporting, settings.vaultName, showToast]);

  const handleUpdateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    void updateAppSettings(patch);
  }, []);

  const handleInstallPwa = useCallback(async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setPwaState('installed');
      setDeferredPrompt(null);
    }
  }, [deferredPrompt]);

  const isEditing = route.view === 'editor' && activeFile?.category === 'markdown';
  const showToc =
    !isEditing && activeFile?.category === 'markdown' && headings.length > 0;
  const isDarkTheme = settings.theme !== 'docusaurus-light';

  const appMode: AppMode = searchOpen
    ? 'SEARCH'
    : uploadOpen
      ? 'UPLOAD'
      : isEditing
        ? 'INSERT'
        : 'NORMAL';

  const breadcrumbSegments = (activeFile?.path ?? 'README.md').split('/');

  return (
    <div
      id="app-root"
      className={`layout-grid ${!sidebarOpen ? 'sidebar-collapsed' : ''} ${
        !showToc ? 'no-toc' : ''
      }`}
    >
      <Header
        vaultName={settings.vaultName}
        currentPath={activeFile?.path ?? null}
        canEdit={activeFile?.category === 'markdown'}
        isEditing={Boolean(isEditing)}
        isOnline={isOnline}
        sidebarOpen={sidebarOpen}
        exporting={exporting}
        syncState={syncState}
        onToggleSidebar={() => setSidebarOpen((o) => !o)}
        onOpenSearch={() => setSearchOpen(true)}
        onOpenUpload={() => setUploadOpen(true)}
        onToggleEdit={() => {
          if (!activeFile) return;
          if (isEditing) {
            navigateTo({ view: 'document', filepath: activeFile.path });
          } else {
            navigateTo({ view: 'editor', filepath: activeFile.path });
          }
        }}
        onOpenThemeCss={() => setThemeModalOpen(true)}
        onExportZip={handleExportZip}
        onSyncNow={() => void handleSyncNow()}
        onGoHome={() => {
          const home = findHomeFile(files);
          if (home) setSelectedPath(home.path);
          navigateTo({ view: 'home' });
        }}
      />

      <SidebarTree
        tree={fileTree}
        open={sidebarOpen}
        isMobile={isMobile}
        activePath={activeFile?.path ?? null}
        selectedPath={selectedPath}
        onSelectPath={setSelectedPath}
        onOpenFile={openFileByPath}
        onClose={() => setSidebarOpen(false)}
        onCreateNote={handleCreateNote}
      />

      <main className="app-content-area" id="main-content">
        <div className="breadcrumb-bar">
          <div className="breadcrumb-container" id="breadcrumb" aria-label="Ruta del documento">
            {breadcrumbSegments.map((seg, idx) => (
              <span key={`${seg}-${idx}`} className="breadcrumb-part">
                {idx > 0 && <span className="breadcrumb-sep"> / </span>}
                <span
                  className={`breadcrumb-crumb ${
                    idx === breadcrumbSegments.length - 1 ? 'is-last' : ''
                  }`}
                >
                  {seg}
                </span>
              </span>
            ))}
          </div>
          {activeFile && (
            <span className="status-segment hide-xs">
              {(activeFile.size / 1024).toFixed(1)} KB
            </span>
          )}
        </div>

        {!ready ? (
          <div className="viewer-empty">Inicializando IndexedDB y FlexSearch…</div>
        ) : !activeFile ? (
          <div className="viewer-empty">
            <p>Tu bóveda local está vacía.</p>
            <button type="button" className="btn-primary" onClick={() => setUploadOpen(true)}>
              Importar archivo .ZIP o carpeta
            </button>
          </div>
        ) : isEditing ? (
          <MarkdownEditor
            file={activeFile}
            onSave={handleSaveMarkdown}
            onClose={() => navigateTo({ view: 'document', filepath: activeFile.path })}
          />
        ) : activeFile.category === 'markdown' ? (
          <MarkdownViewer
            file={activeFile}
            allFilesMap={filesMap}
            isDark={isDarkTheme}
            onNavigatePath={openFileByPath}
            onHeadingsReady={setHeadings}
          />
        ) : (
          <MediaViewer file={activeFile} />
        )}
      </main>

      <TableOfContents headings={showToc ? headings : []} />

      <SearchModal
        open={searchOpen}
        params={searchParams}
        indexVersion={indexVersion}
        onChangeParams={(next) => {
          setSearchParams(next);
          if (route.view === 'search') {
            navigateTo({ view: 'search', params: next }, true);
          }
        }}
        onOpenResult={openFileByPath}
        onClose={() => {
          setSearchOpen(false);
          if (route.view === 'search') {
            navigateTo(
              activeFile
                ? {
                    view: activeFile.category === 'markdown' ? 'document' : 'media',
                    filepath: activeFile.path,
                  }
                : { view: 'home' },
              true,
            );
          }
        }}
      />

      <UploadModal
        open={uploadOpen}
        onImportComplete={handleImportComplete}
        onRestoreDemo={handleRestoreDemo}
        onClose={() => {
          setUploadOpen(false);
          if (route.view === 'upload') {
            navigateTo(
              activeFile
                ? {
                    view: activeFile.category === 'markdown' ? 'document' : 'media',
                    filepath: activeFile.path,
                  }
                : { view: 'home' },
              true,
            );
          }
        }}
      />

      <ThemeCssModal
        open={themeModalOpen}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        onClose={() => setThemeModalOpen(false)}
      />

      <StatusBar
        mode={appMode}
        activeFile={activeFile}
        totalFiles={files.length}
        syncState={syncState}
        pwaState={pwaState}
        canInstallPwa={Boolean(deferredPrompt)}
        onInstallPwa={handleInstallPwa}
      />

      {toast && (
        <div className="toast-banner" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
