import { translateText } from './i18n';
import './pixel-world.css';
import { drawFarmer, type FarmerFacing } from './farmer-sprite';
import { drawResident } from './resident-sprite';
import { drawPixelTree } from './farm-art';
import { regionTheme, drawRegionFloor, drawRegionFurniture, drawRegionBoundary, drawRegionObstacle, drawRegionStation } from './region-themes';
import type { Entity, Position, WorldScene } from './types';

const TILE = 32;
// Enlarge indoor sprites around their planted feet, without changing world geometry.
const ACTOR_SCALE = 1.25;
const ACTOR_HEIGHT = 36 * ACTOR_SCALE / TILE;
const ACTOR_TARGET_WIDTH = .85 * ACTOR_SCALE;
const ACTOR_HINT_OFFSET = ACTOR_HEIGHT - .5 + .25;
const preview: WorldScene = {
 run_id: 'farm-preview', actor: 'human',
 world_view: { id: 'guild', name: '农场公会', width: 16, height: 12, player: {x: 7,y: 9}, facing: 'up',
  tiles: Array.from({length: 12}, (_, y) => Array.from({length: 16}, (_, x) => x === 0 || y === 0 || x === 15 || y === 11 ? 1 : x >= 6 && x <= 8 || y === 4 || y === 8 ? 3 : 0)),
  entities: [{id: 'mentor',kind: 'mentor',name: '艾琳',position: {x:7,y:5},challenge_id:null,completed:false}, {id:'guild_portal',kind:'portal',name:'归途',position:{x:7,y:2},challenge_id:null,completed:false}] },
 progress: {inventory: [],completed: [],quest_started: false,portal_open: false},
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
 private lastInteractionHint = '';
 private frame = 0;
 private destroyed = false;
 private hover: string | null = null;
 private ctx: CanvasRenderingContext2D;
 private ground = document.createElement('canvas');
 private signature = '';
 private treeSprites = new Map<string,HTMLCanvasElement>();
 private exit: Position | null = null;
 private exitButton: HTMLButtonElement;
 private exitHover = false;
 private viewport: HTMLDivElement;
 private labels: HTMLDivElement;
 private hint: HTMLDivElement;
 private events = new AbortController();
 private reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
 onEntity: (id: string) => void = () => {};
 onTile: (position: Position) => void = () => {};
 onMove: (dx: number,dy: number) => void = () => {};
 onInteract: () => void = () => {};
 onExit: () => void = () => {};
 onContextChange: (hint: string) => void = () => {};

 constructor(private canvas: HTMLCanvasElement) {
  this.ctx = canvas.getContext('2d')!;
  this.viewport = document.createElement('div');this.viewport.className = 'world-viewport pixel-world';
  canvas.replaceWith(this.viewport);this.viewport.append(canvas);
  canvas.dataset.renderer = 'pixel';canvas.setAttribute('aria-label',translateText('2D 农场区域地图。WASD 或方向键移动，E 交互；点击地点自动走近。'));
  this.labels = document.createElement('div');this.labels.className = 'pixel-world-labels';
  this.labels.setAttribute('aria-label',translateText('地图地点'));this.viewport.append(this.labels);
  this.hint = document.createElement('div');this.hint.className = 'pixel-world-hint';this.hint.hidden = true;this.hint.setAttribute('role','status');this.hint.setAttribute('aria-live','polite');this.hint.setAttribute('aria-atomic','true');this.viewport.append(this.hint);
  this.exitButton=document.createElement('button');this.exitButton.type='button';this.exitButton.className='pixel-region-exit';this.exitButton.dataset.regionExit='';this.exitButton.setAttribute('aria-label',translateText('走到南侧出口，靠近后按 E 出门'));this.exitButton.hidden=true;this.viewport.append(this.exitButton);
  const signal = this.events.signal;
  this.exitButton.addEventListener('click',()=>{this.canvas.focus({preventScroll:true});this.onExit();},{signal});
  for(const event of ['pointerenter','focus'])this.exitButton.addEventListener(event,()=>{this.exitHover=true;this.updateContext();},{signal});
  for(const event of ['pointerleave','blur'])this.exitButton.addEventListener(event,()=>{this.exitHover=false;this.updateContext();},{signal});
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
 get exitNearby(): boolean { return !!this.exit&&Math.hypot(this.exit.x-this.displayed.x,this.exit.y-this.displayed.y)<.8; }
 get interactionHint(): string {
  if(this.exitNearby)return '出门';
  const entity=this.contextEntity();
  return entity&&!entity.locked&&this.entityNearby(entity)?this.entityAction(entity):'交互';
 }
 setExit(position:Position|null) {
  this.exit=position?{...position}:null;this.exitButton.hidden=!position;
  if(position){const w=this.scene.world_view;this.exitButton.style.left=`${(position.x+.5)/w.width*100}%`;this.exitButton.style.top=`${(position.y+.5)/w.height*100}%`;this.exitButton.style.width=`${1.4/w.width*100}%`;this.exitButton.style.height=`${.9/w.height*100}%`;}
  else this.exitHover=false;
  this.updateContext();
 }
 setLocalPosition(position: Position | null) {
  this.localPosition = position && Number.isFinite(position.x) && Number.isFinite(position.y) ? {...position} : null;
 }
 movement(dx: number,dy: number) { return {dx,dy}; }
 lookAt(_x: number,_y: number,_height?: number) { /* The whole map is always visible. */ }

 set(scene: WorldScene) {
  const changed = this.scene.run_id !== scene.run_id || this.scene.world_view.id !== scene.world_view.id;
  this.at = {...(scene.world_view.walk_position ?? scene.world_view.player)};
  if(changed) {this.localPosition=null;this.displayed={...this.at};this.stride=0;this.movedUntil=0;this.hover=null;this.focus=null;}
  // Interactions and pause acknowledgements do not turn a standing character.
  // Initialise from saved orientation, then let actual travel set the pose.
  if(changed||!this.lastDraw||Math.hypot(this.at.x-this.displayed.x,this.at.y-this.displayed.y)>2)this.facing=(['up','down','left','right'].includes(scene.world_view.facing)?scene.world_view.facing:'down') as FarmerFacing;
  const order = scene.world_view.quest_order ?? [];
  this.scene = {...scene,world_view:{...scene.world_view,entities:scene.world_view.entities.map(e => ({...e,locked:e.locked || !!e.challenge_id && order.slice(0,Math.max(0,order.indexOf(e.challenge_id))).some(id => !scene.progress.completed.includes(id))}))}};
  const w = this.scene.world_view;
  if(this.canvas.width !== w.width*TILE)this.canvas.width=w.width*TILE;
  if(this.canvas.height !== w.height*TILE)this.canvas.height=w.height*TILE;
  this.ctx.imageSmoothingEnabled = false;
  this.viewport.style.aspectRatio = `${w.width}/${w.height}`;
  this.viewport.style.setProperty('--world-aspect',String(w.width/w.height));
  this.canvas.dataset.serverX=String(this.at.x);this.canvas.dataset.serverY=String(this.at.y);
  this.canvas.dataset.world = w.id;
  this.viewport.dataset.region=w.id;this.viewport.style.setProperty('--region-accent',regionTheme(w.id).accent);
  const signature = JSON.stringify([w.id,w.tiles]);
  if(signature !== this.signature) {this.signature = signature;this.drawGround();}
  this.syncLabels();this.setExit(this.exit);
 }

 private point(e: MouseEvent): Position {
  const r = this.canvas.getBoundingClientRect();
  return {x:(e.clientX-r.left)/r.width*this.scene.world_view.width,y:(e.clientY-r.top)/r.height*this.scene.world_view.height};
 }
 private entityAt(p: Position) {
  return this.scene.world_view.entities.find(e => {
   const person=e.kind==='mentor'||e.kind==='guide';
   return Math.abs(e.position.x+.5-p.x)<(person ? ACTOR_TARGET_WIDTH/2 : .56)&&p.y>=e.position.y+(person?.5-ACTOR_HEIGHT:e.kind==='portal'?-.5:-.84)&&p.y<=e.position.y+.78;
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
   const person=e.kind==='mentor'||e.kind==='guide',targetHeight=person?ACTOR_HEIGHT+.275:e.kind==='portal'?1.25:1.6;
   b.style.left=`${(e.position.x+.5)/width*100}%`;b.style.top=`${(e.position.y+.775-targetHeight/2)/height*100}%`;
   b.style.width=`${(person ? ACTOR_TARGET_WIDTH : 1.1)/width*100}%`;b.style.height=`${targetHeight/height*100}%`;
   b.textContent=translateText('');
   b.setAttribute('aria-label',translateText(`${e.name}${e.completed?'，已完成':''}${e.locked?'，尚未解锁':`，点击走近，按 E ${this.entityAction(e)}`}`));
  }
  old.forEach(b=>b.remove());this.updateContext();
 }

 private drawGround() {
  const w=this.scene.world_view,p=regionTheme(w.id);
  this.ground.width=w.width*TILE;this.ground.height=w.height*TILE;
  const c=this.ground.getContext('2d')!;c.imageSmoothingEnabled=false;
  const tileAt=(x:number,y:number)=>w.tiles[y]?.[x];
  // First lay continuous surfaces; details and banks are drawn only at exposed edges.
  for(let y=0;y<w.height;y++)for(let x=0;x<w.width;x++) {
   const tile=tileAt(x,y),px=x*TILE,py=y*TILE;
   rect(c,tile===3?p.path:tile===2?p.water:p.grass,px,py,TILE,TILE);
  }
  const grassAt=(px:number,py:number)=>{const tile=tileAt(Math.floor(px/TILE),Math.floor(py/TILE));return tile===0||tile===1;};
  for(let y=0;y<w.height;y++)for(let x=0;x<w.width;x++) {
   const tile=tileAt(x,y),px=x*TILE,py=y*TILE;
   if(tile===3) {
    // Fine earth grain stays subtle while a few pebbles catch the sun.
    for(let n=0;n<20;n++){
     const ax=px+Math.floor(randomAt(x,y,n+150)*TILE),ay=py+Math.floor(randomAt(y,x,n+250)*TILE);
     rect(c,n%3===0?p.pathLight:p.pathShade,ax,ay,1,1);
    }
    for(let n=0;n<4;n++){
     const ax=px+Math.floor(randomAt(x,y,n)*30),ay=py+Math.floor(randomAt(y,x,n+43)*30);
     rect(c,n%4===0?p.pathShade:p.pathLight,ax,ay,n%3===0?3:2,1);
     if(n%5===0)rect(c,p.pathLight,ax,ay-1,2,1);
    }
    const edge=(dx:number,dy:number)=>{const neighbor=tileAt(x+dx,y+dy);return neighbor!==3&&neighbor!==2;};
    for(let t=0;t<TILE;t+=3){
     const bite=1+Math.floor(randomAt(x*11+t,y*7,t)*3),rim=p.pathShade;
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
    if(drawRegionFurniture(c,w.id,w.tiles,x,y))continue;
    const north=tileAt(x,y-1)!==2,south=tileAt(x,y+1)!==2,west=tileAt(x-1,y)!==2,east=tileAt(x+1,y)!==2;
    if(!north&&!west)rect(c,p.water,px,py,TILE,TILE);
    for(let n=0;n<8;n++){
     const ax=px+Math.floor(randomAt(x,y,n+50)*25),ay=py+Math.floor(randomAt(y,x,n+70)*29);
     rect(c,n%3===0?p.waterLight:p.water,ax,ay,4+n%5,1);
     if(n%4===0)rect(c,p.waterLight,ax+2,ay,3,1);
    }
    for(let t=0;t<TILE;t+=4){
     const bank=2+Math.floor(randomAt(x*9+t,y*7,t)*2);
     if(north){rect(c,p.shade,px+t,py,4,bank+2);rect(c,p.light,px+t,py,4,bank);rect(c,p.waterLight,px+t,py+bank+2,4,2);}
     if(west){rect(c,p.shade,px,py+t,bank+2,4);rect(c,p.light,px,py+t,bank,4);rect(c,p.waterLight,px+bank+2,py+t,2,4);}
     if(south){rect(c,'#274f64',px+t,py+TILE-bank-2,4,bank+2);rect(c,p.shade,px+t,py+TILE-bank,4,bank);rect(c,p.light,px+t,py+TILE-1,4,1);}
     if(east){rect(c,'#27536b',px+TILE-bank-2,py+t,bank+2,4);rect(c,p.shade,px+TILE-bank,py+t,bank,4);}
    }
    if(['guild','arc12','livecodebench','webarena','osworld'].includes(w.id)&&(x*7+y*3)%5===0){
     rect(c,'#245a57',px+12,py+19,10,4);rect(c,'#488e50',px+11,py+16,12,5);rect(c,'#82bd5b',px+12,py+15,9,3);rect(c,'#a9d36c',px+13,py+15,4,1);
     rect(c,'#a44d79',px+16,py+13,4,4);rect(c,'#f4a4c1',px+15,py+12,5,2);rect(c,'#ffe4ca',px+17,py+11,2,2);
    }
   } else if(p.floor==='meadow'||p.floor==='mosaic') {
    // Leafy tufts sit in organic groups, instead of a regular dusting of dots.
    for(let n=0;n<3;n++){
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
  drawRegionFloor(c,w.id,w.tiles);
 }

 private tree(c: CanvasRenderingContext2D,x:number,y:number,variant:number) {
  const world=this.scene.world_view,id=world.id,border=x===0||y===0||x===world.width-1||y===world.height-1;
  const key=`${id}:${border?`${x}:${y}:${world.width}:${world.height}`:variant%12}`;
  let sprite=this.treeSprites.get(key);
  if(!sprite){
   sprite=document.createElement('canvas');sprite.width=48;sprite.height=72;
   const brush=sprite.getContext('2d')!;brush.imageSmoothingEnabled=false;
   brush.translate(8,36);
   brush.save();brush.translate(-x*TILE,-y*TILE);
   const boundary=drawRegionBoundary(brush,id,world.tiles,x,y);brush.restore();
   if(!boundary&&!drawRegionObstacle(brush,id,0,0,variant%12))drawPixelTree(brush,16,16,.65,variant%4===0,true);
   this.treeSprites.set(key,sprite);
  }
  c.drawImage(sprite,Math.round(x*TILE)-8,Math.round(y*TILE)-36);
 }

 private entityNearby(entity: Entity) {
  return Math.hypot(entity.position.x-this.displayed.x,entity.position.y-this.displayed.y)<=1.1;
 }

 private entityAction(entity: Entity): string {
  return entity.kind==='mentor'||entity.kind==='guide'?'交谈':entity.challenge_id?'打开工作台':'交互';
 }

 private contextEntity() {
  const entities=this.scene.world_view.entities;
  const explicit=entities.find(e=>e.id===(this.focus??this.hover));
  if(explicit&&this.entityNearby(explicit))return explicit;
  return entities.filter(e=>this.entityNearby(e))
   .sort((a,b)=>Math.hypot(a.position.x-this.displayed.x,a.position.y-this.displayed.y)-Math.hypot(b.position.x-this.displayed.x,b.position.y-this.displayed.y))[0]??explicit??null;
 }

 private updateContext() {
  const interactionHint=this.interactionHint;
  if(interactionHint!==this.lastInteractionHint){this.lastInteractionHint=interactionHint;this.onContextChange(interactionHint);}
  const entity=this.contextEntity(),nearby=!!entity&&this.entityNearby(entity);
  if(this.exit&&(this.exitNearby||this.exitHover&&!nearby)){
   const close=this.exitNearby,signature=`region-exit:${close}`;
   if(this.hintSignature!==signature){
    this.hintSignature=signature;this.hint.replaceChildren();
    if(close){const key=document.createElement('kbd');key.textContent=translateText('E');this.hint.append(key);}
    const label=document.createElement('span');label.textContent=translateText(close?'出门':'出口');this.hint.append(label);
   }
   const w=this.scene.world_view;this.hint.style.left=`${(this.exit.x+.5)/w.width*100}%`;this.hint.style.top=`${(this.exit.y-.75)/w.height*100}%`;this.hint.dataset.entity='region-exit';this.hint.hidden=false;return;
  }
  if(!entity){this.hint.hidden=true;this.hintSignature='';return;}
  const name=entity.kind==='mentor'||entity.kind==='guide'?entity.name.split('·').at(-1)!.trim():entity.name.replace(/^公会/,'');
  const signature=`${entity.id}:${nearby}:${entity.locked}`;
  if(signature!==this.hintSignature){
   this.hintSignature=signature;this.hint.replaceChildren();
   if(nearby&&!entity.locked){const key=document.createElement('kbd');key.textContent=translateText('E');this.hint.append(key);}
   const label=document.createElement('span');label.textContent=translateText(nearby?(entity.locked?'尚未解锁':this.entityAction(entity)):name);this.hint.append(label);
  }
  const w=this.scene.world_view;
  this.hint.style.left=`${Math.max(8,Math.min(92,(entity.position.x+.5)/w.width*100))}%`;
  this.hint.style.top=`${Math.max(7,(entity.position.y-(entity.kind==='mentor'||entity.kind==='guide' ? ACTOR_HINT_OFFSET : 1.2))/w.height*100)}%`;
  this.hint.dataset.entity=entity.id;this.hint.hidden=false;
 }

 private entity(c:CanvasRenderingContext2D,e:Entity,time:number) {
  const x=e.position.x*TILE,y=e.position.y*TILE;
  const done=e.completed,locked=e.locked;
  if(e.kind==='mentor'||e.kind==='guide'){
   const dx=this.displayed.x-e.position.x,dy=this.displayed.y-e.position.y;
   const facing:FarmerFacing=Math.abs(dx)+Math.abs(dy)>5?'down':Math.abs(dx)>Math.abs(dy)?dx<0?'left':'right':dy<0?'up':'down';
   c.save();c.translate(x+TILE/2,y+TILE/2);c.scale(ACTOR_SCALE,ACTOR_SCALE);
   drawResident(c,0,0,this.scene.world_view.id,this.reduced?0:time,facing);c.restore();
  }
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
   drawRegionStation(c,this.scene.world_view.id,e,x,y);
  }
  if(e.challenge_id&&!done&&!locked){rect(c,'#6a4938',x+15,y-31,3,4);rect(c,'#ffdd87',x+16,y-31,1,3);}
  if(done){rect(c,'#305e43',x+24,y-1,8,10);rect(c,'#80b95c',x+25,y,6,7);rect(c,'#fff2b6',x+26,y+3,2,2);rect(c,'#fff2b6',x+28,y+1,2,3);}
 }

 private drawExit(c:CanvasRenderingContext2D) {
  if(!this.exit)return;
  const x=(this.exit.x+.5)*TILE,y=(this.exit.y+.5)*TILE;
  rect(c,'#4d4b3c33',x-19,y-9,38,18);rect(c,'#75543b',x-17,y-10,34,17);rect(c,'#cc9f61',x-16,y-9,32,15);rect(c,'#e9c185',x-15,y-8,30,1);
  for(let row=0;row<3;row++)rect(c,'#a67e4b',x-15,y-4+row*5,30,1);
  rect(c,'#fbebba',x-1,y-5,3,7);rect(c,'#fbebba',x-5,y-1,11,2);rect(c,'#fbebba',x-3,y+1,7,2);rect(c,'#fbebba',x-1,y+3,3,2);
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
    // Preserve the current facing axis near a diagonal. Prediction corrections
    // can otherwise alternate front and side sprites on consecutive frames.
    const ax=Math.abs(dx),ay=Math.abs(dy),side=this.facing==='left'||this.facing==='right';
    const horizontal=ax>ay*1.2||ay<.0001,vertical=ay>ax*1.2||ax<.0001;
    this.facing=horizontal||!vertical&&side?(dx<0?'left':'right'):(dy<0?'up':'down');
   }
   this.displayed=player;
   this.canvas.dataset.playerX=String(player.x);this.canvas.dataset.playerY=String(player.y);
   this.canvas.dataset.facing=this.facing;this.canvas.dataset.walkDistance=this.stride.toFixed(3);
   const moving=t<this.movedUntil;this.canvas.dataset.moving=String(moving);
   const c=this.ctx,w=this.scene.world_view;
   c.clearRect(0,0,this.canvas.width,this.canvas.height);c.drawImage(this.ground,0,0);this.drawExit(c);
   const objects:{y:number;paint:()=>void}[]=[];
   for(let y=0;y<w.height;y++)for(let x=0;x<w.width;x++)if(w.tiles[y][x]===1){
    // A visual gap frames the return path; authoritative border collision is unchanged.
    if(this.exit&&y===w.height-1&&Math.abs(x-this.exit.x)<.75)continue;
    objects.push({y,paint:()=>this.tree(c,x,y,x*11+y*7)});
   }
   for(const e of w.entities)objects.push({y:e.position.y,paint:()=>this.entity(c,e,t)});
   objects.push({y:player.y,paint:()=>drawFarmer(c,(player.x+.5)*TILE,(player.y+.5)*TILE,{facing:this.facing,distance:this.stride,moving:moving&&!this.reduced,scale:ACTOR_SCALE})});
   objects.sort((a,b)=>a.y-b.y).forEach(o=>o.paint());
   this.updateContext();
  }
  this.frame=requestAnimationFrame(time=>this.draw(time));
 }

 destroy() {this.destroyed=true;cancelAnimationFrame(this.frame);this.events.abort();this.viewport.replaceWith(this.canvas);}
}
