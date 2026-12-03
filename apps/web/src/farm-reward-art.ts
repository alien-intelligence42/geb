/** Original pixel keepsakes. The small silhouettes are shared by rewards and the farm shop. */
const C = {
 ink:'#4b3836', wood:'#a56b3c', light:'#e3b36e', cream:'#fff0c6', paper:'#efdbac',
 gold:'#e7b34c', goldLight:'#ffe79b', green:'#59854b', leaf:'#90ba62',
 blue:'#638eaa', sky:'#abd3d6', red:'#ba654d', pink:'#dfa0a0', violet:'#9179b3',
};
type Brush = CanvasRenderingContext2D;
const images = new Map<string,string>();

function rect(c:Brush,color:string,x:number,y:number,w:number,h:number){c.fillStyle=color;c.fillRect(Math.round(x),Math.round(y),Math.round(w),Math.round(h));}
function line(c:Brush,color:string,x:number,y:number,tx:number,ty:number,width=1){const n=Math.max(Math.abs(tx-x),Math.abs(ty-y),1);for(let i=0;i<=n;i++)rect(c,color,x+(tx-x)*i/n,y+(ty-y)*i/n,width,width);}
function oval(c:Brush,color:string,x:number,y:number,rx:number,ry:number){for(let dy=-ry;dy<=ry;dy++){const half=Math.floor(rx*Math.sqrt(Math.max(0,1-dy*dy/(ry*ry))));rect(c,color,x-half,y+dy,half*2+1,1);}}
function star(c:Brush,x:number,y:number,color=C.goldLight){rect(c,C.ink,x-1,y-5,3,11);rect(c,C.ink,x-5,y-1,11,3);rect(c,color,x,y-4,1,9);rect(c,color,x-4,y,9,1);rect(c,color,x-2,y-2,5,5);rect(c,C.cream,x-1,y-1,2,2);}
function shadow(c:Brush,x=24,y=39,w=16){oval(c,'#493b3428',x,y,w,3);}
function page(c:Brush,x:number,y:number,w:number,h:number){rect(c,C.ink,x-1,y-1,w+2,h+2);rect(c,C.paper,x,y,w,h);rect(c,C.cream,x+1,y+1,w-3,2);rect(c,'#c4a16a',x+w-2,y+2,2,h-2);}
function writing(c:Brush,x:number,y:number,w=12,rows=3,color='#a68b5f'){for(let i=0;i<rows;i++)rect(c,color,x,y+i*4,w-(i%2)*3,1);}
function board(c:Brush,x:number,y:number,w:number,h:number){rect(c,C.ink,x-1,y-1,w+2,h+2);rect(c,C.wood,x,y,w,h);rect(c,C.light,x,y,w,2);for(let i=0;i<h;i+=6)rect(c,'#845537',x,y+i,w,1);rect(c,C.light,x+2,y+3,1,h-5);}
function leaf(c:Brush,x:number,y:number){rect(c,C.green,x,y,1,7);rect(c,C.leaf,x-3,y+1,3,2);rect(c,C.leaf,x+1,y-1,3,2);}
function flower(c:Brush,x:number,y:number,color=C.pink){leaf(c,x,y+2);rect(c,color,x-3,y-1,7,3);rect(c,color,x-1,y-3,3,7);rect(c,C.goldLight,x,y,1,1);}
function gear(c:Brush,x:number,y:number,r=7){oval(c,C.ink,x,y,r,r);for(const [dx,dy]of [[-r-2,-2],[r-1,-2],[-2,-r-2],[-2,r-1]])rect(c,C.ink,x+dx,y+dy,4,4);oval(c,C.gold,x,y,r-1,r-1);for(const [dx,dy]of [[-r-1,-1],[r-1,-1],[-1,-r-1],[-1,r-1]])rect(c,C.light,x+dx,y+dy,2,2);oval(c,C.ink,x,y,3,3);rect(c,C.goldLight,x-r+3,y-r+3,3,2);}
function wrench(c:Brush,x:number,y:number){rect(c,C.ink,x,y,4,18);rect(c,'#a0b6b0',x+1,y+5,2,12);rect(c,'#a0b6b0',x-2,y,8,5);rect(c,C.ink,x,y-1,4,4);rect(c,C.sky,x-2,y,2,4);}
function book(c:Brush,color:string,x=11,y=9,w=26,h=29){rect(c,C.ink,x-1,y-1,w+2,h+2);rect(c,C.paper,x+3,y+3,w-2,h-2);writing(c,x+5,y+h-3,w-8,1);rect(c,color,x,y,w-1,h-3);rect(c,C.ink,x+3,y,1,h-2);rect(c,C.cream,x+5,y+2,w-9,1);rect(c,'#ffffff35',x+1,y+2,1,h-6);}
function crate(c:Brush,x=8,y=19,w=32,h=20){board(c,x,y,w,h);rect(c,C.light,x+3,y+2,3,h-4);rect(c,C.light,x+w-6,y+2,3,h-4);for(const dx of [4,w-5])for(const dy of [4,h-4])rect(c,C.ink,x+dx,y+dy,1,1);}
function coin(c:Brush,x:number,y:number){oval(c,C.ink,x,y,5,6);oval(c,C.gold,x,y-1,4,5);line(c,C.goldLight,x-2,y-4,x-2,y+1);rect(c,'#b37b38',x+1,y-3,1,5);}
function lantern(c:Brush,x:number,y:number,crystal=false){rect(c,C.ink,x-2,y-4,5,4);rect(c,C.gold,x-1,y-3,3,2);rect(c,C.ink,x-7,y,15,18);rect(c,C.gold,x-5,y+2,11,14);rect(c,crystal?C.violet:'#f3ca64',x-3,y+3,7,11);rect(c,crystal?'#c5b7f2':C.goldLight,x-2,y+4,3,9);rect(c,C.cream,x-1,y+5,1,5);rect(c,C.ink,x-8,y-1,17,3);rect(c,C.gold,x-7,y,15,1);rect(c,C.ink,x-8,y+18,17,3);}

