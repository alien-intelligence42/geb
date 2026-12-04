import { defineConfig } from '@playwright/test';
export default defineConfig({
 testDir:'./tests/end-to-end',
 testMatch:['browser-play.spec.js','browser-music.spec.js','browser-i18n.spec.js','browser-new-game.spec.js'],
 outputDir:'test-results/browser-play',
 timeout:90000,
 workers:1,
 use:{storageState:{cookies:[],origins:[{origin:'http://127.0.0.1:3200',localStorage:[{name:'geb.locale',value:'zh-CN'}]}]},baseURL:'http://127.0.0.1:3200',viewport:{width:1440,height:900},screenshot:'only-on-failure',trace:'retain-on-failure',launchOptions:process.env.GEB_CHROMIUM?{executablePath:process.env.GEB_CHROMIUM}:{}},
 webServer:{command:'npm run preview:browser',url:'http://127.0.0.1:3200',reuseExistingServer:false,timeout:30000,gracefulShutdown:{signal:'SIGTERM',timeout:5000}},
 reporter:'list',
});
