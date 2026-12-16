import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {VitePWA} from 'vite-plugin-pwa';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), VitePWA({
      register: true,
      includeAssets: ['favicon.ico', 'favicon.svg', 'favicon-16.png', 'favicon-32.png', 'apple-touch-icon.png', 'og-image.png'],
      manifest: {
        name: 'Shwari Agents',
        short_name: 'Shwari Agents',
        description: 'Multi-tenant AI workforce for WhatsApp, IG, Telegram & WebChat',
        theme_color: '#14151F',
        background_color: '#14151F',
        display: 'standalone',
        orientation: 'portrait',
        scope: '/',
        start_url: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        // What a tap on a pop-up does where the worker had to show it.
        importScripts: ['notification-click.js'],
        // Server routes that are reached by navigating (not fetch) must never get
        // the app shell: /api/go (hop to Meta sign-in) and the OAuth callbacks
        // were answered with index.html, so the router showed the 404 page.
        navigateFallbackDenylist: [/^\/api\//]
      }
    })],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      rollupOptions: {
        output: {
          // Vendor code changes far less often than app code, so splitting it
          // out keeps it cached across deploys.
          manualChunks: {
            react: ['react', 'react-dom', 'react-router-dom'],
            supabase: ['@supabase/supabase-js'],
          },
        },
      },
      // Use esbuild for faster, smaller builds (instead of terser)
      target: 'es2022',
      minify: 'esbuild',
      // Warn if a chunk exceeds 500KB (helps catch bundles that may cause lag)
      chunkSizeWarningLimit: 500 * 1024,
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
    },
  };
});
