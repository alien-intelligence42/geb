import type { Entity } from './types';

export interface RegionTheme {
 grass:string; light:string; shade:string; roof:string; path:string; pathLight:string; pathShade:string;
 water:string; waterLight:string; accent:string; floor:'meadow'|'planks'|'stone'|'mosaic'|'mineral';
}
const base:RegionTheme={grass:'#75b13b',light:'#a1ce4e',shade:'#528c37',roof:'#bb573c',path:'#eeb652',pathLight:'#ffcf78',pathShade:'#cc963f',water:'#318fa7',waterLight:'#79d3cc',accent:'#ba7a38',floor:'meadow'};
export const REGION_THEMES:Record<string,RegionTheme>={
 guild:base,
 gsm8k:{...base,grass:'#ba9a67',light:'#e0c48b',shade:'#977047',roof:'#b96738',path:'#e6c287',pathLight:'#f6d99f',pathShade:'#c09c66',accent:'#b17b3d',floor:'planks'},
 math:{...base,grass:'#687790',light:'#9faac0',shade:'#4e5b77',roof:'#4f6099',path:'#b8b3bd',pathLight:'#e0d8cb',pathShade:'#918b9e',water:'#3c6385',waterLight:'#92bad1',accent:'#8170ae',floor:'stone'},
 arc12:{...base,grass:'#75b34b',light:'#b3d971',shade:'#458548',roof:'#ba8560',path:'#e2ca91',pathLight:'#fff0bd',pathShade:'#b3a16e',accent:'#cb8a62',floor:'mosaic'},
 arc3:{...base,grass:'#625b76',light:'#8e83a3',shade:'#49445d',roof:'#76578a',path:'#93849d',pathLight:'#bfb0c5',pathShade:'#70617e',water:'#3b6888',waterLight:'#83c4d3',accent:'#9676bc',floor:'mineral'},
 swebench:{...base,grass:'#85948d',light:'#b0b6a0',shade:'#5c7372',roof:'#3c7982',path:'#bda17b',pathLight:'#dfc79b',pathShade:'#967857',water:'#376776',waterLight:'#7ab5bf',accent:'#5d9b9b',floor:'stone'},
 livecodebench:{...base,grass:'#91af4a',light:'#c9d56c',shade:'#6c853b',roof:'#ad733d',path:'#dcba79',pathLight:'#f2d996',pathShade:'#b38c50',accent:'#b18c43',floor:'meadow'},
 bfcl:{...base,grass:'#b38c61',light:'#d8b87a',shade:'#88613f',roof:'#a24b3c',path:'#d8b582',pathLight:'#f1d19a',pathShade:'#ae8a5f',accent:'#ba6b4e',floor:'planks'},
 webarena:{...base,grass:'#82aa59',light:'#b6cc74',shade:'#5d853f',roof:'#c27665',path:'#dfbf8f',pathLight:'#f9dfa8',pathShade:'#ba9b70',water:'#2d92a2',waterLight:'#83d8cb',accent:'#d38b5b',floor:'mosaic'},
 osworld:{...base,grass:'#718f67',light:'#a8c382',shade:'#4d7159',roof:'#67a79e',path:'#b3c3ac',pathLight:'#d9e1c4',pathShade:'#8a9f91',water:'#368e88',waterLight:'#8bdaca',accent:'#67a79e',floor:'stone'},
 gaia:{...base,grass:'#768c58',light:'#a5b975',shade:'#4f6946',roof:'#3c6956',path:'#c5a27a',pathLight:'#e5c79a',pathShade:'#9b7855',water:'#426f75',waterLight:'#91b7ad',accent:'#6d8b5a',floor:'planks'},
};
export const regionTheme=(id:string)=>REGION_THEMES[id]??REGION_THEMES.guild;
const ink='#493b3e',wood='#98643d',cream='#efd29a';
function r(c:CanvasRenderingContext2D,color:string,x:number,y:number,w:number,h:number){c.fillStyle=color;c.fillRect(Math.round(x),Math.round(y),Math.round(w),Math.round(h));}
function line(c:CanvasRenderingContext2D,color:string,x:number,y:number,tx:number,ty:number,width=1){const n=Math.max(1,Math.abs(tx-x),Math.abs(ty-y));for(let i=0;i<=n;i++)r(c,color,x+(tx-x)*i/n,y+(ty-y)*i/n,width,1);}
function oval(c:CanvasRenderingContext2D,color:string,x:number,y:number,rx:number,ry:number){for(let dy=-ry;dy<=ry;dy++){const half=Math.floor(rx*Math.sqrt(Math.max(0,1-dy*dy/(ry*ry))));r(c,color,x-half,y+dy,half*2+1,1);}}
function star(c:CanvasRenderingContext2D,x:number,y:number,color='#f7d584'){r(c,color,x,y-4,1,9);r(c,color,x-4,y,9,1);r(c,color,x-1,y-1,3,3);}
function pot(c:CanvasRenderingContext2D,x:number,y:number,color='#e3a762'){r(c,ink,x-4,y,9,6);r(c,color,x-3,y,7,5);r(c,'#f3cc8c',x-4,y-1,9,2);r(c,'#306e49',x-1,y-8,2,8);r(c,'#66a54d',x-4,y-6,4,3);r(c,'#88bd5d',x+1,y-9,4,4);}
function pane(c:CanvasRenderingContext2D,x:number,y:number,w=7,h=10){r(c,ink,x-1,y-1,w+2,h+2);r(c,'#edc879',x,y,w,h);r(c,'#ffe5a4',x+1,y+1,w-2,Math.max(2,h/2-1));r(c,wood,x+Math.floor(w/2),y,1,h);r(c,wood,x,y+Math.floor(h/2),w,1);}
function threshold(c:CanvasRenderingContext2D,x:number,y:number,locked:boolean){r(c,ink,x-5,y-17,11,18);r(c,locked?'#64777c':'#b2814d',x-4,y-16,9,16);r(c,locked?'#91a3a3':'#e2b777',x-3,y-15,2,14);r(c,'#f6d88f',x+2,y-9,2,2);r(c,'#c9b18a',x-7,y+1,15,3);}
function roof(c:CanvasRenderingContext2D,x:number,y:number,w:number,h:number,color:string,light:string){for(let sy=0;sy<h;sy+=3){const inset=Math.floor((h-sy)/3);r(c,ink,x+inset-1,y+sy,w-inset*2+2,4);r(c,color,x+inset,y+sy,w-inset*2,3);r(c,light,x+inset,y+sy,w-inset*2,1);for(let sx=inset+3+(sy%2?3:0);sx<w-inset;sx+=8)r(c,'#493c4a66',x+sx,y+sy+1,1,2);}}
function gear(c:CanvasRenderingContext2D,x:number,y:number,radius=7){for(let i=0;i<8;i++){const a=i*Math.PI/4;r(c,'#594f45',x+Math.cos(a)*radius-2,y+Math.sin(a)*radius-2,4,4);}oval(c,'#d4ab59',x,y,radius-1,radius-1);oval(c,'#9a713e',x,y,radius-3,radius-3);r(c,'#f0d38b',x-1,y-1,3,3);}
function crystal(c:CanvasRenderingContext2D,x:number,y:number,h:number,color='#9b8dda'){r(c,'#4a426b',x-4,y-h+4,9,h-3);r(c,color,x-3,y-h+2,7,h-3);r(c,'#d5c5fc',x-1,y-h,3,h-2);r(c,'#f4e7fc',x,y-h,1,h-4);line(c,'#b1b3e6',x-4,y-1,x,y-h);}
function books(c:CanvasRenderingContext2D,x:number,y:number,count=5){const colors=['#ba684b','#82a58b','#c9aa67','#778caa','#b9919d'];for(let i=0;i<count;i++){const h=8+i%3*2;r(c,colors[i%colors.length],x+i*4,y-h,3,h);r(c,'#e4ce91',x+i*4,y-h+2,3,1);}}

