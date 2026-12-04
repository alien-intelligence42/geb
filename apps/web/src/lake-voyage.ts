import { translateText } from './i18n';
import type { LakeVoyage } from './types';
import { echoColors } from './field-notes';

export function voyageBoatPosition(v:LakeVoyage,t:number,reduced:boolean){
 const arrived=v.status==='ready'||v.status==='complete';
 const progress=reduced?1:Math.max(0,Math.min(1,1-(v.celebrate_until-t)/4200));
 return {x:v.status==='complete'&&v.ending==='faraway'?178+167*progress:arrived?178:v.status==='sailing'?286-v.step*48:300,
  y:(v.status==='complete'&&v.ending==='faraway'?365-6*progress:arrived?365:350)+(reduced?0:Math.sin(t/780)*1.5)};
}

// Original lake scenery. Only the server's story state controls its destination.
// These decorations add no walkable tiles and never alter an ARC observation.
export function drawLakeVoyage(c:CanvasRenderingContext2D,v:LakeVoyage,t:number,reduced:boolean){
 const rect=(x:number,y:number,w:number,h:number,color:string)=>{c.fillStyle=color;c.fillRect(Math.round(x),Math.round(y),w,h);};
 const color=echoColors[v.color]??'#ffdc00',complete=v.status==='complete';
 const celebrating=v.celebrate_until>t;
 const arrival=reduced?1:Math.max(0,Math.min(1,1-(v.celebrate_until-t)/4200));
 // A small wooden landing at the first island's existing southern shore.
 rect(135,345,22,22,'#765835');
 for(let i=0;i<4;i++){rect(136,346+i*5,20,4,i%2?'#caa872':'#e0bf83');rect(139,347+i*5,2,1,'#f4dcaa');}
 rect(132,342,3,27,'#a48250');rect(158,342,3,27,'#a48250');
 const {x,y}=voyageBoatPosition(v,t,reduced);
 if(complete&&v.ending==='faraway'){
  // The mailbox records the player's decision even after the boat has departed.
  rect(151,325,3,17,'#8f7046');rect(146,320,13,9,'#b89e6d');rect(145,319,15,3,'#e1c184');
  rect(149,323,7,2,'#465547');rect(159,317,2,8,'#91613f');rect(160,317,5,3,color);
 }else if(complete){
  rect(130,323,3,23,'#795c3b');rect(127,321,9,3,'#d7b270');
  rect(126,311,11,11,'#a47f48');rect(128,313,7,7,'#ffedb3');rect(130,314,3,5,color);
  const light=c.createRadialGradient(132,318,1,132,318,32);light.addColorStop(0,'#fff0bd88');light.addColorStop(1,'#fff0bd00');
  c.fillStyle=light;c.fillRect(100,286,64,64);
 }
 // Broad folds make the boat readable at the mobile map scale.
 rect(x-17,y+7,36,2,'#b0d7cd55');rect(x-11,y+11,23,1,'#b0d7cd66');
 rect(x-18,y,37,4,'#efcf91');rect(x-14,y+4,29,3,'#dfbb7a');rect(x-10,y+7,21,2,'#a98b58');
 c.fillStyle='#fff1ce';c.beginPath();c.moveTo(x-16,y);c.lineTo(x-4,y-12);c.lineTo(x+2,y);c.fill();
 c.fillStyle='#dbc092';c.beginPath();c.moveTo(x-4,y-12);c.lineTo(x+2,y);c.lineTo(x-2,y);c.fill();
 c.fillStyle='#fff8df';c.beginPath();c.moveTo(x+2,y);c.lineTo(x+8,y-15);c.lineTo(x+17,y);c.fill();
 if(v.status==='ready'||complete||v.status==='sailing'&&v.step>0){
  rect(x-3,y-6,7,8,color);rect(x-1,y-5,3,5,'#fff7d9');
  const glow=c.createRadialGradient(x,y-3,0,x,y-3,21);glow.addColorStop(0,'#ffeaa866');glow.addColorStop(1,'#ffeaa800');
  c.fillStyle=glow;c.fillRect(x-21,y-24,42,42);
 }
 if(!complete&&v.status!=='ready'){
  for(let i=0;i<3;i++){
   const drift=reduced?0:Math.sin(t/2400+i)*7;
   rect(204+i*40+drift,337+i%2*26,40,3,'#d4e6ce22');rect(213+i*40+drift,341+i%2*26,25,2,'#d4e6ce22');
  }
 }
 if(celebrating&&!reduced){
  for(let i=0;i<8;i++){const a=i*Math.PI/4;rect(x+Math.cos(a)*arrival*28,y-7+Math.sin(a)*arrival*18,2,2,'#fff1b8');}
 }
 c.font='8px sans-serif';c.textAlign='center';
 const label=complete?(v.ending==='harbor'?'归航灯':'回信已启程'):v.status==='ready'?'纸船靠岸了':v.status==='sailing'?`灯号 ${v.step} / 2`:'雾里的纸船';
 const width=c.measureText(translateText(label)).width+10;
 rect(x-width/2,y-30,width,12,'#294c4cdd');c.fillStyle='#ffedbd';c.fillText(translateText(label),x,y-21);
}
