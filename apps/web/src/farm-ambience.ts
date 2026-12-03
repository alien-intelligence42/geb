/** Small, deterministic lives in the farm. They never change navigation. */
type Point = {x:number;y:number};
const rect=(ctx:CanvasRenderingContext2D,color:string,x:number,y:number,w:number,h:number)=>{
 ctx.fillStyle=color;ctx.fillRect(Math.round(x),Math.round(y),w,h);
};

const hens={
 routes:[[{x:692,y:449},{x:704,y:449},{x:699,y:459}],
  [{x:715,y:474},{x:728,y:478},{x:722,y:485}],
  [{x:676,y:486},{x:689,y:489},{x:681,y:478}],
  [{x:161,y:474},{x:176,y:477},{x:169,y:486}]],
 phases:[0,3700,6200,1800],
};

/** A short stroll followed by a longer pause makes each animal feel occupied. */
function stroll(route:Point[],time:number,offset:number){
 const clock=Math.max(0,time+offset),leg=Math.floor(clock/6800),phase=clock%6800;
 const from=route[leg%route.length],to=route[(leg+1)%route.length];
 const fraction=Math.min(1,phase/2100);
 return {x:from.x+(to.x-from.x)*fraction,y:from.y+(to.y-from.y)*fraction,
  left:to.x<from.x,moving:phase<2100,step:Math.floor(phase/180)%2,
  peck:phase>3000&&phase<5700&&Math.floor(phase/320)%3===0};
}

function hen(ctx:CanvasRenderingContext2D,x:number,y:number,left:boolean,moving:boolean,step:number,peck:boolean,brown:boolean){
 ctx.save();ctx.translate(Math.round(x),Math.round(y));if(left)ctx.scale(-1,1);
 const feathers=brown?'#b77946':'#fff0ca',shade=brown?'#8d5d3b':'#d6c49e',light=brown?'#e1aa62':'#fff5db';
 rect(ctx,'#385b3636',-6,2,15,3);
 const front=moving?(step?2:-1):0,back=moving?(step?-1:2):0;
 rect(ctx,'#946b38',-2+back,1,1,4);rect(ctx,'#d3a14b',-2+back,4,3,1);
 rect(ctx,'#b48a3d',3+front,1,1,4);rect(ctx,'#e2b353',3+front,4,3,1);
 rect(ctx,'#8b7752',-6,-5,12,8);rect(ctx,shade,-5,-5,11,7);
 rect(ctx,feathers,-5,-7,10,8);rect(ctx,light,-3,-8,6,4);
 // Raised tail, layered wing and a neck that bends down to peck.
 rect(ctx,shade,-8,-8,4,5);rect(ctx,feathers,-8,-10,3,5);rect(ctx,light,-8,-10,2,2);
 rect(ctx,shade,-4,-3,6,3);rect(ctx,light,-3,-5,5,2);
 const headX=peck?7:4,headY=peck?-3:-11;
 rect(ctx,feathers,3,-7,4,6);rect(ctx,feathers,headX,headY,5,7);
 rect(ctx,light,headX+1,headY,3,3);rect(ctx,'#b8543c',headX+1,headY-2,3,3);
 rect(ctx,'#dca444',headX+5,headY+4,3,2);rect(ctx,'#4a4934',headX+3,headY+2,1,1);
 if(!peck)rect(ctx,'#cb6543',headX+2,headY+6,2,2);
 ctx.restore();
}

function sparrow(ctx:CanvasRenderingContext2D,x:number,y:number,left:boolean,step:number){
 ctx.save();ctx.translate(Math.round(x),Math.round(y));if(left)ctx.scale(-1,1);
 rect(ctx,'#395c372c',-4,2,10,2);rect(ctx,'#635143',-4,-4,8,6);rect(ctx,'#a28a61',-3,-5,6,5);
 rect(ctx,'#d3be8b',-1,-2,5,3);rect(ctx,'#705448',2,-7,5,5);rect(ctx,'#ac8860',3,-7,3,2);
 rect(ctx,'#332f2a',5,-5,1,1);rect(ctx,'#d2a44f',7,-4,2,1);rect(ctx,'#4f4b3b',-7,-4,4,2);
 rect(ctx,'#8e734b',-1,1,1,step?2:3);rect(ctx,'#8e734b',3,1,1,step?3:2);ctx.restore();
}

