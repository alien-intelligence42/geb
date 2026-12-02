import './pixel-world.css';
import { drawFarmer, type FarmerFacing } from './farmer-sprite';
import { drawPixelTree } from './farm-art';
import type { Entity, Position, WorldScene } from './types';

const TILE = 32;
const preview: WorldScene = {
 run_id: 'farm-preview', actor: 'human',
 world_view: { id: 'guild', name: '农场公会', width: 16, height: 12, player: {x: 7,y: 9}, facing: 'up',
  tiles: Array.from({length: 12}, (_, y) => Array.from({length: 16}, (_, x) => x === 0 || y === 0 || x === 15 || y === 11 ? 1 : x >= 6 && x <= 8 || y === 4 || y === 8 ? 3 : 0)),
  entities: [{id: 'mentor',kind: 'mentor',name: '艾琳',position: {x:7,y:5},challenge_id:null,completed:false}, {id:'guild_portal',kind:'portal',name:'归途',position:{x:7,y:2},challenge_id:null,completed:false}] },
 progress: {inventory: [],completed: [],quest_started: false,portal_open: false},
};

const palettes: Record<string, {grass: string; light: string; shade: string; roof: string}> = {
 guild: {grass:'#75b13b',light:'#a1ce4e',shade:'#528c37',roof:'#bb573c'},
 gsm8k: {grass:'#79b33e',light:'#acd05b',shade:'#598f36',roof:'#c16335'},
 math: {grass:'#6ba345',light:'#98c45a',shade:'#468347',roof:'#5e73a8'},
 arc12: {grass:'#76ac43',light:'#a6cc60',shade:'#538e43',roof:'#a76c47'},
 arc3: {grass:'#59a349',light:'#8cc653',shade:'#397d49',roof:'#886499'},
 swebench: {grass:'#6eaa3b',light:'#9dc34b',shade:'#4f893a',roof:'#b35a37'},
 livecodebench: {grass:'#70b044',light:'#9cd05c',shade:'#4b9142',roof:'#387c7e'},
 bfcl: {grass:'#7bb541',light:'#acd361',shade:'#589140',roof:'#b96e32'},
 webarena: {grass:'#65aa46',light:'#92cb5d',shade:'#42873f',roof:'#b74d5c'},
 osworld: {grass:'#67a84c',light:'#9cca68',shade:'#468a4a',roof:'#486f9d'},
 gaia: {grass:'#62a13c',light:'#90bf4e',shade:'#3f7f40',roof:'#347767'},
};

function rect(ctx: CanvasRenderingContext2D, color: string, x: number,y: number,w: number,h: number) {
 ctx.fillStyle = color;ctx.fillRect(Math.round(x), Math.round(y), w, h);
}
function randomAt(x: number,y: number,n = 0) {
 let hash=Math.imul(x+317,374761393)^Math.imul(y+421,668265263)^Math.imul(n+171,2246822519);
 hash=Math.imul(hash^(hash>>>13),1274126177);return ((hash^(hash>>>16))>>>0)/4294967296;
}

/** A top-down view of the server's tile map. All movement remains authoritative. */
export class WorldRenderer {
 private scene = preview;
 private at = {...preview.world_view.player};
 private displayed = {...this.at};
 private localPosition: Position | null = null;
 private stride = 0;
 private facing: FarmerFacing = 'down';
 private movedUntil = 0;
 private lastDraw = 0;
 private focus: string | null = null;
 private hintSignature = '';
 private frame = 0;
 private destroyed = false;
 private hover: string | null = null;
 private ctx: CanvasRenderingContext2D;
 private ground = document.createElement('canvas');
 private signature = '';
 private treeSprites = new Map<number,HTMLCanvasElement>();
 private viewport: HTMLDivElement;
 private labels: HTMLDivElement;
 private hint: HTMLDivElement;
 private events = new AbortController();
 private reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
 onEntity: (id: string) => void = () => {};
 onTile: (position: Position) => void = () => {};
 onMove: (dx: number,dy: number) => void = () => {};
 onInteract: () => void = () => {};

