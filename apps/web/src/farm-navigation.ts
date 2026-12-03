import { FARM_WIDTH, FARM_HEIGHT, isFarmWalkable } from './farm-art';
import type { Position } from './types';

const STEP=4,COLS=Math.floor(FARM_WIDTH/STEP)+1,ROWS=Math.floor(FARM_HEIGHT/STEP)+1;
const grid=new Map<number,boolean>();
const key=(p:Position)=>Math.round(p.y/STEP)*COLS+Math.round(p.x/STEP);
const point=(id:number):Position=>({x:(id%COLS)*STEP,y:Math.floor(id/COLS)*STEP});

/** Keep the whole footbox inside the lane, including when crossing a junction. */
export function canStandOnFarm(x:number,y:number):boolean {
 return [-4,0,4].every(dx=>[-2,0,2].every(dy=>isFarmWalkable(x+dx,y+dy)));
}
function gridOpen(id:number):boolean {
 if(!grid.has(id)){const p=point(id);grid.set(id,canStandOnFarm(p.x,p.y));}
 return grid.get(id)!;
}

/** Match the movement sweep, including its horizontal-then-vertical order. */
export function canTraverseFarm(from:Position,to:Position):boolean {
 if(!canStandOnFarm(from.x,from.y)||!canStandOnFarm(to.x,to.y))return false;
 const steps=Math.max(1,Math.ceil(Math.hypot(to.x-from.x,to.y-from.y)/2));
 const dx=(to.x-from.x)/steps,dy=(to.y-from.y)/steps;
 for(let i=1;i<=steps;i++){
  const x=from.x+dx*i,y=from.y+dy*i;
  if(!canStandOnFarm(x,y-dy)||!canStandOnFarm(x,y))return false;
 }
 return true;
}

/** Migrate old grass/overlap saves to nearby road without discarding exploration. */
export function nearestFarmPosition(origin:Position):Position {
 if(canStandOnFarm(origin.x,origin.y))return {...origin};
 const x=Number.isFinite(origin.x)?Math.max(0,Math.min(FARM_WIDTH,origin.x)):512;
 const y=Number.isFinite(origin.y)?Math.max(0,Math.min(FARM_HEIGHT,origin.y)):390;
 let best={x:512,y:390},distance=Infinity;
 for(let row=0;row<ROWS;row++)for(let col=0;col<COLS;col++){
  const p={x:col*STEP,y:row*STEP},d=Math.hypot(p.x-x,p.y-y);
  if(d<distance&&gridOpen(row*COLS+col)){best=p;distance=d;}
 }
 return best;
}

function anchors(p:Position):Position[] {
 const cx=Math.round(p.x/STEP),cy=Math.round(p.y/STEP),found:Position[]=[];
 for(let y=cy-2;y<=cy+2;y++)for(let x=cx-2;x<=cx+2;x++){
  if(x<0||y<0||x>=COLS||y>=ROWS)continue;
  const at={x:x*STEP,y:y*STEP};
  if(gridOpen(key(at))&&canTraverseFarm(p,at))found.push(at);
 }
 return found;
}

/** Every segment obeys the same footbox and road limits as manual walking. */
export function findFarmRoute(start:Position,target:Position):Position[] {
 if(!canStandOnFarm(start.x,start.y)||!canStandOnFarm(target.x,target.y))return [];
 if(Math.hypot(target.x-start.x,target.y-start.y)<.001)return [];
 if(canTraverseFarm(start,target))return [{...target}];
 const starts=anchors(start),goals=new Set(anchors(target).filter(p=>canTraverseFarm(p,target)).map(key));
 if(!starts.length||!goals.size)return [];
 const came=new Map<number,number>(),cost=new Map<number,number>(),closed=new Set<number>();
 const heap:{id:number;score:number}[]=[];
 const push=(id:number,score:number)=>{
  heap.push({id,score});let i=heap.length-1;
  while(i>0){const parent=(i-1)>>1;if(heap[parent].score<=score)break;[heap[i],heap[parent]]=[heap[parent],heap[i]];i=parent;}
 };
 const pop=()=>{
  const result=heap[0],last=heap.pop()!;
  if(heap.length){heap[0]=last;let i=0;while(true){let child=i*2+1;if(child>=heap.length)break;if(child+1<heap.length&&heap[child+1].score<heap[child].score)child++;if(heap[i].score<=heap[child].score)break;[heap[i],heap[child]]=[heap[child],heap[i]];i=child;}}
  return result.id;
 };
 const estimate=(p:Position)=>Math.hypot(p.x-target.x,p.y-target.y)/STEP;
 for(const p of starts){const id=key(p),d=Math.hypot(p.x-start.x,p.y-start.y)/STEP;came.set(id,-1);cost.set(id,d);push(id,d+estimate(p));}
 while(heap.length){
  const id=pop();if(closed.has(id))continue;closed.add(id);
  if(goals.has(id)){
   const route:Position[]=[{...target}];let at=id;
   while(at!==-1){const p=point(at);if(Math.hypot(p.x-route.at(-1)!.x,p.y-route.at(-1)!.y)>.001)route.push(p);at=came.get(at)!;}
   route.reverse();if(Math.hypot(route[0].x-start.x,route[0].y-start.y)<.001)route.shift();return route;
  }
  const p=point(id);
  for(const [dx,dy]of [[0,-STEP],[STEP,0],[0,STEP],[-STEP,0]]){
   const next={x:p.x+dx,y:p.y+dy};if(next.x<0||next.y<0||next.x>FARM_WIDTH||next.y>FARM_HEIGHT)continue;
   const n=key(next),d=cost.get(id)!+1;
   if(closed.has(n)||!gridOpen(n)||d>=(cost.get(n)??Infinity)||!canTraverseFarm(p,next))continue;
   came.set(n,id);cost.set(n,d);push(n,d+estimate(next));
  }
 }
 return [];
}
