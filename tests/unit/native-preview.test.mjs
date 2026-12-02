import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

// Exercise the browser-independent feed without launching a browser or server.
const source=await readFile(new URL('../../apps/web/src/native-preview.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const {NativePreviewFeed}=await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
const pixels=(color=4)=>Array.from({length:64},()=>Array(64).fill(color));
const response=value=>new Response(JSON.stringify(value),{status:200,headers:{'Content-Type':'application/json'}});
const context=(id,nodes)=>({id,token:`journey-${id}`,state:{nodes:nodes.map(([game_id,unlocked])=>({game_id,unlocked}))}});
const credential=(id,journey_id,game_id,updated=1)=>({id,journey_id,game_id,updated,token:`token-${id}`});
const run=(id,journey_id,game_id,actions=7)=>({run_id:id,journey_id,game_id,actions,observation:{frame:[pixels(2),pixels(9)]}});

function environment(t,records,handler){
 const oldFetch=globalThis.fetch,oldStorage=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 const calls=[];
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>key==='geb.arc3.runs'?JSON.stringify(records):null}});
 globalThis.fetch=async(url,options)=>{calls.push({url,options});return handler(url,options);};
 t.after(()=>{
  globalThis.fetch=oldFetch;
  if(oldStorage)Object.defineProperty(globalThis,'localStorage',oldStorage);else delete globalThis.localStorage;
 });
 return calls;
}

test('only unlocked nodes use their own latest saved run; catalog is cached while saved frames refresh',async t=>{
 let actions=7,shown;
 const records=[credential('other','another-journey','a',99),credential('older','lake','a',1),credential('newest','lake','a',2),credential('locked','lake','c',100)];
 const calls=environment(t,records,url=>{
  if(url.endsWith('/environments'))return response({games:['a','b','c'].map(id=>({id,preview:pixels(3)}))});
  assert.equal(url,'/api/v1/arc3/runs/newest');return response(run('newest','lake','a',actions));
 });
 const feed=new NativePreviewFeed(value=>{shown=value;});t.after(()=>feed.destroy());
 const lake=context('lake',[['a',true],['b',true],['c',false]]);
 await feed.sync(lake);
 assert.deepEqual([...shown.keys()],[0,1]);
 assert.equal(shown.get(0).source,'saved');assert.equal(shown.get(0).actions,7);
 assert.deepEqual(shown.get(0).frame,pixels(9));
 assert.equal(shown.get(1).source,'initial');assert.equal(shown.get(1).actions,0);
 assert.equal(calls.find(call=>call.url.endsWith('/newest')).options.headers.Authorization,'Bearer token-newest');
 assert.equal(calls.find(call=>call.url.endsWith('/environments')).options.headers,undefined);
 actions=8;await feed.sync(lake);
 assert.equal(shown.get(0).actions,8);
 assert.equal(calls.filter(call=>call.url.endsWith('/environments')).length,1);
 assert.equal(calls.filter(call=>call.url.endsWith('/newest')).length,2);
 assert.ok(calls.every(call=>call.options.method==='GET'));
 // A later server snapshot may restrict a node; its image disappears immediately.
 await feed.sync(context('lake',[['a',false],['b',true],['c',false]]));
 assert.deepEqual([...shown.keys()],[1]);
 assert.equal(calls.filter(call=>call.url.endsWith('/newest')).length,2);
});

test('invalid private observations fall back to public pixels and invalid catalog images are omitted',async t=>{
 let saved=run('own','lake','a'),shown;
 const badPalette=pixels();badPalette[0][0]=16;
 const calls=environment(t,[credential('own','lake','a')],url=>url.endsWith('/environments')?response({games:[{id:'a',preview:pixels(3)},{id:'b',preview:badPalette},{id:'c',preview:pixels().slice(1)}]}):response(saved));
 const feed=new NativePreviewFeed(value=>{shown=value;});t.after(()=>feed.destroy());
 const lake=context('lake',[['a',true],['b',true],['c',true]]);
 await feed.sync(lake);assert.equal(shown.get(0).source,'saved');
 const malformed=[
  {...run('own','wrong-journey','a')},
  {...run('wrong-run','lake','a')},
  {...run('own','lake','wrong-game')},
  {...run('own','lake','a'),actions:-1},
  {...run('own','lake','a'),observation:{frame:[badPalette]}},
  {...run('own','lake','a'),observation:{frame:[pixels().map(row=>row.slice(1))]}},
  {...run('own','lake','a'),observation:{frame:[]}},
 ];
 for(const invalid of malformed){
  saved=invalid;await feed.sync(lake);
  assert.deepEqual([...shown.keys()],[0]);assert.equal(shown.get(0).source,'initial');
  assert.deepEqual(shown.get(0).frame,pixels(3));
 }
 assert.equal(calls.filter(call=>call.url.endsWith('/environments')).length,1);
});

test('changing journey aborts requests and ignores late authenticated frames even if fetch ignores abort',async t=>{
 let release,started,shown;
 const accepted=new Promise(resolve=>{started=resolve;});
 const late=new Promise(resolve=>{release=resolve;});
 const calls=environment(t,[credential('first','first-lake','a'),credential('second','second-lake','b')],url=>{
  if(url.endsWith('/environments'))return response({games:['a','b'].map(id=>({id,preview:pixels(3)}))});
  if(url.endsWith('/first')){started();return late;}
  return response(run('second','second-lake','b',12));
 });
 const deliveries=[];
 const feed=new NativePreviewFeed(value=>{shown=value;deliveries.push([...value.values()].map(preview=>preview.gameId));});t.after(()=>feed.destroy());
 const first=feed.sync(context('first-lake',[['a',true]]));await accepted;
 await feed.sync(context('second-lake',[['b',true]]));
 assert.equal(calls.find(call=>call.url.endsWith('/first')).options.signal.aborted,true);
 assert.equal(shown.get(0).gameId,'b');assert.equal(shown.get(0).actions,12);
 const count=deliveries.length;
 release(response(run('first','first-lake','a',99)));await first;
 assert.equal(deliveries.length,count);assert.equal(shown.get(0).gameId,'b');
 assert.ok(deliveries.some(delivery=>delivery.length===0));
});

test('destroy aborts outstanding reads and prevents any later publication or requests',async t=>{
 let release,started;
 const accepted=new Promise(resolve=>{started=resolve;});
 const late=new Promise(resolve=>{release=resolve;});
 const calls=environment(t,[credential('own','lake','a')],url=>{
  if(url.endsWith('/environments'))return response({games:[{id:'a',preview:pixels()}]});
  started();return late;
 });
 const deliveries=[],feed=new NativePreviewFeed(value=>deliveries.push(value));
 const lake=context('lake',[['a',true]]),pending=feed.sync(lake);await accepted;
 feed.destroy();const count=deliveries.length;
 release(response(run('own','lake','a')));await pending;await feed.sync(lake);
 assert.equal(deliveries.length,count);assert.equal(calls.length,2);
 assert.ok(calls.every(call=>call.options.signal.aborted));
});