 constructor(private canvas: HTMLCanvasElement) {
  this.ctx = canvas.getContext('2d')!;
  this.viewport = document.createElement('div');this.viewport.className = 'world-viewport pixel-world';
  canvas.replaceWith(this.viewport);this.viewport.append(canvas);
  canvas.dataset.renderer = 'pixel';canvas.setAttribute('aria-label','2D 农场区域地图。WASD 或方向键移动，E 交互；点击地点自动走近。');
  this.labels = document.createElement('div');this.labels.className = 'pixel-world-labels';
  this.labels.setAttribute('aria-label','地图地点');this.viewport.append(this.labels);
  this.hint = document.createElement('div');this.hint.className = 'pixel-world-hint';this.hint.hidden = true;this.hint.setAttribute('aria-hidden','true');this.viewport.append(this.hint);
  const signal = this.events.signal;
  canvas.addEventListener('click', e => {
   const p = this.point(e);const entity = this.entityAt(p);
   canvas.focus({preventScroll:true});if(entity)this.onEntity(entity.id);else this.onTile({x:Math.floor(p.x),y:Math.floor(p.y)});
  },{signal});
  canvas.addEventListener('pointermove', e => {
   const entity = this.entityAt(this.point(e));this.hover = entity?.id ?? null;
   canvas.style.cursor = entity ? 'pointer' : 'crosshair';
   this.updateContext();
  },{signal});
  canvas.addEventListener('pointerleave', () => {this.hover = null;this.updateContext();},{signal});
  canvas.addEventListener('geb:project', e => {
   const d = (e as CustomEvent).detail, r = canvas.getBoundingClientRect();
   d.result = {x: (d.x + .5) / this.scene.world_view.width * r.width,y: (d.y + .5) / this.scene.world_view.height * r.height};
  },{signal});
  canvas.addEventListener('geb:look-at', () => {},{signal});
  canvas.addEventListener('geb:pose', e => {
   (e as CustomEvent).detail.result = {x:this.displayed.x,y:this.displayed.y,yaw:0,pitch:0,facing:this.facing,distance:this.stride};
  },{signal});
  this.set(preview);this.frame = requestAnimationFrame(t => this.draw(t));
 }

 get isPaused() { return false; }
 get focusedEntity() { return this.contextEntity()?.id ?? null; }
 get playerPosition(): Position { return {...this.displayed}; }
 setLocalPosition(position: Position | null) {
  this.localPosition = position && Number.isFinite(position.x) && Number.isFinite(position.y) ? {...position} : null;
 }
 movement(dx: number,dy: number) { return {dx,dy}; }
 lookAt(_x: number,_y: number,_height?: number) { /* The whole map is always visible. */ }

 set(scene: WorldScene) {
  const changed = this.scene.run_id !== scene.run_id || this.scene.world_view.id !== scene.world_view.id;
  this.at = {...(scene.world_view.walk_position ?? scene.world_view.player)};
  if(changed) {this.localPosition=null;this.displayed={...this.at};this.stride=0;this.movedUntil=0;this.hover=null;this.focus=null;}
  if(changed||!this.localPosition)this.facing=(['up','down','left','right'].includes(scene.world_view.facing)?scene.world_view.facing:'down') as FarmerFacing;
  const order = scene.world_view.quest_order ?? [];
  this.scene = {...scene,world_view:{...scene.world_view,entities:scene.world_view.entities.map(e => ({...e,locked:e.locked || !!e.challenge_id && order.slice(0,Math.max(0,order.indexOf(e.challenge_id))).some(id => !scene.progress.completed.includes(id))}))}};
  const w = this.scene.world_view;
  if(this.canvas.width !== w.width*TILE)this.canvas.width=w.width*TILE;
  if(this.canvas.height !== w.height*TILE)this.canvas.height=w.height*TILE;
  this.ctx.imageSmoothingEnabled = false;
  this.viewport.style.aspectRatio = `${w.width}/${w.height}`;
  this.canvas.dataset.serverX=String(this.at.x);this.canvas.dataset.serverY=String(this.at.y);
  this.canvas.dataset.world = w.id;
  const signature = JSON.stringify([w.id,w.tiles]);
  if(signature !== this.signature) {this.signature = signature;this.drawGround();}
  this.syncLabels();
 }

