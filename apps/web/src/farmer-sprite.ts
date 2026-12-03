export type FarmerFacing = 'up' | 'down' | 'left' | 'right';
export interface FarmerPose {
 facing: FarmerFacing;
 /** Actual ground distance in native pixels; idle never advances the walk. */
 distance: number;
 moving: boolean;
 mentor?: boolean;
 scale?: number;
}

/** Two footfalls per cycle, shared by the farm and the indoor maps. */
export const FARMER_STRIDE = 48;
const FRAMES = 8;
const ink='#523e37',hair='#794b32',hairMid='#a3673c',hairLight='#c18a50';
const skin='#e9ae80',skinLight='#ffd09d',skinShade='#bd7c5d';
const shoe='#805039',shoeLight='#b47746';
type Clothes={shirt:string;light:string;shade:string;denim:string;seam:string;dark:string};
const farmer:Clothes={shirt:'#c97546',light:'#eea46a',shade:'#a95c3b',denim:'#487c8b',seam:'#79a3a5',dark:'#335864'};
const mentor:Clothes={shirt:'#829353',light:'#b4bd76',shade:'#5b754b',denim:'#646f52',seam:'#99a27b',dark:'#46563f'};
const sprites=new Map<string,HTMLCanvasElement>();
const rect=(c:CanvasRenderingContext2D,col:string,x:number,y:number,w:number,h:number)=>{c.fillStyle=col;c.fillRect(Math.round(x),Math.round(y),w,h);};

/** Short pixel clusters keep knees rounded instead of drawing jointed sticks. */
function segment(c:CanvasRenderingContext2D,col:string,x:number,y:number,toX:number,toY:number,width:number){
 const n=Math.max(Math.abs(toX-x),Math.abs(toY-y),1);
 for(let i=0;i<=n;i++)rect(c,col,x+(toX-x)*i/n-Math.floor(width/2),y+(toY-y)*i/n,width,1);
}

function frontHead(c:CanvasRenderingContext2D,back:boolean){
 // An asymmetric forelock and stepped cheek contour at a compact 14px width.
 rect(c,ink,-3,-34,7,1);rect(c,ink,-5,-33,11,1);rect(c,ink,-6,-32,13,2);
 rect(c,ink,-7,-30,15,6);rect(c,hair,-6,-32,12,8);rect(c,hairMid,-4,-32,9,3);
 rect(c,hairLight,-3,-32,5,1);rect(c,hairMid,-5,-30,5,3);
 if(back){
  rect(c,hair,-6,-27,13,6);rect(c,hairMid,-5,-29,6,6);rect(c,hairLight,-4,-29,2,4);
  rect(c,'#633e30',4,-27,3,5);rect(c,ink,-5,-22,3,2);rect(c,ink,2,-22,4,2);
  rect(c,skinShade,-2,-21,5,2);rect(c,skin,-1,-21,3,1);
 }else{
  rect(c,skinShade,-5,-28,11,7);rect(c,skin,-4,-29,9,9);rect(c,skinLight,-3,-28,7,7);
  rect(c,skin,-7,-26,2,3);rect(c,skinShade,6,-26,2,3);rect(c,skinLight,-6,-26,1,2);
  rect(c,hair,-6,-30,3,6);rect(c,hair,-4,-30,6,2);rect(c,hair,0,-29,3,2);rect(c,hair,4,-30,3,5);
  rect(c,hairMid,-5,-31,4,2);rect(c,hairLight,-4,-31,3,1);
  rect(c,'#4a3f37',-3,-26,2,1);rect(c,'#4a3f37',3,-26,2,1);
  rect(c,'#433a33',-2,-25,1,2);rect(c,'#433a33',3,-25,1,2);
  rect(c,'#e99478',-4,-23,2,1);rect(c,'#e99478',4,-23,1,1);
  rect(c,'#d39670',1,-23,1,1);rect(c,'#aa7156',0,-21,2,1);
  rect(c,skinShade,-2,-20,5,1);rect(c,skin,-1,-20,3,2);
 }
}

function profileHead(c:CanvasRenderingContext2D){
 rect(c,ink,-3,-34,7,1);rect(c,ink,-5,-33,11,2);rect(c,ink,-6,-31,13,7);
 rect(c,hair,-5,-32,11,10);rect(c,hairMid,-4,-32,8,3);rect(c,hairLight,-3,-32,4,1);
 rect(c,skinShade,0,-28,6,8);rect(c,skin,1,-29,5,8);rect(c,skinLight,2,-28,4,6);
 rect(c,skin,6,-25,2,3);rect(c,skinLight,6,-25,1,1);rect(c,'#ca8a63',6,-22,1,1);
 rect(c,'#433a33',4,-26,2,2);rect(c,skinLight,4,-26,1,1);rect(c,'#ae7659',4,-21,2,1);
 rect(c,hair,-5,-29,5,8);rect(c,hairMid,-4,-29,2,6);rect(c,hair,0,-30,5,2);rect(c,hair,2,-29,3,1);
 rect(c,skinShade,-1,-25,3,4);rect(c,skin,-1,-25,2,3);rect(c,skinLight,0,-25,1,1);
 rect(c,ink,-4,-22,3,2);rect(c,skinShade,1,-20,3,2);
}