/** Region-specific surface details use only the existing walkable ground. */
export function drawRegionFloor(c:CanvasRenderingContext2D,id:string,tiles:number[][]){
 const theme=regionTheme(id);
 for(let y=0;y<tiles.length;y++)for(let x=0;x<tiles[y].length;x++){
  const t=tiles[y][x],px=x*32,py=y*32;if(t===1||t===2)continue;
  if(theme.floor==='planks'){
   if(t===0){for(let row=0;row<32;row+=8){r(c,theme.shade,px,py+row,32,1);r(c,theme.light,px+2,py+row+1,27,1);const joint=(x+y+row/8)%2?8:24;r(c,theme.shade,px+joint,py+row,1,8);r(c,'#69533a66',px+joint+2,py+row+3,1,1);}}
   else if(id==='bfcl'&&(x+y)%3===0){for(let i=0;i<4;i++)line(c,'#c19758',px+5+i*5,py+18,px+8+i*5,py+14);}
  }
  if(theme.floor==='stone'&&t===3){
   for(let row=0;row<2;row++)for(let col=0;col<2;col++){r(c,theme.pathShade,px+col*16,py+row*16,15,15);r(c,theme.path,px+col*16+1,py+row*16+1,13,12);r(c,theme.pathLight,px+col*16+2,py+row*16+1,11,1);}
   if(id==='math'&&(x+y*3)%7===0)star(c,px+16,py+16,'#e6d0a2');
   if(id==='osworld'&&(x+y)%3===0){r(c,'#7f9d86',px+2,py+2,3,3);r(c,'#d3dfb5',px+3,py+2,1,1);}
  }
  if(theme.floor==='mineral'){
   line(c,t===3?'#76637f':'#49435a',px+4,py+22,px+11,py+17);line(c,t===3?'#76637f':'#49435a',px+11,py+17,px+18,py+20);
   if(t===0&&(x*3+y)%4===0){r(c,'#b2a1be',px+22,py+8,2,1);r(c,'#8985a8',px+24,py+10,3,1);}
  }
  if(theme.floor==='mosaic'&&t===3){
   for(let row=0;row<2;row++)for(let col=0;col<2;col++){const ax=px+col*16+4,ay=py+row*16+4;r(c,theme.pathShade,ax,ay,9,8);r(c,theme.pathLight,ax,ay,8,1);}
   if(id==='arc12'&&(x+y)%3===0){const colors=['#cc927d','#8abac0','#c2b666'];r(c,colors[(x+y)%3],px+13,py+13,7,7);r(c,'#f8e5b3',px+15,py+15,3,3);}
   if(id==='webarena'&&(x+y)%5===0){r(c,'#ba9670',px+7,py+7,3,3);r(c,'#e8d3a7',px+7,py+7,2,1);}
  }
  if(t===0&&id==='livecodebench'&&(x+y)%3===0){for(let i=0;i<4;i++){r(c,'#8a8138',px+5+i*6,py+12,1,13);r(c,'#e4c75a',px+4+i*6,py+8-i%2*2,3,8);r(c,'#f8e28b',px+5+i*6,py+8-i%2*2,1,6);}}
  if(t===0&&id==='arc12'&&(x+y)%2===0){for(let i=0;i<3;i++){const ax=px+7+i*8,ay=py+17-i%2*5;r(c,'#4e7946',ax,ay,1,7);r(c,['#f3aeaf','#e6d995','#adb8ed'][i],ax-2,ay-2,5,4);r(c,'#fff5c3',ax,ay-1,1,1);}}
  if(t===0&&id==='osworld'){for(let row=0;row<3;row++){r(c,'#58775b',px+4,py+6+row*8,24,2);for(let col=0;col<3;col++){r(c,'#a0c37a',px+7+col*8,py+4+row*8,3,3);r(c,'#426d51',px+9+col*8,py+6+row*8,3,2);}}}
 }
}