 private point(e: MouseEvent): Position {
  const r = this.canvas.getBoundingClientRect();
  return {x:(e.clientX-r.left)/r.width*this.scene.world_view.width,y:(e.clientY-r.top)/r.height*this.scene.world_view.height};
 }
 private entityAt(p: Position) {
  return this.scene.world_view.entities.find(e => {
   const person=e.kind==='mentor'||e.kind==='guide';
   return Math.abs(e.position.x+.5-p.x)<(person ? .42 : .56)&&p.y>=e.position.y+(person?-.35:e.kind==='portal'?-.5:-.84)&&p.y<=e.position.y+.78;
  });
 }
 private syncLabels() {
  const {entities,width,height} = this.scene.world_view;
  const old = new Map(Array.from(this.labels.querySelectorAll<HTMLButtonElement>('button')).map(b => [b.dataset.entity!,b]));
  for(const e of entities) {
   let b = old.get(e.id);old.delete(e.id);
   if(!b) {
    b = document.createElement('button');b.type='button';b.dataset.entity=e.id;
    b.addEventListener('click',() => {this.canvas.focus({preventScroll:true});this.onEntity(e.id);},{signal:this.events.signal});
    b.addEventListener('pointerenter',()=>{this.hover=e.id;this.updateContext();},{signal:this.events.signal});
    b.addEventListener('pointerleave',()=>{if(this.hover===e.id)this.hover=null;this.updateContext();},{signal:this.events.signal});
    b.addEventListener('focus',()=>{this.focus=e.id;this.updateContext();},{signal:this.events.signal});
    b.addEventListener('blur',()=>{if(this.focus===e.id)this.focus=null;this.updateContext();},{signal:this.events.signal});
    this.labels.append(b);
   }
   b.className = `pixel-place${e.completed?' is-complete':''}${e.locked?' is-locked':''}`;
   const person=e.kind==='mentor'||e.kind==='guide',targetHeight=person?1.05:e.kind==='portal'?1.25:1.6;
   b.style.left=`${(e.position.x+.5)/width*100}%`;b.style.top=`${(e.position.y+.775-targetHeight/2)/height*100}%`;
   b.style.width=`${(person ? .85 : 1.1)/width*100}%`;b.style.height=`${targetHeight/height*100}%`;
   b.textContent='';
   b.setAttribute('aria-label',`${e.name}${e.locked?'，尚未解锁':e.completed?'，已完成':'，走近并交互'}`);
  }
  old.forEach(b=>b.remove());this.updateContext();
 }

