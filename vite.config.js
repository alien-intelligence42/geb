import { defineConfig } from 'vite';
export default defineConfig({ root: 'apps/web', server: { proxy: { '/api': { target: 'http://127.0.0.1:3000', ws: true } } }, build: { outDir: 'dist', emptyOutDir: true } });
