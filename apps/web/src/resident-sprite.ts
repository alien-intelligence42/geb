/** Original residents built on the same compact, foot-anchored scale as the farmer. */
export type ResidentFacing = 'up' | 'down' | 'left' | 'right';
type Look={skin:string;hair:string;light:string;shirt:string;trim:string;trousers:string;style:'short'|'bun'|'bob'|'braid'|'curl';hat?:'cap'|'scarf'|'goggles'|'helmet';prop:'book'|'flower'|'wrench'|'lantern'|'chart'|'camera';glasses?:boolean};
const LOOKS:Record<string,Look>={
 gsm8k:{skin:'#e7b18a',hair:'#877d68',light:'#c8bca0',shirt:'#a45640',trim:'#efcf95',trousers:'#5d6853',style:'short',prop:'book'},
 math:{skin:'#e7b395',hair:'#3f3b5d',light:'#70668f',shirt:'#54538b',trim:'#dfc681',trousers:'#494a69',style:'braid',prop:'chart'},
 arc12:{skin:'#e9aa7d',hair:'#9a553b',light:'#c87a47',shirt:'#63924e',trim:'#d9c78b',trousers:'#61714b',style:'bun',hat:'scarf',prop:'flower'},
 arc3:{skin:'#cf9873',hair:'#3f3746',light:'#685360',shirt:'#866188',trim:'#e5b879',trousers:'#4d5368',style:'short',hat:'helmet',prop:'lantern'},
 swebench:{skin:'#bb805b',hair:'#493f34',light:'#7a6142',shirt:'#467e81',trim:'#d4b16e',trousers:'#4b5560',style:'curl',hat:'goggles',prop:'wrench'},
 livecodebench:{skin:'#e4ad7d',hair:'#b48145',light:'#e1b767',shirt:'#a56b48',trim:'#edd49e',trousers:'#5d6f73',style:'short',hat:'cap',prop:'chart'},
 bfcl:{skin:'#c18b65',hair:'#433b35',light:'#78614b',shirt:'#c3994f',trim:'#914e3e',trousers:'#5e6052',style:'braid',hat:'scarf',prop:'wrench'},
 webarena:{skin:'#df9d78',hair:'#754633',light:'#ac7349',shirt:'#bf7861',trim:'#e8d0a2',trousers:'#597382',style:'curl',hat:'scarf',prop:'book'},
 osworld:{skin:'#e2b49a',hair:'#705f78',light:'#aa91a3',shirt:'#7fafa0',trim:'#f0dfbc',trousers:'#647981',style:'bob',prop:'camera',glasses:true},
 gaia:{skin:'#d6a07c',hair:'#9d9d8e',light:'#d6d3b7',shirt:'#55775c',trim:'#c9b28b',trousers:'#656453',style:'bun',prop:'book',glasses:true},
};
const ink='#51413d',sole='#594237';
function r(c:CanvasRenderingContext2D,color:string,x:number,y:number,w:number,h:number){c.fillStyle=color;c.fillRect(x,y,w,h);}
function shade(hex:string,amount:number){const n=parseInt(hex.slice(1),16);return '#'+[n>>16,(n>>8)&255,n&255].map(v=>Math.max(0,Math.min(255,v+amount)).toString(16).padStart(2,'0')).join('');}

