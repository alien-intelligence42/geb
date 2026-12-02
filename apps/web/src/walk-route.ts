import { advanceWalk, canStand, type WalkWorld } from './continuous-walk';
import type {Position} from './types';

/** Public traversable ground only. This is navigation, never a puzzle solution. */
export function findWalkRoute(world:WalkWorld,target:Position,adjacent=false):Position[]|null {
 const close=(p:Position)=>Math.hypot(p.x-target.x,p.y-target.y)<=(adjacent?1.05:.006);
 if(close(world.player))return [];
 const center={x:Math.round(world.player.x),y:Math.round(world.player.y)},anchors:Position[]=[];
 for(let y=center.y-1;y<=center.y+1;y++)for(let x=center.x-1;x<=center.x+1;x++){
  const p={x,y};if(!canStand(world,p))continue;
  const dx=x-world.player.x,dy=y-world.player.y,distance=Math.hypot(dx,dy);
  const reached=distance<.001?p:advanceWalk(world,world.player,{type:'walk',dx:dx/distance,dy:dy/distance,dt_ms:Math.ceil(distance/1.15*1000)});
  if(Math.hypot(reached.x-x,reached.y-y)<.006)anchors.push(p);
 }
 anchors.sort((a,b)=>Math.hypot(a.x-world.player.x,a.y-world.player.y)-Math.hypot(b.x-world.player.x,b.y-world.player.y));
 const anchor=anchors[0];if(!anchor)return null;
 const queue:{p:Position;path:Position[]}[]=[{p:anchor,path:Math.hypot(anchor.x-world.player.x,anchor.y-world.player.y)>.006?[anchor]:[]}];
 const seen=new Set([`${anchor.x},${anchor.y}`]);
 while(queue.length){
  const {p,path}=queue.shift()!;if(close(p))return path;
  for(const [dx,dy] of [[0,-1],[-1,0],[1,0],[0,1]]){
   const n={x:p.x+dx,y:p.y+dy},key=`${n.x},${n.y}`;
   if(seen.has(key)||!canStand(world,n))continue;
   seen.add(key);queue.push({p:n,path:[...path,n]});
  }
 }
 return null;
}
