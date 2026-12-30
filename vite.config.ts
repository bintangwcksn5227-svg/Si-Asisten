import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        manifestFilename: 'manifest.json',
        includeAssets: [
          'icon.svg',
          'icon-maskable.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-192x192.png',
          'pwa-maskable-512x512.png',
          'shortcuts/chat.png',
          'shortcuts/reminder.png',
          'shortcuts/timer.png',
          'shortcuts/wallet.png',
          'shortcuts/schedule.png',
        ],
        manifest: {
          id: '/',
          name: 'Si Pencatat — Asisten Belajar & Harian',
          short_name: 'Si Pencatat',
          description:
            'Asisten produktivitas dengan obrolan AI aman, To-Do List Mandiri & Collab, timer fokus belajar, catatan uang saku, dan uang bersama.',
          lang: 'id',
          theme_color: '#09090b',
          background_color: '#09090b',
          display: 'standalone',
          orientation: 'portrait-primary',
          start_url: '/',
          scope: '/',
          categories: ['productivity', 'education', 'utilities'],
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'maskable',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
          shortcuts: [
            {
              name: 'Obrolan Baru',
              short_name: 'Obrolan',
              description: 'Mulai percakapan baru dengan asisten',
              url: '/?page=chat&new=1',
              icons: [{src: '/shortcuts/chat.png', sizes: '192x192', type: 'image/png'}],
            },
            {
              name: 'Tambah To-Do',
              short_name: 'To-Do',
              description: 'Buat task Mandiri atau Collab baru dengan cepat',
              url: '/?page=todo&action=new',
              icons: [{src: '/shortcuts/reminder.png', sizes: '192x192', type: 'image/png'}],
            },
            {
              name: 'Mulai Timer Fokus',
              short_name: 'Timer',
              description: 'Buka dan langsung mulai sesi fokus 25 menit',
              url: '/?page=timer&action=start',
              icons: [{src: '/shortcuts/timer.png', sizes: '192x192', type: 'image/png'}],
            },
            {
              name: 'Catat Uang Saku',
              short_name: 'Uang Saku',
              description: 'Catat pemasukan atau pengeluaran harian',
              url: '/?page=wallet&action=new',
              icons: [{src: '/shortcuts/wallet.png', sizes: '192x192', type: 'image/png'}],
            },
            {
              name: 'Uang Bersama',
              short_name: 'Uang Bersama',
              description: 'Lihat ringkasan catatan keuangan task collab',
              url: '/?page=shared_money',
              icons: [{src: '/shortcuts/wallet.png', sizes: '192x192', type: 'image/png'}],
            },
          ],
        },
        workbox: {
          cacheId: 'sipencatat-v2',
          skipWaiting: true,
          clientsClaim: true,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,mp3}'],
          globIgnores: [
            '**/assets/aistudio/*.pdf',
            '**/assets/aistudio/Screenshot_*.png',
            '**/assets/aistudio/Cat_*.mp3',
          ],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//],
          cleanupOutdatedCaches: true,
          runtimeCaching: [
            {
              urlPattern: ({url}) => url.pathname.startsWith('/api/'),
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
