import { buildVaultFileRecord } from '../db/vaultDb';
import type { VaultFile } from '../types/vault';

/**
 * Generates a minimal valid single-page PDF binary in pure JS so the built-in
 * PDF.js offline viewer can be tested immediately without external downloads.
 */
function createSamplePdfBlob(): Blob {
  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    (() => {
      const stream = [
        'BT',
        '/F1 20 Tf',
        '56 720 Td',
        '(Rekomendashi Viewer - Resumen PDF Offline) Tj',
        '/F1 12 Tf',
        '0 -34 Td',
        '(Este documento PDF se almacena localmente en IndexedDB via Dexie.js.) Tj',
        '0 -22 Td',
        '(Renderizado multi-dispositivo mediante PDF.js sin servidor backend.) Tj',
        '0 -32 Td',
        '(Arquitectura soportada:) Tj',
        '0 -20 Td',
        '(- Descompresion .ZIP en Web Worker con JSZip) Tj',
        '0 -18 Td',
        '(- Busqueda full-text parametrizable con FlexSearch) Tj',
        '0 -18 Td',
        '(- Markdown + PlantUML + Mermaid + KaTeX + Callouts) Tj',
        '0 -18 Td',
        '(- PWA instalable 100% offline con Service Worker Workbox) Tj',
        'ET',
      ].join('\n');
      return `4 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`;
    })(),
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;

  return new Blob([pdf], { type: 'application/pdf' });
}

const SAMPLE_ESQUEMA_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 840 420" fill="none">
  <rect width="840" height="420" rx="16" fill="#16161e"/>
  <rect x="20" y="20" width="800" height="380" rx="12" stroke="#3b4261" stroke-width="2" stroke-dasharray="6 6"/>
  <text x="42" y="54" fill="#7aa2f7" font-family="monospace" font-size="16" font-weight="bold">NAVEGADOR / PWA OFFLINE-FIRST (Rekomendashi Viewer)</text>

  <rect x="44" y="88" width="170" height="80" rx="10" fill="#24283b" stroke="#bb9af7" stroke-width="2"/>
  <text x="129" y="122" text-anchor="middle" fill="#c0caf5" font-family="sans-serif" font-size="14" font-weight="bold">JSZip Worker</text>
  <text x="129" y="144" text-anchor="middle" fill="#9aa5ce" font-family="monospace" font-size="11">Archivo .ZIP / Folder</text>

  <path d="M214 128 H274" stroke="#7dcfff" stroke-width="2.5"/>
  <polygon points="274,123 284,128 274,133" fill="#7dcfff"/>

  <rect x="284" y="88" width="200" height="80" rx="10" fill="#24283b" stroke="#7aa2f7" stroke-width="2"/>
  <text x="384" y="122" text-anchor="middle" fill="#c0caf5" font-family="sans-serif" font-size="14" font-weight="bold">IndexedDB (Dexie.js)</text>
  <text x="384" y="144" text-anchor="middle" fill="#9aa5ce" font-family="monospace" font-size="11">Vault + Blobs + SVG Cache</text>

  <path d="M484 128 H544" stroke="#9ece6a" stroke-width="2.5"/>
  <polygon points="544,123 554,128 544,133" fill="#9ece6a"/>

  <rect x="554" y="88" width="236" height="80" rx="10" fill="#24283b" stroke="#9ece6a" stroke-width="2"/>
  <text x="672" y="122" text-anchor="middle" fill="#c0caf5" font-family="sans-serif" font-size="14" font-weight="bold">FlexSearch Engine</text>
  <text x="672" y="144" text-anchor="middle" fill="#9aa5ce" font-family="monospace" font-size="11">Archivo · Títulos · Full-Text</text>

  <path d="M384 168 V244" stroke="#7aa2f7" stroke-width="2.5"/>
  <polygon points="379,244 384,254 389,244" fill="#7aa2f7"/>

  <path d="M672 168 V210 H430 V244" stroke="#9ece6a" stroke-width="2"/>
  <polygon points="425,244 430,254 435,244" fill="#9ece6a"/>

  <rect x="44" y="254" width="210" height="106" rx="10" fill="#1f2335" stroke="#e0af68" stroke-width="2"/>
  <text x="149" y="294" text-anchor="middle" fill="#e0af68" font-family="sans-serif" font-size="14" font-weight="bold">Service Worker</text>
  <text x="149" y="318" text-anchor="middle" fill="#9aa5ce" font-family="monospace" font-size="11">Workbox Cache Storage</text>
  <text x="149" y="338" text-anchor="middle" fill="#9aa5ce" font-family="monospace" font-size="11">100% Offline Ready</text>

  <path d="M254 307 H284" stroke="#e0af68" stroke-width="2.5"/>
  <polygon points="284,302 294,307 284,312" fill="#e0af68"/>

  <rect x="294" y="254" width="496" height="106" rx="10" fill="#24283b" stroke="#7dcfff" stroke-width="2"/>
  <text x="542" y="290" text-anchor="middle" fill="#c0caf5" font-family="sans-serif" font-size="15" font-weight="bold">SPA React + Vite + Bun (LazyVim + Obsidian UI)</text>
  <text x="542" y="316" text-anchor="middle" fill="#9aa5ce" font-family="monospace" font-size="12">Unified.js (Remark/Rehype) · PlantUML · Mermaid · KaTeX · PDF.js</text>
  <text x="542" y="338" text-anchor="middle" fill="#7dcfff" font-family="monospace" font-size="11">Rutas: / · /view/:filepath · /media/:filepath · /search · /upload · /editor/:filepath</text>
