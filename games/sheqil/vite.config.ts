import { defineConfig } from 'vite';

// Relative base: the build works at any sub-path (e.g. /deneme/sheqil/ on GitHub Pages).
export default defineConfig({
  base: './',
  build: {
    target: 'es2020',
    // bosalan.html is the trial of the emptying board (see src/trial.ts)
    rollupOptions: { input: ['index.html', 'bosalan.html'] },
  },
});
