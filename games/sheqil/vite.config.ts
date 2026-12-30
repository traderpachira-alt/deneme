import { defineConfig } from 'vite';

// Relative base: the build works at any sub-path (e.g. /deneme/sheqil/ on GitHub Pages).
export default defineConfig({
  base: './',
  build: {
    target: 'es2020',
    // trials: bosalan.html is the emptying board (see src/trial.ts), hizli.html the fast board (see src/hizli)
    rollupOptions: { input: ['index.html', 'bosalan.html', 'hizli.html'] },
  },
});
