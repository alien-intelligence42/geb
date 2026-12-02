export type FarmerFacing = 'up' | 'down' | 'left' | 'right';
export interface FarmerPose {
 facing: FarmerFacing;
 /** Ground distance in pixels. Standing still never advances the gait. */
 distance: number;
 moving: boolean;
 mentor?: boolean;
 scale?: number;
}

const STRIDE = 44;
type Foot = { advance:number; lift:number; out:number };
type Step = { left:Foot; right:Foot; weight:number; bob:number };
// Contact, recoil, passing and swing. The second half swaps the supporting leg.
const halfCycle:Step[] = [
 {left:{advance:4,lift:0,out:1},right:{advance:-4,lift:1,out:0},weight:-1,bob:0},
 {left:{advance:2,lift:0,out:0},right:{advance:-2,lift:4,out:-1},weight:-1,bob:1},
 {left:{advance:0,lift:0,out:0},right:{advance:0,lift:3,out:-1},weight:0,bob:1},
 {left:{advance:-3,lift:1,out:0},right:{advance:3,lift:1,out:1},weight:1,bob:0},
];
const idle:Step={left:{advance:0,lift:0,out:0},right:{advance:0,lift:0,out:0},weight:0,bob:0};
const ink='#493b3c',skin='#e8a875',skinLight='#ffcf96',hair='#77402e',hairLight='#a85935';

function block(ctx:CanvasRenderingContext2D,color:string,x:number,y:number,w:number,h:number) {
 ctx.fillStyle=color;ctx.fillRect(Math.round(x),Math.round(y),w,h);
}
/** A stepped pixel limb, with no anti-aliased diagonal edges. */
function limb(ctx:CanvasRenderingContext2D,color:string,x1:number,y1:number,x2:number,y2:number,width:number) {
 const length=Math.max(Math.abs(x2-x1),Math.abs(y2-y1),1);
 for(let i=0;i<=length;i++)block(ctx,color,x1+(x2-x1)*i/length-Math.floor(width/2),y1+(y2-y1)*i/length,width,1);
}

function frontLeg(ctx:CanvasRenderingContext2D,side:number,foot:Foot,back:boolean,weight:number,mentor:boolean,standing=false) {
 const denim=mentor?'#596852':'#386888',light=mentor?'#84906a':'#6599ac';
 const hip=side*3+weight,knee=side*(foot.lift>1?5:3)+weight;
 const toe=side*(4+foot.out),toeY=(standing?-1:-3)+(back?-foot.advance:foot.advance)-foot.lift;
 const kneeY=-8-Math.floor(foot.lift/2),ankleY=toeY-3;
 // A bent knee and offset shin are visible at the passing pose, rather than a shorter tube.
 limb(ctx,ink,hip,-13,knee,kneeY,5);limb(ctx,ink,knee,kneeY,toe,ankleY,5);
 limb(ctx,denim,hip,-13,knee,kneeY,3);limb(ctx,denim,knee,kneeY,toe,ankleY,3);
 block(ctx,light,knee-1,kneeY,2,2);
 if(foot.lift>1)block(ctx,back?'#a6ae82':'#8bb1be',toe-1,ankleY-1,3,2);
 const bootX=toe-3;
 block(ctx,ink,bootX,toeY-3,6,4);block(ctx,'#8c4e32',bootX+1,toeY-3,4,3);
 block(ctx,'#bf7841',bootX+1,toeY-3,3,1);
 // Receding walk exposes the back of the raised boot, front walk exposes the toe.
 if(back&&foot.lift>0){block(ctx,'#e4ad67',bootX+1,toeY-1,4,2);block(ctx,'#6c4536',bootX+1,toeY+1,4,1);}
 else {block(ctx,'#dda364',bootX+1,toeY-2,3,1);block(ctx,'#4b3730',bootX,toeY,6,1);}
}

function frontArm(ctx:CanvasRenderingContext2D,side:number,advance:number,bob:number,weight:number,mentor:boolean) {
 const shoulder=side*7+weight,handY=-16-Math.round(advance*.65)-bob;
 const elbow=side*(advance>0?9:8)+weight,handX=side*(advance>1?9:8)+weight;
 limb(ctx,ink,shoulder,-24-bob,elbow,-20-bob,4);
 limb(ctx,mentor?'#6e9456':'#c46e43',shoulder,-24-bob,elbow,-20-bob,3);
 limb(ctx,'#ae664d',elbow,-19-bob,handX,handY,4);
 limb(ctx,skin,elbow,-19-bob,handX,handY,3);
 block(ctx,skinLight,handX-1,handY,2,2);block(ctx,'#ad634c',handX-1,handY+2,3,1);
}

