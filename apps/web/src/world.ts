import { localizeHTML, translateText } from './i18n';
import * as THREE from 'three';
import { createTree, createCabin, createEntity, createLantern, createBoat, createCompanion, createFlower, createContainer, createFloodlight, createCrane } from './world-models';
import { createWeather } from './world-weather';
import { voyageBoatPosition } from './lake-voyage';
import { echoColors } from './field-notes';
import { OpticsScene, isOpticsEntity } from './optics-scene';
import { createLakeGround, createLakeBackdrop } from './lake-environment';
import { FerryScene } from './ferry-scene';
import { createLakeWaterMaterial, updateLakeWater } from './lake-water';
import { setLakeWaterEnvironment } from './lake-water';
import { createLakeMaterial, isSharedLakeTexture, loadLakeSky } from './lake-materials';
import { GuidanceMarker, type GuidanceTarget } from './guidance-marker';
import { RelayScene, RELAY_BRIDGES, bridgeBoundaryEdges } from './relay-scene';
import type { NativePreview } from './native-preview';
import type { Entity, WorldScene, Position } from './types';

// One authoritative game tile is roughly three metres. All movement and
// collision remain on the server; this camera interpolates accepted positions.
const EYE = .62;
const bridgeTiles = new Set(RELAY_BRIDGES.flat().map(([x,z])=>`${x},${z}`));
const demo:WorldScene = {
 run_id:'preview', actor:'human',
 world_view:{id:'guild',name:'公会前哨',width:16,height:12,player:{x:7,y:9},facing:'up',
  tiles:Array.from({length:12},(_,y)=>Array.from({length:16},(_,x)=>x===0||y===0||x===15||y===11?1:x>=6&&x<=8||y===4||y===8?3:0)),
  entities:[{id:'mentor',kind:'mentor',name:'艾琳 · 通讯终端',position:{x:7,y:5},challenge_id:null,completed:false},{id:'guild_portal',kind:'portal',name:'公会传送门',position:{x:7,y:2},challenge_id:null,completed:false}]},
 progress:{inventory:[],completed:[],quest_started:false,portal_open:false}
};

type Hit = {kind:'entity';id:string;name:string}|{kind:'companion'|'voyage';name:string}|{kind:'tile';position:Position};
type PointerPosition=Pick<MouseEvent,'clientX'|'clientY'>;

function dispose(root:THREE.Object3D) {
 const geometries=new Set<THREE.BufferGeometry>(), materials=new Set<THREE.Material>(), textures=new Set<THREE.Texture>();
 root.traverse(object=>{
  if(!(object instanceof THREE.Mesh))return;
  if(object instanceof THREE.InstancedMesh)object.dispose();
  geometries.add(object.geometry);
  for(const material of Array.isArray(object.material)?object.material:[object.material]) {
   materials.add(material);
   for(const value of Object.values(material))if(value instanceof THREE.Texture&&!isSharedLakeTexture(value))textures.add(value);
  }
 });
 geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());
 root.clear();
}

function surface(color:string, type:'stone'|'ground'|'wood'='stone') {
 const canvas=document.createElement('canvas');canvas.width=canvas.height=128;
 const ctx=canvas.getContext('2d')!;ctx.fillStyle=color;ctx.fillRect(0,0,128,128);
 let seed=39;const random=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
 for(let i=0;i<3400;i++){
  const shade=random()>.5?'255,255,255':'0,0,0';ctx.fillStyle=`rgba(${shade},${random()*.13})`;
  ctx.fillRect(random()*128,random()*128,type==='wood'?random()*38+3:random()*2+1,type==='wood'?1:random()*2+1);
 }
 if(type==='stone'){
  ctx.strokeStyle='#00000022';ctx.lineWidth=.5;
  for(let i=0;i<8;i++){const x=random()*128,y=random()*128;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+8,y+random()*10);ctx.lineTo(x+14,y+random()*18);ctx.stroke();}
 }
 const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.anisotropy=4;
 return new THREE.MeshStandardMaterial({map:texture,color:0xffffff,roughness:type==='wood'?.9:.97,bumpMap:texture,bumpScale:.012});
}

export class WorldRenderer {
 private renderer:THREE.WebGLRenderer|null=null;
 private scene=new THREE.Scene();
 private weather:ReturnType<typeof createWeather>|null=null;
 private camera=new THREE.PerspectiveCamera(72,4/3,.035,90);
 private world=new THREE.Group();
 private optics:OpticsScene|null=null;
 private ferry:FerryScene|null=null;
 private relays:RelayScene|null=null;
 private nativePreviews:ReadonlyMap<number,NativePreview>=new Map();
 private ferrySignature='';
 private ferryHeading=0;
 private water:THREE.Mesh|null=null;
 private skyTexture:THREE.Texture|null=null;
 private boat:THREE.Group|null=null;
 private companion:THREE.Group|null=null;
 private sun=new THREE.DirectionalLight('#fff0d4',3.1);
 private skyLight=new THREE.HemisphereLight('#c4d6e7','#444034',2.1);
 private raycaster=new THREE.Raycaster();
 private o:WorldScene=demo;
 private at:Position={...demo.world_view.player};
 private localPosition:Position|null=null;
 private continuousControls=false;
 private signature='';
 private yaw=0;
 private pitch=-.035;
 private travelActive=false;
 private travelTarget:Position|null=null;
 private travelUserLook=false;
 private hoverPointer:PointerPosition|null=null;
 private lastFocus=0;
 private last=0;
 private frame=0;
 private destroyed=false;
 private rendered=false;
 private describedEntity:string|null=null;
 private reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 private drag:{x:number;y:number;startX:number;startY:number;distance:number;id:number;moved:boolean}|null=null;
 private suppressClick=false;
 private releasedAt=0;
 private wasLocked=false;
 private pause:HTMLElement;
 private sensitivity=.003;
 private rainEnabled=true;
 private events=new AbortController();
 private resize:ResizeObserver;
 private viewport:HTMLDivElement;
 private guidance:GuidanceMarker;
 private controls:HTMLDivElement;
 private tooltip:HTMLDivElement;
 private status:HTMLDivElement;
 private lockButton:HTMLButtonElement;
 private error:HTMLDivElement|null=null;
 onEntity:(id:string)=>void=()=>{};
 onTile:(p:Position)=>void=()=>{};
 onCompanion:()=>void=()=>{};
 onVoyage:()=>void=()=>{};
 onMove:(dx:number,dy:number)=>void=()=>{};
 onInteract:()=>void=()=>{};
 onLook:()=>void=()=>{};
 onPause:(()=>void)|null=null;