function outfit(c:CanvasRenderingContext2D,p:Look,pack:string,side:boolean,back:boolean){
 const dark=shade(p.shirt,-27),light=shade(p.shirt,22),pants=shade(p.trousers,19);
 // Narrow separated trouser legs and a small planted boot, with one heel set back.
 if(side){
  r(c,shade(p.trousers,-17),-3,-10,3,8);r(c,sole,-3,-2,5,2);r(c,'#986a45',-2,-3,4,2);
  r(c,p.trousers,0,-10,4,8);r(c,pants,1,-9,2,6);r(c,sole,0,-1,6,1);r(c,'#987048',0,-3,5,2);r(c,'#c19560',1,-3,3,1);
  // The far arm is behind the jacket, not a second front-facing sleeve.
  r(c,dark,-5,-19,3,7);r(c,p.skin,-4,-13,2,3);
  r(c,dark,-3,-21,5,2);r(c,dark,-4,-19,8,11);r(c,p.shirt,-3,-20,6,11);r(c,light,-2,-19,3,7);
  r(c,dark,-3,-9,6,1);r(c,p.trim,1,-20,2,3);
  r(c,dark,1,-19,4,5);r(c,light,1,-19,3,4);r(c,p.skin,2,-15,3,4);r(c,shade(p.skin,20),3,-15,2,2);
 }else{
  for(const [x,offset]of [[-4,0],[1,0]]){r(c,shade(p.trousers,-18),x,-10,4,8);r(c,p.trousers,x,-9,3,7);r(c,pants,x,-8,1,4);r(c,sole,x-1,-1+offset,5,1);r(c,'#94704e',x-1,-3+offset,5,2);r(c,'#c19a65',x,-3+offset,3,1);}
  // Stepped shoulders and a tapered waist make one continuous cloth silhouette.
  r(c,dark,-3,-22,6,2);r(c,dark,-5,-20,10,2);r(c,dark,-6,-18,12,4);r(c,dark,-5,-14,10,6);
  r(c,p.shirt,-4,-20,8,11);r(c,light,-4,-19,4,8);r(c,p.shirt,-5,-18,10,3);
  r(c,p.skin,-2,-22,4,3);r(c,p.trim,-3,-20,2,2);r(c,p.trim,1,-20,2,2);
  // Relaxed elbows. The hand holding a keepsake bends toward the waist.
  r(c,dark,-7,-18,3,5);r(c,light,-6,-18,2,4);r(c,p.skin,-7,-13,3,3);r(c,shade(p.skin,18),-6,-13,2,2);
  r(c,dark,5,-18,3,4);r(c,p.shirt,5,-18,2,3);r(c,p.skin,5,-14,3,3);r(c,shade(p.skin,18),5,-14,2,2);
 }
 if((pack==='gsm8k'||pack==='arc12')&&!back){const x=side?-2:-3;r(c,p.trim,x,-18,side?5:6,9);r(c,shade(p.trim,-23),x,-10,side?5:6,1);r(c,'#c29c6f',x+1,-14,3,3);r(c,'#f5dfad',x+1,-14,3,1);}
 if(pack==='swebench'||pack==='bfcl'){r(c,'#7d5b40',side?-3:-5,-10,side?7:10,2);r(c,'#d6b775',side?2:1,-10,2,2);if(!side&&!back)r(c,'#a0b5ad',-4,-13,1,5);}
 if(pack==='math'){r(c,dark,side?-4:-5,-12,side?7:10,4);r(c,p.shirt,side?-3:-4,-12,side?5:8,4);r(c,p.trim,side?2:3,-19,1,10);if(!back){r(c,'#ead69b',side?0:-3,-17,3,1);r(c,'#ead69b',side?1:-2,-18,1,3);}}
 if(pack==='osworld'&&!back){r(c,p.trim,side?-2:-3,-19,side?3:6,2);r(c,shade(p.shirt,-15),side?-2:-4,-13,side?5:8,1);}
 if(back){r(c,dark,side?-3:-4,-21,side?5:8,1);r(c,light,-3,-19,3,5);}
}

function hairShape(c:CanvasRenderingContext2D,p:Look,side:boolean,back:boolean){
 // Large quiet color clusters, with only the outer shadow edge outlined.
 r(c,shade(p.hair,-19),-3,-33,6,1);r(c,p.hair,-5,-32,10,2);r(c,p.hair,-6,-30,12,8);r(c,shade(p.hair,-20),-4,-22,8,2);
 r(c,p.light,-3,-32,5,1);r(c,p.light,-5,-30,3,3);
 if(p.style==='short'){r(c,p.hair,-4,-34,4,2);r(c,p.light,-3,-33,3,1);r(c,p.hair,3,-31,4,3);}
 if(p.style==='bun'){const x=side?-8:3;r(c,shade(p.hair,-15),x,-33,5,5);r(c,p.hair,x,-34,4,5);r(c,p.light,x+1,-33,2,2);}
 if(p.style==='curl'){
  for(const [x,y,w]of [[-5,-33,4],[-1,-34,4],[3,-32,4],[-7,-29,3],[5,-28,3]]){r(c,p.hair,x,y,w,4);r(c,p.light,x+1,y+1,2,1);}
 }
 if(p.style==='bob'){r(c,p.hair,-7,-28,3,10);r(c,p.light,-6,-27,1,6);r(c,shade(p.hair,-13),-6,-19,2,1);if(!side){r(c,p.hair,4,-28,3,10);r(c,shade(p.hair,-13),4,-19,2,1);}}
 if(back){r(c,p.hair,-6,-29,12,8);r(c,p.light,-4,-30,4,5);r(c,shade(p.hair,-13),3,-28,3,6);r(c,p.hair,-3,-21,6,1);}
}

