# Rekomendashi Viewer — Obsidian/Docusaurus Offline-First PWA

Aplicación monolítica **SPA + PWA Offline-First + Servidor Compartido (sin BD)** construida sobre **Bun + Vite + React + TypeScript**, diseñada con estética **LazyVim + Obsidian/Docusaurus** para leer, buscar, visualizar diagramas y editar tus documentos Markdown, imágenes y PDFs desde cualquier dispositivo (móvil, tablet o escritorio).

## Características Principales

- **Procesamiento en Navegador + Sincronización Asíncrona con el Servidor**:
  - Al subir un `.ZIP` (o carpeta local), el navegador lo descomprime **inmediatamente en un Web Worker** hacia `IndexedDB` para lectura instantánea sin bloquear la UI.
  - A continuación, en **segundo plano** (asíncrono), se sube y descomprime en el volumen del servidor (`VAULT_DIR`, sin base de datos) para que otros dispositivos o usuarios compartan exactamente el mismo contenido.
  - Al conectarse desde otro dispositivo, se descarga primero el documento actual y el resto de `.md`/multimedia se descargan progresivamente en segundo plano para lectura **100% offline**, con notificaciones en tiempo real vía SSE (`/api/v1/sync/events`) y cola offline persistente (`syncQueue`).
- **Offline-First & PWA Instalable**: Service Worker con **Workbox** (`vite-plugin-pwa`) que pre-cachea toda la app y gestiona el enrutamiento SPA offline.
- **Almacenamiento Local con IndexedDB (Dexie.js)**: Almacena documentos `.md`, imágenes, `.pdf`, caché de diagramas SVG y preferencias de usuario localmente.
- **Importación / Exportación `.ZIP` en Web Worker (`JSZip`)**: Descomprime vaults completos (o carpetas locales / archivos sueltos) sin congelar la UI y permite exportar tu vault modificado a `.zip`.
- **Búsqueda Parametrizable con `FlexSearch` (`Ctrl+K`)**: Filtra en tiempo real por **Nombre de Archivo**, **Títulos (`# H1/H2`)** y/o **Contenido Completo** con navegación por teclado (`↑`, `↓`, `Enter`, `Esc`).
- **UX de Doble Interacción en el Panel Navegable (`Ctrl+B`)**:
  - **1 clic / tap simple**: selecciona/enfoca el elemento o expande/colapsa carpetas.
  - **2 clics / doble tap rápido** (o `Enter`): abre el documento `.md`, imagen o `.pdf` en el visor principal.
  - Colapsable automáticamente como *Drawer* deslizante en pantallas móviles.
- **Motor Markdown Extensible (`Unified.js`)**:
  - `remark-parse`, `remark-gfm`, `remark-frontmatter`, `remark-math`, `rehype-katex`, `rehype-highlight`, `rehype-slug`.
  - **PlantUML** (caché SVG en IndexedDB + motor local offline de respaldo) y **Mermaid** 100% offline.
  - **Obsidian Wikilinks** (`[[nota|alias]]`), embeds (`![[imagen.png]]`) y **Callouts** (`> [!NOTE]`, `> [!TIP]`, `> [!WARNING]`, `> [!CAUTION]`).
  - **Tabla de Contenidos (TOC)** con scroll-spy activo.
- **Visor Multimedia Multi-Dispositivo**: PDF.js embebido en `<canvas>` (compatible con móviles iOS/Android offline) + visor de imágenes con zoom/rotación.
- **Editor Markdown Integrado (`Ctrl+S`)**: Vista dividida con previsualización y guardado local en IndexedDB.
- **Temas & CSS Personalizado**: Presets (*LazyVim Tokyo Night*, *Obsidian Violet*, *Docusaurus Light*, *Alto Contraste*) + editor de CSS en vivo.

## Comandos (Bun)

```bash
# Instalar dependencias
bun install

# Desarrollo local (accesible desde red local con --host si deseas probar desde tu celular)
bun run dev -- --host

# Ejecutar pruebas unitarias
bun test

# Verificación de tipos y build de producción PWA
bun run build

# Previsualizar build de producción (con API de sync integrada)
bun run preview

# Ejecutar servidor monolítico de producción (sirve dist/ + /api/v1/*)
bun run start -- --port 8080 --vault ./vault-data

# O desplegar en contenedor Docker montando una carpeta local:
# docker build -t rekomendashi-viewer .
# docker run -p 8080:8080 -v /ruta/a/mis/notas:/data/vault rekomendashi-viewer
```

## Rutas SPA Soportadas

| Ruta | Acción |
| :--- | :--- |
| `/` | Vista inicial / `README.md` raíz |
| `/view/:filepath` | Visor Markdown + TOC + PlantUML/Mermaid |
| `/media/:filepath` | Visor PDF.js / Imágenes / Código |
| `/search?q=...&filename=true&titles=true&fulltext=false` | Modal buscador FlexSearch |
| `/upload` | Modal de importación `.ZIP` / carpeta |
| `/editor/:filepath` | Editor Markdown con guardado en IndexedDB |
