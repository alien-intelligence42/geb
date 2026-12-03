
const CACHE="geb-browser-2f3dcf4aee0e5900";
const FILES=["./","./THIRD_PARTY_NOTICES.txt","./assets/browser-api-CuiOCKhk.js","./assets/browser-harness-BC8o3VuG.py","./assets/browser-python.worker-DHswpqkb.js","./assets/index-L39pT0Ca.js","./assets/index-vU01iw4k.css","./engine/geb-browser.wasm","./index.html"];
const ROOT=new URL('./',self.location).href;
const URLS=new Set(FILES.map(file=>new URL(file,ROOT).href));
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES))));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const key of await caches.keys())if(key.startsWith('geb-browser-')&&key!==CACHE)await caches.delete(key);
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==self.location.origin)return;
 if(!URLS.has(url.href)&&!url.href.startsWith(ROOT+'python/')&&request.mode!=='navigate')return;
 event.respondWith((async()=>{
  const cache=await caches.open(CACHE),cached=await cache.match(request,{ignoreVary:true});
  if(cached)return cached;
  try{const response=await fetch(request);if(response.ok&&(URLS.has(url.href)||url.href.startsWith(ROOT+'python/')))await cache.put(request,response.clone());return response;}
  catch(error){if(request.mode==='navigate'){const index=await cache.match(new URL('index.html',ROOT).href,{ignoreVary:true});if(index)return index;}throw error;}
 })());
});