 private drawGround() {
  const w=this.scene.world_view,p=palettes[w.id]??palettes.guild;
  this.ground.width=w.width*TILE;this.ground.height=w.height*TILE;
  const c=this.ground.getContext('2d')!;c.imageSmoothingEnabled=false;
  const tileAt=(x:number,y:number)=>w.tiles[y]?.[x];
  // First lay continuous surfaces; details and banks are drawn only at exposed edges.
  for(let y=0;y<w.height;y++)for(let x=0;x<w.width;x++) {
   const tile=tileAt(x,y),px=x*TILE,py=y*TILE;
   rect(c,tile===3?'#eeb652':tile===2?'#318fa7':p.grass,px,py,TILE,TILE);
  }
  const grassAt=(px:number,py:number)=>{const tile=tileAt(Math.floor(px/TILE),Math.floor(py/TILE));return tile===0||tile===1;};
  for(let y=0;y<w.height;y++)for(let x=0;x<w.width;x++) {
   const tile=tileAt(x,y),px=x*TILE,py=y*TILE;
   if(tile===3) {
    // Fine earth grain stays subtle while a few pebbles catch the sun.
    for(let n=0;n<72;n++){
     const ax=px+Math.floor(randomAt(x,y,n+150)*TILE),ay=py+Math.floor(randomAt(y,x,n+250)*TILE);
     rect(c,n%3===0?'#f4bd5e':'#e6ac49',ax,ay,1,1);
    }
    for(let n=0;n<7;n++){
     const ax=px+Math.floor(randomAt(x,y,n)*30),ay=py+Math.floor(randomAt(y,x,n+43)*30);
     rect(c,n%4===0?'#d79c42':'#f8c36a',ax,ay,n%3===0?3:2,1);
     if(n%5===0)rect(c,'#ffd17c',ax,ay-1,2,1);
    }
    const edge=(dx:number,dy:number)=>{const neighbor=tileAt(x+dx,y+dy);return neighbor!==3&&neighbor!==2;};
    for(let t=0;t<TILE;t+=3){
     const bite=1+Math.floor(randomAt(x*11+t,y*7,t)*3),rim=t%9? '#b77c3f':'#c68f49';
     if(edge(0,-1)){rect(c,rim,px+t,py,3,bite+1);rect(c,p.shade,px+t,py,3,bite);rect(c,p.light,px+t,py,1,1);}
     if(edge(0,1)){rect(c,rim,px+t,py+TILE-bite-1,3,bite+1);rect(c,p.grass,px+t,py+TILE-bite,3,bite);rect(c,p.light,px+t+1,py+TILE-bite,1,1);}
     if(edge(-1,0)){rect(c,rim,px,py+t,bite+1,3);rect(c,p.grass,px,py+t,bite,3);}
     if(edge(1,0)){rect(c,rim,px+TILE-bite-1,py+t,bite+1,3);rect(c,p.shade,px+TILE-bite,py+t,bite,3);}
    }
    // Soften only the visible outer corners, leaving the full lane connected.
    for(const [dx,dy]of [[-1,-1],[1,-1],[-1,1],[1,1]])if(edge(dx,0)&&edge(0,dy)){
     for(let n=0;n<3;n++){const len=5-n*2;rect(c,p.grass,px+(dx<0?0:TILE-len),py+(dy<0?n:TILE-n-1),len,1);}
    }
   } else if(tile===2) {
    const north=tileAt(x,y-1)!==2,south=tileAt(x,y+1)!==2,west=tileAt(x-1,y)!==2,east=tileAt(x+1,y)!==2;
    if(!north&&!west)rect(c,'#32849f',px,py,TILE,TILE);
    for(let n=0;n<8;n++){
     const ax=px+Math.floor(randomAt(x,y,n+50)*25),ay=py+Math.floor(randomAt(y,x,n+70)*29);
     rect(c,n%3===0?'#58bdc0':'#389eaf',ax,ay,4+n%5,1);
     if(n%4===0)rect(c,'#76d4c5',ax+2,ay,3,1);
    }
    for(let t=0;t<TILE;t+=4){
     const bank=2+Math.floor(randomAt(x*9+t,y*7,t)*2);
     if(north){rect(c,'#6d6b3f',px+t,py,4,bank+2);rect(c,'#bdd268',px+t,py,4,bank);rect(c,'#67c6b9',px+t,py+bank+2,4,2);}
     if(west){rect(c,'#64633e',px,py+t,bank+2,4);rect(c,'#a4bd59',px,py+t,bank,4);rect(c,'#5dc4b7',px+bank+2,py+t,2,4);}
     if(south){rect(c,'#274f64',px+t,py+TILE-bank-2,4,bank+2);rect(c,'#5b7840',px+t,py+TILE-bank,4,bank);rect(c,'#8bb34e',px+t,py+TILE-1,4,1);}
     if(east){rect(c,'#27536b',px+TILE-bank-2,py+t,bank+2,4);rect(c,'#5a803c',px+TILE-bank,py+t,bank,4);}
    }
    if((x*7+y*3)%5===0){
     rect(c,'#245a57',px+12,py+19,10,4);rect(c,'#488e50',px+11,py+16,12,5);rect(c,'#82bd5b',px+12,py+15,9,3);rect(c,'#a9d36c',px+13,py+15,4,1);
     rect(c,'#a44d79',px+16,py+13,4,4);rect(c,'#f4a4c1',px+15,py+12,5,2);rect(c,'#ffe4ca',px+17,py+11,2,2);
    }
   } else {
    // Leafy tufts sit in organic groups, instead of a regular dusting of dots.
    for(let n=0;n<7;n++){
     const ax=px+Math.floor(randomAt(x,y,n+80)*31),ay=py+Math.floor(randomAt(y,x,n+100)*31),size=3+Math.floor(randomAt(x,y,n+111)*5);
     for(let dy=-size;dy<=size;dy+=2)for(let dx=-size;dx<=size;dx+=2){
      if(dx*dx+dy*dy>size*size||!grassAt(ax+dx,ay+dy))continue;
      const r=randomAt(ax+dx,ay+dy,n);if(r<.34)continue;
      rect(c,r>.8?p.light:p.shade,ax+dx,ay+dy,1,2);if(r>.65)rect(c,p.light,ax+dx+1,ay+dy-1,1,2);
     }
    }
    if(tile===0&&(x*3+y*7)%13===0){
     for(const [ax,ay]of [[px+8,py+19],[px+20,py+24],[px+15,py+11]]){
      rect(c,'#3e7b43',ax,ay,1,5);rect(c,'#427b44',ax-2,ay+3,3,1);
      rect(c,'#8e588f',ax-1,ay-1,3,3);rect(c,'#eab5db',ax-2,ay,5,1);rect(c,'#f2dab1',ax,ay,1,1);
     }
    }
   }
  }
 }

