import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { App } from './App';
import './styles/main.css';

// Register Workbox PWA Service Worker for full offline support
registerSW({
  immediate: true,
  onOfflineReady() {
    console.info('[Rekomendashi PWA] Aplicación lista para funcionar 100% offline.');
  },
});

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
