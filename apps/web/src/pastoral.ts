import { translateText } from './i18n';
import type { WorldScene, Position } from './types';
import { echoColors } from './field-notes';
import { drawLakeVoyage } from './lake-voyage';

// Original procedural pixel art. Tile positions always come from the server;
// scenery changes presentation, never collision or the native ARC picture.
export function drawPastoral(c:CanvasRenderingContext2D,o:WorldScene,at:Position,t:number,reduced:boolean,hovered:string|null,friendAt:Position|null=null){
 const T=32,w=o.world_view,life=w.camp,evening=life?.phase==='evening';
 const rect=(x:number,y:number,a:number,b:number,color:string)=>{c.fillStyle=color;c.fillRect(Math.round(x),Math.round(y),a,b);};
 const land=(x:number,y:number)=>x>=0&&y>=0&&x<16&&y<12&&w.tiles[y][x]!==2;
 const bridge=(x:number,y:number)=>[[6,9],[7,9],[9,4],[10,4]].some(p=>p[0]===x&&p[1]===y);
 const noise=(x:number,y:number)=>(x*73+y*139+17)%97;
 const path=new Set(['2,6','2,7','2,8','2,9','2,10','3,7','4,7','5,7','3,8','3,9','4,9','5,9','5,8','8,9','9,9','9,8','9,7','10,8','10,7','10,6','10,5','9,5','10,4','11,4','12,4','12,3','13,3','13,2']);
 rect(0,0,512,384,'#397f96');
 for(let y=0;y<12;y++)for(let x=0;x<16;x++){
  if(!land(x,y)){
   rect(x*T,y*T,T,T,['#39869c','#3c899e','#3b879c'][noise(x,y)%3]);
   const drift=reduced?0:Math.sin(t/1400+y+x*.2)*3;
   rect(x*T+5+drift,y*T+12,9,1,'#8bc4c066');rect(x*T+20-drift,y*T+26,6,1,'#9ed1cb55');
  }
 }
 // Soft shore shadows and grass-topped banks.
 for(let y=0;y<12;y++)for(let x=0;x<16;x++){
  if(!land(x,y)||bridge(x,y))continue;
  const px=x*T,py=y*T;
  if(!land(x,y+1)){rect(px+2,py+T,28,5,'#286b7c');rect(px+4,py+T+5,24,2,'#97c1a255');}
  rect(px,py,T,T,['#80b54c','#85b94e','#7caf49','#88ba50'][noise(x,y)%4]);
  if(!land(x,y+1)){rect(px,py+27,T,5,'#9e743b');rect(px,py+25,T,3,'#c49b55');rect(px+2,py+23,28,3,'#acd066');}
  if(!land(x-1,y)){rect(px,py,3,T,'#b2cc69');rect(px,py+5,2,22,'#a18342');}
  if(!land(x+1,y)){rect(px+29,py,3,T,'#527e3c');}
  if(!land(x,y-1)){rect(px,py,T,3,'#b4d574');}
  for(let i=0;i<4;i++){const gx=px+5+(noise(x+i,y)%24),gy=py+5+(noise(x,y+i)%18);rect(gx,gy,1,3,'#547f3c66');rect(gx+2,gy+1,1,2,'#c2d96d99');}
  if(path.has(`${x},${y}`)){
   rect(px+8,py+8,17,17,'#ceae6c');rect(px+10,py+8,13,2,'#e5c888');
   for(const [dx,dy] of [[0,-1],[1,0],[0,1],[-1,0]])if(path.has(`${x+dx},${y+dy}`)||bridge(x+dx,y+dy)){
    if(dx===0)rect(px+8,dy<0?py:py+16,17,16,'#ceae6c');else rect(dx<0?px:px+16,py+8,16,17,'#ceae6c');
   }
   rect(px+12,py+18,3,1,'#b79257');rect(px+21,py+10,2,1,'#eed59a');
  }
 }
 for(const [x,y] of [[6,9],[7,9],[9,4],[10,4]]){
  const px=x*T,py=y*T;
  if(land(x,y)){
   rect(px,py+6,32,24,'#684a30');
   for(let i=0;i<4;i++){rect(px+i*8,py+7,7,21,i%2?'#cda269':'#d9b47b');rect(px+i*8+1,py+9,5,1,'#f2d596');rect(px+i*8+2,py+23,2,1,'#9c7045');}
   rect(px,py+4,32,3,'#b18753');rect(px,py+28,32,3,'#8a623f');
  }else{
   rect(px+2,py+13,9,8,'#9a8f6b');rect(px+21,py+16,9,8,'#807b61');rect(px+4,py+12,7,2,'#c1b287');rect(px+11,py+20,4,2,'#6f8672');
  }
 }
 const flower=(x:number,y:number,color:string)=>{rect(x,y,1,5,'#447b39');rect(x-2,y+2,2,1,'#58983e');rect(x-2,y-2,5,3,color);rect(x-1,y-3,3,5,color);rect(x,y-1,1,1,'#fff1a3');};
 const bush=(x:number,y:number)=>{rect(x-8,y,17,6,'#497d3a');rect(x-7,y-4,15,7,'#65a348');rect(x-4,y-6,9,4,'#84b853');rect(x-5,y-3,5,1,'#b0ce65');};
 const tree=(x:number,y:number)=>{
  rect(x-16,y+8,33,7,'#416d3b66');rect(x-3,y-5,7,20,'#805330');rect(x-1,y-2,2,16,'#b08043');
  rect(x-17,y-25,35,20,'#336c3c');rect(x-13,y-36,27,19,'#438944');rect(x-7,y-43,15,12,'#5b9f49');
  rect(x-18,y-22,14,10,'#4a8e42');rect(x-10,y-34,14,12,'#6ba74c');rect(x+1,y-24,13,13,'#72ab4a');
  rect(x-6,y-40,8,3,'#9cc660');rect(x-13,y-28,8,2,'#95bd59');rect(x+4,y-18,8,2,'#a3c364');
 };
 for(const [x,y] of [[5,6],[14,5]])tree(x*T+16,y*T+15);
 for(const [x,y] of [[42,243],[47,301],[147,184],[240,216],[247,273],[338,220],[448,54],[466,120],[406,163]])bush(x,y);
 for(let y=0;y<12;y++)for(let x=0;x<16;x++){
  if(!land(x,y)||bridge(x,y)||w.tiles[y][x]===1||path.has(`${x},${y}`)||w.entities.some(e=>e.position.x===x&&e.position.y===y))continue;
  const restored=x<7||o.progress.inventory?.includes(x<11?'island-1':'island-2');
  if(noise(x,y)%3===0||restored){flower(x*T+8,y*T+13,restored?'#f3ce68':'#aec67c');if(restored)flower(x*T+23,y*T+22,noise(x,y)%2?'#f2a7ad':'#d8c6ed');}
 }
 // The small camp cabin: cedar, terracotta, a lit window and a welcoming porch.
 rect(29,167,75,29,'#715539');rect(32,147,67,40,'#d1a468');
 for(let y=151;y<186;y+=7)rect(34,y,62,1,'#a87a48');
 rect(25,140,80,9,'#71402e');rect(29,128,72,14,'#ab5940');rect(36,119,58,12,'#c16a43');rect(44,112,42,9,'#d17c49');
 for(let y=125;y<143;y+=7)rect(33,y,65,2,'#e19458');rect(88,113,8,17,'#806950');rect(87,111,10,4,'#b29a72');
 rect(48,161,18,28,'#80522f');rect(51,163,13,23,'#9d6c3b');rect(60,176,2,2,'#f2d383');
 rect(76,155,15,15,'#72513a');rect(78,157,11,11,evening?'#ffe6a1':'#92c5bf');rect(83,157,1,11,'#e9ca87');rect(78,162,11,1,'#e9ca87');
 rect(44,190,27,4,'#d9bc83');rect(42,194,31,3,'#9b784d');
 if(life?.gifted){rect(80,183,9,9,'#ba694b');rect(78,181,13,3,'#e09569');flower(84,175,'#e6a9cf');flower(79,178,'#e8c9f0');}
 // Each keepsake uses colours actually brought home in a saved observation.
 // This is scenery, never a replacement for the native success that builds bridges.
 if(w.field_notes?.length){
  rect(25,199,2,30,'#785532');rect(101,199,2,30,'#785532');rect(26,202,76,1,'#e8d5a1');
  w.field_notes.slice(-6).forEach((note,i)=>{
   const x=29+i*12,y=204+(i%2);rect(x,y,9,11,'#f6e9c9');
   note.palette.slice(0,6).forEach((color,j)=>rect(x+1+(j%2)*3,y+2+Math.floor(j/2)*2,3,2,echoColors[color]??'#999999'));
   rect(x+3,y-3,2,4,'#a97b43');
  });
 }
 for(let i=0;i<3;i++){rect(34+i*11,210,3,17,'#b99159');rect(32+i*11,214,15,3,'#dbbb7e');}
 // Persistent community repairs are drawn into the same camp.
 if(life?.improvements?.[0])for(const [x,y] of [[57,238],[121,292],[162,320]]){
  rect(x-2,y,4,15,'#825d37');rect(x-5,y-10,10,12,'#614d35');rect(x-3,y-8,6,8,'#f6d578');rect(x-1,y-7,2,6,'#fff1b5');rect(x-6,y-12,12,3,'#b38950');
  // Mirrored marks echo the first seal without altering its puzzle.
  rect(x-4,y-4,2,2,'#9a713d');rect(x+2,y-4,2,2,'#9a713d');
 }
 if(life?.improvements?.[1]){
  rect(129,183,3,32,'#9d7549');rect(155,183,3,32,'#9d7549');rect(128,182,31,3,'#c7a26a');rect(130,187,27,2,'#a98c5b');
  for(let x=132;x<157;x+=8){rect(x,181,5,3,'#719447');flower(x,180,'#e6b1da');}
  rect(142,187,1,6,'#c5b991');rect(140,193,5,4,'#d8b85f');
 }
 if(life?.improvements?.[2]){
  rect(108,312,5,29,'#7f6545');rect(103,297,15,18,'#6d614b');rect(105,300,5,12,'#e8b7a8');rect(111,300,5,12,'#a9d9c7');rect(103,295,15,3,'#d6b966');rect(108,292,5,3,'#f4d77c');
  for(let i=0;i<5;i++){rect(35+i*12,202+i%2,11,1,'#a28e59');rect(38+i*12,203+i%2,5,5,i%2?'#c6d092':'#d3a380');}
 }
 // Lily pads and reeds belong to water tiles, leaving every path readable.
 for(const [x,y] of [[185,164],[220,110],[112,89],[310,312],[433,270],[99,352]]){
  if(!land(Math.floor(x/T),Math.floor(y/T))){rect(x-5,y,10,3,'#619c73');rect(x-3,y-2,6,2,'#8bbf82');if(x%2)flower(x,y-2,'#e6b0c2');}
 }
 const character=(x:number,y:number,guide:boolean,moving:boolean)=>{
  const bob=reduced?0:Math.round(Math.sin(t/(moving?95:800))*(moving?1:0.4));y+=bob;const step=moving&&!reduced?Math.round(Math.sin(t/100)*2):0;
  rect(x-8,y+11,18,4,'#3d673b55');rect(x-5,y+6,4,8+step,'#514734');rect(x+2,y+6,4,8-step,'#514734');
  rect(x-6,y-1,13,10,guide?'#6a9058':'#528aaa');rect(x-3,y,7,8,guide?'#e0c998':'#7fa7b1');
  rect(x-8,y+1,3,8,guide?'#d9be91':'#deb98b');rect(x+7,y+1,3,8,'#deb98b');
  rect(x-5,y-12,11,12,'#e7bb88');rect(x-6,y-13,13,6,guide?'#9b5c37':'#624832');
  if(guide){rect(x-7,y-8,3,12,'#9b5c37');rect(x+5,y-8,3,12,'#9b5c37');}
  rect(x-9,y-15,19,4,'#b8934e');rect(x-6,y-21,13,7,'#e0c578');rect(x-5,y-17,11,2,guide?'#bc7252':'#7b9a62');
  if(guide||w.facing!=='up'){rect(x-3,y-7,2,2,'#493d32');rect(x+2,y-7,2,2,'#493d32');rect(x,y-3,2,1,'#bd7958');}
 };
 const gate=(x:number,y:number,locked:boolean,complete:boolean)=>{
  rect(x-15,y+12,31,6,'#8d916a');rect(x-14,y-24,7,38,'#b1b396');rect(x+9,y-24,7,38,'#999e83');rect(x-11,y-30,24,8,'#c4c4a2');
  rect(x-7,y-21,16,32,locked?'#65776d':complete?'#8bcbb5':'#b7a5d2');
  if(!locked){rect(x-4,y-19,10,28,complete?'#b9e5ba':'#d8c5e6');for(let i=0;i<4;i++){const yy=y-16+i*7+(reduced?0:Math.sin(t/700+i)*2);rect(x+(i%2?3:-3),yy,2,2,'#fff0c2');}}
  for(let i=0;i<4;i++){rect(x-15,y-22+i*8,4,5,'#547d41');rect(x+13,y-15+i*6,4,3,'#7e9c4a');}
 };
 const things=[...w.entities.map(e=>({y:e.position.y*T+18,e})),{y:at.y*T+18,e:null}].sort((a,b)=>a.y-b.y);
 for(const item of things){const e=item.e;if(!e){character(at.x*T+16,item.y,false,Math.abs(w.player.x-at.x)+Math.abs(w.player.y-at.y)>.05);continue;}
  const x=e.position.x*T+16,y=e.position.y*T+18;
  if(e.kind==='find'){
   if(e.completed){rect(x-4,y+7,9,2,'#9aad67');continue;}
   rect(x-10,y+5,21,7,'#4e743955');rect(x-9,y-4,19,14,e.locked?'#9e9367':'#c7a66b');rect(x-6,y-7,13,4,'#dec590');rect(x-1,y-6,3,17,'#907450');
   if(e.id==='find-1')rect(x-5,y-1,5,6,'#daba6e');if(e.id==='find-2'){rect(x-6,y-1,5,5,'#b4d4ca');rect(x+3,y+1,4,4,'#dfacc4');}
   if(!e.locked){rect(x+12,y-13,1,5,'#fff0b5');rect(x+10,y-11,5,1,'#fff0b5');}
  }else if(e.kind==='guide')character(x,y,true,false);
  else if(e.kind==='campfire'){
   rect(x-10,y+6,22,6,'#8b8064');rect(x-8,y+5,16,4,'#765030');rect(x-5,y,11,9,'#d78235');rect(x-3,y-5,7,12,'#f4bd52');rect(x,y-7+(reduced?0:Math.sin(t/130)*2),3,10,'#ffe493');
   if(!reduced){const rise=(t/90)%20;rect(x+3+Math.sin(t/900)*3,y-14-rise,3,3,'#e5dfbd66');}
  }else if(e.kind==='garden'){
   rect(x-14,y-12,29,24,'#b99257');rect(x-12,y-10,25,20,life?.garden.watered?'#705138':'#91603b');
   for(let row=0;row<3;row++)rect(x-10,y-7+row*6,21,2,life?.garden.watered?'#543c2d':'#724a32');
   if(life?.garden.planted)for(const [dx,dy] of [[-6,-3],[5,-3],[-5,5],[6,5]]){
    rect(x+dx,y+dy-3,2,5,'#659a43');rect(x+dx-3,y+dy-3,3,2,'#98bd56');rect(x+dx+2,y+dy-5,3,2,'#83b54f');
    if(life.garden.growth>=1)rect(x+dx,y+dy-7,2,6,'#7ea744');
    if(life.garden.growth>=2)flower(x+dx,y+dy-7,'#e6b1da');
   }
   if(life?.garden.watered)for(let i=0;i<3;i++)rect(x-8+i*8,y+8,2,1,'#b7d3c1');
  }else if(e.kind==='gate')gate(x,y,!!e.locked,e.completed);
  else if(e.kind==='seal'){
   rect(x-11,y+6,24,7,'#8a8e6a');rect(x-9,y-9,19,19,'#b8b99a');rect(x-7,y-11,15,4,'#d2cfad');
   const col=e.completed?'#6b9f66':'#a58bb3';rect(x-4,y-5,3,3,col);rect(x+2,y-1,3,3,col);rect(x-4,y+3,9,2,col);
   if(e.completed)flower(x+12,y+5,'#eac7d4');
  }else if(e.kind==='bell'){
   rect(x-11,y-19,4,32,'#8d6039');rect(x+9,y-19,4,32,'#8d6039');rect(x-12,y-22,26,5,'#bc965c');
   rect(x-5,y-13,12,14,'#d3af58');rect(x-8,y,18,3,'#f2d17d');rect(x,y+3,2,4,'#b58b47');
   if(e.completed)flower(x+12,y+8,'#ecb4c7');
  }
  const nearby=Math.abs(e.position.x-w.player.x)+Math.abs(e.position.y-w.player.y)<=1;
  if(hovered===e.id||nearby){c.strokeStyle='#ffed9d';c.lineWidth=1;c.strokeRect(e.position.x*T+2,e.position.y*T+2,28,28);}
  if(hovered===e.id||nearby||['gate','seal','find'].includes(e.kind)){
   const label=translateText(e.kind==='gate'?'回声门':e.kind==='seal'?'石碑':e.name);c.font='8px sans-serif';c.textAlign='center';
   const labelWidth=c.measureText(label).width+8;rect(x-labelWidth/2,y+19,labelWidth,12,'#334f35df');c.fillStyle=e.locked?'#d5d5a5':'#fff0c5';c.fillText(translateText(label),x,y+28);
  }
 }
 if(!reduced){
  for(let i=0;i<3;i++){const x=(t/50+i*170)%560-24,y=42+i*40+Math.sin(t/1100+i)*5;rect(x,y,4,1,'#e8ead0');rect(x-3,y-2+Math.sin(t/180)*2,3,1,'#e8ead0');rect(x+4,y-2+Math.sin(t/180)*2,3,1,'#e8ead0');}
 }
 if(evening){rect(0,0,512,384,'#69465c38');const glow=c.createRadialGradient(80,210,0,80,210,50);glow.addColorStop(0,'#ffc35b44');glow.addColorStop(1,'#ffc35b00');c.fillStyle=glow;c.fillRect(30,160,100,100);}
 else if(life?.phase==='morning'){rect(0,0,512,384,'#ffdf7f0b');}
 if(evening&&life?.improvements?.[0])for(const [x,y] of [[57,233],[121,287],[162,315]]){const g=c.createRadialGradient(x,y,0,x,y,23);g.addColorStop(0,'#ffe7a577');g.addColorStop(1,'#ffd87800');c.fillStyle=g;c.fillRect(x-23,y-23,46,46);}
 if(life?.improvements?.[2]){const g=c.createRadialGradient(111,306,2,111,306,evening?65:28);g.addColorStop(0,'#fff3b166');g.addColorStop(1,'#fff3b100');c.fillStyle=g;c.fillRect(46,241,130,130);}

 if(w.voyage)drawLakeVoyage(c,w.voyage,t,reduced);

 // A small friend earned through predictions in the real environment.
 // It floats behind the player and never changes tiles, collision or scoring.
 const friend=w.companion;
 if(friend&&friendAt){
  const playful=friend.playful_until>t;
  const bob=reduced?0:Math.sin(t/320)*2;
  const orbit=playful&&!reduced?(friend.playful_until-t)/360:0;
  const x=friendAt.x*T+16+(playful&&!reduced?Math.cos(orbit)*12:0),y=friendAt.y*T+8+bob+(playful&&!reduced?Math.sin(orbit)*8:0);
  const color=echoColors[friend.colors[0]??11];
  const glow=c.createRadialGradient(x,y,1,x,y,evening?29:17);glow.addColorStop(0,'#fff0ae88');glow.addColorStop(1,'#fff0ae00');c.fillStyle=glow;c.fillRect(x-29,y-29,58,58);
  rect(x-7,y+12,15,3,'#426b3944');
  rect(x-7,y-8,4,5,'#9fc78a');rect(x+4,y-10,4,6,'#c5d88c');
  rect(x-7,y-4,15,11,'#d6b86d');rect(x-5,y-7,11,16,'#ffe3a0');rect(x-8,y-2,17,7,'#ffeab5');rect(x-4,y-5,8,3,'#fff5d3');
  rect(x-5,y+7,4,3,'#eecf88');rect(x+2,y+7,4,3,'#eecf88');
  rect(x-4,y,2,playful?1:3,'#394e3d');rect(x+3,y,2,playful?1:3,'#394e3d');rect(x,y+4,2,1,'#a98554');
  rect(x-7,y+3,2,1,'#e6ae87');rect(x+6,y+3,2,1,'#e6ae87');rect(x-2,y+7,5,2,color);
  friend.colors.forEach((col,i)=>{const a=t/650+i*2.1;rect(x+(reduced?(i-1)*10:Math.sin(a)*14),y+(reduced?-14:Math.cos(a)*10)-5,2,2,echoColors[col]);});
  if(playful){c.font='7px sans-serif';c.textAlign='center';c.fillStyle='#fff0c5';c.fillText(friend.name==='小满'?translateText(friend.name):friend.name,x,y-16);}
 }

}

