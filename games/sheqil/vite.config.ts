import { defineConfig } from 'vite';

// Relative base: the build works at any sub-path (e.g. /deneme/sheqil/ on GitHub Pages).
export default defineConfig({
  base: './',
  build: {
    target: 'es2020',
    // index.html is the game (src/hizli), sira.html a trial of it with full rows instead of colours,
    // bolumler.html the earlier game with 15 levels (src/main.ts)
    rollupOptions: {
      input: ['index.html', 'sira.html', 'bolumler.html'],
      // pages that are already open look for a newer script of this name (src/hizli/update.ts)
      output: { chunkFileNames: (c) => `assets/${c.name === 'main' ? 'index' : '[name]'}-[hash].js` },
    },
  },
});