 private tree(c: CanvasRenderingContext2D,x:number,y:number,variant:number) {
  const key=variant%4;
  let sprite=this.treeSprites.get(key);
  if(!sprite){
   sprite=document.createElement('canvas');sprite.width=40;sprite.height=51;
   const brush=sprite.getContext('2d')!;brush.imageSmoothingEnabled=false;
   drawPixelTree(brush,20,47,.65,key===0,true);this.treeSprites.set(key,sprite);
  }
  c.drawImage(sprite,Math.round((x+.5)*TILE)-20,Math.round((y+.5)*TILE)-47);
 }

 private contextEntity() {
  const entities=this.scene.world_view.entities;
  const explicit=entities.find(e=>e.id===(this.focus??this.hover));
  if(explicit)return explicit;
  return entities.filter(e=>Math.hypot(e.position.x-this.displayed.x,e.position.y-this.displayed.y)<=1.1)
   .sort((a,b)=>Math.hypot(a.position.x-this.displayed.x,a.position.y-this.displayed.y)-Math.hypot(b.position.x-this.displayed.x,b.position.y-this.displayed.y))[0]??null;
 }

 private updateContext() {
  const entity=this.contextEntity();
  if(!entity){this.hint.hidden=true;this.hintSignature='';return;}
  const nearby=Math.hypot(entity.position.x-this.displayed.x,entity.position.y-this.displayed.y)<=1.1;
  const name=entity.kind==='mentor'||entity.kind==='guide'?entity.name.split('·').at(-1)!.trim():entity.name.replace(/^公会/,'');
  const signature=`${entity.id}:${nearby}:${entity.locked}`;
  if(signature!==this.hintSignature){
   this.hintSignature=signature;this.hint.replaceChildren();
   const label=document.createElement('span');label.textContent=name;this.hint.append(label);
   if(nearby&&!entity.locked){const key=document.createElement('kbd');key.textContent='E';this.hint.append(key);}
  }
  const w=this.scene.world_view;
  this.hint.style.left=`${Math.max(8,Math.min(92,(entity.position.x+.5)/w.width*100))}%`;
  this.hint.style.top=`${Math.max(7,(entity.position.y-(entity.kind==='mentor'||entity.kind==='guide' ? .95 : 1.2))/w.height*100)}%`;
  this.hint.dataset.entity=entity.id;this.hint.hidden=false;
 }

