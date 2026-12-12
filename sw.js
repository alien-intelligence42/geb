const CACHE="geb-guild-a891511dd3d95497";
const FILES=["index.html","engine/geb-browser.wasm?v=ed1751531aae5387","assets/browser-api-BY6rtMTB.js","assets/browser-store-B7stFba8.js","assets/compass-CJe_EV7S.svg","assets/courtyard-dusk-D7YmxlsL.webp","assets/expedition-dusk-DTSaO4e8.webp","assets/guild-dusk-CrZtXUiz.webp","assets/index-D51xiZ_2.js","assets/index-xCWqgIxi.css"];
// Generated builds prepend CACHE and FILES. All URLs are relative to the
// worker's directory so a repository Pages site works under /geb/ as well.
const root = new URL('./', self.location);
const assets = new Set(FILES.map(file => new URL(file, root).href));
const index = new URL('index.html', root).href;
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  await cache.addAll([...assets].map(url => new Request(url, {cache:'reload'})));
  await self.skipWaiting();
})()));

self.addEventListener('activate', event => event.waitUntil((async () => {
  // Retire the former farm shell. Player databases are independent of CacheStorage.
  for (const name of await caches.keys()) {
    if (name !== CACHE && (name.startsWith('geb-browser-') || name.startsWith('geb-guild-'))) {
      const cache = await caches.open(name);
      if (await cache.match(index, {ignoreVary:true})) await caches.delete(name);
    }
  }
  await self.clients.claim();
})()));

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const page = request.url.split('?')[0];
  if (request.mode === 'navigate' && (page === root.href || page === index)) {
    event.respondWith(fetch(request, {cache:'no-cache'}).catch(async () => (await caches.open(CACHE)).match(index, {ignoreVary:true})));
  } else if (assets.has(request.url)) {
    // Module and stylesheet requests carry a different Origin header from
    // install-time fetches. These are the same immutable, same-site files.
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      return await cache.match(request, {ignoreVary:true}) || fetch(request);
    })());
  }
});
