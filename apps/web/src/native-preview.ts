import { gameStorage } from './browser-save-slots';
import type { JourneyContext } from './journey';

export interface NativePreview {
 gameId:string;
 frame:number[][];
 source:'initial'|'saved';
 actions:number;
}

interface SavedRun { id:string; token:string; gameId:string; updated:number }
interface SavedFrame { runId:string; preview:NativePreview }

const object=(value:unknown):Record<string,unknown>|null=>value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;

/** Copy only complete, public ARC observations. Malformed images stay blank. */
function frame(value:unknown):number[][]|null {
 if(!Array.isArray(value)||value.length!==64)return null;
 const result:number[][]=[];
 for(const row of value){
  if(!Array.isArray(row)||row.length!==64)return null;
  const pixels:number[]=[];
  for(const pixel of row){
   if(typeof pixel!=='number'||!Number.isInteger(pixel)||pixel<0||pixel>15)return null;
   pixels.push(pixel);
  }
  result.push(pixels);
 }
 return result;
}

function latestRuns(journeyId:string,allowed:ReadonlySet<string>):Map<string,SavedRun> {
 const result=new Map<string,SavedRun>();
 try {
  const saved:unknown=JSON.parse(gameStorage.getItem('geb.arc3.runs')??'[]');
  if(!Array.isArray(saved))return result;
  for(const value of saved){
   const entry=object(value);
   if(!entry||entry.journey_id!==journeyId||typeof entry.game_id!=='string'||!allowed.has(entry.game_id)||typeof entry.id!=='string'||!entry.id||typeof entry.token!=='string'||!entry.token)continue;
   // Older credential records may predate updated; their array order breaks ties.
   const updated=typeof entry.updated==='number'&&Number.isFinite(entry.updated)?entry.updated:0;
   const previous=result.get(entry.game_id);
   if(!previous||updated>previous.updated)result.set(entry.game_id,{id:entry.id,token:entry.token,gameId:entry.game_id,updated});
  }
 }catch { /* Unavailable or damaged local storage still permits public previews. */ }
 return result;
}

/** Read-only shore previews: observing an instrument never starts a native run. */
export class NativePreviewFeed {
 private catalog:Map<string,NativePreview>|null=null;
 private savedFrames=new Map<string,SavedFrame>();
 private shown:ReadonlyMap<number,NativePreview>=new Map();
 private journeyId:string|null=null;
 private generation=0;
 private controller:AbortController|null=null;
 private destroyed=false;

 constructor(private readonly onFrames:(frames:ReadonlyMap<number,NativePreview>)=>void){}

 async sync(context:JourneyContext):Promise<void> {
  if(this.destroyed)return;
  this.controller?.abort();
  const generation=++this.generation,controller=new AbortController();
  this.controller=controller;
  const current=()=>!this.destroyed&&generation===this.generation&&!controller.signal.aborted;
  const journeyId=context.id;
  if(this.journeyId!==journeyId){
   this.journeyId=journeyId;this.savedFrames.clear();this.shown=new Map();
   this.onFrames(this.shown);
  }
  // Snapshot identity and unlocks before awaiting; callers may update state in place.
  const nodes=context.state.nodes.flatMap((node,index)=>node.unlocked&&typeof node.game_id==='string'?[{index,gameId:node.game_id}]:[]);
  const allowed=new Set(nodes.map(node=>node.gameId));
  const runs=latestRuns(journeyId,allowed);
  for(const [gameId,saved] of this.savedFrames)if(runs.get(gameId)?.id!==saved.runId)this.savedFrames.delete(gameId);
  const publish=()=>{
   if(!current())return;
   const next=new Map<number,NativePreview>();
   for(const node of nodes){
    const preview=this.savedFrames.get(node.gameId)?.preview??this.catalog?.get(node.gameId);
    if(preview)next.set(node.index,preview);
   }
   if(next.size===this.shown.size&&[...next].every(([index,preview])=>this.shown.get(index)===preview))return;
   this.shown=next;this.onFrames(next);
  };
  publish();
  // Optional scenery must not leave a long-running request behind on close.
  const timeout=setTimeout(()=>controller.abort(),10000);
  try {
   const catalog=this.catalog?Promise.resolve():this.read('/api/v1/arc3/environments',controller.signal).then(value=>{
    if(!current())return;
    const games=object(value)?.games;
    if(!Array.isArray(games))return;
    const previews=new Map<string,NativePreview>();
    for(const value of games){
     const game=object(value),pixels=frame(game?.preview);
     if(game&&typeof game.id==='string'&&pixels)previews.set(game.id,{gameId:game.id,frame:pixels,source:'initial',actions:0});
    }
    this.catalog=previews;publish();
   });
   const saved=[...runs.values()].map(async run=>{
    const value=object(await this.read(`/api/v1/arc3/runs/${encodeURIComponent(run.id)}`,controller.signal,run.token));
    if(!current())return;
    const observation=object(value?.observation),frames=observation?.frame;
    const pixels=Array.isArray(frames)&&frames.length?frame(frames.at(-1)):null;
    if(value?.run_id!==run.id||value.game_id!==run.gameId||value.journey_id!==journeyId||typeof value.actions!=='number'||!Number.isSafeInteger(value.actions)||value.actions<0||!pixels){
     // A failed/mismatched credential must not retain an old private image.
     this.savedFrames.delete(run.gameId);publish();return;
    }
    this.savedFrames.set(run.gameId,{runId:run.id,preview:{gameId:run.gameId,frame:pixels,source:'saved',actions:value.actions}});
    publish();
   });
   await Promise.all([catalog,...saved]);
  }finally {
   clearTimeout(timeout);
   if(this.controller===controller)this.controller=null;
  }
 }

 destroy():void {
  if(this.destroyed)return;
  this.destroyed=true;this.generation++;this.controller?.abort();this.controller=null;
  this.catalog=null;this.savedFrames.clear();this.shown=new Map();this.journeyId=null;
 }

 private async read(url:string,signal:AbortSignal,token?:string):Promise<unknown> {
  try {
   const response=await fetch(url,{method:'GET',signal,...(token?{headers:{Authorization:`Bearer ${token}`}}:{})});
   return response.ok?await response.json():null;
  }catch { return null; }
 }
}