 private entity(c:CanvasRenderingContext2D,e:Entity) {
  const x=e.position.x*TILE,y=e.position.y*TILE,p=palettes[this.scene.world_view.id]??palettes.guild;
  const done=e.completed,locked=e.locked;
  if(e.kind==='mentor'||e.kind==='guide')drawFarmer(c,x+TILE/2,y+TILE/2,{facing:'down',distance:0,moving:false,mentor:true,scale:1});
  else if(e.kind==='portal') {
   // A carved garden gate with stone footings and a leafy arch.
   rect(c,'#493d4e44',x+1,y+25,34,6);rect(c,'#596260',x+1,y+21,8,7);rect(c,'#8e9480',x+1,y+20,7,3);rect(c,'#c2b998',x+2,y+20,4,1);
   rect(c,'#596260',x+24,y+21,8,7);rect(c,'#8e9480',x+24,y+20,7,3);
   rect(c,'#563c34',x+3,y-11,5,34);rect(c,'#bb8448',x+4,y-10,3,31);rect(c,'#e3b568',x+4,y-10,1,30);
   rect(c,'#563c34',x+25,y-11,5,34);rect(c,'#b98148',x+26,y-10,3,31);
   rect(c,'#604234',x+1,y-15,31,7);rect(c,'#ce9a54',x+2,y-15,29,4);rect(c,'#f0ca7c',x+3,y-15,26,1);
   for(const [ox,oy]of [[0,-16],[6,-19],[12,-18],[23,-18],[28,-13],[1,-6],[28,-3]]){
    rect(c,'#285c40',x+ox,y+oy,6,6);rect(c,'#5d9b43',x+ox,y+oy,5,4);rect(c,'#a6cb61',x+ox+1,y+oy,3,1);
   }
   if(this.scene.progress.portal_open){rect(c,'#e9d688',x+15,y-8,3,7);rect(c,'#fff1b6',x+14,y-6,5,2);}
   else{rect(c,'#654839',x+8,y+12,17,5);rect(c,'#c38c4d',x+8,y+12,17,3);rect(c,'#e8bd74',x+9,y+12,15,1);}
  } else {
   const roof=locked?'#887a82':p.roof;
   // Compact workshop: deeper eaves, visible shingles and separate timber/stone planes.
   rect(c,'#473c4b55',x+3,y+25,33,7);
   rect(c,'#4b4549',x+1,y+24,31,7);rect(c,'#7c8276',x+2,y+24,29,5);rect(c,'#b2b59a',x+3,y+24,28,1);
   for(let bx=4;bx<30;bx+=7)rect(c,'#515b59',x+bx,y+26,1,3);
   rect(c,'#674335',x+2,y-2,29,27);rect(c,'#cb9354',x+4,y-1,23,25);rect(c,'#aa6c43',x+27,y,3,25);
   for(let by=5;by<24;by+=6){rect(c,'#a86f40',x+4,y+by,23,1);rect(c,'#edbd76',x+4,y+by-1,23,1);}
   rect(c,'#edbc74',x+4,y,2,24);rect(c,'#845237',x+25,y,2,24);
   // Chimney precedes the roof so the eave naturally covers its base.
   rect(c,'#57464a',x+24,y-25,6,16);rect(c,'#9a8375',x+25,y-24,4,14);rect(c,'#c8ad8c',x+24,y-26,7,3);
   for(let row=0;row<22;row+=3){
    const inset=Math.max(0,Math.floor((21-row)/3));
    rect(c,'#52383d',x+inset-2,y-23+row,36-inset*2,4);
    rect(c,roof,x+inset-1,y-23+row,34-inset*2,3);
    rect(c,locked?'#b3a596':'#ecaa6a',x+inset,y-23+row,32-inset*2,1);
    for(let sh=3+inset+(row%2?3:0);sh<32-inset;sh+=7)rect(c,'#573a3c99',x+sh,y-22+row,1,2);
   }
   rect(c,'#583b38',x-2,y-1,36,5);rect(c,'#efbd7e',x-1,y-1,34,1);rect(c,'#a06a43',x+2,y+4,29,2);
   // A dark recessed door, clear threshold and warm window light.
   rect(c,'#533e36',x+13,y+7,11,19);rect(c,'#9e623c',x+15,y+8,7,17);rect(c,'#c38a4c',x+16,y+9,2,15);rect(c,'#6d4534',x+20,y+9,1,16);
   rect(c,'#efcf75',x+20,y+17,2,2);rect(c,'#d3b88c',x+12,y+26,13,2);rect(c,'#ebd2a1',x+11,y+28,15,1);
   rect(c,'#665044',x+5,y+8,7,10);rect(c,locked?'#86a3a0':'#f3c96b',x+6,y+9,5,7);rect(c,locked?'#b0c6bb':'#ffe6a0',x+7,y+9,3,3);
   rect(c,'#825b3b',x+8,y+9,1,8);rect(c,'#825b3b',x+6,y+13,5,1);rect(c,'#f0c382',x+4,y+18,9,2);
   // Window-box flowers and a hanging lantern give every destination a lived-in front.
   rect(c,'#765037',x+5,y+20,7,4);rect(c,'#b78049',x+5,y+20,7,1);
   rect(c,'#326c44',x+6,y+18,5,3);rect(c,'#83b54e',x+5,y+17,2,2);rect(c,done?'#f4d676':'#e991a6',x+8,y+16,2,3);
   rect(c,'#664934',x+28,y+5,3,7);rect(c,locked?'#84958b':'#efb957',x+28,y+7,2,3);rect(c,'#f5d995',x+28,y+7,1,1);
   if(e.kind==='rune'||this.scene.world_view.id==='arc12'){
    rect(c,'#786a92',x+14,y-15,7,7);rect(c,'#c1b1d4',x+15,y-14,5,5);rect(c,'#efe0aa',x+17,y-13,1,3);
   }
  }
  if(e.challenge_id&&!done&&!locked){rect(c,'#6a4938',x+15,y-31,3,4);rect(c,'#ffdd87',x+16,y-31,1,3);}
  if(done){rect(c,'#305e43',x+24,y-1,8,10);rect(c,'#80b95c',x+25,y,6,7);rect(c,'#fff2b6',x+26,y+3,2,2);rect(c,'#fff2b6',x+28,y+1,2,3);}
 }

