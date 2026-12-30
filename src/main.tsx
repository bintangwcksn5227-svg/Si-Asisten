import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

const ACTIVE_CACHE_MARKER = 'sipencatat-v2';

if (typeof window !== 'undefined') {
  // Clean up any outdated cache buckets left by older service worker versions
  if ('caches' in window) {
    window.caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                (key.startsWith('workbox-') || key.startsWith('sipencatat-')) &&
                !key.includes(ACTIVE_CACHE_MARKER),
            )
            .map((key) => {
              console.info('[SW] Menghapus cache lama:', key);
              return window.caches.delete(key);
            }),
        ),
      )
      .catch(() => {
        // Ignore cache cleanup errors in restricted browsing contexts
      });
  }

  const updateSW = registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (registration) {
        registration.update().catch(() => {
          // Ignore background update check failures when offline
        });
      }
    },
    onNeedRefresh() {
      console.info('[SW] Versi baru tersedia, memperbarui cache...');
      updateSW(true).catch(() => {});
    },
    onRegisterError(err) {
      console.warn('[SW] Registrasi service worker dilewati:', err);
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