// Rotate the sail in advance using nearest-neighbour pixel sampling. No smooth
// canvas transforms are used, so the diagonal frames stay crisp at game scale.
const sailFrames=new Map<number,HTMLCanvasElement>();
let sailSource:ImageData|null=null;
function sailFrame(frame:number){
 const prior=sailFrames.get(frame);if(prior)return prior;
 const size=86,center=43;
 if(!sailSource){
  const source=document.createElement('canvas');source.width=source.height=size;
  const c=source.getContext('2d')!;c.translate(center,center);
  rect(c,'#604a35',-2,-36,5,73);rect(c,'#604a35',-36,-2,73,5);
  rect(c,'#ad8f58',-1,-35,2,71);rect(c,'#ad8f58',-35,-1,71,2);
  for(const [x,y,w,h]of [[2,-36,12,27],[-14,9,12,27],[-36,-14,27,12],[9,2,27,12]]){
   rect(c,'#71563b',x,y,w,h);rect(c,'#c9ae71',x+1,y+1,w-2,h-2);rect(c,'#f0dcaa',x+2,y+2,w-4,h-4);
   if(w>h)for(let n=6;n<w;n+=6)rect(c,'#a98d59',x+n,y+1,1,h-2);
   else for(let n=6;n<h;n+=6)rect(c,'#a98d59',x+1,y+n,w-2,1);
  }
  sailSource=c.getImageData(0,0,size,size);
 }
 const canvas=document.createElement('canvas');canvas.width=canvas.height=size;
 const c=canvas.getContext('2d')!,pixels=c.createImageData(size,size),angle=frame/24*Math.PI/2,cos=Math.cos(angle),sin=Math.sin(angle);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const dx=x-center,dy=y-center,sx=Math.round(dx*cos+dy*sin+center),sy=Math.round(-dx*sin+dy*cos+center);
  if(sx<0||sy<0||sx>=size||sy>=size)continue;
  const at=(y*size+x)*4,sourceAt=(sy*size+sx)*4;
  pixels.data.set(sailSource.data.subarray(sourceAt,sourceAt+4),at);
 }
 c.putImageData(pixels,0,0);sailFrames.set(frame,canvas);return canvas;
}

export function drawFarmAmbience(ctx:CanvasRenderingContext2D,time:number,walkable:(x:number,y:number)=>boolean){
 // The original windmill's axle remains exactly at (346, 320).
 const frame=time===0?0:Math.floor(time/170)%24;
 ctx.drawImage(sailFrame(frame),303,277);
 rect(ctx,'#5b4534',341,315,11,11);rect(ctx,'#ad8953',343,317,7,7);rect(ctx,'#e0c281',344,318,4,4);
 hens.routes.forEach((route,i)=>{
  const pose=stroll(route,time,hens.phases[i]);
  const p=walkable(pose.x,pose.y)?pose:route[0];
  hen(ctx,p.x,p.y,pose.left,time!==0&&pose.moving,pose.step,time!==0&&pose.peck,i===2);
 });
 for(const [route,offset]of [ [[{x:835,y:485},{x:844,y:490},{x:838,y:498}],2400], [[{x:311,y:651},{x:322,y:650},{x:317,y:643}],5000] ] as [Point[],number][]){
  const pose=stroll(route,time,offset);
  if(walkable(pose.x,pose.y))sparrow(ctx,pose.x,pose.y,pose.left,time===0?0:pose.step);
 }
 // A fish occasionally breaks the water. The stepped rings grow and fade,
 // while a zero timestamp (reduced motion) leaves the pond undisturbed.
 if(time!==0){
  const phase=(time+1600)%12500;
  if(phase<1800){
   const radius=3+Math.floor(phase/180),alpha=(1-phase/1800)*.6;
   ctx.save();ctx.globalAlpha=alpha;
   rect(ctx,'#b5e9d2',937-radius,376-3,radius*2,1);rect(ctx,'#b5e9d2',936-radius,376+3,radius*2,1);
   rect(ctx,'#8ddbc9',934-radius,375,3,2);rect(ctx,'#8ddbc9',936+radius,375,3,2);ctx.restore();
  }
 }
}