/** Solid cells keep their server collision while becoming shelves, rocks, or planters. */
export function drawRegionObstacle(c:CanvasRenderingContext2D,id:string,x:number,y:number,variant:number):boolean{
 if(id==='guild'||id==='livecodebench')return false;
 const px=x*32,py=y*32;r(c,'#263a3933',px+1,py+23,32,8);
 if(id==='arc3'){
  oval(c,'#393948',px+16,py+13,18,16);oval(c,'#726681',px+14,py+10,16,15);oval(c,'#8e809c',px+10,py+4,10,9);
  line(c,'#51465f',px+10,py+2,px+16,py+13,2);line(c,'#51465f',px+16,py+13,px+27,py+17,2);
  if(variant%3===0){crystal(c,px+12,py+21,28);crystal(c,px+23,py+26,20,'#7ab6c2');}return true;
 }
 if(id==='gsm8k'||id==='bfcl'||id==='gaia'){
  const shelf=id==='gaia';r(c,'#4f4038',px+1,py-12,30,39);r(c,shelf?'#567252':id==='bfcl'?'#a56645':'#b7824f',px+3,py-10,26,35);
  r(c,'#e2bb78',px+3,py-10,2,34);r(c,'#694931',px+27,py-10,2,34);
  for(let row=0;row<2;row++){const by=py+4+row*17;r(c,'#553e31',px+4,by,24,4);r(c,'#d1a469',px+4,by,24,1);if(shelf)books(c,px+5,by,6);else if(id==='bfcl'){for(let i=0;i<4;i++){r(c,'#d6ae58',px+5+i*6,by-11,5,10);r(c,'#f0cc75',px+6+i*6,by-10,1,8);r(c,'#997041',px+5+i*6,by-6,5,1);}}else{for(let i=0;i<3;i++){oval(c,variant%2?'#ac7753':'#6e9a4b',px+8+i*8,by-5,3,4);r(c,'#efcc7e',px+7+i*8,by-8,2,1);}}}
  return true;
 }
 if(id==='swebench'){
  r(c,'#3f535b',px+1,py-10,30,37);r(c,'#6f9393',px+3,py-8,26,33);r(c,'#b7c3ae',px+3,py-8,25,2);
  for(let row=0;row<3;row++){r(c,'#4e6d72',px+5,py-2+row*8,21,2);r(c,'#bed1b6',px+5,py-3+row*8,2,2);}
  if(variant%3===0)gear(c,px+17,py+7,8);return true;
 }
 if(id==='osworld'){
  r(c,'#4e786c',px+1,py-14,30,41);r(c,'#80b3a2',px+3,py-12,26,37);r(c,'#bce2cd',px+4,py-11,23,1);
  for(let col=0;col<3;col++){r(c,'#d2d9b3',px+3+col*12,py-13,2,40);line(c,'#b7dec8',px+6+col*8,py-9,px+10+col*8,py-4);}
  r(c,'#d2d9b3',px+3,py+6,26,2);pot(c,px+11,py+20);pot(c,px+23,py+17,'#a88665');return true;
 }
 if(id==='math'){
  r(c,'#424b63',px+2,py-11,28,38);r(c,'#79849a',px+4,py-10,24,34);r(c,'#acb5bd',px+5,py-9,4,32);
  for(let row=0;row<4;row++){r(c,'#505b74',px+5,py-1+row*8,22,1);r(c,'#505b74',px+12+(row%2)*7,py-8+row*8,1,7);}
  roof(c,px,py-20,32,11,'#4c5a81','#8b8fb0');if(variant%4===0)star(c,px+18,py+4,'#e5cd8e');return true;
 }
 if(id==='webarena'){
  r(c,'#76513e',px+3,py+1,26,27);r(c,'#c08b58',px+5,py+3,22,22);r(c,'#e3b574',px+4,py+5,25,3);r(c,'#8c5d3d',px+5,py+14,22,2);
  for(let i=0;i<3;i++){oval(c,variant%2?'#cf8256':'#8dac54',px+9+i*7,py+1,3,4);r(c,'#b8ce76',px+9+i*7,py-3,1,2);}return true;
 }
 if(id==='arc12'){
  oval(c,'#315f42',px+16,py+11,18,17);oval(c,'#539c4b',px+13,py+8,16,16);oval(c,'#87bc60',px+9,py+2,10,9);
  for(let i=0;i<4;i++){const ax=px+6+i*6,ay=py+2+(i%2)*11;r(c,['#eaa3b2','#f3d58c','#aea4df'][variant%3],ax-2,ay-1,5,3);r(c,'#fff4c1',ax,ay,1,1);}return true;
 }
 return false;
}

