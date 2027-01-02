import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ command }) => {
  const appBuildId =
    command === 'build'
      ? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
      : 'dev';

  return {
    define: {
      __APP_BUILD_ID__: JSON.stringify(appBuildId),
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'inject-app-build-meta',
        apply: 'build',
        transformIndexHtml(html: string) {
          return html.replace(
            '</head>',
            `    <meta name="x-app-build" content="${appBuildId}" />\n  </head>`,
          );
        },
        closeBundle(error?: Error): void {
          if (error) return;
          const distDir = path.resolve(__dirname, 'dist');
          if (fs.existsSync(distDir)) {
            fs.writeFileSync(
              path.join(distDir, 'build-meta.json'),
              JSON.stringify({ buildId: appBuildId, builtAt: new Date().toISOString() }),
              'utf8',
            );
          }
        },
      },
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [],
        includeManifestIcons: false,
        manifest: {
          id: '/',
          name: 'চিরকুমার সংঘ বাংলাদেশ',
          short_name: 'চিরকুমার',
          description:
            'চিরকুমার সংঘ বাংলাদেশ এর অফিসিয়াল ওয়েবসাইট — সদস্য তালিকা, কমিটি, ইভেন্ট ও নোটিশ বোর্ড।',
          theme_color: '#1d4ed8',
          background_color: '#ffffff',
          display: 'standalone',
          orientation: 'portrait',
          start_url: '/',
          scope: '/',
          lang: 'bn',
          prefer_related_applications: false,
          categories: ['social', 'community'],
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
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          importScripts: ['/sw-push.js'],
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          navigateFallback: null,
          globPatterns: [
            'index.html',
            'sw-push.js',
            'favicon.ico',
            'pwa-192x192.png',
            'assets/index-*.{js,css}',
            'assets/react-vendor-*.js',
            'assets/rolldown-runtime-*.js',
            'assets/icons-*.js',
            'assets/photocardCache-*.js',
            'assets/bengali-*.js',
          ],
          globIgnores: [
            '**/Screenshot*',
            '**/image_*.png',
            '**/manifest.webmanifest',
          ],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: ({ request, url, sameOrigin }) =>
                sameOrigin &&
                request.mode === 'navigate' &&
                !url.pathname.startsWith('/api/') &&
                !/^\/Share(?:\/|$)/i.test(url.pathname),
              handler: 'NetworkFirst',
              options: {
                cacheName: 'cksb-html-shell-v2',
                networkTimeoutSeconds: 8,
                expiration: {maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 3},
                cacheableResponse: {statuses: [200]},
              },
            },
            {
              urlPattern: ({ url, sameOrigin }) =>
                sameOrigin && /^\/assets\/.*\.(js|css)$/i.test(url.pathname),
              handler: 'CacheFirst',
              options: {
                cacheName: 'cksb-hashed-assets-v2',
                expiration: {maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 * 30},
                cacheableResponse: {statuses: [200]},
              },
            },
            {
              urlPattern: ({ url, sameOrigin }) =>
                sameOrigin &&
                /^\/api\/(?:bootstrap|bootstrap-delta|media-manifest|sync-version|live-events|app-version)$/i.test(
                  url.pathname,
                ),
              handler: 'NetworkOnly',
            },
            {
              urlPattern: ({ url, sameOrigin }) =>
                sameOrigin && url.pathname.startsWith('/api/public/'),
              handler: 'NetworkOnly',
            },
            {
              urlPattern: ({ url, sameOrigin }) => {
                if (!sameOrigin) return false;
                if (url.pathname === '/api/media/thumb-bundle') return false;
                if (!/^\/api\/(?:media|id-card\/photo)\//i.test(url.pathname)) return false;
                if (url.searchParams.get('priv') === '1' || url.searchParams.get('download') === '1') {
                  return false;
                }
                return url.searchParams.has('v') || url.searchParams.has('r');
              },
              handler: 'CacheFirst',
              options: {
                cacheName: 'cksb-media-cache-v3',
                expiration: {maxEntries: 800, maxAgeSeconds: 60 * 60 * 24 * 30},
                cacheableResponse: {statuses: [0, 200]},
              },
            },
            {
              urlPattern: ({ url, sameOrigin }) => {
                if (!sameOrigin) return false;
                if (url.pathname === '/api/media/thumb-bundle') return false;
                if (!url.pathname.startsWith('/api/media/')) return false;
                if (url.searchParams.get('priv') === '1' || url.searchParams.get('download') === '1') {
                  return false;
                }
                return true;
              },
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'cksb-media-cache-v3',
                expiration: {maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 7},
                cacheableResponse: {statuses: [0, 200]},
              },
            },
            {
              urlPattern: ({ url, sameOrigin }) =>
                sameOrigin &&
                /^\/(?:pwa-.*\.png|apple-touch-icon\.png)$/i.test(url.pathname),
              handler: 'CacheFirst',
              options: {
                cacheName: 'cksb-pwa-icons-v1',
                expiration: {maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 30},
                cacheableResponse: {statuses: [0, 200]},
              },
            },
            {
              urlPattern: ({ url, sameOrigin }) =>
                sameOrigin &&
                /^\/(?:src\/assets|assets)\/.*\.(png|jpe?g|webp|gif|svg)$/i.test(url.pathname),
              handler: 'CacheFirst',
              options: {
                cacheName: 'cksb-static-media-v1',
                expiration: {maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 * 30},
                cacheableResponse: {statuses: [0, 200]},
              },
            },
            {
              urlPattern: ({ url, sameOrigin }) =>
                sameOrigin && /^\/fonts\/.*\.(ttf|woff2?)$/i.test(url.pathname),
              handler: 'CacheFirst',
              options: {
                cacheName: 'cksb-fonts-v1',
                expiration: {maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365},
                cacheableResponse: {statuses: [0, 200]},
              },
            },
            {
              urlPattern: ({ url, sameOrigin }) =>
                !sameOrigin &&
                url.protocol === 'https:' &&
                /\.(png|jpe?g|webp|gif|svg)$/i.test(url.pathname),
              handler: 'CacheFirst',
              options: {
                cacheName: 'cksb-ext-images-v1',
                expiration: {maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 14},
                cacheableResponse: {statuses: [0, 200]},
              },
            },
            {
              urlPattern: ({ url }) => url.origin === 'https://fonts.googleapis.com',
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-stylesheets',
                expiration: {maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365},
                cacheableResponse: {statuses: [0, 200]},
              },
            },
            {
              urlPattern: ({ url }) => url.origin === 'https://fonts.gstatic.com',
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-webfonts',
                expiration: {maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365},
                cacheableResponse: {statuses: [0, 200]},
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
          type: 'module',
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
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (
              id.includes('node_modules/react/') ||
              id.includes('node_modules/react-dom/') ||
              id.includes('node_modules/scheduler/')
            ) {
              return 'react-vendor';
            }
            if (id.includes('node_modules/lucide-react/')) {
              return 'icons';
            }
          },
        },
      },
    },
    resolve: {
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
      allowedHosts: true as const,
    },
  };
});
