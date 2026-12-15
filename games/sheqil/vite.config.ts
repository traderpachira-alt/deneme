import { defineConfig } from 'vite';

// Relative base: the build works at any sub-path (e.g. /deneme/sheqil/ on GitHub Pages).
export default defineConfig({
  base: './',
  build: { target: 'es2020' },
});
