import type { Entity } from './types';

export interface RegionTheme {
 grass:string; light:string; shade:string; roof:string; path:string; pathLight:string; pathShade:string;
 water:string; waterLight:string; accent:string; floor:'meadow'|'planks'|'stone'|'mosaic'|'mineral';
}
const base:RegionTheme={grass:'#83a95c',light:'#acc781',shade:'#70934e',roof:'#b66d50',path:'#dbb575',pathLight:'#ead09a',pathShade:'#c6a167',water:'#548e9c',waterLight:'#9bc9c7',accent:'#ad7f4f',floor:'meadow'};
export const REGION_THEMES:Record<string,RegionTheme>={
 guild:base,
 gsm8k:{...base,grass:'#bda17b',light:'#cdb48e',shade:'#a98e6c',roof:'#b96738',path:'#d6b887',pathLight:'#e4cca3',pathShade:'#ba9c72',accent:'#b17b3d',floor:'planks'},
 math:{...base,grass:'#7c8795',light:'#adb5bf',shade:'#657187',roof:'#586b95',path:'#b2b5bb',pathLight:'#c6c8ca',pathShade:'#9fa3ae',water:'#4f718c',waterLight:'#a1c0cd',accent:'#8170ae',floor:'stone'},
 arc12:{...base,grass:'#8aaf69',light:'#b7cf8b',shade:'#688e5b',roof:'#b48a6c',path:'#d6c293',pathLight:'#eadbb6',pathShade:'#b9a67d',accent:'#cb8a62',floor:'mosaic'},
 arc3:{...base,grass:'#625b76',light:'#8e83a3',shade:'#49445d',roof:'#76578a',path:'#93849d',pathLight:'#bfb0c5',pathShade:'#70617e',water:'#3b6888',waterLight:'#83c4d3',accent:'#9676bc',floor:'mineral'},
 swebench:{...base,grass:'#93a095',light:'#bbc3b2',shade:'#798d83',roof:'#507e83',path:'#b3b8a9',pathLight:'#c6cbbb',pathShade:'#9ba395',water:'#4b7580',waterLight:'#91b9bd',accent:'#5d9b9b',floor:'stone'},
 livecodebench:{...base,grass:'#98ae67',light:'#bccb8e',shade:'#7c9454',roof:'#ad8050',path:'#d9b982',pathLight:'#ead0a0',pathShade:'#bd9c6a',accent:'#b18c43',floor:'meadow'},
 bfcl:{...base,grass:'#b09073',light:'#c2a386',shade:'#9b7b61',roof:'#a45f4b',path:'#ceb18c',pathLight:'#e0c6a2',pathShade:'#b29672',accent:'#ba6b4e',floor:'planks'},
 webarena:{...base,grass:'#92ad71',light:'#bdd099',shade:'#769453',roof:'#bb8070',path:'#d6bd96',pathLight:'#e8d4af',pathShade:'#baa37f',water:'#51979f',waterLight:'#a4d4c9',accent:'#d38b5b',floor:'mosaic'},
 osworld:{...base,grass:'#93a583',light:'#bdcca4',shade:'#788e70',roof:'#7ba99e',path:'#bac9b4',pathLight:'#cdd9c3',pathShade:'#a3b5a1',water:'#589a91',waterLight:'#a2d3c5',accent:'#67a79e',floor:'stone'},
 gaia:{...base,grass:'#a69d7c',light:'#b9b18e',shade:'#91896b',roof:'#527c65',path:'#bfa684',pathLight:'#d4bfa0',pathShade:'#a38d71',water:'#598087',waterLight:'#a4beb5',accent:'#6d8b5a',floor:'planks'},
};
export const regionTheme=(id:string)=>REGION_THEMES[id]??REGION_THEMES.guild;
const indoorFloors=new Set(['gsm8k','math','swebench','bfcl','osworld','gaia']);
const ink='#544a43',wood='#9e7954',cream='#e8d4aa';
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
function books(c:CanvasRenderingContext2D,x:number,y:number,count=5){const colors=['#ae7960','#8aab94','#c1aa77','#8498b0','#b498a2'];for(let i=0;i<count;i++){const h=8+i%3*2;r(c,'#514d4355',x+i*4,y-h+1,4,h);r(c,colors[i%colors.length],x+i*4,y-h,3,h);r(c,'#e5d6af',x+i*4,y-h+2,2,1);r(c,'#e5d6af77',x+i*4,y-2,2,1);}}