</svg>`;

const README_MD = `---
title: Bienvenido a Rekomendashi Docs
author: Rekomendashi PWA
tags: offline, pwa, markdown, obsidian, lazyvim
---

# Rekomendashi Docs — Visor Offline-First PWA

Bienvenido a tu espacio de lectura y documentación **100% cliente, offline-first y multi-dispositivo**, diseñado con estética **LazyVim + Obsidian/Docusaurus** sobre **Bun + Vite + React + TypeScript**.

> [!TIP] Interacción rápida en el panel lateral
> - **1 clic / tap simple**: selecciona la fila o expande/colapsa carpetas.
> - **2 clics / doble tap rápido** (o tecla \`Enter\`): abre el documento \`.md\`, imagen o PDF en el visor principal.
> - **Atajos de teclado**: \`Ctrl+K\` abre el buscador parametrizable · \`Ctrl+B\` oculta/muestra el panel navegable.

## Empieza ahora con tus documentos

1. Pulsa **ZIP** en la barra superior (o ve a \`/upload\`) para importar un archivo \`.zip\` de tu bóveda de Obsidian, una carpeta local completa o archivos \`.md\` / \`.pdf\`.
2. Todo se descomprime en un **Web Worker (JSZip)** y se guarda en **IndexedDB (Dexie.js)** para acceso instantáneo sin conexión.
3. Edita cualquier nota localmente con el botón **Editar** (\`Ctrl+S\`) y luego usa **Export** para descargar tu \`.zip\` actualizado.

## Documentos incluidos en este Vault Demo

- [[docs/arquitectura/evaluador|Módulo Evaluador Técnico (PlantUML + Mermaid + Código + Math)]]
- [[docs/arquitectura/persistencia|Capa de Persistencia Offline (IndexedDB + Workbox)]]
- [[docs/finales/final_siee|Caso Evaluador de Respuestas — SIEE]]
- [[docs/notas/ejemplo|Mi Nota (Migrada del proyecto original)]]
- [Esquema de Arquitectura SVG](media/esquema.svg)
- [Resumen Técnico PDF (Visor PDF.js Offline)](media/resumen.pdf)

## Arquitectura en vivo

![Arquitectura Rekomendashi](media/esquema.svg)
`;

const EVALUADOR_MD = `---
title: Módulo Evaluador Técnico
module: evaluador
status: producción
---

# Módulo Evaluador Técnico

El módulo procesa solicitudes de evaluación técnica de forma determinista y auditable, integrando reglas configurables, persistencia local en [[docs/arquitectura/persistencia|IndexedDB]] y trazabilidad de resultados hacia [[docs/finales/final_siee|SIEE]].

> [!IMPORTANT] Soporte nativo de diagramas
> Este documento demuestra el renderizado de **PlantUML** (cacheado en IndexedDB con motor offline local automático) y **Mermaid** 100% offline.

## Introducción

Cada evaluación se compone de criterios ponderados donde la puntuación final $S$ se calcula mediante:

$$
S = \\sum_{i=1}^{n} w_i \\cdot c_i \\quad \\text{con} \\quad \\sum_{i=1}^{n} w_i = 1
$$

| Criterio | Peso ($w_i$) | Obligatorio | Estrategia |
| :--- | :---: | :---: | :--- |
| Arquitectura Offline | 0.35 | Sí | IndexedDB + Service Worker |
| Accesibilidad UX | 0.25 | Sí | Teclado + Móvil + Alto Contraste |
| Extensibilidad Plugins | 0.25 | Sí | Unified.js + Registry |
| Rendimiento Búsqueda | 0.15 | No | FlexSearch Tokenizado |

## Diagrama PlantUML

\`\`\`plantuml
class Evaluador {
  - reglas: Regla[]
  + evaluar(solicitud: Solicitud): Resultado
  + exportarResumen(): Blob
}

interface Regla {
  + validar(ctx: Contexto): boolean
  + puntaje(): number
}

class Resultado {
  + scoreTotal: number
  + aprobado: boolean
  + observaciones: string[]
}

Evaluador --> Regla : aplica
Evaluador --> Resultado : produce
\`\`\`

## Flujo de Secuencia (Mermaid Offline)

\`\`\`mermaid
sequenceDiagram
  participant U as Usuario (Móvil/Desktop)
  participant W as JSZip Web Worker
  participant DB as IndexedDB (Dexie)
  participant F as FlexSearch

  U->>W: Sube vault.zip (/upload)
  W-->>DB: Persiste .md, .pdf e imágenes
  DB-->>F: Reindexa títulos y contenido
  U->>F: Ctrl+K "evaluador"
  F-->>U: Resultados instantáneos offline
\`\`\`

## Código Ejemplo

\`\`\`typescript
export interface SolicitudEvaluacion {
  id: string;
  criterios: Array<{ nombre: string; peso: number; valor: number }>;
}

export function calcularPuntaje(solicitud: SolicitudEvaluacion): number {
  return solicitud.criterios.reduce(
    (acc, item) => acc + item.peso * item.valor,
    0,
  );
}
\`\`\`

> [!NOTE] Extensibilidad
> Puedes añadir nuevos renderizadores de bloques de código registrándolos en \`src/plugins/registry.ts\` o inyectar estilos personalizados desde el botón **CSS** en la barra superior.
`;

const PERSISTENCIA_MD = `---
title: Persistencia Offline e Indexación
module: storage
---

# Persistencia Offline e Indexación

Rekomendashi Viewer prescinde por completo de una base de datos relacional en servidor. Toda la bóveda reside en el navegador del dispositivo mediante **IndexedDB (Dexie.js)**.

## Tablas en IndexedDB

1. \`files\`: almacena cada documento (\`path\`, \`name\`, \`folder\`, \`category\`, \`content\`, \`blob\`, \`headings\`, \`wordCount\`).
2. \`diagrams\`: caché local de SVGs renderizados (como PlantUML) para que funcionen instantáneamente sin conexión.
3. \`settings\`: preferencias de tema, tamaño de letra, ancho de lectura y CSS personalizado.

## Estrategia de Service Worker

> [!WARNING] Tolerancia total a desconexiones
> El Service Worker generado por **Workbox** pre-cachea toda la interfaz (HTML, JS, CSS, WASM/workers) y redirige las rutas SPA (\`/view/*\`, \`/media/*\`, \`/search\`, \`/upload\`) hacia \`/index.html\` incluso en modo avión.

### Rutas Client-Side

- \`/\` → Inicio / \`README.md\`
- \`/view/:filepath\` → Visor Markdown con TOC y diagramas
- \`/media/:filepath\` → Visor PDF.js e imágenes interactivas
- \`/search?q=...\` → Modal de búsqueda parametrizable
- \`/upload\` → Importación de \`.zip\` o carpetas
- \`/editor/:filepath\` → Edición local con persistencia en IndexedDB
`;

const FINAL_SIEE_MD = `---
title: Caso Evaluador de Respuestas (SIEE)
category: finales
---

# Caso Evaluador de Respuestas

Este documento resume la integración del **Sistema Integral de Evaluación Escolar (SIEE)** con el [[docs/arquitectura/evaluador|Módulo Evaluador Técnico]].

## Objetivos del Caso

- [x] Consultar documentos técnicos desde teléfono, tablet o escritorio.
- [x] Buscar rápidamente por nombre de archivo, encabezados \`#\` o texto completo.
- [x] Visualizar anexos en PDF como [resumen.pdf](../../media/resumen.pdf) sin salir de la app.
- [x] Editar correcciones rápidas en campo y exportar el \`.zip\` actualizado.

## Arquitectura de Estados

\`\`\`plantuml
[*] --> Borrador
Borrador --> EnEvaluacion : enviar()
EnEvaluacion --> Aprobado : puntaje >= 70
EnEvaluacion --> Observado : requiere ajustes
Observado --> EnEvaluacion : reenviar()
Aprobado --> [*]
\`\`\`

> [!CAUTION] Respaldo entre dispositivos
> Recuerda usar el botón **Export** para descargar un paquete \`.zip\` actualizado cuando quieras transferir tus ediciones locales a otro dispositivo.
`;

const EJEMPLO_MIGRADO_MD = `---
title: Mi Nota
source: migrado-desde-astro
---

# Mi Nota

Contenido migrado automáticamente desde \`src/content/notes/ejemplo.md\` del proyecto original en Astro.

Puedes editar esta nota pulsando **Editar** en la barra superior o crear nuevas notas con el botón **+** del panel navegable.
`;

export function createDemoVaultFiles(): VaultFile[] {
  const now = Date.now();
  return [
    buildVaultFileRecord({ path: 'README.md', content: README_MD, updatedAt: now }),
    buildVaultFileRecord({
      path: 'docs/arquitectura/evaluador.md',
      content: EVALUADOR_MD,
      updatedAt: now - 1000,
    }),
    buildVaultFileRecord({
      path: 'docs/arquitectura/persistencia.md',
      content: PERSISTENCIA_MD,
      updatedAt: now - 2000,
    }),
    buildVaultFileRecord({
      path: 'docs/finales/final_siee.md',
      content: FINAL_SIEE_MD,
      updatedAt: now - 3000,
    }),
    buildVaultFileRecord({
      path: 'docs/notas/ejemplo.md',
      content: EJEMPLO_MIGRADO_MD,
      updatedAt: now - 4000,
    }),
    buildVaultFileRecord({
      path: 'media/esquema.svg',
      blob: new Blob([SAMPLE_ESQUEMA_SVG], { type: 'image/svg+xml' }),
      updatedAt: now - 5000,
    }),
    buildVaultFileRecord({
      path: 'media/resumen.pdf',
      blob: createSamplePdfBlob(),
      updatedAt: now - 6000,
    }),
  ];
}
