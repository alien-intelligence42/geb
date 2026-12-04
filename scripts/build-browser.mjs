import { execFileSync } from 'node:child_process';
import { readdir, readFile, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';

const root=resolve(import.meta.dirname,'..');
for(const script of ['build-browser-engine.mjs','vendor-browser-python.mjs']){
 execFileSync(process.execPath,[join(root,'scripts',script)],{cwd:root,stdio:'inherit'});
}
for(const args of [['typescript/bin/tsc','--noEmit'],['vite/bin/vite.js','build','--mode','browser']]){
 execFileSync(process.execPath,[join(root,'node_modules',args[0]),...args.slice(1)],{cwd:root,stdio:'inherit'});
}
const dist=join(root,'dist'),files=[];
await writeFile(join(dist,'THIRD_PARTY_NOTICES.txt'),'This browser release includes Three.js.\n\n'+await readFile(join(root,'node_modules/three/LICENSE'),'utf8')+'\nPyodide and Python licenses are included under python/v314.0.8/.\n');
// These textures/audio belong to the server-backed 3D lake expansion.
await rm(join(dist,'assets','lake'),{recursive:true,force:true});
async function walk(directory,prefix=''){
 for(const entry of await readdir(directory,{withFileTypes:true})){
  const name=prefix+entry.name;
  if(entry.isDirectory()){if(name!=='python')await walk(join(directory,entry.name),name+'/');}
  else if(name!=='sw.js')files.push(name);
 }
}
await walk(dist);
files.sort();
// Include cache policy revisions so a worker upgrade never writes into the active cache.
const hash=createHash('sha256').update('reload-precache-v1');
for(const file of files){hash.update(file);hash.update(await readFile(join(dist,file)));}
const cacheName='geb-browser-'+hash.digest('hex').slice(0,16);
// Bypass the HTTP cache during installation: otherwise a fresh release can
// permanently cache the previous index.html alongside the new hashed assets.
// The core game is cached together. Python is fetched and cached on first use.
// A waiting update activates after old tabs close, keeping their assets intact.
await writeFile(join(dist,'sw.js'),`
const CACHE=${JSON.stringify(cacheName)};
const FILES=${JSON.stringify(['./',...files.map(file=>'./'+file)])};
const ROOT=new URL('./',self.location).href;
const URLS=new Set(FILES.map(file=>new URL(file,ROOT).href));
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES.map(file=>new Request(new URL(file,ROOT),{cache:'reload'}))))));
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
`);
console.log(`Browser game ready: dist/; ${files.length} core assets cached, Python loads on demand.`);
