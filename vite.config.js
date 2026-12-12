import { defineConfig } from 'vite';
export default defineConfig(({mode}) => ({
  root: 'apps/web',
  base: mode === 'pages' ? './' : '/',
  server: mode === 'pages' ? {} : { proxy: { '/api': { target: 'http://127.0.0.1:3000', ws: true } } },
  build: { outDir: mode === 'pages' ? 'dist-pages' : 'dist', emptyOutDir: true },
}));