// Front/back shoes stay within a narrow lane. Depth is expressed by cuffs and
// the visible sole of the lifted heel, not by flaring both knees sideways.
const depth=[1,1,0,-1,-1,-1,0,1];
const lift=[0,0,0,0,1,2,1,0];
function verticalLeg(c:CanvasRenderingContext2D,p:Clothes,side:number,phase:number,back:boolean,moving:boolean){
 const d=moving?depth[phase]:0,raised=moving?lift[(phase+(back?4:0))%FRAMES]:0;
 const x=side<0?-4:1,footY=-1+(back?-d:d)-raised;
 const kneeX=x+(raised>0?(side<0?1:-1):0),kneeY=-5-Math.min(1,raised);
 const near=back?d<0:d>0;
 segment(c,p.dark,x+1,-10,kneeX+1,kneeY,4);segment(c,p.dark,kneeX+1,kneeY,x+1,footY-2,4);
 segment(c,near?p.denim:p.dark,x+1,-9,kneeX+1,kneeY,3);segment(c,p.denim,kneeX+1,kneeY,x+1,footY-2,3);
 rect(c,p.seam,kneeX,kneeY,2,2);rect(c,'#afbeb1',x,footY-3,3,1);
 rect(c,ink,x-1,footY-2,5,3);rect(c,shoe,x,footY-2,3,2);rect(c,shoeLight,x,footY-2,2,1);
 if(back&&raised){rect(c,'#d2a46b',x,footY-1,3,2);rect(c,'#664a36',x,footY+1,3,1);}
 else {rect(c,'#a86f44',x-1,footY-1,4,1);rect(c,'#594237',x-1,footY+1,4,1);}
}

function verticalArm(c:CanvasRenderingContext2D,p:Clothes,side:number,swing:number,back:boolean){
 const x=side<0?-8:6,handY=-12+swing,forward=swing>0;
 rect(c,p.shade,x,-18,3,5);rect(c,p.shirt,x+(side<0?1:0),-18,2,4);
 rect(c,p.light,x+(side<0?1:0),-18,1,2);
 rect(c,skinShade,x+(forward?-side:0),-14,2,Math.max(2,handY+16));
 rect(c,skin,x+(forward?-side:0),handY,3,3);rect(c,skinLight,x+(forward?-side:0),handY,2,1);
 if(back&&!forward)rect(c,p.shade,x,-16,2,2);
}

function verticalBody(c:CanvasRenderingContext2D,p:Clothes,back:boolean,phase:number,moving:boolean){
 const swing=(moving?[2,1,0,-1,-2,-1,0,1][phase]:0)*(back?-1:1);
 const arms=[{side:-1,swing:-swing},{side:1,swing}];
 arms.filter(a=>a.swing<=0).forEach(a=>verticalArm(c,p,a.side,a.swing,back));
 rect(c,ink,-3,-20,7,1);rect(c,p.shade,-5,-19,11,8);rect(c,p.shirt,-4,-19,9,9);
 rect(c,p.light,-4,-18,4,5);rect(c,p.shade,4,-17,1,6);
 // Sloping shoulders and the shirt's open collar leave a visible neck.
 rect(c,p.shirt,-6,-18,2,4);rect(c,p.shirt,5,-18,2,4);rect(c,'#f5dca8',-2,-19,2,2);rect(c,'#f5dca8',2,-19,2,2);
 rect(c,p.dark,-4,-11,9,3);rect(c,p.denim,-4,-15,9,5);rect(c,p.seam,-3,-14,6,3);
 if(back){
  // A little canvas satchel sits high enough to keep both legs readable.
  rect(c,'#685139',-3,-18,7,7);rect(c,'#bb955d',-2,-18,5,6);rect(c,'#e3c48a',-2,-18,5,2);
  rect(c,'#886741',0,-16,1,3);rect(c,'#e9c789',0,-16,1,1);rect(c,'#d0ad70',-2,-12,5,1);
 }else{
  rect(c,p.denim,-4,-19,2,6);rect(c,p.denim,3,-19,2,6);rect(c,'#f0d092',-3,-16,1,1);rect(c,'#f0d092',3,-16,1,1);
  rect(c,p.denim,-2,-13,5,2);rect(c,p.dark,-1,-11,3,1);
 }
 arms.filter(a=>a.swing>0).forEach(a=>verticalArm(c,p,a.side,a.swing,back));
}