function keepsake(c:Brush,pack:string,stage:number){
 shadow(c);
 switch(`${pack}:${stage}`){
  case 'gsm8k:1':
   rect(c,C.ink,21,26,6,15);rect(c,C.wood,22,27,4,13);board(c,7,10,34,21);leaf(c,15,18);writing(c,23,17,12,3);break;
  case 'gsm8k:2':
   line(c,C.ink,14,8,8,41,3);line(c,C.ink,32,8,39,41,3);board(c,10,10,28,26);rect(c,'#3f6450',13,13,22,19);rect(c,C.paper,16,17,11,1);rect(c,C.paper,16,23,9,1);coin(c,31,27);break;
  case 'gsm8k:3':
   rect(c,C.ink,21,8,6,7);rect(c,C.goldLight,23,9,2,5);oval(c,C.ink,24,25,12,13);oval(c,C.gold,24,24,10,11);rect(c,C.ink,10,33,29,4);rect(c,C.goldLight,11,33,27,2);rect(c,C.ink,21,37,6,4);rect(c,C.goldLight,17,18,3,10);break;
  case 'arc12:1':
   page(c,8,10,30,28);for(let y=0;y<4;y++)for(let x=0;x<4;x++)rect(c,[C.pink,C.blue,C.leaf][(x+y)%3],12+x*5,14+y*5,4,4);rect(c,C.wood,5,8,4,31);rect(c,C.light,6,8,1,31);rect(c,C.wood,38,8,4,31);break;
  case 'arc12:2':
   board(c,5,31,38,8);for(const [x,y,r,color] of [[11,25,5,C.pink],[23,24,7,C.sky],[36,26,5,C.violet]] as [number,number,number,string][]){oval(c,C.ink,x,y,r,r-1);oval(c,color,x,y-1,r-1,r-2);rect(c,C.cream,x-2,y-3,3,1);}break;
  case 'arc12:3':
   page(c,7,7,33,34);rect(c,C.blue,10,10,26,27);line(c,C.sky,15,32,15,21,2);line(c,C.sky,31,32,31,21,2);line(c,C.sky,15,20,22,14,2);line(c,C.sky,22,14,31,20,2);line(c,C.paper,12,33,34,33);flower(c,15,22);flower(c,31,22,C.goldLight);break;
  case 'webarena:1':
   page(c,8,7,24,32);writing(c,12,14,15,5);page(c,25,23,15,17);leaf(c,32,29);rect(c,C.red,27,25,10,2);break;
  case 'webarena:2':
   book(c,C.green);for(const y of [16,27]){oval(c,C.paper,19,y,3,3);rect(c,C.paper,15,y+3,8,3);writing(c,26,y-1,6,2);}break;
  case 'webarena:3':
   board(c,7,8,4,33);board(c,37,8,4,33);for(const y of [17,29,38])board(c,5,y,38,3);for(const x of [14,25]){page(c,x,9,7,7);leaf(c,x+3,10);rect(c,C.red,x,24,8,5);}break;
  case 'bfcl:1':
   rect(c,C.ink,17,10,15,9);rect(c,C.light,19,12,11,5);wrench(c,12,13);rect(c,C.ink,8,23,32,18);rect(c,C.red,9,24,30,15);rect(c,'#dc9b62',10,24,28,3);rect(c,C.ink,8,30,32,2);rect(c,C.gold,22,28,5,6);break;
  case 'bfcl:2':
   board(c,6,6,36,35);wrench(c,13,13);rect(c,C.gold,25,18,3,19);rect(c,C.ink,20,13,13,6);rect(c,'#a0b6b0',20,13,12,3);line(c,C.ink,36,14,34,35,3);rect(c,C.sky,34,12,4,7);break;
  case 'bfcl:3':
   line(c,C.ink,13,22,20,8,3);line(c,C.ink,20,8,33,21,3);rect(c,C.ink,9,20,31,21);rect(c,C.wood,10,21,29,18);rect(c,C.light,10,21,29,8);rect(c,'#805533',13,30,23,7);rect(c,C.gold,22,26,6,6);rect(c,C.ink,24,27,2,3);break;
  case 'swebench:1':
   crate(c);gear(c,24,16,8);rect(c,C.ink,9,27,30,3);rect(c,C.light,11,27,26,1);break;
  case 'swebench:2':
   board(c,10,36,28,4);rect(c,C.ink,22,11,4,25);rect(c,C.gold,23,12,2,24);line(c,C.ink,8,16,38,16,3);line(c,C.goldLight,9,16,37,16);for(const x of [12,34]){line(c,C.gold,x,17,x-5,29);line(c,C.gold,x,17,x+5,29);rect(c,C.ink,x-6,29,13,3);rect(c,C.gold,x-5,29,11,1);}star(c,24,10);break;
  case 'swebench:3':
   coin(c,20,25);coin(c,29,18);rect(c,C.ink,9,10,4,29);rect(c,'#9aafa4',10,11,2,26);rect(c,C.ink,9,9,24,4);rect(c,'#9aafa4',10,10,22,2);rect(c,C.ink,30,10,4,11);rect(c,C.ink,10,34,25,4);rect(c,C.sky,11,35,23,1);break;
  case 'livecodebench:1':
   oval(c,C.ink,16,15,9,10);oval(c,'#8c6648',16,15,7,8);oval(c,'#75533e',16,15,5,6);line(c,C.ink,7,19,24,40,4);line(c,C.wood,9,20,25,39,2);line(c,C.ink,23,8,41,30,4);oval(c,C.ink,32,32,9,10);gear(c,32,32,7);gear(c,16,15,5);break;
  case 'livecodebench:2':
   book(c,C.red);rect(c,C.paper,17,15,16,17);for(const x of [21,27])rect(c,'#b89b70',x,15,1,17);for(const y of [20,25])rect(c,'#b89b70',17,y,16,1);line(c,C.green,18,17,20,19);line(c,C.green,20,19,22,15);break;
  case 'livecodebench:3':
   rect(c,C.ink,22,8,5,32);rect(c,'#9ca88f',23,9,2,30);board(c,15,38,18,3);rect(c,C.ink,15,6,19,25);rect(c,'#6a7770',17,8,15,21);for(const [y,color] of [[13,C.red],[22,C.leaf]] as [number,string][]){oval(c,C.ink,24,y,5,5);oval(c,color,24,y,3,3);rect(c,C.cream,23,y-2,2,1);}break;
  case 'math:1':
   for(let x=5;x<43;x++)rect(c,C.ink,x,11+Math.floor(Math.sin((x-5)/38*Math.PI)*8),1,1);for(const [x,y] of [[10,14],[24,20],[38,14]]){line(c,C.gold,x,y,x,y+8);star(c,x,y+13);}break;
  case 'math:2':
   rect(c,C.ink,6,9,36,30);rect(c,C.blue,7,10,34,28);rect(c,C.violet,10,13,28,22);for(const [x,y] of [[15,18],[30,26],[33,16]])star(c,x,y);for(let x=9;x<40;x+=4)rect(c,C.paper,x,36,2,5);break;
  case 'math:3':
   line(c,C.ink,24,5,12,13);line(c,C.ink,24,5,36,13);board(c,10,13,28,3);for(const [x,y] of [[14,23],[24,27],[34,21]]){line(c,C.ink,x,16,x,y);rect(c,C.ink,x-2,y,5,13);rect(c,C.gold,x-1,y+1,3,11);rect(c,C.goldLight,x-1,y+1,1,9);}break;
  case 'osworld:1':
   book(c,C.red,8,8,31,32);page(c,15,14,17,17);rect(c,C.sky,17,16,13,11);line(c,C.green,17,25,22,19,3);line(c,C.leaf,22,20,30,26,3);rect(c,C.goldLight,26,17,3,3);break;
  case 'osworld:2':
   board(c,9,7,30,34);for(const y of [11,24]){rect(c,C.ink,12,y,24,12);rect(c,'#b99964',13,y+1,22,10);page(c,20,y+3,8,4);rect(c,C.ink,22,y+9,4,1);}break;
  case 'osworld:3':
   page(c,10,9,28,29);board(c,16,7,16,4);for(const [y,color] of [[17,C.leaf],[26,C.red]] as [number,string][]){oval(c,C.ink,17,y,4,4);oval(c,color,17,y,3,3);writing(c,24,y-1,9,2);}break;
  case 'gaia:1':
   rect(c,C.ink,10,6,4,35);rect(c,C.light,11,7,2,33);star(c,12,7);rect(c,C.ink,14,10,26,21);rect(c,C.red,14,11,23,17);for(let i=0;i<6;i++)rect(c,C.red,37-i,27+i,1,2);rect(c,C.goldLight,18,15,15,2);leaf(c,25,20);break;
  case 'gaia:2':
   book(c,C.green,7,9,27,30);writing(c,15,16,11,3,C.paper);oval(c,C.ink,34,32,7,7);oval(c,C.red,34,31,6,6);rect(c,C.cream,30,28,2,3);leaf(c,35,24);break;
  case 'gaia:3':
   board(c,22,8,5,32);board(c,8,12,29,8);for(let i=0;i<4;i++)rect(c,C.wood,37+i,12+i,1,8-i*2);board(c,11,25,29,8);for(let i=0;i<4;i++)rect(c,C.light,10-i,25+i,1,8-i*2);writing(c,14,16,16,1,C.paper);writing(c,18,29,16,1,C.paper);break;
  case 'arc3:1':
   lantern(c,24,16,true);star(c,35,11,C.sky);break;
  case 'arc3:2':
   line(c,C.ink,23,7,8,32,2);line(c,C.ink,23,7,40,32,2);rect(c,C.ink,8,32,34,4);for(let y=10;y<33;y++){const half=Math.floor((y-7)*.58);rect(c,C.sky,24-half,y,half*2+1,1);rect(c,C.violet,24,y,half,1);}line(c,C.cream,23,10,16,29);rect(c,C.gold,8,33,33,2);break;
  case 'arc3:3':
   board(c,8,26,32,14);board(c,7,9,34,17);rect(c,C.violet,10,12,28,11);rect(c,C.paper,11,28,26,6);for(let x=14;x<37;x+=5)rect(c,C.ink,x,28,2,4);rect(c,C.gold,22,37,5,3);line(c,C.gold,24,17,24,22);oval(c,C.goldLight,22,22,3,2);star(c,24,17,C.sky);break;
  default: crate(c);rect(c,C.red,22,19,4,20);rect(c,C.red,8,26,32,4);
 }
}

