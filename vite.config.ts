import preact from '@preact/preset-vite';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// `vite build` → dist/site: the standalone page and embed examples.
// `vite build --mode lib` → dist/lib: mai-chart.js + chunks next to skin/, sfx/, fonts/.
export default defineConfig(({ mode }) =>
  mode === 'lib'
    ? {
        plugins: [preact()],
        build: {
          outDir: 'dist/lib',
          emptyOutDir: true,
          target: 'es2022',
          minify: true,
          lib: { entry: resolve(import.meta.dirname, 'src/index.ts'), formats: ['es'], fileName: () => 'mai-chart.js' },
          rollupOptions: { output: { chunkFileNames: '[name]-[hash].js' } },
        },
      }
    : {
        base: './',
        server: { allowedHosts: true },
        plugins: [preact()],
        build: {
          outDir: 'dist/site',
          emptyOutDir: true,
          target: 'es2022',
          rollupOptions: {
            input: {
              index: resolve(import.meta.dirname, 'index.html'),
              player: resolve(import.meta.dirname, 'examples/player.html'),
              editor: resolve(import.meta.dirname, 'examples/editor.html'),
              api: resolve(import.meta.dirname, 'examples/api.html'),
            },
          },
        },
      },
);