function face(c:CanvasRenderingContext2D,p:Look,pack:string,side:boolean,blink:boolean){
 const warm=shade(p.skin,-21),light=shade(p.skin,17),blush=pack==='swebench'||pack==='bfcl'?'#b87960':'#d9947d';
 if(side){
  r(c,warm,0,-29,5,9);r(c,p.skin,0,-29,5,8);r(c,light,1,-28,4,6);r(c,p.skin,5,-25,2,2);r(c,warm,4,-21,1,1);
  r(c,ink,4,-26,1,blink?1:2);r(c,blush,3,-23,2,1);r(c,'#a86e55',3,-21,1,1);
  r(c,p.hair,-5,-30,6,3);r(c,p.hair,-5,-27,4,6);r(c,p.light,-4,-29,2,4);
  r(c,warm,-1,-25,3,4);r(c,p.skin,0,-25,2,3);r(c,light,0,-25,1,1);
 }else{
  // The chin narrows; eyes are one-pixel columns, not a rectangular visor.
  r(c,warm,-5,-29,10,7);r(c,p.skin,-4,-29,8,8);r(c,light,-3,-28,6,6);r(c,p.skin,-3,-21,6,1);
  r(c,p.skin,-6,-26,2,3);r(c,p.skin,4,-26,2,3);r(c,warm,-5,-24,1,2);r(c,warm,4,-24,1,2);
  r(c,ink,-3,-26,1,blink?1:2);r(c,ink,2,-26,1,blink?1:2);r(c,blush,-4,-23,2,1);r(c,blush,3,-23,1,1);
  r(c,warm,0,-24,1,1);r(c,'#a86e55',-1,-21,2,1);
  // A side part and a single fringe break the square forehead.
  r(c,p.hair,-5,-30,10,2);r(c,p.hair,-5,-28,2,4);r(c,p.hair,-3,-28,2,1);r(c,p.hair,3,-28,2,3);r(c,p.light,-4,-30,4,1);
 }
 if(p.glasses){
  const xs=side?[3]:[-4,1];
  for(const x of xs){r(c,'#6b6255',x,-27,3,1);r(c,'#6b6255',x,-25,3,1);r(c,'#6b6255',x,-27,1,3);r(c,'#6b6255',x+2,-27,1,3);r(c,blink?'#d6cba9':'#51483d',x+1,-26,1,1);}
  if(!side)r(c,'#6b6255',-1,-26,2,1);
 }
 if(pack==='gsm8k'){r(c,p.hair,side?2:-2,-22,side?3:5,1);r(c,p.light,side?2:-1,-22,side?2:3,1);}
}

function headwear(c:CanvasRenderingContext2D,p:Look,pack:string,side:boolean,back:boolean){
 if(p.style==='braid'){
  const x=side?-5:back?1:5;
  for(let i=0;i<4;i++){r(c,shade(p.hair,-12),x+i%2,-22+i*2,3,3);r(c,p.hair,x+i%2,-22+i*2,2,2);r(c,p.light,x+i%2,-22+i*2,1,1);}r(c,p.trim,x+1,-14,2,1);
 }
 if(p.hat==='cap'){
  r(c,'#81613d',-4,-34,8,1);r(c,'#be985b',-6,-33,12,3);r(c,'#dfbd7c',-4,-33,7,2);r(c,'#947340',side?1:-7,-30,side?7:14,1);
 }
 if(p.hat==='scarf'){
  const color=pack==='bfcl'?'#b35e4c':pack==='webarena'?'#548b9d':'#c47d89';
  r(c,color,-5,-32,10,2);r(c,shade(color,30),-3,-32,5,1);r(c,color,-6,-30,2,2);r(c,color,side?-7:5,-28,3,3);r(c,color,side?-7:6,-25,2,3);
 }
 if(p.hat==='helmet'){
  r(c,'#816642',-4,-34,8,1);r(c,'#bc9759',-6,-33,12,4);r(c,'#e2bc73',-4,-33,7,3);r(c,'#936e3f',-7,-29,14,1);
  if(!back){r(c,'#697472',side?4:-1,-32,3,3);r(c,'#fff1b2',side?5:0,-31,1,1);}
 }
 if(p.hat==='goggles'){
  r(c,'#715b45',-6,-30,12,1);for(const x of side?[1]:[-5,1]){r(c,'#d3ac6c',x,-31,4,3);r(c,'#7dabb0',x+1,-30,2,1);r(c,'#c1d9cd',x+1,-31,1,1);}
 }
}

