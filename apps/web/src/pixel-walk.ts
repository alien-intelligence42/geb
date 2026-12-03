import type { Position } from './types';
import type { WalkAction, WalkWorld } from './continuous-walk';

export const PIXEL_WALK_SPEED = 3;
const HALF_WIDTH = .18, HALF_HEIGHT = .12;
// Match the worktable legs, not the wider tabletop or props above them.
const ENTITY_HALF_WIDTH = .38, ENTITY_HALF_HEIGHT = .35, STATION_HALF_WIDTH = 21 / 32;

/** Same foot rectangle and collision sweep as geb-core's authoritative walking. */
export function canStandPixel(world: WalkWorld, p: Position): boolean {
 return canStandWith(world,p,true);
}

function canStandWith(world:WalkWorld,p:Position,wideStations:boolean):boolean {
 if(!Number.isFinite(p.x)||!Number.isFinite(p.y))return false;
 const width=world.tiles[0]?.length??0,height=world.tiles.length;
 if(p.x-HALF_WIDTH<-.5||p.y-HALF_HEIGHT<-.5||p.x+HALF_WIDTH>width-.5||p.y+HALF_HEIGHT>height-.5)return false;
 for(let y=Math.floor(p.y-HALF_HEIGHT+.5);y<=Math.floor(p.y+HALF_HEIGHT+.5);y++)for(let x=Math.floor(p.x-HALF_WIDTH+.5);x<=Math.floor(p.x+HALF_WIDTH+.5);x++){
  if(![1,2].includes(world.tiles[y]?.[x]))continue;
  if(Math.abs(p.x-x)<.5+HALF_WIDTH-1e-9&&Math.abs(p.y-y)<.5+HALF_HEIGHT-1e-9)return false;
 }
 return !world.entities.some(e=>{
  const halfX=wideStations&&(e.kind==='station'||e.challenge_id)?STATION_HALF_WIDTH:ENTITY_HALF_WIDTH;
  return Math.abs(p.x-e.position.x)<halfX+HALF_WIDTH-1e-9&&Math.abs(p.y-e.position.y)<ENTITY_HALF_HEIGHT+HALF_HEIGHT-1e-9;
 });
}

/** Only relocate old valid saves caught by the newly solid side of a desk. */
function restoreFooting(world:WalkWorld,p:Position):Position|null {
 if(canStandPixel(world,p))return p;
 if(!canStandWith(world,p,false))return null;
 const candidates=world.entities.filter(e=>e.kind==='station'||e.challenge_id).map(e=>({
  x:e.position.x+Math.sign(p.x-e.position.x)*(HALF_WIDTH+STATION_HALF_WIDTH),y:p.y,
 })).filter(candidate=>Math.abs(candidate.x-p.x)<=STATION_HALF_WIDTH-ENTITY_HALF_WIDTH+1e-9&&canStandPixel(world,candidate));
 candidates.sort((a,b)=>Math.abs(a.x-p.x)-Math.abs(b.x-p.x));return candidates[0]??null;
}

export function advancePixelWalk(world:WalkWorld,start:Position,action:WalkAction):Position {
 const footing=restoreFooting(world,start);if(!footing)return {...start};
 let {dx,dy}=action;const length=Math.hypot(dx,dy);if(length>1){dx/=length;dy/=length;}
 const distance=PIXEL_WALK_SPEED*action.dt_ms/1000,steps=Math.max(1,Math.ceil(distance*Math.min(length,1)/.04));
 const x=dx*distance/steps,y=dy*distance/steps;let p={...footing};
 for(let i=0;i<steps;i++){const horizontal={x:p.x+x,y:p.y};if(canStandPixel(world,horizontal))p=horizontal;const vertical={x:p.x,y:p.y+y};if(canStandPixel(world,vertical))p=vertical;}
 return p;
}

/** Reach an entity on public geometry without cutting across blocked corners. */
export function pixelWalkRoute(world:WalkWorld,target:Position,adjacent=false):Position[]|null {
 const start=restoreFooting(world,world.player);if(!start)return null;
 const close=(p:Position)=>Math.hypot(p.x-target.x,p.y-target.y)<=(adjacent?1.02:.006);
 if(close(start))return [];
 const center={x:Math.round(start.x),y:Math.round(start.y)},anchors:Position[]=[];
 for(let y=center.y-1;y<=center.y+1;y++)for(let x=center.x-1;x<=center.x+1;x++){
  const p={x,y};if(!canStandPixel(world,p))continue;
  const dx=x-start.x,dy=y-start.y,distance=Math.hypot(dx,dy);
  const reached=distance<.001?p:advancePixelWalk(world,start,{type:'walk',dx:dx/distance,dy:dy/distance,dt_ms:Math.ceil(distance/PIXEL_WALK_SPEED*1000)});
  if(Math.hypot(reached.x-x,reached.y-y)<.006)anchors.push(p);
 }
 anchors.sort((a,b)=>Math.hypot(a.x-start.x,a.y-start.y)-Math.hypot(b.x-start.x,b.y-start.y));
 const anchor=anchors[0];if(!anchor)return null;
 const queue:{p:Position;path:Position[]}[]=[{p:anchor,path:Math.hypot(anchor.x-start.x,anchor.y-start.y)>.006?[anchor]:[]}],seen=new Set([`${anchor.x},${anchor.y}`]);
 let head=0;while(head<queue.length){const {p,path}=queue[head++];if(close(p))return path;for(const [dx,dy]of [[0,-1],[-1,0],[1,0],[0,1]]){const n={x:p.x+dx,y:p.y+dy},key=`${n.x},${n.y}`;if(seen.has(key)||!canStandPixel(world,n))continue;seen.add(key);queue.push({p:n,path:[...path,n]});}}
 return null;
}