/** Region-specific surface details use only the existing walkable ground. */
export function drawRegionFloor(c:CanvasRenderingContext2D,id:string,tiles:number[][]){
 const theme=regionTheme(id),indoor=indoorFloors.has(id);
 for(let y=0;y<tiles.length;y++)for(let x=0;x<tiles[y].length;x++){
  const t=tiles[y][x],px=x*32,py=y*32;if(t===1||t===2)continue;
  // Indoor rooms have a continuous floor. The route tile remains authoritative
  // for navigation, but must not leave sandy outdoor lanes between the desks.
  if(indoor)r(c,theme.floor==='planks'?theme.grass:theme.path,px,py,32,32);
  if(theme.floor==='planks'){
   if(t===0||indoor){for(let row=0;row<32;row+=16){
    const course=y*2+row/16,joint=course%2?10:26;
    r(c,theme.shade,px,py+row+15,32,1);
    r(c,theme.light,px,py+row,32,1);
    if((x+course)%2===0){r(c,theme.shade,px+joint,py+row,1,16);r(c,'#76654f44',px+joint+3,py+row+12,1,1);}
    // A few long grain marks read as timber rather than a grid of tiny bricks.
    if((x*3+course)%5===0){r(c,theme.light,px+5,py+row+5,15,1);r(c,theme.shade,px+9,py+row+10,10,1);r(c,theme.shade,px+20,py+row+9,3,1);}
   }}
   else if(id==='bfcl'&&(x+y)%3===0){for(let i=0;i<4;i++)line(c,'#c19758',px+5+i*5,py+18,px+8+i*5,py+14);}
  }
  if(theme.floor==='stone'&&(t===3||indoor)){
   r(c,theme.pathShade,px,py+31,32,1);r(c,theme.pathShade,px+31,py,1,31);
   r(c,theme.pathLight,px+1,py+1,29,1);r(c,theme.pathLight,px+1,py+2,1,28);
   if((x*5+y*3)%7===0){r(c,theme.pathLight,px+8,py+11,11,1);r(c,theme.pathShade,px+20,py+24,5,1);}
   if(id==='math'&&(x+y*3)%17===0){r(c,'#cfc7aa',px+15,py+11,1,7);r(c,'#cfc7aa',px+12,py+14,7,1);}
   if(id==='osworld'&&(x*3+y)%11===0){r(c,'#94ad94',px+27,py+27,3,3);r(c,'#c1cfac',px+27,py+27,2,1);}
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
  if(t===0&&id==='livecodebench'&&(x*3+y)%5===0){for(let i=0;i<3;i++){r(c,'#87904e',px+5+i*6,py+12,1,13);r(c,'#cfb96e',px+4+i*6,py+8-i%2*2,3,8);r(c,'#e9d69c',px+5+i*6,py+8-i%2*2,1,6);}}
  if(t===0&&id==='arc12'&&(x+y*3)%5===0){for(let i=0;i<3;i++){const ax=px+7+i*8,ay=py+17-i%2*5;r(c,'#65844f',ax,ay,1,7);r(c,['#e5b3ae','#e1d6a1','#b5bcdb'][i],ax-2,ay-2,5,4);r(c,'#f8e8bf',ax,ay-1,1,1);}}
  // Pale window light is local to the rear wall; it never washes out the room.
  if(indoor&&y===1&&x%4===2){r(c,'#f7e6bc22',px+7,py+2,19,9);r(c,'#f7e6bc18',px+9,py+11,19,10);r(c,'#f7e6bc12',px+12,py+21,17,8);}
 }
}

/** Continuous cutaway walls replace repeated cupboard tiles around indoor rooms. */
export function drawRegionBoundary(c:CanvasRenderingContext2D,id:string,tiles:number[][],x:number,y:number):boolean{
 if(!indoorFloors.has(id))return false;
 const width=tiles[0]?.length??0,height=tiles.length;
 if(x!==0&&y!==0&&x!==width-1&&y!==height-1)return false;
 const px=x*32,py=y*32;
 const colors:Record<string,[string,string,string,string]>={
  gsm8k:['#ddc9a5','#987955','#67533f','#bca075'],bfcl:['#d5b697','#966e52','#674e40','#bc9570'],
  gaia:['#bec7a8','#728368','#4e6254','#a0ae8c'],math:['#bec7cc','#79869c','#515e76','#a3b0bf'],
  swebench:['#c4cabb','#7b9690','#526d6a','#a8b9a6'],osworld:['#d0ddc5','#85aa97','#5c8071','#b6cbb1'],
 };
 const [plaster,panel,dark,trim]=colors[id];
 if(y===0){
  r(c,dark,px,py,32,32);r(c,plaster,px,py+4,32,18);r(c,panel,px,py+23,32,8);
  r(c,trim,px,py+22,32,2);r(c,'#f0dfb7',px,py+4,32,1);r(c,dark,px,py+30,32,2);
  // The two-pixel beam repeats; the objects beneath it deliberately do not.
  if(x%4===0){r(c,dark,px+1,py+3,3,27);r(c,trim,px+1,py+4,1,26);}
  if(x>0&&x<width-1&&x%4===2){
   r(c,dark,px+5,py+6,22,17);r(c,'#c5d8c6',px+7,py+7,18,14);r(c,'#e4e9cc',px+8,py+8,8,6);
   r(c,'#a6c3ba',px+17,py+15,7,5);r(c,trim,px+15,py+7,2,14);r(c,trim,px+7,py+13,18,2);
   r(c,dark,px+4,py+22,24,3);r(c,'#dec8a0',px+5,py+22,22,1);
   if(id==='gaia'||id==='osworld')pot(c,px+9,py+23,'#b48662');
  }else if(x>0&&x<width-1&&x%4===1){
   r(c,dark,px+6,py+20,20,3);r(c,trim,px+6,py+20,20,1);
   if(id==='gaia')books(c,px+7,py+20,4);
   else if(id==='math'){r(c,dark,px+10,py+7,13,11);r(c,'#d7c8a5',px+11,py+8,11,9);star(c,px+16,py+12,'#8a8f9b');}
   else if(id==='swebench'||id==='bfcl'){r(c,'#ad9873',px+8,py+9,3,11);r(c,'#a8b9b0',px+6,py+8,7,4);r(c,'#bea478',px+20,py+11,2,9);r(c,'#75928b',px+18,py+9,6,4);}
   else{r(c,'#ba8e64',px+8,py+12,6,8);r(c,'#e4cb9b',px+8,py+12,6,2);r(c,'#77946a',px+18,py+10,5,10);r(c,'#b9c58c',px+19,py+10,3,2);}
  }
  r(c,'#514a3e18',px,py+32,32,3);return true;
 }
 if(y===height-1){
  // Low front wall keeps the doorway and the player fully visible.
  r(c,panel,px,py+6,32,26);r(c,dark,px,py+6,32,3);r(c,trim,px,py+7,32,2);
  r(c,'#ead9b2',px,py+9,32,1);r(c,dark,px,py+29,32,3);
  if(x%2===0){r(c,dark,px+3,py+12,2,16);r(c,trim,px+5,py+12,1,15);}
  return true;
 }
 const left=x===0;
 r(c,dark,px,py,32,32);r(c,plaster,px+(left?0:9),py,left?23:23,32);
 r(c,panel,px+(left?23:0),py,9,32);r(c,trim,px+(left?23:7),py,2,32);
 if(y%3===1){
  const ax=px+(left?10:20);r(c,dark,ax-5,py+7,10,13);r(c,'#b99662',ax-4,py+8,8,11);
  r(c,'#e4c98c',ax-3,py+9,6,8);r(c,'#f5e0ad',ax-2,py+10,2,5);r(c,dark,ax-1,py+5,2,3);
 }else if(y%3===2){r(c,trim,px+(left?4:12),py+9,15,1);r(c,trim,px+(left?8:16),py+23,9,1);}
 return true;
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
  r(c,'#4c5872',px,py-14,32,5);r(c,'#bdc2c5',px+1,py-14,30,2);if(variant%4===0)star(c,px+18,py+4,'#e5cd8e');return true;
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

/** Indoor blockers are furnished islands, using exactly the original blocked cells. */
export function drawRegionFurniture(c:CanvasRenderingContext2D,id:string,tiles:number[][],x:number,y:number):boolean{
 if(!indoorFloors.has(id))return false;
 const p=regionTheme(id),px=x*32,py=y*32,at=(dx:number,dy:number)=>tiles[y+dy]?.[x+dx]===2;
 r(c,p.floor==='planks'?p.grass:p.path,px,py,32,32);
 const left=at(-1,0)?0:3,right=at(1,0)?32:29,top=at(0,-1)?0:3,bottom=at(0,1)?32:25;
 const metal=id==='swebench'||id==='osworld',dark=metal?'#5a7775':'#805d44',light=metal?'#c0d2bd':'#e4c593',surface=id==='math'?'#73819b':metal?'#92afa3':id==='gaia'?'#b79873':'#c09b6c';
 r(c,'#4b4d3f26',px+left+2,py+top+6,right-left,bottom-top+4);r(c,'#4b4d3f1b',px+left+3,py+top+9,right-left,bottom-top+3);
 r(c,dark,px+left,py+top,right-left,bottom-top+3);r(c,surface,px+left+1,py+top+1,right-left-2,bottom-top-1);
 if(!at(0,-1))r(c,light,px+left+1,py+top+1,right-left-2,2);
 if(!at(-1,0))r(c,light,px+left+1,py+top+2,1,bottom-top-2);
 if(!metal&&(x+y)%3===0){r(c,'#ead0a04d',px+left+4,py+top+4,11,1);r(c,'#87623c33',px+left+7,py+top+8,14,1);}
 if(!at(1,0))r(c,metal?'#6e918a':'#9d7750',px+right-3,py+top+3,2,bottom-top-2);
 if(!at(0,1)){r(c,dark,px+left,py+25,right-left,4);r(c,light,px+left+2,py+25,right-left-4,1);r(c,metal?'#7d9e91':'#a47d52',px+left+2,py+27,right-left-4,1);for(const dx of [left+2,right-5]){r(c,dark,px+dx,py+28,3,3);r(c,light,px+dx,py+28,1,2);}}
 if(id==='gsm8k'){
  if((x+y)%2){r(c,'#6e724b',px+8,py+8,17,12);r(c,'#e8d5a6',px+10,py+9,13,9);for(let i=0;i<3;i++)r(c,'#9b8c68',px+12,py+11+i*2,9,1);}
  else for(let i=0;i<3;i++){oval(c,'#7c9b4f',px+9+i*7,py+13,4,5);r(c,'#d9c878',px+7+i*7,py+10,3,2);}
 }else if(id==='math'){
  if((x+y)%2===0){oval(c,'#8296b1',px+16,py+15,11,8);oval(c,'#596584',px+16,py+15,9,6);line(c,'#d4c18b',px+8,py+20,px+22,py+8);star(c,px+15,py+12,'#ecd495');}
  else{r(c,'#d8d0b3',px+6,py+7,19,13);for(let i=0;i<3;i++)r(c,'#758199',px+9,py+10+i*3,12-i*2,1);}
 }else if(id==='swebench'){
  if((x+y)%2===0)gear(c,px+15,py+14,9);else{r(c,'#3d555f',px+7,py+7,19,15);r(c,'#b4cabc',px+9,py+9,14,2);r(c,'#4b7478',px+9,py+13,14,6);for(let i=0;i<3;i++)r(c,'#d3b778',px+11+i*4,py+15,2,2);}
 }else if(id==='bfcl'){
  for(let i=0;i<3;i++){r(c,'#70503c',px+7+i*7,py+7,3,15);r(c,'#dbb874',px+8+i*7,py+12,1,10);r(c,'#8ea9a5',px+5+i*7,py+7,7,4);}
 }else if(id==='osworld'){
  r(c,'#e6d9b2',px+6,py+7,19,15);r(c,'#729a84',px+8,py+9,15,8);r(c,'#d5c88b',px+9,py+10,4,3);r(c,'#4f7b68',px+14,py+13,7,3);r(c,'#ba9c70',px+9,py+19,12,1);
 }else{
  r(c,'#714d39',px+5,py+8,10,13);r(c,'#537b71',px+6,py+7,10,12);r(c,'#d8c293',px+7,py+8,7,2);r(c,'#eee0bb',px+17,py+6,10,15);r(c,'#aa9673',px+19,py+9,6,1);r(c,'#aa9673',px+19,py+12,5,1);r(c,'#a95643',px+21,py+18,3,4);
 }
 return true;
}

function table(c:CanvasRenderingContext2D,x:number,y:number,top='#d7b67c',edge='#80543a'){
 oval(c,'#484e3d1c',x+20,y+26,25,5);oval(c,'#41453b20',x+20,y+25,19,3);
 r(c,ink,x,y+8,5,19);r(c,edge,x+1,y+9,3,17);r(c,ink,x+32,y+8,5,19);r(c,edge,x+33,y+9,3,17);
 r(c,'#d4b487',x+1,y+15,1,10);r(c,'#c5a37a',x+33,y+15,1,10);
 r(c,ink,x-4,y-1,45,16);r(c,edge,x-3,y,43,15);r(c,top,x-3,y-3,43,13);
 r(c,'#f0d8ac',x-2,y-3,41,1);r(c,'#e7cfa1',x-3,y-2,1,11);r(c,'#9a7b5233',x+1,y+6,12,1);
 r(c,edge,x-2,y+9,41,4);r(c,'#c5a071',x-1,y+10,39,1);r(c,'#5b493c44',x+1,y+13,35,2);
}
function ledger(c:CanvasRenderingContext2D,x:number,y:number){r(c,'#6d665444',x,y+2,22,14);r(c,'#807359',x-1,y-1,21,15);r(c,'#d1bb90',x,y+11,19,2);r(c,'#f3e5c3',x,y,19,11);r(c,'#fff0d1',x+1,y,7,1);r(c,'#d1ba90',x+9,y,1,12);for(let i=0;i<3;i++){r(c,'#a79a7c',x+2,y+3+i*3,5,1);r(c,'#a79a7c',x+12,y+3+i*3,5,1);}r(c,'#b77f65',x+16,y+9,2,5);}
function screen(c:CanvasRenderingContext2D,x:number,y:number,light='#a6ceb3'){
 r(c,ink,x-1,y-1,25,19);r(c,'#607b75',x,y,23,17);r(c,light,x+2,y+2,19,12);r(c,'#b7c3a9',x+9,y+17,5,5);r(c,'#516864',x+5,y+21,14,2);
 r(c,'#5a8b7c',x+4,y+5,7,2);r(c,'#699d85',x+4,y+9,13,1);r(c,'#699d85',x+4,y+11,9,1);
}

/** Workstations belong to the place: desks and tools rather than another set of cottages. */
export function drawRegionStation(c:CanvasRenderingContext2D,id:string,e:Entity,x:number,y:number){
 const variant=Number(e.challenge_id?.match(/s(\d+)$/)?.[1]??1),locked=!!e.locked;
 if(id==='math'){
  r(c,'#303a4a33',x-5,y+22,45,9);oval(c,'#5e607b',x+16,y+23,23,8);oval(c,'#9c99ae',x+16,y+21,20,7);oval(c,'#5d6681',x+16,y+20,17,5);
  if(variant===1){
   line(c,'#625044',x+16,y+2,x+5,y+24,3);line(c,'#625044',x+16,y+2,x+29,y+24,3);r(c,'#a78958',x+15,y-6,3,29);
   for(let i=0;i<20;i++){r(c,'#454b69',x+3+i,y-7-Math.floor(i*.55),7,8);r(c,'#8e9eb9',x+3+i,y-7-Math.floor(i*.55),5,3);}r(c,'#d4c395',x+24,y-20,7,10);r(c,'#9ed0cd',x+28,y-19,3,8);r(c,'#dcc18a',x+3,y-6,5,8);
  }else if(variant===2){table(c,x,y+1,'#75829b');r(c,'#ded6b5',x+1,y-12,31,22);for(const [dx,dy]of [[7,-7],[22,-5],[17,2]])star(c,x+dx,y+dy,'#967f57');line(c,'#8b9baa',x+7,y-7,x+22,y-5);}
  else{r(c,'#8f7752',x+15,y-9,3,31);oval(c,'#dec282',x+16,y-10,17,17);oval(c,'#515e7b',x+16,y-10,14,14);line(c,'#c9b375',x+2,y-15,x+29,y-5,2);line(c,'#a1b4c4',x+11,y-24,x+22,y+4,2);star(c,x+16,y-10);}
 }else if(id==='arc12'){
  table(c,x,y+1,'#a5b883','#687b53');const colors=['#d99a69','#73b5c3','#d9c773','#b290c9','#80a960','#df93ab'];
  r(c,'#59664f',x+1,y-23,33,30);r(c,'#d7d3a0',x+2,y-22,31,28);for(let row=0;row<3;row++)for(let col=0;col<3;col++){r(c,'#7d8568',x+5+col*9,y-19+row*8,8,7);r(c,locked?'#a4ad89':colors[(row*3+col+variant)%colors.length],x+6+col*9,y-18+row*8,6,5);}pot(c,x-4,y+5);pot(c,x+40,y+5,'#ba8973');
 }else if(id==='arc3'){
  r(c,'#3b344a44',x-5,y+23,45,8);r(c,'#51475e',x-2,y-6,39,31);r(c,'#857a92',x,y-4,35,27);r(c,'#b2a1b5',x+1,y-3,33,2);r(c,'#373747',x+5,y,25,17);r(c,'#536a78',x+7,y+2,21,13);
  for(let i=0;i<3;i++){r(c,['#c89c73','#80aaa7','#a996c2'][i],x+9+i*6,y+5+(i+variant)%2*4,4,4);r(c,'#c5b3a0',x+7+i*8,y+20,5,2);}crystal(c,x-6,y+23,25);crystal(c,x+41,y+24,18,'#82b4bf');
 }else if(id==='swebench'){
  table(c,x,y+1,'#9eb6aa','#537879');r(c,'#566e6b',x-1,y-24,38,22);r(c,'#879d85',x+1,y-22,34,18);for(let row=0;row<3;row++)for(let col=0;col<6;col++)r(c,'#5b7368',x+4+col*5,y-19+row*5,1,1);
  for(const dx of [5,25]){r(c,'#4c5e60',x+dx,y-19,3,14);r(c,'#c1d1bb',x+dx-2,y-21,7,5);r(c,'#8c6b45',x+dx,y-10,3,5);}gear(c,x+17,y+1,8);r(c,'#e0c48b',x+1,y+4,10,3);r(c,'#607d83',x+26,y+2,8,5);
 }else if(id==='livecodebench'){
  table(c,x,y+1,'#d9bc80');screen(c,x+5,y-22,'#c5d6a0');r(c,'#715b42',x+1,y+4,32,6);r(c,'#c3b58d',x+2,y+4,30,4);for(let i=0;i<7;i++)r(c,'#7e8161',x+4+i*4,y+5,2,1);gear(c,x+35,y+3,6);
 }else if(id==='bfcl'){
  table(c,x,y+1,'#d8b375');r(c,'#73503b',x,y-25,35,24);r(c,'#bf925f',x+2,y-23,31,21);r(c,'#efd299',x+3,y-22,29,1);
  for(let i=0;i<3;i++){const dx=x+6+i*10;r(c,'#6c523c',dx,y-18,3,15);r(c,'#d7ba78',dx+1,y-17,1,13);if(i===0){r(c,'#7c9691',dx-3,y-20,9,4);}else if(i===1){r(c,'#b8c7b1',dx-2,y-21,7,6);r(c,'#bf925f',dx,y-21,3,3);}else{r(c,'#8ca4a1',dx-1,y-20,5,8);r(c,'#c1d3bd',dx,y-19,2,6);}}r(c,'#a45f43',x+9,y+3,19,6);r(c,'#e1bd82',x+15,y+1,7,3);
 }else if(id==='webarena'){
  table(c,x,y+1,'#d7b17a');for(let i=0;i<6;i++){r(c,i%2?'#f2d8a9':['#bc6658','#688e9a','#b39a55'][variant-1]??'#bc6658',x-4+i*8,y-23,8,10);}r(c,'#73533d',x-4,y-25,48,3);r(c,'#73533d',x-1,y-16,3,17);r(c,'#73533d',x+36,y-16,3,17);
  for(let i=0;i<4;i++)oval(c,['#8eaa5a','#d49d5e','#bc7055','#abc575'][i],x+5+i*8,y-2,4,4);r(c,'#ecdaab',x+11,y+2,14,8);r(c,'#b09465',x+13,y+4,10,1);r(c,'#b09465',x+13,y+6,7,1);
 }else if(id==='osworld'){
  table(c,x,y+1,'#bad0ae','#668c78');screen(c,x+4,y-24,'#b9dcd3');r(c,'#638477',x+2,y+2,27,6);r(c,'#d9e1bd',x+3,y+2,25,4);for(let i=0;i<6;i++)r(c,'#88a18a',x+4+i*4,y+3,2,1);pot(c,x+37,y+3);r(c,'#efe2bc',x-5,y-4,7,10);r(c,'#b69e6d',x-4,y-2,5,1);
 }else if(id==='gaia'){
  table(c,x,y+1,'#c9b082','#64775a');ledger(c,x+5,y-5);r(c,'#806648',x+30,y-19,2,19);r(c,'#7d9c6b',x+25,y-22,12,6);r(c,'#f2dda0',x+27,y-16,8,2);r(c,'#d8c49b',x+29,y+1,6,2);books(c,x-5,y+5,2);
 }else if(id==='gsm8k'){
  table(c,x,y+1);ledger(c,x+1,y-4);
  if(variant===1){
   r(c,'#80694a',x+30,y-15,2,20);r(c,'#bc9b5e',x+23,y-13,17,2);line(c,'#c4a76e',x+25,y-11,x+23,y-4);line(c,'#c4a76e',x+37,y-11,x+39,y-4);r(c,'#e7c77f',x+20,y-3,9,2);r(c,'#e7c77f',x+34,y-3,9,2);r(c,'#967246',x+27,y+4,9,2);
  }else if(variant===2){
   // A little counting frame and a loose stack of brass tokens.
   r(c,'#80674e',x+22,y-18,17,20);r(c,'#d7ba8e',x+23,y-17,15,18);
   for(let row=0;row<3;row++){r(c,'#8c7153',x+24,y-13+row*5,13,1);for(let bead=0;bead<3;bead++)r(c,row%2?'#91a17d':'#bd8569',x+25+bead*4,y-14+row*5,3,3);}
   r(c,'#9a7c52',x+29,y+4,7,3);r(c,'#d4b875',x+29,y+3,6,2);r(c,'#efdab0',x+30,y+3,3,1);
  }else{
   r(c,'#7f6c54',x+23,y-18,16,20);r(c,'#c4aa80',x+24,y-17,14,18);r(c,'#efe2bf',x+26,y-16,10,14);
   for(let row=0;row<3;row++)r(c,'#b2a17e',x+28,y-13+row*3,6-row,1);
   r(c,'#b67d65',x+30,y-3,3,4);r(c,'#d5c29c',x+24,y+4,14,5);r(c,'#f1e3c0',x+24,y+3,13,4);line(c,'#b7a17b',x+25,y+3,x+30,y+6);line(c,'#b7a17b',x+30,y+6,x+35,y+3);
  }
 }else{
  table(c,x,y+1);ledger(c,x+8,y-4);
 }
 // A small cloth ribbon marks unopened stations without concealing their use.
 if(locked){r(c,'#c0b597',x+6,y+11,24,5);r(c,'#988d74',x+15,y+11,5,7);r(c,'#e4d3a7',x+16,y+13,3,3);}
}