export function campIcon(kind:string):string{
 const head='<svg viewBox="0 0 32 32" aria-hidden="true" shape-rendering="crispEdges">';
 const art:Record<string,string>={
  book:'<path fill="#73533b" d="M5 4h23v25H5z"/><path fill="#e8d09a" d="M8 6h18v20H8z"/><path fill="#b29c66" d="M7 6h3v21H7zM13 10h10v2H13zM13 15h10v2H13zM13 20h7v2H13z"/>',
  seed:'<path fill="#a27742" d="M6 15h20v13H6z"/><path fill="#e5c884" d="M8 17h16v9H8z"/><path fill="#609441" d="M15 6h3v13h-3zM7 7h8v5H7zM18 4h8v6h-8z"/>',
  water:'<path fill="#69a2ae" d="M5 14h17v13H5zM22 17h6v4h-6zM26 12h4v7h-4z"/><path fill="#b2d3cd" d="M7 10h12v4H7zM4 17H1v8h4v-3H3v-3h1z"/><path fill="#d4e8d3" d="M27 25h2v3h-2z"/>',
  flower:'<path fill="#648f44" d="M15 13h3v16h-3zM7 20h8v4H7zM18 17h7v4h-7z"/><path fill="#d891b7" d="M11 3h11v17H11zM7 7h19v9H7z"/><path fill="#f3d480" d="M13 9h7v6h-7z"/>',
  fire:'<path fill="#8d5c35" d="M5 25h23v4H5zM8 22h16v3H8z"/><path fill="#e5a34b" d="M12 6h6v8h6v12H8V14h4z"/><path fill="#ffe29a" d="M14 15h5v10h-5z"/>',
  sun:'<path fill="#e5bc56" d="M11 8h11v15H11zM8 11h17v9H8zM14 1h4v5h-4zM14 25h4v6h-4zM1 14h5v4H1zM27 14h4v4h-4z"/>',
  heart:'<path fill="#bf6c59" d="M5 7h9v4h4V7h9v13h-4v4h-4v4h-6v-4H9v-4H5z"/>',
  leaf:'<path fill="#6d994d" d="M9 6h18v10h-5v5h-5v5H7V12h2z"/><path fill="#d4db8b" d="M10 18h4v4h-4zM14 14h4v4h-4zM18 10h4v4h-4z"/>',
 };
 return head+(art[kind]??art.leaf)+'</svg>';
}