/** Distinct silhouettes for the benchmark workstations. Coordinates retain the same foot tile. */
export function drawRegionStation(c:CanvasRenderingContext2D,id:string,e:Entity,x:number,y:number){
 const p=regionTheme(id),locked=!!e.locked;const variant=Number(e.challenge_id?.match(/s(\d+)$/)?.[1]??1);
 r(c,'#3e384744',x+1,y+25,34,6);r(c,'#5c5350',x+1,y+24,31,6);r(c,'#c4b68c',x+2,y+24,29,2);
 if(id==='math'){
  r(c,'#454b67',x+4,y-6,26,31);r(c,'#9a9fb3',x+6,y-5,22,29);r(c,'#c6c5ce',x+7,y-4,3,27);
  for(let sy=0;sy<24;sy+=6)r(c,'#747c98',x+7,y+sy,20,1);
  oval(c,'#3e456b',x+17,y-8,17,17);oval(c,'#6275a6',x+15,y-10,15,15);oval(c,'#889cc4',x+11,y-14,7,8);r(c,'#444363',x-1,y-1,36,4);r(c,'#d9bd78',x,y,34,1);
  r(c,'#a07e46',x+25,y-23,4,15);r(c,'#f0d48b',x+26,y-23,2,14);r(c,'#464a65',x+26,y-25,9,6);r(c,'#92c1cb',x+31,y-24,3,4);
  threshold(c,x+17,y+25,locked);pane(c,x+8,y+5,5,8);star(c,x+17,y-9);return;
 }
 if(id==='arc12'){
  for(const dx of [1,27]){r(c,'#597456',x+dx,y-8,7,33);r(c,'#b7be8d',x+dx+1,y-8,5,31);r(c,'#e6deb0',x+dx+1,y-7,2,29);r(c,'#6b8959',x+dx-1,y-11,9,5);}
  r(c,'#6c7854',x+2,y-19,31,9);r(c,'#c5c698',x+4,y-18,27,5);r(c,'#f2e0b1',x+5,y-18,25,1);
  for(let i=0;i<5;i++){oval(c,'#3e8250',x+3+i*7,y-16+i%2*3,6,5);r(c,['#ed9bad','#e5c776','#a8bce1'][i%3],x+2+i*7,y-19+i%2*3,3,3);}
  const colors=['#d99a69','#73b5c3','#d9c773','#b290c9','#80a960','#df93ab'];
  for(let row=0;row<3;row++)for(let col=0;col<3;col++){r(c,ink,x+9+col*6,y+1+row*6,6,6);r(c,locked?'#8b9c90':colors[(row*3+col+variant)%colors.length],x+10+col*6,y+2+row*6,4,4);}
  pot(c,x+5,y+22);pot(c,x+30,y+22);return;
 }
 if(id==='arc3'){
  oval(c,'#393746',x+17,y+4,22,25);oval(c,'#6a5d79',x+15,y+1,20,24);oval(c,'#8d7d95',x+10,y-8,13,13);
  oval(c,'#262d3d',x+17,y+9,10,16);r(c,'#222837',x+7,y+10,20,14);
  r(c,'#533c39',x+5,y-4,4,29);r(c,'#ae7d52',x+6,y-3,2,27);r(c,'#533c39',x+26,y-4,4,29);r(c,'#c0925b',x+27,y-3,2,27);r(c,'#dab47e',x+4,y-6,27,5);
  crystal(c,x,y+23,21);crystal(c,x+33,y+22,29,'#879fc9');r(c,locked?'#8a8694':'#efcc78',x+23,y+1,3,6);
  for(const dx of [12,22])r(c,'#abb4b6',x+dx,y+16,2,12);for(let i=0;i<3;i++)r(c,'#a57e59',x+10,y+18+i*4,16,2);return;
 }
 if(id==='swebench'){
  r(c,'#3f555d',x,y-4,34,29);r(c,'#759c9b',x+2,y-3,30,27);r(c,'#a4bcab',x+3,y-2,3,24);
  for(let i=0;i<4;i++){r(c,'#42646e',x+3,y+3+i*6,27,1);r(c,'#d5d5af',x+4,y+1+i*6,1,1);r(c,'#d5d5af',x+29,y+1+i*6,1,1);}
  r(c,'#56646c',x+26,y-26,7,19);r(c,'#a5b8ae',x+27,y-25,3,16);r(c,'#3c4d59',x+24,y-27,11,4);
  for(let i=0;i<3;i++){r(c,'#345e6b',x+i*11,y-16-i%2*5,13,16+i%2*5);line(c,'#a1c6ba',x+i*11,y-16-i%2*5,x+i*11+11,y-9,2);}
  r(c,'#294851',x-2,y-1,38,5);r(c,'#7fb3ac',x-1,y-1,36,1);
  threshold(c,x+22,y+25,locked);gear(c,x+10,y+11,7);r(c,'#bdd2af',x+3,y+21,13,3);return;
 }
 if(id==='livecodebench'){
  for(let row=0;row<7;row++){const inset=7-Math.floor(row/2);r(c,'#725138',x+inset,y-10+row*5,34-inset*2,6);r(c,'#d7b57a',x+inset+2,y-9+row*5,30-inset*2,4);}
  roof(c,x+1,y-25,32,17,'#9d6338','#dda463');threshold(c,x+17,y+25,locked);
  const cx=x+17,cy=y-7;r(c,'#5d4433',cx-1,cy-21,3,42);r(c,'#5d4433',cx-21,cy-1,42,3);
  for(const [dx,dy,w,h]of [[1,-22,7,16],[-8,6,7,16],[-22,-8,16,7],[6,1,16,7]]){r(c,'#a78b5a',cx+dx,cy+dy,w,h);r(c,'#f3dea2',cx+dx+1,cy+dy+1,w-2,h-2);if(w>h){for(let n=4;n<w;n+=4)r(c,'#b49b68',cx+dx+n,cy+dy,1,h);}else for(let n=4;n<h;n+=4)r(c,'#b49b68',cx+dx,cy+dy+n,w,1);}
  r(c,'#755234',cx-3,cy-3,7,7);r(c,'#d6b775',cx-1,cy-1,3,3);return;
 }
 if(id==='webarena'){
  r(c,'#684734',x+1,y-9,3,34);r(c,'#684734',x+30,y-9,3,34);
  for(let i=0;i<6;i++){const col=i%2?'#f2d5a4':['#bc6658','#688e9a','#b39a55'][variant-1]??'#bc6658';r(c,col,x-3+i*7,y-16,7,16);r(c,i%2?'#c2a277':'#85564e',x-3+i*7,y-1,7,4);}
  r(c,'#6d4936',x-2,y-18,40,3);r(c,'#845c3c',x+1,y+13,32,13);r(c,'#d3a569',x+2,y+14,30,3);
  for(let i=0;i<4;i++){r(c,'#c39559',x+3+i*7,y+5,6,8);oval(c,['#7caa59','#db9c58','#b66d57','#a1b263'][i],x+6+i*7,y+7,3,3);r(c,'#f0c97c',x+4+i*7,y+11,5,2);}return;
 }
 if(id==='osworld'){
  r(c,'#466b68',x,y-2,35,28);r(c,'#7bb3a0',x+2,y,31,24);
  for(let row=0;row<7;row++){const inset=15-row*2;r(c,'#537f7b',x+inset-1,y-23+row*3,37-inset*2,4);r(c,'#a7d4bf',x+inset,y-23+row*3,34-inset*2,2);}
  for(const dx of [1,11,23,33])r(c,'#d5ddba',x+dx,y-2,2,28);r(c,'#e6e4bb',x,y-3,35,3);r(c,'#c0ccab',x+1,y+10,33,2);line(c,'#e8efce',x+17,y-23,x+17,y-2,2);
  pot(c,x+7,y+18);pot(c,x+27,y+18);r(c,'#c8d8b9',x+12,y+8,11,18);r(c,'#abd2c0',x+14,y+9,7,16);r(c,'#f2e2b4',x+18,y+17,2,2);
  for(const dx of [4,23])line(c,'#c7e8d3',x+dx,y+1,x+dx+5,y+6);return;
 }
 // The grocery, tool barn, library, and guild use different timber structures.
 r(c,ink,x+1,y-3,33,28);r(c,id==='bfcl'?'#b65d44':id==='gaia'?'#c0af79':'#d5a76c',x+3,y-2,29,26);
 for(let sy=3;sy<25;sy+=6){r(c,id==='bfcl'?'#7f493d':'#a47a4d',x+3,y+sy,29,1);r(c,'#f1d39b77',x+4,y+sy-1,26,1);}
 roof(c,x-2,y-25,39,24,p.roof,id==='gaia'?'#86aa74':id==='bfcl'?'#ec9a69':'#edbb78');r(c,'#594237',x-3,y-1,41,4);
 if(id==='bfcl'){
  r(c,'#f2d7a7',x+3,y+2,3,23);r(c,'#f2d7a7',x+29,y+2,3,23);r(c,'#713d35',x+10,y+6,16,19);r(c,'#e6c494',x+17,y+6,2,19);line(c,'#e6c494',x+10,y+7,x+24,y+23,2);line(c,'#e6c494',x+24,y+7,x+10,y+23,2);
  r(c,'#543b36',x+13,y-14,11,9);r(c,'#dfbd7f',x+14,y-13,9,6);r(c,'#6b4e37',x+17,y-13,2,6);
  for(let i=0;i<2;i++){r(c,'#e1bf7d',x+5+i*3,y+6,1,11);r(c,'#5e7272',x+4+i*3,y+5,3,3);}return;
 }
 if(id==='gaia'){
  r(c,'#4b5d43',x+3,y+5,13,20);r(c,'#795b3d',x+4,y+5,12,20);books(c,x+5,y+15,3);r(c,'#d2ab71',x+4,y+15,12,2);books(c,x+5,y+25,3);
  threshold(c,x+25,y+25,locked);oval(c,'#d6c28d',x+17,y-10,6,6);r(c,'#5b7c6f',x+13,y-13,8,7);r(c,'#c0b78b',x+16,y-14,2,10);r(c,'#c0b78b',x+12,y-10,10,1);return;
 }
 threshold(c,x+22,y+25,locked);pane(c,x+5,y+6,9,9);
 if(id==='gsm8k'){
  for(let i=0;i<6;i++){r(c,i%2?'#f4dca5':'#bf8054',x-1+i*6,y+2,6,5);r(c,i%2?'#d4b885':'#995b3b',x-1+i*6,y+7,6,2);}
  r(c,'#795037',x+2,y+18,14,8);for(let i=0;i<3;i++){oval(c,'#8bb05d',x+5+i*4,y+18,2,2);}r(c,'#e1b36d',x+2,y+22,14,2);
  r(c,'#765532',x+29,y+13,2,10);line(c,'#e9c97a',x+25,y+13,x+34,y+13);r(c,'#dcc07b',x+25,y+16,4,1);r(c,'#dcc07b',x+32,y+16,4,1);
 }
}