function hat(ctx:CanvasRenderingContext2D,bob:number,side:boolean,mentor:boolean) {
 const straw=mentor?'#d5ca8c':'#edbf63',sun=mentor?'#f4e4ad':'#ffe19a';
 // Stepped, round shoulders and asymmetric straw highlights avoid a flat rectangle.
 block(ctx,'#765033',-9,-36-bob,18,3);block(ctx,'#765033',-12,-35-bob,24,2);
 block(ctx,'#c58a43',-11,-36-bob,22,3);block(ctx,straw,-9,-37-bob,18,3);
 block(ctx,sun,-9,-36-bob,10,1);block(ctx,'#b87a3c',4,-35-bob,7,1);
 block(ctx,'#8c5934',-7,-41-bob,14,5);block(ctx,straw,-6,-42-bob,12,6);
 block(ctx,sun,-4,-42-bob,8,2);block(ctx,'#f6d180',-6,-40-bob,3,3);
 block(ctx,'#9d5635',-6,-38-bob,12,2);block(ctx,'#be7040',-4,-38-bob,8,1);
 block(ctx,'#55744a',side?4:5,-40-bob,3,3);block(ctx,'#91af58',side?5:6,-41-bob,2,2);
}

/** Original four-direction farmer, with readable fore/aft foot placement at normal game scale. */
export function drawFarmer(ctx:CanvasRenderingContext2D,x:number,y:number,pose:FarmerPose) {
 const phase=pose.moving?Math.floor(((pose.distance%STRIDE)+STRIDE)%STRIDE/STRIDE*8):0;
 const half=halfCycle[phase%4],step=pose.moving?(phase<4?half:{left:half.right,right:half.left,weight:-half.weight,bob:half.bob}):idle;
 const {bob}=step,side=pose.facing==='left'||pose.facing==='right',back=pose.facing==='up';
 const shirt=pose.mentor?'#78944f':'#d78045',shirtLight=pose.mentor?'#b0ba6f':'#f1a35d';
 const denim=pose.mentor?'#59735a':'#407c95',denimLight=pose.mentor?'#8ba078':'#71aebc';
 ctx.save();ctx.translate(Math.round(x),Math.round(y));ctx.scale(pose.scale??1,pose.scale??1);ctx.imageSmoothingEnabled=false;
 block(ctx,'#344a4340',-8,-1,16,3);block(ctx,'#344a4320',-10,0,20,1);
 if(side) {
  if(pose.facing==='left')ctx.scale(-1,1);
  const travel=pose.moving?[5,3,0,-3,-5,-3,0,3][phase]:0;
  const liftFar=pose.moving?[1,4,3,1,0,0,0,0][phase]:0,liftNear=pose.moving?[0,0,0,0,1,4,3,1][phase]:0;
  const leg=(offset:number,lift:number,far:boolean)=>{
   const knee=offset*.55,footY=-1-lift;
   limb(ctx,ink,-1,-13,knee,-8-Math.floor(lift/2),5);limb(ctx,ink,knee,-8-Math.floor(lift/2),offset,footY-3,5);
   limb(ctx,far?'#405263':denim,-1,-13,knee,-8-Math.floor(lift/2),3);limb(ctx,far?'#405263':denim,knee,-8-Math.floor(lift/2),offset,footY-3,3);
   block(ctx,far?'#657985':denimLight,knee-1,-8-Math.floor(lift/2),2,2);
   block(ctx,ink,offset-2,footY-3,7,4);block(ctx,far?'#784730':'#a45e35',offset-1,footY-3,5,3);block(ctx,'#dda05c',offset,footY-3,3,1);
  };
  leg(-travel,liftFar,true);
  // Far hand swings forward when the near foot does.
  limb(ctx,'#b57855',-1+travel*.45,-23-bob,travel*.55,-15-bob,3);
  leg(travel,liftNear,false);
  block(ctx,ink,-6,-26-bob,11,14);block(ctx,shirt,-5,-25-bob,10,11);
  block(ctx,shirtLight,0,-25-bob,4,8);block(ctx,denim,-5,-18-bob,10,6);
  block(ctx,denimLight,2,-23-bob,2,10);block(ctx,'#d7d396',2,-21-bob,1,1);
  block(ctx,'#695242',-7,-24-bob,4,10);block(ctx,'#b78b4e',-8,-23-bob,4,8);block(ctx,'#edc77d',-7,-22-bob,3,3);
  const handX=2-travel*.5,handY=-15-bob;
  limb(ctx,ink,2,-24-bob,handX,-18-bob,5);limb(ctx,shirt,2,-24-bob,handX,-18-bob,3);
  limb(ctx,'#a7644c',handX,-18-bob,handX,handY,4);block(ctx,skin,handX-1,handY-3,3,5);block(ctx,skinLight,handX,handY-2,2,2);
  // Larger cheek and a clear nose/ear silhouette in profile.
  block(ctx,ink,-6,-35-bob,12,12);block(ctx,hair,-5,-35-bob,10,13);
  block(ctx,skin,-1,-34-bob,7,11);block(ctx,skinLight,1,-33-bob,5,8);
  block(ctx,skin,6,-29-bob,2,4);block(ctx,skinLight,6,-28-bob,2,2);
  block(ctx,ink,4,-31-bob,2,3);block(ctx,'#fff2c7',4,-31-bob,1,1);
  block(ctx,'#d47f60',3,-26-bob,3,1);block(ctx,hair,-5,-34-bob,5,11);
  block(ctx,hairLight,-4,-33-bob,2,7);block(ctx,skin,-1,-29-bob,3,4);block(ctx,skinLight,0,-29-bob,1,2);
  hat(ctx,bob,true,!!pose.mentor);
 } else {
  const weight=step.weight;
  // Draw the receding foot first so passing legs cross with a clear depth order.
  const legs=[{side:-1,foot:step.left},{side:1,foot:step.right}];
  legs.sort((a,b)=>(back?-a.foot.advance:a.foot.advance)-(back?-b.foot.advance:b.foot.advance));
  legs.forEach(leg=>frontLeg(ctx,leg.side,leg.foot,back,weight,!!pose.mentor,!pose.moving));
  frontArm(ctx,-1,-step.left.advance,bob,weight,!!pose.mentor);
  frontArm(ctx,1,-step.right.advance,bob,weight,!!pose.mentor);
  // Sloped shoulders, a tucked waist and a denim bib, with sunlight from upper-left.
  block(ctx,ink,-5+weight,-27-bob,10,2);block(ctx,ink,-7+weight,-25-bob,14,11);block(ctx,ink,-5+weight,-14-bob,10,2);
  block(ctx,shirt,-5+weight,-26-bob,10,3);block(ctx,shirt,-6+weight,-24-bob,12,9);
  block(ctx,shirtLight,-5+weight,-25-bob,5,7);block(ctx,'#a95c3d',4+weight,-23-bob,2,6);
  block(ctx,denim,-5+weight,-19-bob,10,7);block(ctx,denimLight,-4+weight,-18-bob,7,4);
  if(back){
   block(ctx,'#6d5038',-5+weight,-25-bob,10,12);block(ctx,'#bd8f4e',-4+weight,-24-bob,8,10);
   block(ctx,'#ebc778',-3+weight,-23-bob,6,4);block(ctx,'#d4ac60',-3+weight,-18-bob,6,3);
   block(ctx,'#80583b',-1+weight,-22-bob,2,2);block(ctx,'#f5d58a',-3+weight,-23-bob,5,1);
  }else{
   block(ctx,denim,-5+weight,-25-bob,2,9);block(ctx,denim,3+weight,-25-bob,2,9);
   block(ctx,'#ffe0a0',-5+weight,-21-bob,1,2);block(ctx,'#ffe0a0',3+weight,-21-bob,1,2);
   block(ctx,'#2f607d',-3+weight,-17-bob,6,3);block(ctx,'#8bc1c6',-2+weight,-17-bob,4,1);
  }
  // A chamfered head, ears and hair tufts; it stays steady above the weight shift.
  block(ctx,ink,-6,-35-bob,12,12);block(ctx,ink,-7,-33-bob,14,8);
  block(ctx,hair,-6,-35-bob,12,12);block(ctx,skin,-5,-34-bob,10,10);
  block(ctx,skin,-7,-30-bob,2,4);block(ctx,skin,5,-30-bob,2,4);
  if(back){
   block(ctx,hair,-6,-34-bob,12,11);block(ctx,hairLight,-4,-34-bob,5,8);
   block(ctx,'#91492f',2,-32-bob,3,8);block(ctx,'#633a31',-5,-24-bob,3,2);block(ctx,'#633a31',2,-24-bob,3,2);
  }else{
   block(ctx,skinLight,-3,-33-bob,7,8);block(ctx,'#c9855f',-5,-27-bob,2,3);
   block(ctx,ink,-4,-31-bob,2,3);block(ctx,ink,2,-31-bob,2,3);
   block(ctx,'#fff0c4',-4,-31-bob,1,1);block(ctx,'#fff0c4',2,-31-bob,1,1);
   block(ctx,'#e68d70',-5,-27-bob,2,1);block(ctx,'#e68d70',3,-27-bob,2,1);
   block(ctx,'#b96b51',-1,-25-bob,2,1);block(ctx,hair,-6,-34-bob,2,8);block(ctx,hair,4,-34-bob,2,7);
   block(ctx,hairLight,-5,-34-bob,2,3);block(ctx,hair,1,-34-bob,3,2);
  }
  hat(ctx,bob,false,!!pose.mentor);
 }
 ctx.restore();
}
