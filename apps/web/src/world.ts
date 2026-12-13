import { drawCharacter } from './characters';
import { translateText } from './i18n';
import { courtyardReady, courtyardLights, drawCourtyard } from './courtyard';
import { drawExpedition, expeditionReady, regionColor } from './expedition';
import { drawFlower } from './garden-art';
import { drawPastoral } from './pastoral';
import { voyageBoatPosition } from './lake-voyage';
import type { Entity, WorldScene, Position } from './types';

const T = 32, W = 512, H = 384;
// The workshop's ridge rises into the bottom of Nova's tile.
function entityLift(entity: Entity) {
  return entity.kind === 'engineer' ? 10 : 0;
}
const people = new Set(['mentor', 'merchant', 'engineer']);
function facing(from: Position, to: Position) {
  const dx = to.x - from.x, dy = to.y - from.y;
  if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? 'left' : 'right';
  return dy < 0 ? 'up' : 'down';
}

export function walkable(world: WorldScene['world_view'], x: number, y: number) {
  const tile = world.tiles[y]?.[x];
  return tile != null && tile !== 1 && tile !== 2 && !world.entities.some(e => e.position.x === x && e.position.y === y);
}

// The simulation requires an adjacent tile. Offer the conversation one step
// earlier if the player can walk that last step, including diagonal approaches.
export function nearbyEntity(world: WorldScene['world_view'], available?: (e: Entity) => boolean) {
  const {player, entities} = world;
  let approach: Entity | undefined;
  for (const entity of entities) {
    const dx = entity.position.x - player.x, dy = entity.position.y - player.y;
    const distance = Math.abs(dx) + Math.abs(dy);
    if (distance > 2 || (available && !available(entity))) continue;
    if (distance === 1) return entity;
    if (distance !== 2 || !people.has(entity.kind)) continue;
    if ((dx && walkable(world, player.x + Math.sign(dx), player.y)) ||
        (dy && walkable(world, player.x, player.y + Math.sign(dy)))) {
      approach ??= entity;
    }
  }
  return approach;
}
export class WorldRenderer {
 private ctx: CanvasRenderingContext2D;
 private scene = document.createElement('canvas');
 private sc: CanvasRenderingContext2D;
 private o: WorldScene | null = null;
 public suspended = false;
 private at: Position = { x: 7, y: 9 };
 private companionAt:Position|null=null;
 private last = 0;
 private hovered: string | null = null;
 private prompted?: string;
 private turn?: string;
 private motion = matchMedia('(prefers-reduced-motion: reduce)');
 private reduced = this.motion.matches;
 private stillFrame = '';
 destination?: string;
 route: Position[] = [];
 garden: { blooms: number; favorite: number } | null = null;
 onGarden: (() => void) | null = null;
 private destroyed = false;
 onEntity: (id: string) => void = () => {};
 onTile: (p: Position) => void = () => {};
 onCompanion:()=>void=()=>{};
 onVoyage:()=>void=()=>{};
 constructor(private canvas: HTMLCanvasElement) {
  canvas.width = W * 2; canvas.height = H * 2;
  this.ctx = canvas.getContext('2d')!;
  this.scene.width = W; this.scene.height = H; this.sc = this.scene.getContext('2d')!;
  canvas.addEventListener('pointermove', e => { const p = this.point(e); this.hovered = this.o?.world_view.entities.find(n => n.position.x === p.x && n.position.y === p.y)?.id ?? null; canvas.style.cursor = this.hovered||this.friendHit(e)||this.voyageHit(e)||this.pondHit(p) ? 'pointer' : 'crosshair'; });
  canvas.addEventListener('pointerleave', () => this.hovered = null);
  canvas.addEventListener('click', e => {
   if (this.friendHit(e)) return this.onCompanion();
   if (this.voyageHit(e)) return this.onVoyage();
   const p = this.point(e);
   if (this.pondHit(p)) return this.onGarden?.();
   const n = this.o?.world_view.entities.find(n => n.position.x === p.x && n.position.y === p.y);
   if (n) this.onEntity(n.id);
   else this.onTile(p);
  });
  requestAnimationFrame(t => this.draw(t));
 }
 private pondHit(p: Position) {
  return this.onGarden && this.o?.world_view.id === 'guild' && this.o.world_view.tiles[p.y]?.[p.x] === 2;
 }
 private point(e: PointerEvent | MouseEvent): Position {
  const r = this.canvas.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width * W;
  const y = (e.clientY - r.top) / r.height * H;
  // Include the arch and the jewel above the portal's walkable approach.
  if (this.o && !this.o.world_view.camp) {
   const portal = this.o.world_view.entities.find(n => n.kind === 'portal');
   if (portal && Math.abs(x - (portal.position.x * T + 16)) <= 22 &&
       Math.abs(y - portal.position.y * T) <= 27) return portal.position;
   const target = this.o.world_view.entities.find(n => n.id === this.destination);
   if (target && Math.abs(x - (target.position.x*T + 16)) <= 10 &&
       Math.abs(y - (target.position.y*T - 10 - entityLift(target))) <= 12) return target.position;
   const nova = this.o.world_view.entities.find(n => n.kind === 'engineer');
   if (nova && Math.abs(x - (nova.position.x * T + 16)) <= 11 &&
       Math.abs(y - (nova.position.y * T + 16 - entityLift(nova))) <= 19) return nova.position;
  }
  // The floating quest marker extends into the tile above the mentor.
  if (this.o && !this.o.world_view.camp && !this.o.progress.quest_started) {
   const mentor = this.o.world_view.entities.find(n => n.kind === 'mentor' && !n.completed);
   if (mentor && Math.abs(x - (mentor.position.x * T + 16)) <= 9 &&
       Math.abs(y - (mentor.position.y * T - 10)) <= 10) return mentor.position;
  }
  return { x: Math.floor(x / T), y: Math.floor(y / T) };
 }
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
 set(o: WorldScene) {
  // A local turn survives dialogue and pause updates on the same tile.
  const previous = this.o?.world_view.player;
  const player = o.world_view.player;
  if (this.o?.run_id !== o.run_id || this.o.actor !== o.actor ||
      previous?.x !== player.x || previous.y !== player.y || o.seq === 0) {
   this.turn = undefined;
  }
  if (!this.o || this.o.run_id !== o.run_id) {
   this.at = { ...o.world_view.player };
   this.companionAt = null;
  }
  this.o = o;
  this.stillFrame = '';
 }
 face(target: Position) {
  if (!this.o) return;
  this.turn = facing(this.o.world_view.player, target);
  this.stillFrame = '';
 }
 // Use the sprite's map coordinates so the prompt stays attached on resize.
 positionPrompt(button: HTMLButtonElement, entity?: Entity) {
  this.prompted = entity?.id;
  button.hidden = !entity;
  if (!entity || !this.o) return;
  button.dataset.entity = entity.id;
  const {x, y} = entity.position;
  const player = this.o.world_view.player;
  // Keep the tile occupied by the player clear, even on the portal's north edge.
  const side = entity.kind === 'portal' && player.y > y;
  const below = entity.kind === 'portal' || player.y < y;
  button.dataset.placement = side ? 'right' : below ? 'below' : 'above';
  button.style.left = (x + (side ? 1.5 : .5)) * T / W * 100 + '%';
  const top = (y * T - entityLift(entity)) / H * 100;
  button.style.setProperty('--normal-y', top + (side ? .25 : below ? 1 : 0) * T / H * 100 + '%');
  button.style.setProperty('--sprite-y', top + .5 * T / H * 100 + '%');
  // On tiny maps edge rows lack space for the full-height touch target.
  const nearEdge = below ? y >= 8 : y < 5;
  if (entity.kind === 'mentor' && this.o.world_view.id === 'guild') {
   // Leave the portal above Eileen tappable even on the smallest screens.
   button.dataset.compact = player.x > x ? 'left' : 'right';
  } else if (entity.kind !== 'portal' && nearEdge) {
   button.dataset.compact = player.x !== x ? 'below' : x < this.o.world_view.width / 2 ? 'right' : 'left';
  } else delete button.dataset.compact;
 }
 destroy() { this.destroyed = true; }
 private rect(x: number, y: number, w: number, h: number, color: string) { this.sc.fillStyle = color; this.sc.fillRect(Math.round(x), Math.round(y), w, h); }
 private diamond(x: number, y: number, size: number, color: string) { const c = this.sc; c.fillStyle = color; c.beginPath(); c.moveTo(x, y-size); c.lineTo(x+size,y); c.lineTo(x,y+size); c.lineTo(x-size,y); c.fill(); }
 private portal(x: number, y: number, t: number, open: boolean) {
  const c = this.sc;
  const light = open ? '#a1ffce' : '#e9dcff';
  const dark = '#141837', stone = '#3b4980', gold = '#ffca67';
  const halo = c.createRadialGradient(x,y-8,8,x,y-8,46);
  halo.addColorStop(0,open?'#15faca9c':'#8462ffbb');
  halo.addColorStop(1,'transparent');
  c.fillStyle=halo;
  c.fillRect(x-46,y-54,92,92);
  this.rect(x - 29, y + 12, 59, 5, '#19123b85');
  for (let i = 0; i < 3; i++) {
   const w = 27 - i * 3, top = y + 11 - i * 4;
   this.rect(x - w, top, w * 2 + 1, 4, '#1e234a');
   this.rect(x - w, top, w * 2 + 1, 2, '#7c88bf');
   this.rect(x - 8, top, 17, 2, open ? '#4abdb7' : '#6253ac');
   for(const side of [-1,1]) this.rect(x+side*9, top, 1, 3, gold);
  }
  const energy = c.createRadialGradient(x, y - 8, 0, x, y - 8, 22);
  energy.addColorStop(0, open ? '#ebffbd' : '#dec7ff');
  energy.addColorStop(.58, open ? '#30e2af' : '#885cf5');
  energy.addColorStop(1, open ? '#1d766f' : '#271869');
  c.fillStyle = energy;
  c.fillRect(x - 13, y - 23, 27, 26);
  c.fillRect(x - 8, y - 28, 17, 5);
  // A star and a pair of curved trails echo the spiral on the quest icon.
  for (let i = 0; i < 32; i++) {
   const a = i * .12 + t / 4200, r = 4 + i * .28;
   const dx = Math.cos(a) * r, dy = Math.sin(a) * r;
   for (const s of [-1, 1]) {
    this.rect(x + s * dx, y - 11 + s * dy, 1, 1, i < 19 ? light : '#ffffff88');
   }
  }
  this.diamond(x, y - 11, 3, '#fff9ce');
  this.rect(x, y - 15, 1, 9, '#fffbe8');
  this.rect(x - 3, y - 11, 7, 1, '#ffffff');
  // Matched capitals and stepped voussoirs frame the animated aperture.
  for (const sign of [-1, 1]) {
   const px = x + sign * 18;
   this.rect(px - 5, y - 22, 11, 27, dark);
   this.rect(px - 4, y - 21, 8, 25, stone);
   this.rect(px - 4, y - 21, 2, 25, '#8994bd');
   this.rect(px, y - 19, 1, 19, '#c39655');
   this.rect(px - sign * 5, y - 21, 1, 23, light);
   for (const [dx, dy] of [[18, -22], [15, -27], [11, -31], [6, -34], [18, 1]]) {
    const bx = x + sign * dx, by = y + dy;
    this.rect(bx - 6, by - 4, 13, 8, dark);
    this.rect(bx - 5, by - 3, 11, 5, stone);
    this.rect(bx - 5, by - 3, 10, 2, dx === 18 ? gold : '#839cd5');
    this.rect(bx - 4, by - 3, 4, 1, dx === 18 ? '#fff8cb' : '#ceddff');
    this.rect(bx - 4, by + 2, 9, 1, '#b17642');
   }
   this.diamond(px, y - 10, 4, dark);
   this.diamond(px, y - 10, 2, gold);
   this.rect(px, y - 11, 1, 2, '#fffad4');
   this.diamond(x+sign*12,y-31,3,gold);
   this.diamond(x+sign*12,y-31,2,'#1075a5');
  }
  this.diamond(x, y - 35, 10, dark);
  this.diamond(x, y - 35, 8, gold);
  this.diamond(x, y - 35, 6, open ? '#17a996' : '#6a52c5');
  this.diamond(x, y - 36, 3, light);
  for (let i = 0; i < 12; i++) {
   const angle = i * Math.PI / 6 + (this.reduced ? 0 : t / 1300);
   const px = x + Math.sin(angle) * 10, py = y - 11 + Math.cos(angle) * 12;
   this.rect(px, py, i % 3 ? 1 : 2, 2, i % 3 ? light : '#fffbdc');
  }
 }
 private draw(t: number) {
  if(this.destroyed)return;
  requestAnimationFrame(n=>this.draw(n));
  if(this.suspended || t-this.last<30 || this.canvas.closest('[inert]'))return;
  this.reduced = this.motion.matches || document.documentElement.classList.contains('quiet');
  const regional=!!this.o?.world_view.quest_order?.length;
  if (this.reduced && !this.o?.world_view.camp) {
   // A quiet courtyard needs repainting only after input, a move or an unlock.
   const frame = [this.o?.run_id, this.hovered, this.prompted, this.route.length, this.garden?.blooms, this.garden?.favorite, this.destination, regional ? expeditionReady() : courtyardReady()].join(':');
   if (this.stillFrame === frame) return;
   this.stillFrame = frame;
  } else this.stillFrame = '';
  const dt=Math.min(1,(t-this.last)/95);this.last=t;
  const c=this.sc; c.clearRect(0,0,W,H);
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
  if(this.reduced)t=0;
  const accent = regional ? regionColor(this.o!.world_view.id) : '#ffcf79';
  const tiles=this.o?.world_view.tiles;
  if(!regional) {
   drawCourtyard(this.ctx,tiles);
   courtyardLights(c,t);
   if (this.o?.world_view.id === 'guild' && this.garden?.blooms) {
    const { blooms, favorite } = this.garden;
    const beds = [[110,214], [86,218], [133,218], [57,257], [165,289], [113,332]];
    const order = [favorite, ...Array.from({length: blooms}, (_, i) => i).filter(i => i !== favorite)];
    order.forEach((id, i) => drawFlower(c, id, beds[i][0], beds[i][1], i === 0 ? 23 : 18));
   }
  } else {
   drawExpedition(this.ctx, this.o!.world_view);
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
  }
  for (const p of this.route) {
   this.diamond(p.x*T+16, p.y*T+16, 4, '#59432ba8');
   this.diamond(p.x*T+16, p.y*T+16, 2.5, '#ffe5a6');
  }
  const entities=this.o?.world_view.entities??[{id:'guild_portal',kind:'portal',position:{x:7,y:2},name:'公会传送门',challenge_id:null,completed:false},{id:'mentor',kind:'mentor',position:{x:7,y:5},name:'公会导师',challenge_id:null,completed:false}];
  const nearby = this.o && (entities.find(e => e.id === this.prompted) ?? nearbyEntity(this.o.world_view));
  for(const e of entities){
   const x=e.position.x*T+16, y=e.position.y*T+18-entityLift(e);
   const order=this.o?.world_view.quest_order??[];const index=e.challenge_id?order.indexOf(e.challenge_id):-1;
   const locked=('locked' in e ? e.locked : undefined)??(index>=0&&order.slice(0,index).some(id=>!this.o?.progress.completed.includes(id)));
   if(e.kind==='portal'){const ready=!!this.o&&this.o.world_view.entities.filter(n=>n.challenge_id).every(n=>n.completed);this.portal(x,y,t,ready||!!this.o?.progress.portal_open);continue;}
   c.globalAlpha=locked ? .78 : 1;
   if(e.kind==='gate'){this.portal(x,y,t,!locked);}
   else if(e.kind==='bell'){this.rect(x-12,y+9,24,6,'#898273');this.rect(x-11,y-20,4,30,'#b7aa84');this.rect(x+8,y-20,4,30,'#b7aa84');this.rect(x-11,y-22,23,5,'#d1bd91');this.rect(x-6,y-12,13,13,e.completed?'#b9e3a5':'#cab17e');this.rect(x-9,y,19,3,'#edcf8d');this.rect(x-1,y+3,3,4,'#c19f66');}
   else if(e.kind==='rune' || e.kind==='station'){
    const top = y - 7 + Math.round(Math.sin(t/600) * 2);
    const colors = e.completed ? ['#117168','#50e9bd','#caffcb'] : locked ? ['#31385e','#7582ab','#bec8dc'] : ['#6232a9','#a957fb',regional ? accent : '#ebb9ff'];
    this.rect(x-14,y+11,29,5,'#10103088');
    this.rect(x-13,y+8,27,6,'#151134');
    this.rect(x-12,y+9,25,2,'#8592c9');
    this.rect(x-10,y,21,11,'#27205b');
    this.rect(x-7,y+1,15,9,'#52538d');
    this.rect(x-12,y,25,5,'#161330');
    this.rect(x-11,y+1,23,2,'#ffc769');
    for (const s of [-1,1]) {
     this.rect(x+s*9-2,y-2,5,3,'#261942');
     this.rect(x+s*9-1,y-1,3,3,'#fff1ad');
     this.rect(x+s*8,y+5,1,5,'#b49ab2');
    }
    this.diamond(x,y+7,3,colors[2]);
    this.diamond(x,top-2,12,'#1b1139');
    this.diamond(x,top-2,10,colors[0]);
    this.diamond(x,top-3,8,colors[1]);
    this.diamond(x,top-4,6,colors[2]);
    this.diamond(x,top-1,5,colors[0]);
    this.diamond(x,top-2,3,'#fff8ff');
    this.rect(x-3,top-8,2,3,'#ffffda');
    this.rect(x-7,top-4,1,5,'#90e3ff');
    this.rect(x+6,top-1,1,3,'#88beff');
   }
   else if(e.kind==='seal'){this.rect(x-12,y+3,25,10,'#767e72');this.rect(x-10,y,21,8,'#9fa996');this.diamond(x,y-7+Math.sin(t/600)*2,7,e.completed?'#b8ebbc':'#b4b0e5');this.diamond(x,y-8+Math.sin(t/600)*2,3,'#e4e0ff');}
   else {
    const direction = this.o && nearby === e && people.has(e.kind) ? facing(e.position, this.o.world_view.player) : 'down';
    drawCharacter(c,x,y,e.kind,direction,t,false,this.reduced);
   }
   if(this.hovered===e.id || nearby === e){
    for (const dx of [-1,1]) for (const dy of [-1,1]) {
     const bx=x+dx*14, by=y-2+dy*17;
     this.rect(bx,by,-dx*5,1,'#ffe4a0');
     this.rect(bx,by,1,-dy*5,'#ffe4a0');
    }
   }
   if (this.prompted === e.id) { c.globalAlpha = 1; continue; }
   if(e.completed) {
    this.diamond(x,y-27,7,'#17354a');
    this.rect(x-3,y-27,2,2,'#aaf5bc');
    this.rect(x-1,y-25,2,2,'#aaf5bc');
    this.rect(x+1,y-27,2,2,'#aaf5bc');
    this.rect(x+3,y-29,2,2,'#aaf5bc');
   } else if (e.id === this.destination && index < 0) {
    const top = y - 32 + Math.round(Math.sin(t/600));
    for (let i=0; i<6; i++) {
     this.rect(x-6+i, top+i, 13-2*i, 3, '#452136');
     this.rect(x-5+i, top+i, 11-2*i, 1, i<2 ? '#fff1a1' : '#ffbc4c');
    }
   }
   else if(e.kind==='mentor'&&!this.o?.progress.quest_started){
    const top = y - 37 + (this.reduced ? 0 : Math.round(Math.sin(t / 400)));
    this.rect(x-6,top,13,13,'#593a35');
    this.rect(x-4,top-1,9,16,'#593a35');
    this.rect(x-5,top+1,11,11,'#ffd260');
    this.rect(x-4,top,9,13,'#ffd260');
    this.rect(x-1,top+2,3,6,'#583132');
    this.rect(x-1,top+9,3,2,'#583132');
   }
   c.globalAlpha=1;
   if(['seal','gate','bell'].includes(e.kind)){c.font='8px sans-serif';c.textAlign='center';const label=e.kind==='gate'?'回声门':e.kind==='seal'?'石碑':'归航钟';const labelWidth=c.measureText(translateText(label)).width+8;this.rect(x-labelWidth/2,y+18,labelWidth,13,'#111d2bda');c.fillStyle=locked?'#87949e':e.completed?'#c3eab3':'#eee1bc';c.fillText(translateText(label),x,y+27);}
   if (index >= 0 && !e.completed) {
    const current = e.id === this.destination;
    this.rect(x-8,y-36,17,14,'#13132e');
    this.rect(x-7,y-35,15,12,current ? '#ffce70' : locked ? '#454665' : '#284361');
    c.font='bold 10px monospace';
    c.textAlign='center';
    c.fillStyle=current ? '#331e32' : '#fff1da';
    c.fillText(String(index+1),x+.5,y-25);
   }
  }
  const target=this.o?.world_view.player??{x:7,y:9};const moving=Math.abs(target.x-this.at.x)+Math.abs(target.y-this.at.y)>.05;
  this.at.x+=(target.x-this.at.x)*(this.reduced?1:dt);this.at.y+=(target.y-this.at.y)*(this.reduced?1:dt);
  const px=this.at.x*T+16,py=this.at.y*T+18;
  const arrival = this.o?.world_view.id === 'guild' && this.o.seq === 0;
  // Only NPCs track the player. Proximity alone never changes the player's pose.
  const direction = this.turn ?? (arrival ? 'up' : this.o?.world_view.facing ?? 'down');
  drawCharacter(c,px,py,this.o?.actor==='human'?'human':'robot',direction,t,moving,this.reduced);
  if(!this.reduced)for(let i=0;i<5;i++){const x=50+(i*61)%420+Math.sin(t/3200+i)*8,y=45+(i*43)%280+Math.cos(t/2500+i)*6;this.rect(x,y,1,1,`rgba(219,235,168,${.22+Math.sin(t/1400+i)*.18})`);}
  const shade=c.createRadialGradient(256,190,130,256,190,310);shade.addColorStop(0,'transparent');shade.addColorStop(1,'#111e284d');c.fillStyle=shade;c.fillRect(0,0,W,H);
  this.ctx.imageSmoothingEnabled=false;
  this.ctx.drawImage(this.scene,0,0,W*2,H*2);
 }
}