function keepsake(c:CanvasRenderingContext2D,p:Look,pack:string,side:boolean){
 const x=side?3:2;
 if(p.prop==='book'){
  r(c,'#645745',x,-16,7,8);r(c,pack==='gaia'?'#a56b50':'#6b8b72',x+1,-16,6,7);r(c,'#e8d8b1',x+2,-15,4,1);r(c,'#eeddb7',x+1,-9,6,1);r(c,p.skin,x-1,-13,2,3);
 }
 if(p.prop==='chart'){
  r(c,'#ba9b6c',x,-16,7,7);r(c,'#eeddb0',x+1,-17,5,7);r(c,pack==='math'?'#7d7c9d':'#ac9868',x+2,-15,3,1);r(c,pack==='math'?'#7d7c9d':'#ac9868',x+2,-13,2,1);r(c,p.skin,x,-12,2,2);
 }
 if(p.prop==='wrench'){
  r(c,'#586b69',x+4,-20,2,12);r(c,'#acbdb1',x+4,-19,1,10);r(c,'#a9bbb1',x+2,-21,5,3);r(c,'#586b69',x+3,-21,2,1);r(c,p.skin,x+2,-14,3,2);
 }
 if(p.prop==='flower'){
  r(c,'#568448',x+3,-19,1,8);r(c,'#79a360',x+1,-16,3,1);r(c,'#d88d97',x+1,-23,5,3);r(c,'#edb5b2',x+2,-24,3,5);r(c,'#ffe4ac',x+3,-22,1,1);r(c,'#b98256',x,-12,6,4);r(c,'#dba875',x,-12,6,1);r(c,p.skin,x-1,-12,2,2);
 }
 if(p.prop==='lantern'){
  r(c,'#7d6a49',x+2,-16,3,1);r(c,'#7d6a49',x+1,-14,5,7);r(c,'#e0b365',x+2,-13,3,5);r(c,'#ffe6a3',x+2,-13,2,3);r(c,p.skin,x,-17,3,2);
 }
 if(p.prop==='camera'){
  r(c,'#58706f',x-2,-15,9,6);r(c,'#a1bcb0',x-1,-15,7,1);r(c,'#405a61',x+1,-14,4,4);r(c,'#90b9bd',x+2,-13,2,2);r(c,'#e4d4a3',x-1,-13,1,1);r(c,p.skin,x-3,-13,2,3);
 }
}

function figure(c:CanvasRenderingContext2D,p:Look,pack:string,facing:ResidentFacing,blink:boolean){
 const side=facing==='left'||facing==='right',back=facing==='up';
 if(facing==='left')c.scale(-1,1);
 outfit(c,p,pack,side,back);hairShape(c,p,side,back);
 if(!back)face(c,p,pack,side,blink);
 headwear(c,p,pack,side,back);
 if(!back)keepsake(c,p,pack,side);
}
const sprites=new Map<string,HTMLCanvasElement>();
/** Standing residents stay planted: only their eyes blink, with no whole-body bounce. */
export function drawResident(c:CanvasRenderingContext2D,x:number,y:number,pack:string,time=0,facing:ResidentFacing='down'):void{
 const id=Object.hasOwn(LOOKS,pack)?pack:'arc3',p=LOOKS[id];
 const phase=[...id].reduce((n,v)=>n+v.charCodeAt(0),0);
 const blink=time>0&&(time+phase*17)%5300>5170,key=`${id}:${facing}:${blink}`;
 let sprite=sprites.get(key);
 if(!sprite){sprite=document.createElement('canvas');sprite.width=32;sprite.height=40;const brush=sprite.getContext('2d')!;brush.imageSmoothingEnabled=false;brush.translate(16,36);figure(brush,p,id,facing,blink);sprites.set(key,sprite);}
 c.save();c.imageSmoothingEnabled=false;const px=Math.round(x),py=Math.round(y);
 r(c,'#344a4328',px-7,py-1,14,2);r(c,'#344a4314',px-9,py,18,1);
 c.drawImage(sprite,px-16,py-36);c.restore();
}
const portraits=new Map<string,string>();
/** A deliberately framed bust, rather than a cropped full-body thumbnail. */
export function residentPortrait(pack:string):string{
 let url=portraits.get(pack);if(url)return url;
 const id=Object.hasOwn(LOOKS,pack)?pack:'arc3',canvas=document.createElement('canvas');canvas.width=64;canvas.height=64;const c=canvas.getContext('2d')!;
 r(c,'#b5a17a',0,0,64,64);r(c,'#eddfb7',2,2,60,60);r(c,'#d8c696',4,46,56,14);
 c.save();c.beginPath();c.rect(3,3,58,58);c.clip();c.imageSmoothingEnabled=false;c.translate(32,108);c.scale(3,3);figure(c,LOOKS[id],id,'down',false);c.restore();
 url=canvas.toDataURL('image/png');portraits.set(pack,url);return url;
}
