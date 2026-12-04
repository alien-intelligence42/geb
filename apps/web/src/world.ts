import { translateText } from './i18n';
import { drawPastoral } from './pastoral';
import { voyageBoatPosition } from './lake-voyage';
import type { Entity, WorldScene, Position } from './types';

const T = 32, W = 512, H = 384;
const palette = { grass: ['#304c46','#314e47','#35534a','#2d4943'], path: ['#747463','#777866','#7d7d69','#717562'], wall: '#354440', light: '#b6e3b4' };
// Ground, paving, masonry, water and accent for the ten native regions.
const themes: Record<string, string[]> = {
 gsm8k:['#414c39','#857457','#6b6550','#365f68','#e6bd79'],
 math:['#42445c','#77738b','#59566f','#444d76','#c8b4ef'],
 arc12:['#354e56','#6a8589','#465d6a','#345874','#9cdbe2'],
 arc3:['#3e3c50','#696179','#51475d','#423653','#daa4e2'],
 osworld:['#344c48','#627c72','#465d57','#315e57','#8acbb1'],
 swebench:['#493c39','#78635b','#624944','#9b5034','#ed9b84'],
 webarena:['#4e4839','#8c7b59','#66583e','#42625d','#e2ba77'],
 bfcl:['#3d4a3c','#6d7d5b','#4b5e49','#3c5d63','#c4dfa3'],
 gaia:['#344f51','#7a8c7a','#4c6566','#315c79','#88bedc'],
 livecodebench:['#423c54','#756887','#564963','#3c476e','#c5a0ed'],
};
export class WorldRenderer {
 private ctx: CanvasRenderingContext2D;
 private scene = document.createElement('canvas');
 private sc: CanvasRenderingContext2D;
 private o: WorldScene | null = null;
 private frame = 0;
 private at: Position = { x: 7, y: 9 };
 private companionAt:Position|null=null;
 private last = 0;
 private hovered: string | null = null;
 private reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
 private destroyed = false;
 onEntity: (id: string) => void = () => {};
 onTile: (p: Position) => void = () => {};
 onCompanion:()=>void=()=>{};
 onVoyage:()=>void=()=>{};
 constructor(private canvas: HTMLCanvasElement) {
  canvas.width = W * 2; canvas.height = H * 2;
  this.ctx = canvas.getContext('2d')!;
  this.scene.width = W; this.scene.height = H; this.sc = this.scene.getContext('2d')!;
  canvas.addEventListener('pointermove', e => { const p = this.point(e); this.hovered = this.o?.world_view.entities.find(n => n.position.x === p.x && n.position.y === p.y)?.id ?? null; canvas.style.cursor = this.hovered||this.friendHit(e)||this.voyageHit(e) ? 'pointer' : 'crosshair'; });
  canvas.addEventListener('pointerleave', () => this.hovered = null);
  canvas.addEventListener('click', e => { if(this.friendHit(e)){this.onCompanion();return;}if(this.voyageHit(e)){this.onVoyage();return;}const p = this.point(e); const n = this.o?.world_view.entities.find(n => n.position.x === p.x && n.position.y === p.y); if (n) this.onEntity(n.id); else this.onTile(p); });
  requestAnimationFrame(t => this.draw(t));
 }
 private point(e: PointerEvent | MouseEvent): Position { const r = this.canvas.getBoundingClientRect(); return { x: Math.floor((e.clientX - r.left) / r.width * 16), y: Math.floor((e.clientY - r.top) / r.height * 12) }; }
 private voyageHit(e:PointerEvent|MouseEvent){
  const voyage=this.o?.world_view.voyage;if(!voyage)return false;
  const r=this.canvas.getBoundingClientRect(),x=(e.clientX-r.left)/r.width*W,y=(e.clientY-r.top)/r.height*H;
  const boat=voyageBoatPosition(voyage,performance.now(),this.reduced);
  return x>=128&&x<=177&&y>=332&&y<=379
   ||Math.abs(x-boat.x)<=24&&y>=boat.y-31&&y<=boat.y+13
   ||voyage.status==='complete'&&(voyage.ending==='harbor'?x>=122&&x<=141&&y>=307&&y<=346:x>=143&&x<=166&&y>=313&&y<=344);
 }
 private friendHit(e:PointerEvent|MouseEvent){
  if(!this.companionAt||!this.o?.world_view.companion)return false;
  const r=this.canvas.getBoundingClientRect(),x=(e.clientX-r.left)/r.width*W,y=(e.clientY-r.top)/r.height*H;
  return Math.abs(x-(this.companionAt.x*T+16))<12&&Math.abs(y-(this.companionAt.y*T+8))<14;
 }
 set(o: WorldScene) { if (!this.o || this.o.run_id !== o.run_id){this.at = { ...o.world_view.player };this.companionAt=null;} this.o = o; }
 destroy() { this.destroyed = true; }
 private rect(x: number, y: number, w: number, h: number, color: string) { this.sc.fillStyle = color; this.sc.fillRect(Math.round(x), Math.round(y), w, h); }
 private diamond(x: number, y: number, size: number, color: string) { const c = this.sc; c.fillStyle = color; c.beginPath(); c.moveTo(x, y-size); c.lineTo(x+size,y); c.lineTo(x,y+size); c.lineTo(x-size,y); c.fill(); }
 private tree(x: number, y: number, n: number) { this.rect(x-13,y+5,28,9,'#223a36'); this.rect(x-3,y-7,7,18,'#76624a');this.rect(x-15,y-20,30,18,'#254c43');this.rect(x-10,y-29,22,12,'#315e4c');this.rect(x-17,y-17,34,11,'#35674f');this.rect(x-10,y-26,14,8,'#41785b');this.rect(x-5,y-29,10,3,'#588866');this.rect(x+7,y-12,7,5,'#2b5746'); if(n%3===0){this.rect(x-8,y-14,3,3,'#d9a16d');this.rect(x+6,y-22,3,3,'#d9a16d');} }
 private lantern(x: number, y: number, t: number) { this.rect(x-2,y-1,4,19,'#3c4440');this.rect(x-5,y-8,10,11,'#424843');this.rect(x-3,y-6,6,7,'#efc987');this.rect(x-1,y-5,2,5,'#fff2ba'); const c=this.sc;const g=c.createRadialGradient(x,y,2,x,y,22);g.addColorStop(0,`rgba(255,204,130,${.14+Math.sin(t/600)*.03})`);g.addColorStop(1,'transparent');c.fillStyle=g;c.fillRect(x-22,y-22,44,44); }
 private building(x: number, y: number, roof: string, label: string) { this.rect(x-40,y,84,38,'#243f3b');this.rect(x-36,y-12,76,40,'#a39c7c');this.rect(x-32,y-9,68,34,'#c1b28c');this.rect(x-40,y-30,84,23,'#33413d');this.rect(x-36,y-35,76,22,roof);this.rect(x-30,y-40,64,8,roof);this.rect(x-23,y-44,50,5,roof); for(let i=0;i<4;i++){this.rect(x-35,y-32+i*6,74,1,'#ffffff15');}this.rect(x-10,y+6,21,23,'#4b5146');this.rect(x-6,y+9,13,20,'#725f49');this.rect(x+3,y+18,2,2,'#e3c788');this.rect(x-25,y+1,10,12,'#3e635e');this.rect(x+18,y+1,10,12,'#3e635e');this.rect(x-22,y+3,2,8,'#b9b98b');this.rect(x+21,y+3,2,8,'#b9b98b');this.sc.font='6px monospace';this.sc.textAlign='center';this.sc.fillStyle='#f0dba7';this.sc.fillText(translateText(label),x+2,y-17); }
 private character(x: number, y: number, kind: string, facing: string, t: number, walking: boolean) {
  const bob = this.reduced ? 0 : Math.round(Math.sin(t/(walking?95:500))*(walking?1.4:.6));y+=bob;
  const step = walking && !this.reduced ? Math.round(Math.sin(t/95)*2) : 0;
  this.rect(x-9,y+9,19,5,'#1c332c88');
  if (kind==='robot') {this.rect(x-6,y-10,13,12,'#283e45');this.rect(x-7,y-11,14,10,'#b6d4cb');this.rect(x-4,y-8,9,5,'#364a56');this.rect(x-2,y-6,2,2,'#a3f7cf');if(facing!=='left')this.rect(x+2,y-6,2,2,'#a3f7cf');this.rect(x-1,y-15,2,4,'#c3d7c7');this.rect(x-2,y-16,4,2,'#b5f7bb');this.rect(x-6,y+1,12,8,'#7d9ca0');this.rect(x-3,y+2,6,3,'#b1e8c0');this.rect(x-9,y+2,3,7,'#a0bbb6');this.rect(x+6,y+2,3,7,'#a0bbb6');this.rect(x-5,y+9+step,4,4,'#426270');this.rect(x+2,y+9-step,4,4,'#426270'); }
  else {const color=kind==='mentor'?'#a697c6':kind==='engineer'?'#90bcb4':kind==='merchant'?'#d3aa72':'#9bbcf0';this.rect(x-5,y-9,10,10,'#e9c398');this.rect(x-6,y-13,12,6,kind==='mentor'?'#d6d6b9':'#675641');this.rect(x-7,y-9,3,6,'#675641');if(facing!=='up'){this.rect(x+1,y-6,2,2,'#3e4140');this.rect(x-3,y-6,2,2,'#3e4140');}this.rect(x-6,y+1,13,9,color);this.rect(x-8,y+3,3,7,color);this.rect(x+7,y+3,3,7,color);this.rect(x-5,y+10+step,4,4,'#413f44');this.rect(x+3,y+10-step,4,4,'#413f44');if(kind==='mentor'){this.rect(x+10,y-5,2,19,'#9b8160');this.diamond(x+11,y-8,3,'#c9c0e9');} }
 }
 private portal(x: number,y: number,t: number,open: boolean) {
  const c=this.sc;this.rect(x-24,y+14,48,8,'#4e5558');this.rect(x-19,y+9,38,9,'#747578');this.rect(x-18,y-29,7,40,'#70727c');this.rect(x+12,y-29,7,40,'#70727c');this.rect(x-14,y-35,29,8,'#858592');this.rect(x-8,y-40,17,6,'#9c97a1');this.rect(x-16,y-24,3,28,'#9c8aaa');this.rect(x+14,y-24,3,28,'#9c8aaa');
  const g=c.createRadialGradient(x,y-8,1,x,y-8,24);g.addColorStop(0,open?'#c6ffe6':'#a294d8');g.addColorStop(.45,open?'#5cbf9b':'#746da2');g.addColorStop(1,'#3e3a59');c.fillStyle=g;c.fillRect(x-10,y-27,22,36);
  for(let i=0;i<7;i++){const a=t/1200+i*1.4;const px=x+Math.sin(a)*8,py=y-9+Math.cos(a)*14;this.rect(px,py,2,2,open?'#deffce':'#c5b4ef');}this.diamond(x,y-33,3,open?'#b8ffcb':'#c9b3ef');
 }
 private draw(t: number) {
  if(this.destroyed)return;requestAnimationFrame(n=>this.draw(n));if(t-this.last<30)return;const dt=Math.min(1,(t-this.last)/95);this.last=t;this.frame++;
  const c=this.sc; c.clearRect(0,0,W,H);this.rect(0,0,W,H,'#233c37');
  if(this.o?.world_view.camp){
   const target=this.o.world_view.player;this.at.x+=(target.x-this.at.x)*(this.reduced?1:dt);this.at.y+=(target.y-this.at.y)*(this.reduced?1:dt);
   if(this.o.world_view.companion){
    this.companionAt??={x:this.at.x-.65,y:this.at.y-.3};
    const drift=this.reduced?1:Math.min(1,dt*.32);
    this.companionAt.x+=(this.at.x-.65-this.companionAt.x)*drift;
    this.companionAt.y+=(this.at.y-.3-this.companionAt.y)*drift;
   }else this.companionAt=null;
   drawPastoral(c,this.o,this.at,t,this.reduced,this.hovered,this.companionAt);
   this.ctx.imageSmoothingEnabled=false;this.ctx.clearRect(0,0,W*2,H*2);this.ctx.drawImage(this.scene,0,0,W*2,H*2);return;
  }
  const regional=!!this.o?.world_view.quest_order?.length;
  const theme=regional?themes[this.o!.world_view.id]:undefined;
  const tiles=this.o?.world_view.tiles;for(let y=0;y<12;y++)for(let x=0;x<16;x++){
   const n=(x*13+y*7)%4;const tile=tiles?.[y]?.[x]??((x===0||y===0||x===15||y===11)?1:x>=6&&x<=8||y===4||y===8?3:0);
   if(tile===2){this.rect(x*T,y*T,T,T,theme?.[3]??'#3a6268');this.rect(x*T+4+Math.sin(t/1200+y)*3,y*T+10,13,1,'#a3beb54d');this.rect(x*T+18,y*T+23,8,1,'#b6cfcb33');}
   else if(tile===1&&theme){this.rect(x*T,y*T,T,T,theme[0]);this.rect(x*T+1,y*T+3,30,27,theme[2]);this.rect(x*T+3,y*T+3,26,4,'#ffffff23');this.rect(x*T+1,y*T+29,30,3,'#00000040');this.rect(x*T+15,y*T+9,1,17,'#00000020');this.rect(x*T+2,y*T+17,28,1,'#00000020');}
   else if(tile===3){this.rect(x*T,y*T,T,T,theme?.[1]??palette.path[n]);this.rect(x*T+2,y*T+2,13,12,'#ffffff06');this.rect(x*T+17,y*T+17,13,12,'#00000008');this.rect(x*T+2,y*T+15,27,1,'#535e5155');this.rect(x*T+15,y*T+1,1,13,'#535e5155');}
   else {this.rect(x*T,y*T,T,T,theme?.[0]??palette.grass[n]);this.rect(x*T+6,y*T+9,1,3,'#64826a66');this.rect(x*T+9,y*T+11,1,3,'#64826a66');this.rect(x*T+22,y*T+24,3,1,'#74917344');}
  }
  // Broken bridge stones stay visible under the water; recovered bridges glow.
  if(this.o?.world_view.entities.some(e=>e.kind==='bell')){
   for(const [x,y] of [[6,9],[7,9],[9,4],[10,4]]){
    const open=tiles?.[y][x]===3;
    this.rect(x*T+2,y*T+8,28,19,open?'#6e8d87':'#465565');
    this.rect(x*T+3,y*T+8,26,2,open?'#bddac3':'#72808a');
    this.rect(x*T+13,y*T+13,3,11,open?'#455e5b':'#323b53');
    if(open){this.rect(x*T+3,y*T+26,26,2,'#a3d4b4');}else{this.rect(x*T+1,y*T+15,30,2,'#60889855');}
   }
  }
  // Outer garden wall and trees use original Canvas pixel art.
  if(!regional){
  for(let x=0;x<16;x++){this.rect(x*T,4,30,19,'#697363');this.rect(x*T+2,5,26,3,'#8d927b');this.rect(x*T,21,30,7,'#394e41');}
  for(let y=1;y<12;y++){this.rect(1,y*T,15,29,'#606b5a');this.rect(1,y*T,4,27,'#858b71');this.rect(496,y*T,16,29,'#586653');this.rect(496,y*T,4,27,'#8b9076');}
  this.building(98,81,'#8f7269','SUPPLIES');this.building(402,81,'#69788b','RUNES');this.building(403,324,'#637c73','WORKSHOP');
  for(const [x,y] of [[30,67],[34,126],[40,185],[463,128],[470,187],[37,338],[76,340],[145,341],[466,339]])this.tree(x,y,x+y);
  // Pond stone edging, water lilies and small crossing.
  if(!tiles||tiles[8][3]===2){this.rect(62,221,101,4,'#8a947c');this.rect(62,318,101,4,'#8a947c');this.rect(61,225,4,91,'#89927c');this.rect(160,225,4,91,'#89927c');this.rect(88,254,11,4,'#88aa77');this.rect(91,251,4,4,'#d6abbd');this.rect(132,293,12,5,'#709e72');}
  for(const [x,y] of [[178,64],[303,64],[184,265],[303,265],[179,167],[305,167]])this.lantern(x,y,t);
  for(let i=0;i<24;i++){const x=22+(i*79)%465,y=45+(i*47)%300;const tile=tiles?.[Math.floor(y/T)]?.[Math.floor(x/T)];if(tile!==0)continue;this.rect(x,y,2,4,'#7d9b68');this.rect(x-1,y-1,4,2,i%3===0?'#c8a1b0':'#c1bd83');}
  this.rect(197,310,89,5,'#4e5d50');this.rect(203,307,77,4,'#9d9a7f');this.rect(207,315,5,9,'#4e5d50');this.rect(271,315,5,9,'#4e5d50');
  } else if(theme) {
   // Landmarks stay inside blocked tiles so the art agrees with collision rules.
   for(let y=1;y<11;y++)for(let x=1;x<15;x++)if(tiles?.[y][x]===1){
    const px=x*T+16,py=y*T+14;
    if(['arc12','bfcl','livecodebench'].includes(this.o!.world_view.id)){this.diamond(px,py,6,theme[4]);this.diamond(px,py,2,'#efffe8');}
    else if(['osworld','swebench'].includes(this.o!.world_view.id)){this.rect(px-8,py-5,16,11,'#263234');this.rect(px-5,py-2,3,3,theme[4]);this.rect(px+2,py-2,3,3,theme[4]);}
    else {this.rect(px-8,py-3,16,3,theme[4]);this.rect(px-6,py+2,12,2,'#00000035');}
   }
   c.font='bold 8px monospace';c.textAlign='center';c.fillStyle=theme[4];c.fillText(translateText(this.o!.world_view.name.toUpperCase()),W/2,20);
  }
  const entities=this.o?.world_view.entities??[{id:'guild_portal',kind:'portal',position:{x:7,y:2},name:'公会传送门',challenge_id:null,completed:false},{id:'mentor',kind:'mentor',position:{x:7,y:5},name:'公会导师',challenge_id:null,completed:false}];
  for(const e of entities){const x=e.position.x*T+16,y=e.position.y*T+18;
   const order=this.o?.world_view.quest_order??[];const index=e.challenge_id?order.indexOf(e.challenge_id):-1;
   const locked=('locked' in e ? e.locked : undefined)??(index>=0&&order.slice(0,index).some(id=>!this.o?.progress.completed.includes(id)));
   if(e.kind==='portal'){const ready=!!this.o&&this.o.world_view.entities.filter(n=>n.challenge_id).every(n=>n.completed);this.portal(x,y,t,ready||!!this.o?.progress.portal_open);continue;}
   c.globalAlpha=locked?.45:1;
   if(e.kind==='gate'){this.portal(x,y,t,!locked);}
   else if(e.kind==='bell'){this.rect(x-12,y+9,24,6,'#898273');this.rect(x-11,y-20,4,30,'#b7aa84');this.rect(x+8,y-20,4,30,'#b7aa84');this.rect(x-11,y-22,23,5,'#d1bd91');this.rect(x-6,y-12,13,13,e.completed?'#b9e3a5':'#cab17e');this.rect(x-9,y,19,3,'#edcf8d');this.rect(x-1,y+3,3,4,'#c19f66');}
   else if(e.kind==='rune'||e.kind==='station'||e.kind==='seal'){this.rect(x-12,y+3,25,10,'#767e72');this.rect(x-10,y,21,8,'#9fa996');this.diamond(x,y-7+Math.sin(t/600)*2,7,e.completed?'#b8ebbc':'#b4b0e5');this.diamond(x,y-8+Math.sin(t/600)*2,3,'#e4e0ff');}
   else this.character(x,y,e.kind,'down',t,false);
   const nearby=this.o&&Math.abs(e.position.x-this.o.world_view.player.x)+Math.abs(e.position.y-this.o.world_view.player.y)<=1;
   if(this.hovered===e.id||nearby){c.strokeStyle='#cee6b2';c.lineWidth=1;c.strokeRect(e.position.x*T+2,e.position.y*T+2,28,28);}
   if(e.completed){this.diamond(x,y-25,4,'#bce6a8');}else if(e.kind==='mentor'&&!this.o?.progress.quest_started){this.rect(x-3,y-33,7,10,'#dacf9d');this.rect(x,y-31,1,4,'#424b40');this.rect(x,y-26,1,1,'#424b40');}
   c.globalAlpha=1;
   if(['seal','gate','bell'].includes(e.kind)){c.font='8px sans-serif';c.textAlign='center';const label=e.kind==='gate'?'回声门':e.kind==='seal'?'石碑':'归航钟';const labelWidth=c.measureText(translateText(label)).width+8;this.rect(x-labelWidth/2,y+18,labelWidth,13,'#111d2bda');c.fillStyle=locked?'#87949e':e.completed?'#c3eab3':'#eee1bc';c.fillText(translateText(label),x,y+27);}
   if(index>=0){this.rect(x-6,y-30,12,10,locked?'#353d41':'#243c36');c.font='bold 8px monospace';c.textAlign='center';c.fillStyle=locked?'#98a29c':theme?.[4]??'#dce9c0';c.fillText(translateText(String(index+1)),x,y-22);}
  }
  const target=this.o?.world_view.player??{x:7,y:9};const moving=Math.abs(target.x-this.at.x)+Math.abs(target.y-this.at.y)>.05;
  this.at.x+=(target.x-this.at.x)*(this.reduced?1:dt);this.at.y+=(target.y-this.at.y)*(this.reduced?1:dt);
  const px=this.at.x*T+16,py=this.at.y*T+18;this.rect(px-11,py+12,23,2,'#c0e6b966');this.character(px,py,this.o?.actor==='human'?'human':'robot',this.o?.world_view.facing??'down',t,moving);
  // Fireflies and vignette give the garden depth without external assets.
  if(!this.reduced)for(let i=0;i<12;i++){const x=50+(i*61)%420+Math.sin(t/2200+i)*8,y=45+(i*43)%280+Math.cos(t/1700+i)*6;this.rect(x,y,1,1,`rgba(219,235,168,${.3+Math.sin(t/700+i)*.25})`);}
  const shade=c.createRadialGradient(256,190,130,256,190,310);shade.addColorStop(0,'transparent');shade.addColorStop(1,'#111e284d');c.fillStyle=shade;c.fillRect(0,0,W,H);
  this.ctx.imageSmoothingEnabled=false;this.ctx.clearRect(0,0,W*2,H*2);this.ctx.drawImage(this.scene,0,0,W*2,H*2);
 }
}
