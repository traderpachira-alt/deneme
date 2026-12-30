import { defineConfig } from 'vite';

// Relative base: the build works at any sub-path (e.g. /deneme/sheqil/ on GitHub Pages).
export default defineConfig({
  base: './',
  build: {
    target: 'es2020',
    // index.html is the game (src/hizli), bolumler.html the earlier game with 15 levels (src/main.ts)
    rollupOptions: { input: ['index.html', 'bolumler.html'] },
  },
});
