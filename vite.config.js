import { defineConfig } from 'vite';
export default defineConfig(({mode}) => ({
 root: 'apps/web',
 base: './',
 define: { __GEB_BROWSER__: JSON.stringify(mode === 'browser') },
 server: { proxy: mode === 'browser' ? undefined : { '/api': { target: 'http://127.0.0.1:3000', ws: true } } },
 build: { outDir: mode === 'browser' ? '../../dist' : 'dist', emptyOutDir: true },
}));
