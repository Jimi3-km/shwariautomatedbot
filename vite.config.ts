import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {VitePWA} from 'vite-plugin-pwa';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), VitePWA({
      register: true,
      includeAssets: ['favicon.ico'],
      manifest: {
        name: 'Shwari AI Workforce',
        short_name: 'Shwari',
        description: 'Multi-tenant AI workforce for WhatsApp, IG, Telegram & WebChat',
        theme_color: '#14b8a6',
        background_color: '#ffffff',
        display: 'standalone',
        orientation: 'portrait',
        scope: '/',
        start_url: '/'
      },
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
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
