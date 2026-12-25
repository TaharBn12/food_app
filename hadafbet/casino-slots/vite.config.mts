import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    outDir: '../public/games/phaser-slots',
    emptyOutDir: true,
    assetsInlineLimit: 0,
  },
  esbuild: {
    jsxImportSource: 'phaser-jsx',
  },
});