const travel=[4,2,0,-2,-4,-2,0,2],sideLift=[0,0,0,0,0,2,2,1];
function sideLeg(c:CanvasRenderingContext2D,p:Clothes,phase:number,far:boolean,moving:boolean){
 const foot=moving?travel[phase]:far?-1:1,raised=moving?sideLift[phase]:0,knee=Math.round(foot*.5),y=-raised;
 segment(c,p.dark,-1,-10,knee,-6,4);segment(c,p.dark,knee,-6,foot,y-3,4);
 segment(c,far?p.dark:p.denim,-1,-9,knee,-6,3);segment(c,far?p.dark:p.denim,knee,-6,foot,y-3,3);
 if(!far)rect(c,p.seam,knee-1,-6,2,2);
 rect(c,far?'#82928a':'#b2bdad',foot-1,y-3,3,1);
 rect(c,ink,foot-2,y-2,6,3);rect(c,far?'#74513b':shoe,foot-1,y-2,4,2);
 rect(c,far?'#967049':shoeLight,foot,y-2,3,1);rect(c,ink,foot-1,y+1,5,1);
}
function sideArm(c:CanvasRenderingContext2D,p:Clothes,swing:number,far:boolean){
 const hand=Math.round(1+swing),elbow=Math.round(swing*.6);
 segment(c,far?p.shade:ink,0,-18,elbow,-14,4);segment(c,p.shirt,0,-18,elbow,-14,3);
 segment(c,far?skinShade:skin,elbow,-14,hand,-11,3);
 rect(c,far?skinShade:skinLight,hand-1,-11,2,2);
 if(!far)rect(c,p.light,-1,-18,2,3);
}

function makeSprite(facing:FarmerFacing,phase:number,moving:boolean,oldMentor:boolean){
 const canvas=document.createElement('canvas');canvas.width=32;canvas.height=40;
 const c=canvas.getContext('2d')!,p=oldMentor?mentor:farmer;c.translate(16,37);c.imageSmoothingEnabled=false;
 // The shadow stays on the ground, independently of the head's one-pixel rise.
 rect(c,'#384c3e22',-8,0,16,2);rect(c,'#354a3b3b',-6,-1,12,3);
 const bob=moving?[0,0,1,1,0,0,1,1][phase]:0;
 if(facing==='left'||facing==='right'){
  if(facing==='left')c.scale(-1,1);
  sideLeg(c,p,(phase+4)%FRAMES,true,moving);sideArm(c,p,moving?travel[phase]*.6:0,true);sideLeg(c,p,phase,false,moving);
  c.save();c.translate(moving?1:0,-bob);
  rect(c,ink,-3,-20,7,1);rect(c,p.shade,-5,-19,10,7);rect(c,p.shirt,-4,-19,9,8);rect(c,p.light,1,-18,4,5);
  rect(c,p.dark,-4,-12,9,3);rect(c,p.denim,-4,-14,9,4);rect(c,p.seam,3,-18,2,7);
  rect(c,'#70543b',-5,-18,2,6);rect(c,'#be9b62',-6,-17,3,5);rect(c,'#e5c58b',-6,-17,3,1);
  sideArm(c,p,moving?-travel[phase]*.6:0,false);profileHead(c);c.restore();
 }else{
  const back=facing==='up',legs=[{side:-1,phase},{side:1,phase:(phase+4)%FRAMES}];
  legs.sort((a,b)=>(back?-depth[a.phase]:depth[a.phase])-(back?-depth[b.phase]:depth[b.phase]));
  for(const leg of legs)verticalLeg(c,p,leg.side,leg.phase,back,moving);
  c.save();c.translate(0,-bob);verticalBody(c,p,back,phase,moving);frontHead(c,back);c.restore();
 }
 return canvas;
}

/** Original hand-clustered pixel poses; the same cached frames are used indoors and outside. */
export function drawFarmer(ctx:CanvasRenderingContext2D,x:number,y:number,pose:FarmerPose){
 const distance=Number.isFinite(pose.distance)?pose.distance:0;
 const phase=pose.moving?Math.floor(((distance%FARMER_STRIDE)+FARMER_STRIDE)%FARMER_STRIDE/FARMER_STRIDE*FRAMES):0;
 const key=`${pose.facing}:${pose.moving?phase:'idle'}:${!!pose.mentor}`;
 let frame=sprites.get(key);if(!frame){frame=makeSprite(pose.facing,phase,pose.moving,!!pose.mentor);sprites.set(key,frame);}
 ctx.save();ctx.imageSmoothingEnabled=false;ctx.translate(Math.round(x),Math.round(y));ctx.scale(pose.scale??1,pose.scale??1);ctx.drawImage(frame,-16,-37);ctx.restore();
}