 constructor(private canvas:HTMLCanvasElement) {
  this.viewport=document.createElement('div');this.viewport.className='world-viewport';
  canvas.replaceWith(this.viewport);this.viewport.append(canvas);
  this.controls=document.createElement('div');this.controls.className='world-view-controls';
  this.controls.innerHTML=localizeHTML('<span>第一人称</span><button type="button" aria-label="进入第一人称">进入视角</button><button type="button" aria-label="重置朝向">朝向复位</button><button type="button" aria-label="全屏场景">全屏</button>');
  this.lockButton=this.controls.querySelector('button')!;
  this.tooltip=document.createElement('div');this.tooltip.className='world-view-tooltip';this.tooltip.hidden=true;
  this.status=document.createElement('div');this.status.className='world-view-status';this.status.textContent=translateText('WASD 移动 · 右键拖动环顾 · E 交互');
  const crosshair=document.createElement('div');crosshair.className='world-crosshair';crosshair.setAttribute('aria-hidden','true');
  this.pause=document.createElement('section');this.pause.className='world-pause';this.pause.hidden=true;
  this.pause.setAttribute('aria-label',translateText('视角暂停'));
  this.pause.innerHTML=localizeHTML('<div class="world-pause-panel"><small class="world-pause-kicker">OPERATION ON HOLD</small><h2>PAUSED</h2><p>鼠标已释放。继续探索将重新进入第一人称。</p><button type="button" class="world-resume">RESUME · 继续探索</button><details class="world-pause-controls"><summary>CONTROLS · 操作说明</summary><p>WASD / 方向键：按视角移动<br>鼠标 / 单指拖动：环顾<br>E：附近装置交互<br>Esc：释放鼠标并暂停视角</p></details><details class="world-pause-settings"><summary>SETTINGS · 视角设置</summary><label>鼠标灵敏度<input aria-label="鼠标灵敏度" type="range" min="1" max="6" step=".5" value="3"></label><label><input type="checkbox" checked aria-label="显示雨效"> 显示雨效</label></details></div>');
  this.viewport.append(this.controls,this.tooltip,this.status,crosshair,this.pause);
  this.guidance=new GuidanceMarker(this.viewport);
  const touch=document.createElement('div');touch.className='world-touch-controls';touch.innerHTML=localizeHTML('<div><button type="button" data-step="0,-1" aria-label="视角向前">▲</button><button type="button" data-step="-1,0" aria-label="视角向左">◀</button><button type="button" data-step="0,1" aria-label="视角向后">▼</button><button type="button" data-step="1,0" aria-label="视角向右">▶</button></div><button type="button" aria-label="视角交互">交互 E</button>');this.viewport.append(touch);
  const signal=this.events.signal;
  this.canvas.style.touchAction='none';
  touch.querySelectorAll<HTMLButtonElement>('[data-step]').forEach(button=>button.addEventListener('click',()=>{if(this.isPaused||this.continuousControls)return;const [dx,dy]=button.dataset.step!.split(',').map(Number);this.onMove(dx,dy);},{signal}));
  touch.lastElementChild!.addEventListener('click',()=>{if(!this.isPaused)this.onInteract();},{signal});
  this.pause.querySelector('button')!.addEventListener('click',()=>{this.pause.hidden=true;this.lock();},{signal});
  this.pause.querySelector<HTMLInputElement>('[type=range]')!.addEventListener('input',e=>{this.sensitivity=Number((e.target as HTMLInputElement).value)/1000;},{signal});
  this.pause.querySelector<HTMLInputElement>('[type=checkbox]')!.addEventListener('change',e=>{this.rainEnabled=(e.target as HTMLInputElement).checked;},{signal});
  this.lockButton.addEventListener('click',()=>this.lock(),{signal});
  this.controls.querySelectorAll('button')[1].addEventListener('click',()=>{this.cancelTravelLook();this.yaw=this.o.world_view.ferry?.aboard?this.ferryHeading:0;this.pitch=-.035;this.updateCamera();this.onLook();canvas.focus({preventScroll:true});},{signal});
  this.controls.querySelectorAll('button')[2].addEventListener('click',()=>{
   if(document.fullscreenElement===this.viewport)void document.exitFullscreen();
   else if(this.viewport.requestFullscreen)void this.viewport.requestFullscreen().catch(()=>{this.status.textContent=translateText('当前浏览器不支持全屏，仍可进入视角探索');});
  },{signal});
  document.addEventListener('fullscreenchange',()=>{this.controls.querySelectorAll('button')[2].textContent=translateText(document.fullscreenElement===this.viewport?'退出全屏':'全屏');this.fit();},{signal});
  canvas.addEventListener('contextmenu',e=>e.preventDefault(),{signal});
  canvas.addEventListener('pointerdown',e=>{
   if(this.drag||e.button!==0&&e.button!==2)return;
   canvas.focus({preventScroll:true});
   this.suppressClick=false;
   if(document.pointerLockElement===canvas)return;
   this.hoverPointer=null;
   this.drag={x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,distance:0,id:e.pointerId,moved:false};
   canvas.setPointerCapture(e.pointerId);
  },{signal});
  canvas.addEventListener('pointermove',e=>{
   if(document.pointerLockElement===canvas){this.look(e.movementX,e.movementY);return;}
   if(this.drag){
    const drag=this.drag;if(e.pointerId!==drag.id)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.distance+=Math.hypot(dx,dy);
    // Count the whole gesture: many small moves are still a deliberate drag.
    // A stationary click can select its target without nudging the camera.
    if(drag.moved)this.look(dx,dy);
    else if(drag.distance>=4){drag.moved=true;this.look(e.clientX-drag.startX,e.clientY-drag.startY);}
    drag.x=e.clientX;drag.y=e.clientY;return;
   }
   this.hoverPointer={clientX:e.clientX,clientY:e.clientY};this.describe(this.focusHit());
  },{signal});
  canvas.addEventListener('pointerup',e=>{
   if(this.drag?.id!==e.pointerId)return;
   this.suppressClick=this.drag.moved;this.drag=null;
   if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);
  },{signal});
  const cancelDrag=(id?:number)=>{
   if(!this.drag||id!==undefined&&this.drag.id!==id)return;
   const pointerId=this.drag.id;this.drag=null;this.suppressClick=true;
   if(canvas.hasPointerCapture(pointerId))canvas.releasePointerCapture(pointerId);
  };
  canvas.addEventListener('pointercancel',e=>cancelDrag(e.pointerId),{signal});
  canvas.addEventListener('lostpointercapture',e=>cancelDrag(e.pointerId),{signal});
  window.addEventListener('blur',()=>{cancelDrag();this.endTravel();this.hoverPointer=null;},{signal});
  canvas.addEventListener('blur',()=>this.endTravel(),{signal});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)this.endTravel();},{signal});
  canvas.addEventListener('pointerleave',()=>{this.hoverPointer=null;if(!this.drag)this.tooltip.hidden=true;},{signal});
  canvas.addEventListener('click',e=>{
   if(this.suppressClick){this.suppressClick=false;return;}
   const hit=this.hit(document.pointerLockElement===canvas?undefined:e);
   if(hit?.kind==='entity')this.onEntity(hit.id);
   else if(hit?.kind==='companion')this.onCompanion();
   else if(hit?.kind==='voyage')this.onVoyage();
   else if(hit?.kind==='tile')this.onTile(hit.position);
  },{signal});
  document.addEventListener('pointerlockchange',()=>{
   this.hoverPointer=null;
   const locked=document.pointerLockElement===canvas;this.viewport.classList.toggle('is-looking',locked);
   if(locked)this.pause.hidden=true;
   if(this.wasLocked&&!locked){this.endTravel();this.releasedAt=performance.now();if(!canvas.closest('[inert]')&&!document.querySelector('dialog[open]')&&!document.hidden){if(this.onPause)this.onPause();else{this.pause.hidden=false;this.pause.querySelector<HTMLButtonElement>('button')!.focus({preventScroll:true});}}}
   this.wasLocked=locked;
   this.lockButton.textContent=translateText(locked?'Esc 释放鼠标':'进入视角');
   this.status.textContent=translateText(this.controlsHint());
  },{signal});
  window.addEventListener('keydown',e=>{
   if(e.key==='Escape'&&(document.pointerLockElement===canvas||performance.now()-this.releasedAt<200)){
    e.stopImmediatePropagation();if(document.pointerLockElement===canvas){this.wasLocked=true;if(!this.onPause)this.pause.hidden=false;document.exitPointerLock();}
   }
  },{capture:true,signal});
  // Projection is shared by browser interaction checks and optional overlays.
  canvas.addEventListener('geb:project',e=>{
   const d=(e as CustomEvent).detail;this.updateCamera();const p=new THREE.Vector3(d.x,d.height??0,d.y).project(this.camera),r=canvas.getBoundingClientRect();
   d.result={x:(p.x+1)*r.width/2,y:(1-p.y)*r.height/2};
  },{signal});
  canvas.addEventListener('geb:pose',e=>{
   (e as CustomEvent).detail.result={position:{...this.at},authoritative:{...this.o.world_view.player},predicted:this.localPosition?{...this.localPosition}:null,yaw:this.yaw};
  },{signal});
  canvas.addEventListener('geb:look-at',e=>{
   const d=(e as CustomEvent).detail;this.lookAt(d.x,d.y,d.height??.5);
  },{signal});
  this.resize=new ResizeObserver(()=>this.fit());this.resize.observe(this.viewport);this.resize.observe(this.canvas);
  try {
   this.renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
   this.renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));
   this.renderer.shadowMap.enabled=true;this.renderer.shadowMap.type=THREE.PCFShadowMap;
   this.renderer.shadowMap.autoUpdate=false;this.renderer.shadowMap.needsUpdate=true;
   this.renderer.outputColorSpace=THREE.SRGBColorSpace;this.renderer.toneMapping=THREE.ACESFilmicToneMapping;this.renderer.toneMappingExposure=1.05;
   canvas.dataset.renderer='three';
  } catch {
   canvas.dataset.renderer='unavailable';this.showError('无法启动 3D 场景。请启用浏览器硬件加速，并使用支持 WebGL 2 的浏览器。');return;
  }
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();this.showError('3D 显示暂时中断，正在等待显卡恢复。');},{signal});
  canvas.addEventListener('webglcontextrestored',()=>{this.error?.remove();this.error=null;if(this.renderer)this.renderer.shadowMap.needsUpdate=true;this.rendered=false;this.fit();},{signal});
  this.scene.background=new THREE.Color('#26313b');this.scene.fog=new THREE.Fog('#26313b',12,38);
  this.weather=createWeather();this.scene.add(this.weather.group);
  this.sun.position.set(-6,16,7);this.sun.target.position.set(7,0,5);
  this.sun.castShadow=true;this.sun.shadow.mapSize.set(2048,2048);
  Object.assign(this.sun.shadow.camera,{left:-16,right:16,top:16,bottom:-16,near:1,far:45});
  this.sun.shadow.normalBias=.025;this.sun.shadow.bias=-.0002;
  this.scene.add(this.world,this.sun,this.sun.target,this.skyLight);
  this.set(demo);this.fit();this.frame=requestAnimationFrame(t=>this.draw(t));
  void loadLakeSky().then(texture=>{
   if(this.destroyed)return;
   this.skyTexture=texture;this.updateAtmosphere();
  }).catch(()=>console.warn('Lake sky could not load; using the procedural sky.'));
 }

 private lock(){
  this.pause.hidden=true;this.canvas.focus({preventScroll:true});
  if(document.pointerLockElement===this.canvas){document.exitPointerLock();return;}
  try {const result=this.canvas.requestPointerLock?.();result?.then(()=>{this.wasLocked=document.pointerLockElement===this.canvas;}).catch(()=>{this.status.textContent=translateText('可按住右键或用手指拖动环顾');});}
  catch {this.status.textContent=translateText('可按住右键或用手指拖动环顾');}
 }
 private showError(message:string){this.error??=document.createElement('div');this.error.className='world-renderer-error';this.error.setAttribute('role','status');this.error.textContent=translateText(message);this.viewport.append(this.error);}
 private controlsHint(){return this.o.world_view.ferry?.aboard?'W 推进 · S 倒车/减速 · A/D 转舵 · 鼠标环顾':document.pointerLockElement===this.canvas?'WASD 移动 · 鼠标环顾 · E 交互 · Esc 释放':'WASD 移动 · 右键拖动环顾 · E 交互';}
 private fit(){const r=this.canvas.getBoundingClientRect();if(!r.width||!r.height||!this.renderer)return;const size=this.renderer.getSize(new THREE.Vector2());if(size.x!==r.width||size.y!==r.height){this.renderer.setSize(r.width,r.height,false);this.rendered=false;}this.camera.aspect=r.width/r.height;this.camera.updateProjectionMatrix();}
 private look(dx:number,dy:number){if(dx||dy)this.cancelTravelLook();this.yaw+=dx*this.sensitivity;this.pitch=THREE.MathUtils.clamp(this.pitch-dy*this.sensitivity,-1.15,1.1);this.updateCamera();this.onLook();}
 /** Begin only once per route. Updating a cancelled route never takes the view back. */
 beginTravel(){this.travelActive=true;this.travelTarget=null;this.travelUserLook=false;}
 setTravelTarget(position:Position|null){
  if(!this.travelActive)return;
  this.travelTarget=position&&Number.isFinite(position.x)&&Number.isFinite(position.y)?{...position}:null;
 }
 endTravel(){this.travelActive=false;this.travelTarget=null;}
 get travelLookCancelled(){return this.travelUserLook;}
 private cancelTravelLook(){if(this.travelActive)this.travelUserLook=true;this.endTravel();}
 private updateTravelLook(dt:number){
  if(!this.travelActive||!this.travelTarget||this.reduced||this.o.world_view.ferry?.aboard)return;
  const dx=this.travelTarget.x-this.at.x,dz=this.travelTarget.y-this.at.y;
  if(Math.hypot(dx,dz)<.08)return;
  const angle=Math.atan2(dx,-dz),delta=Math.atan2(Math.sin(angle-this.yaw),Math.cos(angle-this.yaw));
  // A capped, eased turn follows the path without camera bob or sudden corners.
  const smooth=1-Math.exp(-dt*4.5);
  this.yaw+=THREE.MathUtils.clamp(delta*smooth,-dt*.95,dt*.95);
  this.pitch+=THREE.MathUtils.clamp((-.08-this.pitch)*smooth,-dt*.35,dt*.35);
 }
 lookAt(x:number,y:number,height=.6){
  this.endTravel();
  this.updateCamera();const dx=x-this.camera.position.x,dz=y-this.camera.position.z;this.yaw=Math.atan2(dx,-dz);
  this.pitch=Math.atan2(height-this.camera.position.y,Math.hypot(dx,dz));this.updateCamera();this.onLook();
 }
 setGuidance(target:GuidanceTarget|null){this.guidance.set(target);}
 setNativePreviews(frames:ReadonlyMap<number,NativePreview>){
  this.nativePreviews=new Map(frames);this.relays?.setNativePreviews(this.nativePreviews);this.rendered=false;
 }
 presentRecovery(index:number):void{this.relays?.presentRecovery(index,this.reduced);this.rendered=false;}
 private updateCamera(){
  const aboard=this.o.world_view.ferry?.aboard;
  this.camera.position.set(this.at.x-(aboard?Math.sin(this.ferryHeading)*.10:0),aboard?.35:EYE,this.at.y+(aboard?Math.cos(this.ferryHeading)*.10:0));
  this.camera.rotation.set(this.pitch,-this.yaw,0,'YXZ');this.camera.updateMatrixWorld();
 }
 setLocalPosition(position:Position){this.localPosition={...position};this.at={...position};this.updateCamera();}
 clearLocalPrediction(){this.localPosition=null;}
 bindMovementControls(bind:(button:HTMLButtonElement,dx:number,dy:number)=>void){
  this.continuousControls=true;
  this.viewport.querySelectorAll<HTMLButtonElement>('[data-step]').forEach(button=>{const [dx,dy]=button.dataset.step!.split(',').map(Number);bind(button,dx,dy);});
 }
 continuousMovement(dx:number,dy:number):{dx:number;dy:number}{
  const length=Math.max(1,Math.hypot(dx,dy));
  return {dx:(dx*Math.cos(this.yaw)-dy*Math.sin(this.yaw))/length,dy:(dx*Math.sin(this.yaw)+dy*Math.cos(this.yaw))/length};
 }
 movement(dx:number,dy:number):{dx:number;dy:number}{
  const x=dx*Math.cos(this.yaw)-dy*Math.sin(this.yaw),y=dx*Math.sin(this.yaw)+dy*Math.cos(this.yaw);
  return Math.abs(x)>Math.abs(y)?{dx:Math.sign(x),dy:0}:{dx:0,dy:Math.sign(y)};
 }
 get isPaused(){return !this.pause.hidden;}
 get focusedEntity(){const hit=this.focusHit();return hit?.kind==='entity'?hit.id:null;}
 set(o:WorldScene){
  const newRun=this.o.run_id!==o.run_id,wasAboard=!newRun&&!!this.o.world_view.ferry?.aboard;
  if(newRun){this.endTravel();this.nativePreviews=new Map();this.relays?.setNativePreviews(this.nativePreviews);this.at={...o.world_view.player};this.localPosition=null;this.yaw=0;this.pitch=-.035;this.pause.hidden=true;this.guidance.set(null);}
  this.o=o;
  if(!this.renderer)return;
  const w=o.world_view;
  if(w.camp&&!this.relays){this.relays=new RelayScene();this.relays.setNativePreviews(this.nativePreviews);this.scene.add(this.relays.group);}
  else if(!w.camp&&this.relays){this.relays.dispose();this.relays=null;}
  if(w.ferry?.aboard&&!wasAboard){this.localPosition=null;this.at={...w.ferry.boat};this.ferryHeading=w.ferry.boat.heading;this.yaw=this.ferryHeading;this.pitch=-.16;}
  else if(wasAboard&&!w.ferry?.aboard){this.localPosition=null;this.at={...w.player};this.pitch=-.035;}
  const signature=JSON.stringify([w.id,w.tiles,w.entities.filter(e=>!isOpticsEntity(e)),w.camp?.garden,w.camp?.improvements,w.camp?.gifted,w.companion?.colors,w.field_notes,w.voyage?.status,w.voyage?.ending,w.voyage?.color,o.progress]);
  if(signature!==this.signature){this.signature=signature;this.rebuild();}
  this.relays?.set(o.run_id,w.entities,w.tiles);
  if(w.optics){
   if(!this.optics){this.optics=new OpticsScene();this.scene.add(this.optics.group);}
   if(this.optics.set(w.optics,w.entities))this.renderer.shadowMap.needsUpdate=true;
   this.canvas.dataset.opticsPowered=String(w.optics.powered);this.canvas.dataset.opticsLit=String(w.optics.lit);this.canvas.dataset.opticsAligned=String(w.optics.aligned);
  }else if(this.optics){this.optics.dispose();this.optics=null;this.renderer.shadowMap.needsUpdate=true;delete this.canvas.dataset.opticsPowered;delete this.canvas.dataset.opticsLit;delete this.canvas.dataset.opticsAligned;}
  if(w.ferry&&w.navigation){
   const signature=JSON.stringify(w.navigation);
   if(signature!==this.ferrySignature||!this.ferry){this.ferry?.dispose();this.ferry=new FerryScene(w.navigation);this.scene.add(this.ferry.group);this.ferrySignature=signature;this.renderer.shadowMap.needsUpdate=true;}
   this.ferry.set(w.ferry,!!w.optics?.lit);
   this.canvas.dataset.ferryPhase=w.ferry.phase;this.canvas.dataset.ferryAboard=String(w.ferry.aboard);
  }else if(this.ferry){this.ferry.dispose();this.ferry=null;this.ferrySignature='';delete this.canvas.dataset.ferryPhase;delete this.canvas.dataset.ferryAboard;}
  const hint=this.controlsHint();if(this.status.textContent!==hint)this.status.textContent=translateText(hint);
  this.controls.querySelector('span')!.textContent=translateText(w.ferry?.aboard?'工作艇 · 驾驶':'第一人称');
  this.updateAtmosphere();
  if(this.companion&&w.companion)this.companion.userData.hit.name=w.companion.name;
  this.updateCamera();
 }
 private updateAtmosphere(){
  const evening=this.o.world_view.camp?.phase==='evening',photo=!!this.o.world_view.camp&&!!this.skyTexture;
  this.sun.color.set(evening?'#b4bfd4':'#dce2db');this.sun.intensity=photo?(evening?.3:.85):(evening?.65:1.25);
  this.skyLight.intensity=photo?(evening?.45:.85):(evening?.8:1.15);
  this.skyLight.color.set(photo?'#c2d2d7':'#8c9eaf');this.skyLight.groundColor.set('#4f5146');
  const color=photo?(evening?'#344653':'#78898b'):(evening?'#1f2934':'#303b46');
  (this.scene.background as THREE.Color).set(color);
  const fog=this.scene.fog as THREE.Fog;fog.color.set(color);fog.near=photo?15:12;fog.far=photo?58:38;
  this.scene.environment=photo?this.skyTexture:null;this.scene.environmentIntensity=evening?.1:.38;
  const intensity=evening?.09:.38;
  this.weather?.setSky(photo?this.skyTexture:null,intensity);
  if(this.water)setLakeWaterEnvironment(this.water.material,photo?this.skyTexture:null,intensity);
 }
 private rebuild(){
  this.rendered=false;if(this.renderer)this.renderer.shadowMap.needsUpdate=true;
  this.relays?.clearGateReferences();dispose(this.world);this.boat=null;this.companion=null;this.water=null;
  const w=this.o.world_view,camp=!!w.camp;
  const concrete=camp?createLakeMaterial('concrete'):surface('#64676a'),earth=camp?createLakeMaterial('ground'):surface('#464d47','ground'),stone=camp?createLakeMaterial('rock',{color:'#d4d6cb'}):surface('#51565a'),wood=camp?createLakeMaterial('wood',{color:'#e4dcc6'}):surface('#534a3f','wood');
  concrete.roughness=.48;stone.roughness=.62;
  const puddle=new THREE.MeshPhysicalMaterial({color:'#617382',roughness:.12,metalness:.45,transparent:true,opacity:.42,clearcoat:1});
  const box=new THREE.BoxGeometry(1,1,1);
  const addBox=(x:number,y:number,z:number,sx:number,sy:number,sz:number,material:THREE.Material,parent:THREE.Object3D=this.world)=>{
   const mesh=new THREE.Mesh(box,material);mesh.position.set(x,y,z);mesh.scale.set(sx,sy,sz);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh;
  };
  const waterMaterial=camp?createLakeWaterMaterial():new THREE.MeshStandardMaterial({color:'#243e4b',roughness:.18,metalness:.3,transparent:true,opacity:.91});
  this.water=new THREE.Mesh(new THREE.PlaneGeometry(camp?140:90,camp?140:90,1,1),waterMaterial);this.water.rotation.x=-Math.PI/2;this.water.position.set(camp?0:7.5,-.24,camp?-10:5.5);this.water.receiveShadow=true;this.world.add(this.water);
  if(camp)this.world.add(createLakeGround(w.tiles,!!w.optics));
  const bridgeGeometry:{x:number;z:number;boundaries:string[]}[]=[];
  this.world.userData.bridgeGeometry=bridgeGeometry;
  // Continuous banks and weathered courtyard paving. Blocked tiles have walls;
  // a recovered bridge is drawn only when its authoritative tile is traversable.
  for(let z=0;z<w.height;z++)for(let x=0;x<w.width;x++){
   const tile=w.tiles[z][x],bridge=camp&&bridgeTiles.has(`${x},${z}`);
   if(tile===2){
    if(bridge){for(const side of [-.36,.36])addBox(x+side,-.19,z,.23,.18,.7,stone);}
    if((x*13+z*7)%5===0){const ripple=new THREE.Mesh(new THREE.PlaneGeometry(.5,.018),new THREE.MeshBasicMaterial({color:'#a9c6c6',transparent:true,opacity:.24}));ripple.rotation.x=-Math.PI/2;ripple.position.set(x,-.225,z);this.world.add(ripple);}
    continue;
   }
   if(bridge){
    for(let i=0;i<5;i++)addBox(x-.4+i*.2,-.04,z,.185,.08,.86,wood);
    const boundaries=bridgeBoundaryEdges(w.tiles,x,z);
    bridgeGeometry.push({x,z,boundaries:boundaries.map(edge=>edge.name)});
    for(const side of boundaries){
     const railX=x+side.dx*.45,railZ=z+side.dz*.45;
     addBox(railX,.12,railZ,side.dx?.065:.98,.07,side.dx?.98:.065,wood);
     for(const edge of [-.43,.43])addBox(railX-side.dz*edge,.04,railZ+side.dx*edge,.07,.55,.07,wood);
    }
    continue;
   }
   if(!camp){
    addBox(x,-.35,z,1,.7,1,stone);
    const ground=addBox(x,-.015,z,1,.035,1,tile===3?concrete:earth);ground.castShadow=false;
   }
   if(tile===3&&(x*17+z*7)%4===0){const pool=new THREE.Mesh(new THREE.CircleGeometry(.31,20),puddle);pool.rotation.x=-Math.PI/2;pool.position.set(x+.12,.009,z-.1);pool.scale.set(1.3,.55,1);this.world.add(pool);}
   if(tile===1){
    const edge=x===0||z===0||x===w.width-1||z===w.height-1;
    if(edge&&!camp){addBox(x,.64,z,1,1.28,.95,concrete);addBox(x,1.29,z,1.02,.07,.98,stone);}
    else if(camp&&!(z===5&&(x===1||x===2))){const tree=createTree(x*17+z);tree.position.set(x,0,z);this.world.add(tree);}
    else if(!camp){addBox(x,.5,z,.95,1,.95,concrete);addBox(x,.99,z,.98,.05,.98,stone);}
   }
   if(tile===0&&(x*7+z*11)%9===0&&!w.entities.some(e=>e.position.x===x&&e.position.y===z)){
    const rock=new THREE.Mesh(new THREE.DodecahedronGeometry(.17,0),stone);rock.position.set(x+.27,.06,z-.23);rock.scale.set(1,.6,.85);rock.castShadow=true;this.world.add(rock);
   }
  }
  if(camp)this.world.add(createLakeBackdrop());
  else {
  // The industrial silhouettes belong to the original guild regions.
  for(let i=0;i<12;i++){
   const hill=new THREE.Mesh(new THREE.ConeGeometry(3+(i%3),3+(i%4),6),new THREE.MeshStandardMaterial({color:i%2?'#384650':'#3b4950',roughness:1}));
   hill.position.set(-15+i*4,0,-12-(i%3)*3);hill.rotation.y=i;this.world.add(hill);
  }
  // Harbour silhouettes sit outside the playable grid, keeping all routes intact.
  for(let i=0;i<6;i++){
   const container=createContainer(i%2?'#5e3830':'#344953');container.position.set(.8+i*2.9,0,-1.8);this.world.add(container);
   if(i%2===0){const upper=createContainer('#646557');upper.position.set(.9+i*2.9,1.08,-1.8);this.world.add(upper);}
  }
  for(const [x,z] of [[-3,-5],[17,-7]]){const crane=createCrane();crane.position.set(x,0,z);this.world.add(crane);}
  }
  for(const [x,z] of camp?[]:[[2,3],[13,3],[2,9],[13,9]]){
   const fixture=createFloodlight();fixture.position.set(x,0,z);this.world.add(fixture);
   const light=new THREE.PointLight('#c7d8e8',7,9,2);light.position.set(x,2.7,z+.3);this.world.add(light);
  }
  if(camp){
   const cabin=createCabin();cabin.position.set(1.5,0,5);cabin.scale.x=.8;this.world.add(cabin);
   const firelight=new THREE.PointLight('#dfae72',1.7,3.5,2);firelight.position.set(2,.40,6);this.world.add(firelight);
   for(const [x,z] of [[1,7],[3,9],[5,10]])if(w.camp?.improvements[0]){const lamp=createLantern();lamp.position.set(x,0,z);this.world.add(lamp);}
   if(w.camp?.gifted){const flower=createFlower('#c7a7b1');flower.position.set(2.7,0,5.8);this.world.add(flower);}
   if(w.camp?.improvements[1]){
    for(const x of [3.7,4.3])addBox(x,.5,6.3,.05,1,.05,wood);
    addBox(4,1,6.3,.75,.06,.08,wood);
    for(let i=0;i<3;i++){const flower=createFlower('#c0a9aa');flower.position.set(3.78+i*.2,.9,6.3);this.world.add(flower);}
   }
   if(w.camp?.improvements[2]){const lamp=createLantern('#ddc78d');lamp.position.set(3,.1,10);this.world.add(lamp);}
   if(w.field_notes?.length){
    addBox(.8,.4,6.6,.04,.8,.04,wood);addBox(3.2,.4,6.6,.04,.8,.04,wood);addBox(2,.76,6.6,2.4,.015,.015,wood);
    w.field_notes.slice(-6).forEach((note,i)=>{const frame=new THREE.Group();addBox(1+i*.38,.59,6.6,.28,.3,.02,concrete,frame);note.palette.slice(0,6).forEach((c,j)=>addBox(.94+i*.38+(j%2)*.1,.66-Math.floor(j/2)*.08,6.62,.09,.07,.012,new THREE.MeshStandardMaterial({color:echoColors[c]??'#777'}),frame));this.world.add(frame);});
   }
  }else if(w.id==='guild'){
   for(const [x,z] of [[3,2],[12,2],[12,10]]){const building=createCabin();building.position.set(x,0,z);this.world.add(building);}
   for(const [x,z] of [[5.3,2],[9.7,2],[5.3,8],[9.7,8]]){const lamp=createLantern();lamp.position.set(x,0,z);this.world.add(lamp);}
  }
  for(const entity of w.entities){
   if(w.optics&&isOpticsEntity(entity))continue;
   if(entity.kind==='find'&&entity.completed)continue;
   const model=createEntity(entity,this.o);model.position.set(entity.position.x,0,entity.position.y);
   model.userData.hit={kind:'entity',id:entity.id,name:entity.name} satisfies Hit;this.world.add(model);
   if(entity.kind==='gate')this.relays?.attachGate(entity,model);
   if(['portal','mentor','guide'].includes(entity.kind)){const light=new THREE.PointLight('#e5ad6a',.65,2.2,2);light.position.set(entity.position.x,.8,entity.position.y+.35);this.world.add(light);}
  }
  if(w.voyage){
   const landing=new THREE.Group();landing.userData.hit={kind:'voyage',name:'岸边 · 雾湖来信'} satisfies Hit;
   for(let i=0;i<4;i++)addBox(4.05,-.05,10.3+i*.17,.7,.08,.15,wood,landing);
   this.world.add(landing);
   this.boat=createBoat(echoColors[w.voyage.color]??'#e5ba59');this.boat.userData.hit={kind:'voyage',name:'雾里的纸船'} satisfies Hit;this.world.add(this.boat);
   // Tiny floating props do not invalidate the terrain shadow map as they bob.
   this.boat.traverse(o=>{o.castShadow=false;});
   if(w.voyage.status==='complete'){
    if(w.voyage.ending==='harbor'){const lamp=createLantern();lamp.position.set(3.65,0,9.8);lamp.userData.hit=landing.userData.hit;this.world.add(lamp);}
    else {const mailbox=new THREE.Group();mailbox.userData.hit=landing.userData.hit;addBox(4.25,.3,9.75,.07,.6,.07,wood,mailbox);addBox(4.25,.65,9.75,.4,.25,.25,concrete,mailbox);this.world.add(mailbox);}
   }
  }
  if(w.companion){this.companion=createCompanion(w.companion.colors.map(c=>echoColors[c]??'#e5ba59'));this.companion.userData.hit={kind:'companion',name:w.companion.name} satisfies Hit;this.companion.position.set(this.at.x-.6,.55,this.at.y-.45);this.companion.traverse(o=>{o.castShadow=false;});this.world.add(this.companion);}
  // Tiles, banks and bridge timbers share geometry/materials. Batch only
  // direct scenery meshes; entity groups keep their individual picking data.
  const batches=new Map<string,THREE.Mesh[]>();
  for(const child of this.world.children){
   if(!(child instanceof THREE.Mesh)||child.geometry!==box||Array.isArray(child.material))continue;
   const key=`${child.material.uuid}:${child.castShadow}:${child.receiveShadow}`;
   const batch=batches.get(key)??[];batch.push(child);batches.set(key,batch);
  }
  for(const meshes of batches.values()){
   if(meshes.length<2)continue;
   const first=meshes[0],batch=new THREE.InstancedMesh(box,first.material,meshes.length);
   batch.name='terrain-batch';batch.castShadow=first.castShadow;batch.receiveShadow=first.receiveShadow;
   meshes.forEach((mesh,i)=>{mesh.updateMatrix();batch.setMatrixAt(i,mesh.matrix);});
   batch.instanceMatrix.needsUpdate=true;batch.computeBoundingSphere();
   this.world.remove(...meshes);this.world.add(batch);
  }
 }
 private focusHit(){
  if(this.hoverPointer){const r=this.canvas.getBoundingClientRect(),p=this.hoverPointer;if(p.clientX<r.left||p.clientX>r.right||p.clientY<r.top||p.clientY>r.bottom)this.hoverPointer=null;}
  return this.hit(document.pointerLockElement===this.canvas||this.drag?undefined:this.hoverPointer??undefined);
 }
 private hit(event?:PointerPosition):Hit|null {
  if(!this.renderer)return null;
  const r=this.canvas.getBoundingClientRect();if(!r.width||!r.height)return null;
  const pointer=event?new THREE.Vector2((event.clientX-r.left)/r.width*2-1,1-(event.clientY-r.top)/r.height*2):new THREE.Vector2();
  this.updateCamera();this.world.updateMatrixWorld(true);this.optics?.group.updateMatrixWorld(true);this.ferry?.group.updateMatrixWorld(true);this.raycaster.setFromCamera(pointer,this.camera);
  const targets=[this.world];if(this.optics)targets.push(this.optics.group);if(this.ferry)targets.push(this.ferry.group);
  const hits=this.raycaster.intersectObjects(targets,true);
  for(const hit of hits){
   let node:THREE.Object3D|null=hit.object;
   while(node&&node!==this.world){if(node.userData.hit)return node.userData.hit as Hit;node=node.parent;}
   // Scenery occludes interaction. Never select a terminal through a wall.
   if(hit.object===this.water)return null;
   const p={x:Math.round(hit.point.x),y:Math.round(hit.point.z)},w=this.o.world_view;
   if(p.x>=0&&p.y>=0&&p.x<w.width&&p.y<w.height&&hit.point.y<.07&&![1,2].includes(w.tiles[p.y][p.x]))return {kind:'tile',position:p};
   return null;
  }
  return null;
 }
 private describe(hit:Hit|null){
  const entity=hit?.kind==='entity'?hit.id:null;
  if(entity!==this.describedEntity){this.describedEntity=entity;this.onLook();}
  this.canvas.style.cursor=hit&&hit.kind!=='tile'?'pointer':'crosshair';
  this.tooltip.hidden=!hit||hit.kind==='tile';
  if(hit&&hit.kind!=='tile'){
   if(hit.kind!=='entity'){this.tooltip.textContent=translateText(hit.name);return;}
   if(hit.id==='ferry-boat'||hit.id==='survey-skiff'){
    const ferry=this.o.world_view.ferry;
    this.tooltip.textContent=translateText(`${hit.name} · ${hit.id==='ferry-boat'?(ferry?.aboard?'W/S 推进 · A/D 转舵':ferry?.can_board?'E 上船':'回观景台登船'):ferry?.skiff.attached?'拖绳已系好':ferry?.can_attach?'E 系拖绳':'靠近后减速，准备系绳'}`);return;
   }
   const entity=this.o.world_view.entities.find(e=>e.id===hit.id),p=this.o.world_view.player;
   const nearby=entity&&Math.hypot(entity.position.x-p.x,entity.position.y-p.y)<=1.05;
   const action=entity?.kind==='mirror'?'E 顺转 · Q 逆转':entity?.kind==='light_source'?(this.o.world_view.optics?.powered?'E 关闭光源':'E 打开光源'):'E 交互';
   this.tooltip.textContent=translateText(`${hit.name} · ${nearby?action:'点击走近'}`);
  }
 }
 private draw(t:number){
  if(this.destroyed||!this.renderer)return;
  this.frame=requestAnimationFrame(n=>this.draw(n));
  if(document.hidden||this.isPaused||this.canvas.closest('[inert]')||document.querySelector('dialog[open]'))this.endTravel();
  if(document.fullscreenElement===this.viewport&&(this.canvas.closest('[inert]')||document.querySelector('dialog[open]:not(#lake-menu)')))void document.exitFullscreen();
  if(document.pointerLockElement===this.canvas&&(this.canvas.closest('[inert]')||document.querySelector('dialog[open]')||document.hidden))document.exitPointerLock();
  if(document.hidden||this.canvas.id==='world'&&document.querySelector('.corridor-shell, .arcade-shell')||this.canvas.getBoundingClientRect().width===0){this.guidance.hide();this.last=t;return;}
  // A covered or paused scene keeps its last image without competing with UI.
  if(this.rendered&&(this.isPaused||document.querySelector('dialog[open]'))){this.guidance.hide();this.last=t;return;}
  if(t-this.last<14)return;
  const dt=Math.min((t-this.last)/1000,.1);this.last=t;
  const aboard=this.o.world_view.ferry?.aboard,boat=this.o.world_view.ferry?.boat;
  const target=aboard&&boat?boat:this.localPosition??this.o.world_view.player,distance=Math.hypot(target.x-this.at.x,target.y-this.at.y);
  // Walk at a stable pace instead of accelerating sharply toward each cell.
  // Large gaps come from fast replay/auto-walk and catch up without a long lag.
  const speed=distance>1.5?Math.max(3.5,distance*9):3.5;
  const blend=aboard?(this.reduced?1:Math.min(1,dt*12)):this.localPosition||this.reduced||distance<.001?1:Math.min(1,dt*speed/distance);
  this.at.x+=(target.x-this.at.x)*blend;this.at.y+=(target.y-this.at.y)*blend;
  if(aboard&&boat){const delta=Math.atan2(Math.sin(boat.heading-this.ferryHeading),Math.cos(boat.heading-this.ferryHeading))*(this.reduced?1:Math.min(1,dt*12));this.ferryHeading+=delta;this.yaw+=delta;}
  this.updateTravelLook(dt);
  this.updateCamera();
  this.ferry?.update(dt,t,this.reduced,aboard?{...this.at,heading:this.ferryHeading}:undefined);
  if(this.water)updateLakeWater(this.water.material,dt,t,this.reduced,this.o.world_view.ferry?.current,this.o.world_view.optics?.lit?this.o.world_view.entities.find(e=>e.kind==='light_receiver')?.position:undefined);
  // Both pointer hover and keyboard interaction use the same fresh scene ray.
  // Refresh while travelling too; a stationary pointer must not keep an old id.
  if(t-this.lastFocus>=60){this.lastFocus=t;this.describe(this.focusHit());}
  if(this.boat&&this.o.world_view.voyage){const p=voyageBoatPosition(this.o.world_view.voyage,t,this.reduced);this.boat.position.set(p.x/32-.5,-.19,p.y/32-.5);this.boat.rotation.z=this.reduced?0:Math.sin(t/1400)*.025;}
  if(this.companion){const blend=this.reduced?1:1-Math.exp(-dt*3),playful=(this.o.world_view.companion?.playful_until??0)>t;this.companion.position.x+=(this.at.x-.6-this.companion.position.x)*blend;this.companion.position.z+=(this.at.y-.45-this.companion.position.z)*blend;this.companion.position.y=.55+(this.reduced?0:Math.sin(t/(playful?120:700))*(playful?.09:.035));this.companion.rotation.z=this.reduced?0:playful?Math.sin(t/110)*.23:0;}
  const opticsChanged=this.optics?.update(dt,this.reduced,this.camera.position);
  this.relays?.update(dt,this.reduced);
  // Static buildings/terrain reuse the map. Turning mirrors refresh their
  // shadows, including the frame when a turn settles.
  if(opticsChanged)this.renderer.shadowMap.needsUpdate=true;
  this.weather?.update(this.rainEnabled?t:0,this.camera,this.reduced||!this.rainEnabled);
  if(this.weather){const rain=this.weather.group.getObjectByName('rain');if(rain)rain.visible=this.rainEnabled;}
  if(this.canvas.closest('[inert]')||this.isPaused)this.guidance.hide();
  else this.guidance.update(this.camera,[this.world,...(this.optics?[this.optics.group]:[]),...(this.ferry?[this.ferry.group]:[])],t,!!aboard);
  this.renderer.render(this.scene,this.camera);
  this.rendered=true;
 }
 destroy(){
  if(this.destroyed)return;this.destroyed=true;this.endTravel();this.nativePreviews=new Map();cancelAnimationFrame(this.frame);this.resize.disconnect();this.guidance.destroy();this.events.abort();
  if(document.pointerLockElement===this.canvas)document.exitPointerLock();
  this.relays?.dispose();this.relays=null;dispose(this.world);this.optics?.dispose();this.optics=null;this.ferry?.dispose();this.ferry=null;this.sun.shadow.dispose();this.renderer?.dispose();this.renderer?.forceContextLoss();
  this.weather?.dispose();
  this.viewport.replaceWith(this.canvas);delete this.canvas.dataset.renderer;
 }
}
