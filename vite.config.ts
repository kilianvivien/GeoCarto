import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath, URL } from 'node:url';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { webCsp } from './src/app/csp';

const { version } = createRequire(import.meta.url)('./package.json') as { version: string };

/**
 * Enforce the Content Security Policy in the built page itself, so it applies
 * on any static host. Skipped for desktop bundles, where Tauri applies the
 * policy from tauri.conf.json, and in dev, where Vite injects inline scripts.
 */
function contentSecurityPolicy(): Plugin {
  return {
    name: 'geocarto-csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        if (process.env.TAURI_ENV_PLATFORM) return html;
        const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
          ([, code]) => `sha256-${createHash('sha256').update(code).digest('base64')}`,
        );
        // Right after the charset: a policy only governs what follows it.
        return html.replace(
          /<meta charset="UTF-8" \/>/i,
          (charset) => `${charset}\n    <meta http-equiv="Content-Security-Policy" content="${webCsp(hashes)}" />`,
        );
      },
    },
  };
}

const unusedJspdfModule = fileURLToPath(new URL('./src/export/unusedJspdfModule.ts', import.meta.url));

export default defineConfig({
  // Single version source for both web and desktop builds; surfaced in the status bar.
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [react(), tailwindcss(), contentSecurityPolicy()],
  server: {
    proxy: {
      '/__geocarto_basemap/v4.pmtiles': {
        target: 'https://data.source.coop',
        changeOrigin: true,
        rewrite: () => '/protomaps/openstreetmap/v4.pmtiles',
      },
    },
  },
  // Workers are ES modules: the import worker lazy-loads its format decoders,
  // and the default IIFE worker format cannot code-split.
  worker: { format: 'es' },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      html2canvas: unusedJspdfModule,
      canvg: unusedJspdfModule,
      dompurify: unusedJspdfModule,
    },
  },
  build: {
    // Read by scripts/check-bundle-budget.mjs to follow real chunk dependencies.
    manifest: true,
    // Bundle budget is enforced separately by scripts/check-bundle-budget.mjs;
    // raising this just silences the rollup warning since our split chunks
    // (maplibre, konva) are intentionally large and downloaded in parallel.
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        // Split heavy renderer/exporter packages into their own chunks so the
        // initial shell parse stays small and the browser can fetch them in
        // parallel. M7 bundle hardening — keeps cold start headroom for the
        // PRD §7 < 2 s target.
        manualChunks(id) {
          // Shared virtual helpers: left to Rollup they land in an arbitrary vendor
          // chunk (deck.gl's, once), which then loads at startup just for them.
          if (id.includes('vite/preload-helper') || id.includes('commonjsHelpers')) return 'react';
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('?raw') && (id.includes('/maplibre-gl/') || id.includes('/pmtiles/'))) {
            return 'html-runtime';
          }
          if (id.includes('/maplibre-gl/')) return 'maplibre';
          if (id.includes('/pmtiles/') || id.includes('@protomaps/')) return 'pmtiles';
          if (id.includes('/konva/') || id.includes('/react-konva/')) return 'konva';
          if (id.includes('/@deck.gl/') || id.includes('/@luma.gl/')) return 'deck';
          if (id.includes('/react/') || id.includes('/react-dom/') || id.includes('/scheduler/')) {
            return 'react';
          }
          return undefined;
        },
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      reportsDirectory: 'coverage',
      reporter: ['text', 'json-summary', 'html'],
      include: ['src/project/**/*.{ts,tsx}', 'src/state/**/*.{ts,tsx}', 'src/export/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**'],
      thresholds: {
        statements: 45,
        // Recalibrated from 70 with Vitest 5: its V8 provider maps branches
        // from the AST, which counts far more of them (the same suite measured
        // 74% under Vitest 3 and 42% under Vitest 5).
        branches: 40,
        functions: 55,
        lines: 45,
      },
    },
  },
});
