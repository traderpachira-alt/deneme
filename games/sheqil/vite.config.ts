import { defineConfig } from 'vite';

// Relative base: the build works at any sub-path (e.g. /deneme/sheqil/ on GitHub Pages).
export default defineConfig({
  base: './',
  build: {
    target: 'es2020',
    // hizli.html is the trial of the fast board (see src/hizli)
    rollupOptions: { input: ['index.html', 'hizli.html'] },
  },
});