function flowerbox(c:Brush){
 shadow(c,24,40,18);board(c,6,31,36,10);rect(c,'#72563b',8,29,32,4);
 for(const [x,y,color]of [[13,20,C.pink],[24,17,C.cream],[35,21,C.blue]] as [number,number,string][])flower(c,x,y,color);
 rect(c,C.light,6,31,36,2);for(const x of [9,21,33])rect(c,'#815532',x,34,1,6);
}
function bench(c:Brush){
 shadow(c,24,40,21);for(const x of [7,38]){rect(c,C.ink,x,20,3,21);rect(c,C.wood,x+1,21,1,18);}
 for(const y of [12,18])board(c,7,y,34,4);board(c,4,29,40,5);rect(c,C.light,5,28,38,2);
 for(const x of [6,39]){rect(c,C.ink,x,25,4,3);rect(c,C.gold,x+1,25,2,1);}rect(c,'#6c593c',10,35,28,2);
}
function lamp(c:Brush){
 shadow(c,24,43,13);rect(c,C.ink,22,7,5,35);rect(c,C.wood,23,8,3,32);rect(c,C.light,23,8,1,31);board(c,16,40,17,3);
 rect(c,C.ink,13,7,22,3);rect(c,C.gold,14,7,20,1);lantern(c,15,16);lantern(c,34,16);
}

function image(key:string,draw:(c:Brush)=>void):string{
 const saved=images.get(key);if(saved)return saved;
 const canvas=document.createElement('canvas');canvas.width=48;canvas.height=48;
 const c=canvas.getContext('2d')!;c.imageSmoothingEnabled=false;draw(c);
 const url=canvas.toDataURL('image/png');images.set(key,url);return url;
}

/** Stage numbers are one-based, matching the three resident commissions. */
export function rewardSprite(pack:string,stage:number):string{return image(`reward:${pack}:${stage}`,c=>keepsake(c,pack,stage));}
export function decorationSprite(id:string):string{return image(`decor:${id}`,c=>{if(id==='flowerbox')flowerbox(c);else if(id==='bench')bench(c);else if(id==='lamps')lamp(c);});}

/** These grass-side anchors leave the walking lanes, board and project garden clear. */
export function drawFarmDecorations(ctx:Brush,ids:readonly string[]){
 for(const [id,x,y,paint] of [['flowerbox',432,358,flowerbox],['bench',432,326,bench],['lamps',555,330,lamp]] as const){
  if(!ids.includes(id))continue;
  ctx.save();ctx.translate(x-24,y-41);paint(ctx);ctx.restore();
 }
}