 private draw(t:number) {
  if(this.destroyed)return;
  const dt=Math.min(.05,Math.max(0,(t-this.lastDraw)/1000));this.lastDraw=t;
  if(this.canvas.isConnected&&this.canvas.getBoundingClientRect().width>0&&!document.hidden){
   const target=this.localPosition??this.at,previous=this.displayed;
   let player:Position;
   if(this.localPosition)player={...target};
   else {
    const dx=target.x-previous.x,dy=target.y-previous.y,distance=Math.hypot(dx,dy),step=3*dt;
    player=distance<=step||distance>3?{...target}:{x:previous.x+dx/distance*step,y:previous.y+dy/distance*step};
   }
   const dx=player.x-previous.x,dy=player.y-previous.y,distance=Math.hypot(dx,dy);
   if(distance>.0001&&distance<2){
    this.stride+=distance*TILE;this.movedUntil=t+55;
    if(Math.abs(dx)>Math.abs(dy)+.0001)this.facing=dx<0?'left':'right';
    else if(Math.abs(dy)>.0001)this.facing=dy<0?'up':'down';
   }
   this.displayed=player;
   this.canvas.dataset.playerX=String(player.x);this.canvas.dataset.playerY=String(player.y);
   this.canvas.dataset.facing=this.facing;this.canvas.dataset.walkDistance=this.stride.toFixed(3);
   const moving=t<this.movedUntil;this.canvas.dataset.moving=String(moving);
   const c=this.ctx,w=this.scene.world_view;
   c.clearRect(0,0,this.canvas.width,this.canvas.height);c.drawImage(this.ground,0,0);
   const objects:{y:number;paint:()=>void}[]=[];
   for(let y=0;y<w.height;y++)for(let x=0;x<w.width;x++)if(w.tiles[y][x]===1)objects.push({y,paint:()=>this.tree(c,x,y,x*11+y*7)});
   for(const e of w.entities)objects.push({y:e.position.y,paint:()=>this.entity(c,e)});
   objects.push({y:player.y,paint:()=>drawFarmer(c,(player.x+.5)*TILE,(player.y+.5)*TILE,{facing:this.facing,distance:this.stride,moving:moving&&!this.reduced,scale:1})});
   objects.sort((a,b)=>a.y-b.y).forEach(o=>o.paint());
   this.updateContext();
  }
  this.frame=requestAnimationFrame(time=>this.draw(time));
 }

 destroy() {this.destroyed=true;cancelAnimationFrame(this.frame);this.events.abort();this.viewport.replaceWith(this.canvas);}
}
