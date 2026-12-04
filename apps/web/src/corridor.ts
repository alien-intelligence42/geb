import { gameStorage } from './browser-save-slots';
import { translateText, localizeHTML } from './i18n';
import './corridor.css';
import './lake-opening.css';
import { LakeAudio } from './lake-audio';
import { FerryInput, type HelmAction } from './ferry-input';
import { FerryPanel, type FerryAction } from './ferry-ui';
import type { FerryState, FerryNavigation } from './ferry-types';
import { campIcon } from './pastoral';
import { echoColors, paintFilm, fieldAction, fieldObservation } from './field-notes';
import { WorldRenderer } from './world';
import { isWalkInputTarget } from './walk-input';
import { ContinuousWalk, type WalkAction, type WalkWorld } from './continuous-walk';
import { findWalkRoute } from './walk-route';
import { LakeGuide, currentLakeTask, benchmarkTask, opticalTarget } from './lake-guide';
import { LakeMenu } from './lake-menu';
import { LakeRoute } from './lake-route';
import { NativePreviewFeed } from './native-preview';
import { companionPortrait } from './companion';
import { paperBoat, shoreMarkup, shoreStory } from './shore-voyage';
import { arcMarkup, mountArc, arcAnswer, restoreArcSubmission } from './arc';
import { fetchJourney, type JourneyContext, type Journey, type FieldFilm } from './journey';
import type { CampLife, Challenge, Entity, Position, OpticsState } from './types';

interface CampProject { id:number;title:string;description:string;built:boolean;ready:boolean;source_id:string;material:string;gathered:boolean;requirements:{label:string;met:boolean}[] }
export interface CorridorState {
 optics:OpticsState; ferry:FerryState; navigation:FerryNavigation;
 community:{projects:CampProject[];letters:{from:string;title:string;body:string}[]};
 life:CampLife; seq:number; player:Position; tiles:number[][]; entities:Entity[]; seals:boolean[];
 active:Challenge|null; journal:string[]; objective:string; bridges:boolean[]; restored:boolean;
}
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
type Move={type:'move';dx:number;dy:number};
type Action=Move|WalkAction|FerryAction|{type:'interact';entity_id:string}|{type:'rotate';mirror:number;delta:number}|{type:'submit';answer:unknown}|{type:'leave'}|{type:'tend';task:string}|{type:'rest'}|{type:'gift'}|{type:'build';project:number};
const withinReach=(a:Position,b:Position)=>Math.hypot(a.x-b.x,a.y-b.y)<=1.05;
const coordinate=(n:number)=>Number(n.toFixed(2)).toString();

export class CorridorView {
 private root:HTMLElement|null=null;
 private renderer:WorldRenderer|null=null;
 private walking:ContinuousWalk|null=null;
 private helm:FerryInput|null=null;
 private ferryPanel:FerryPanel|null=null;
 private guide:LakeGuide|null=null;
 private menu:LakeMenu|null=null;
 private route:LakeRoute|null=null;
 private previews:NativePreviewFeed|null=null;
 private autoWalking=false;
 private autoWalkId=0;
 private selectedRoute:'harbor'|'benchmark'='harbor';
 private selectedGate:number|null=null;
 private pendingRecovery:number|null=null;
 private recoveryTarget:{x:number;y:number;label:string}|null=null;
 private recoveryTimer=0;
 private overlayPause:Promise<void>=Promise.resolve();
 private guidePathKey='';
 private guideWaypoint:Position|null=null;
 private ferryActionPending=false;
 private motionUiSignature='';
 private footstepDistance=0;
 private context:JourneyContext|null=null;
 private busy=false;
 private interactionPending=false;
 private notice='';
 private ticket=0;
 private facing='down';
 private loadedDraft='';
 private surveying=false;
 private filmLoading=false;
 private films:FieldFilm[]=[];
 private displayedSignals=0;
 private displayedCatches=0;
 private playfulUntil=0;
 private companionTimer=0;
 private companionDraft:string|null=null;
 private companionDetailsOpen=false;
 private companionNotice='';
 private voyageUntil=0;
 private displayedVoyage='';
 private explorationOpen=false;
 private opticalHintOpen=false;
 private opticalDevice='';
 private audio=new LakeAudio();
 get isOpen(){return !!this.root;}
 constructor(private hooks:{chamber:(context:JourneyContext,game:string,host:HTMLElement)=>Promise<void>;close:(story:boolean)=>void}){
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!this.busy&&!this.surveying)this.presentRecovery();});
  window.addEventListener('keydown',e=>{
   const interactive=isWalkInputTarget(e.target);
   if(e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||interactive||!this.root||this.root.hidden||this.interfacePaused||this.renderer?.isPaused||this.surveying||this.puzzle?.open||this.book?.open||this.film?.open)return;
   if(['e','E',' '].includes(e.key)){e.preventDefault();if(!e.repeat)void this.interactNearby();}
   else if(['q','Q'].includes(e.key)){e.preventDefault();if(!e.repeat)void this.rotateNearby(-1);}
   else if(e.key==='Escape'){e.preventDefault();void this.menu?.openMenu();}
  });
 }
 private get state(){return this.context!.state.corridor!;}
 private get book(){return this.root?.querySelector<HTMLDialogElement>('#camp-book');}
 private get film(){return this.root?.querySelector<HTMLDialogElement>('#camp-film');}
 private get puzzle(){return this.root?.querySelector<HTMLDialogElement>('#corridor-puzzle');}
 private get interfacePaused(){return !!this.menu?.open||!!this.ferryPanel?.chartOpen;}
 private stopTravelPresentation(){this.autoWalkId++;this.autoWalking=false;this.renderer?.endTravel();this.guide?.setWalking(false);}
 private pauseInterface(){
  this.ticket++;this.stopTravelPresentation();this.audio.setBoat(0,false);
  this.root?.querySelectorAll<HTMLElement>('[data-held]').forEach(button=>{delete button.dataset.held;});
  this.overlayPause=Promise.all([this.walking?.flush(),this.helm?.flush()]).then(()=>{});
  return this.overlayPause;
 }
 private resumeInterface(){void this.overlayPause.then(()=>{if(this.root&&!this.interfacePaused){this.helm?.resume();this.focusMap();this.renderFerry();this.presentRecovery();}});}
 private setExploration(open:boolean){
  this.explorationOpen=open;gameStorage.setItem('geb.lake.explore',String(open));
  if(open&&document.fullscreenElement)void document.exitFullscreen();
  this.renderOpening();
 }
 private currentTask(){
  if(this.selectedRoute==='benchmark'&&this.context?.state.arc_ready)return benchmarkTask(this.context.state,this.selectedGate);
  if(this.context?.state.arc_ready&&this.state.ferry?.skiff.recovered&&!this.state.ferry.aboard)return {
   id:'harbor-recovered',step:6,stageLabel:'雾港 · 已归航',title:'勘测艇已安全归港',
   detail:'船已经系好，去程与返程的航迹都已保存。艇上的回讯指向湖边的回声站，可以接着追踪那段失联的航路。',
   control:'留在码头看看，或选择追踪回讯，前往第一座回声站。',target:null,label:'勘测艇',action:'next-route' as const,actionLabel:'追踪回声信号',
  };
  return currentLakeTask(this.state,this.nearbyOpticalDevice()?.id);
 }
 private chooseRoute(route:'harbor'|'benchmark',gate:number|null=null){
  if(!this.context||route==='benchmark'&&(!this.context.state.arc_ready||this.state.ferry?.aboard))return;
  if(gate!==null&&!this.context.state.nodes[gate]?.unlocked)return;
  this.selectedGate=route==='benchmark'?gate:null;this.saveGate();
  this.pendingRecovery=null;this.recoveryTarget=null;clearTimeout(this.recoveryTimer);
  this.selectedRoute=route;gameStorage.setItem(`geb.lake.route.${this.context.id}`,route);
  this.menu?.closeMenu();this.setExploration(false);this.guidePathKey='';this.render();
  const target=this.currentTask().target;if(target)this.renderer?.lookAt(target.x,target.y,.6);
  this.focusMap();
 }
 private saveGate(){if(!this.context)return;const key=`geb.lake.gate.${this.context.id}`;if(this.selectedGate===null)gameStorage.removeItem(key);else gameStorage.setItem(key,String(this.selectedGate));}
 private async openRoute(){await this.menu?.openMenu();if(this.menu?.open)this.route?.focus();}
 private async request(suffix:string,body:unknown){
  const c=this.context!;
  const r=await fetch(`/api/v1/arc3/journeys/${encodeURIComponent(c.id)}${suffix}`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${c.token}`},body:JSON.stringify(body),signal:AbortSignal.timeout(40000)});
  const v=await r.json();if(!r.ok)throw new Error(v.error?.message??'回廊暂时没有回应');this.guide?.clearError();return v;
 }
 async open(context?:JourneyContext,route?:'harbor'|'benchmark'){
  if(this.root)return;
  this.mount();this.busy=true;this.setNotice('正在展开回廊地图…');
  try{
   if(context)this.context=context;
   else {
    let saved:{id:string;token:string}|null=null;
    try{saved=JSON.parse(gameStorage.getItem('geb.corridor.trial')??'null');}catch{}
    if(saved?.id&&saved.token){
     try{this.context={...saved,state:await fetchJourney(saved)};}
     catch(e){if((e as {status?:number}).status!==404)throw e;gameStorage.removeItem('geb.corridor.trial');}
    }
    if(!this.context){
     const r=await fetch('/api/v1/arc3/trials',{method:'POST',signal:AbortSignal.timeout(40000)});const v=await r.json();
     if(!r.ok)throw new Error(v.error?.message??'无法开始回廊远征');
     this.context=v;gameStorage.setItem('geb.corridor.trial',JSON.stringify({id:v.id,token:v.token}));
    }
   }
   this.context!.state=await this.request('/corridor',{});
   const c=this.context!.state.corridor!;
   const preference=route??gameStorage.getItem(`geb.lake.route.${this.context!.id}`);
   this.selectedRoute=preference==='harbor'||preference==='benchmark'?preference:this.context!.state.mode==='story'||c.ferry?.skiff.recovered||this.context!.state.signals>0?'benchmark':'harbor';
   if(!this.context!.state.arc_ready)this.selectedRoute='harbor';
   const savedGate=gameStorage.getItem(`geb.lake.gate.${this.context!.id}`);
   this.selectedGate=savedGate!==null&&/^[0-2]$/.test(savedGate)&&this.context!.state.nodes[Number(savedGate)]?.unlocked?Number(savedGate):null;
   if(route){gameStorage.setItem(`geb.lake.route.${this.context!.id}`,this.selectedRoute);this.setExploration(false);}
   const task=this.currentTask();
   const resumeObjective=c.ferry?.skiff.recovered&&this.explorationOpen?c.objective:`${task.title}。${task.detail}`;
   this.notice=c.active?'你重新展开了上次的石板。留下的刻痕还在，可以继续研究。':c.seq?`已恢复远征。${resumeObjective}`:'艾琳的无线电里传来雨声：「北边的渡口灯灭了。旧探照灯还在，试着把光送过去，我在湖上等你的信号。」';
  }catch(e){this.reportError(e);}finally{this.busy=false;this.render();if(this.context)void this.previews?.sync(this.context);if(this.selectedRoute==='benchmark'&&this.context?.state.corridor){const target=this.currentTask().target;if(target)this.renderer?.lookAt(target.x,target.y,.6);}else if(this.context?.state.corridor?.ferry?.phase==='returned'&&!this.state.ferry.aboard)this.renderer?.lookAt(-1.7,2.5,.06);}
 }
 private mount(){
  this.audio=new LakeAudio();
  this.explorationOpen=gameStorage.getItem('geb.lake.explore')==='true';
  document.querySelector<HTMLElement>('#app')!.inert=true;document.body.classList.add('corridor-open');
  this.root=document.createElement('section');this.root.className='corridor-shell';this.root.setAttribute('aria-label',translateText('异律回廊'));
  this.root.innerHTML=localizeHTML(`<header class="corridor-header"><div class="corridor-brand">GEB<span> ECHO LAKE</span></div><div class="lake-header-actions"><button class="button compact" id="lake-sound" aria-pressed="false">声音：关</button><button class="button compact" id="lake-explore" aria-expanded="false">营地与远方</button><button class="button compact" id="corridor-close">保存并离开</button></div></header>
   <div class="corridor-title"><div><div class="eyebrow">回声湖畔 · 序章</div><h1>雾港，第一束光</h1><p>修好航灯，再驾驶小艇把失联的勘测艇带回港。</p></div><div id="corridor-score" class="corridor-score"></div></div>
   <div class="corridor-layout"><section class="corridor-map-panel"><div class="corridor-map-bar"><span id="camp-calendar"></span><span id="corridor-position"></span></div><canvas id="corridor-map" tabindex="0" style="visibility:hidden" aria-label="异律回廊第一人称 3D 场景。使用进入视角按钮锁定鼠标，鼠标观察，WASD 按视角方向移动，E 交互，Esc 释放鼠标；也可拖动画面环顾。"></canvas><nav class="camp-toolbelt" aria-label="营地去处"><button data-camp-target="garden">${campIcon('seed')}<span>去花圃</span></button><button data-camp-target="campfire">${campIcon('fire')}<span>去营火</span></button><button data-camp-target="guide">${campIcon('heart')}<span>找艾琳</span></button><button id="camp-book-open">${campIcon('book')}<span>营地手账</span></button></nav><div class="camp-actions" id="camp-actions" aria-label="身边的营地互动"></div><div class="corridor-controls"><span>WASD 移动 · 鼠标观察 · E 交互 · Esc 释放</span><button class="button compact" id="corridor-interact">交互 E</button></div><div class="corridor-touch"><button data-corridor-move="0,-1" aria-label="回廊向上">↑</button><button data-corridor-move="-1,0" aria-label="回廊向左">←</button><button data-corridor-move="0,1" aria-label="回廊向下">↓</button><button data-corridor-move="1,0" aria-label="回廊向右">→</button></div><p id="corridor-notice" class="corridor-notice" role="status"></p></section>
   <aside class="corridor-sidebar"><section class="camp-life" id="camp-life"></section><section class="corridor-objective"><div class="eyebrow">下一步</div><h2 id="corridor-objective-title">进入回廊</h2><p id="corridor-objective"></p><div id="corridor-nearby"></div></section><section class="corridor-route"><div class="eyebrow">闯关路线</div><div id="corridor-stages"></div></section><details class="corridor-journal"><summary>远征手记</summary><div id="corridor-journal"></div></details></aside></div>
   <footer class="corridor-footer">回声湖营地 · 进度自动保存 <details><summary>关卡来源</summary>石碑为 GEB 原创规律题；回声门连接 ARC-AGI-3 原生环境。本地游玩记录为 UNVERIFIED。</details></footer><dialog id="corridor-puzzle"></dialog><dialog id="camp-book" aria-labelledby="camp-book-title"></dialog>`);
  document.body.append(this.root);
  const friend=document.createElement('section');friend.id='camp-companion';friend.className='camp-companion';
  this.root.querySelector('.corridor-sidebar')!.prepend(friend);
  const voyage=document.createElement('section');voyage.id='camp-voyage';voyage.className='camp-voyage';
  this.root.querySelector('.corridor-sidebar')!.prepend(voyage);
  const ribbon=document.createElement('div');ribbon.id='voyage-ribbon';ribbon.className='camp-voyage-ribbon';
  this.root.querySelector('.corridor-map-bar')!.after(ribbon);
  const host=document.createElement('div');host.id='corridor-fieldwork';host.hidden=true;
  this.root.querySelector('.corridor-layout')!.append(host);
  const film=document.createElement('dialog');film.id='camp-film';film.setAttribute('aria-labelledby','camp-film-title');this.root.append(film);
  film.addEventListener('close',()=>this.book?.querySelector<HTMLButtonElement>('[data-field-note]')?.focus({preventScroll:true}));
  this.renderer=new WorldRenderer(this.root.querySelector<HTMLCanvasElement>('#corridor-map')!);
  this.previews=new NativePreviewFeed(frames=>this.renderer?.setNativePreviews(frames));
  this.renderer.onLook=()=>{if(this.context?.state.corridor&&(this.interactionTarget()?.id??'')!==this.opticalDevice)this.renderOpening();this.renderGuidance();};
  this.guide=new LakeGuide(this.root.querySelector('.world-viewport')!,stop=>void this.actOnGuidance(stop),()=>void this.openRoute());
  const mission=document.createElement('section');mission.id='optics-mission';mission.setAttribute('aria-label',translateText('渡口灯'));this.root.querySelector('.corridor-sidebar')!.prepend(mission);
  const mobileGo=document.createElement('button');mobileGo.id='optics-mobile-go';mobileGo.className='button compact';this.root.querySelector('.corridor-title')!.append(mobileGo);
  const controls=document.createElement('div');controls.id='optics-controls';controls.hidden=true;controls.setAttribute('aria-label',translateText('操作身边的光学装置'));this.root.querySelector('.world-viewport')!.append(controls);
  this.root.querySelector('#lake-explore')!.addEventListener('click',()=>this.setExploration(!this.explorationOpen));
  this.root.querySelector('#lake-sound')!.addEventListener('click',async()=>{const enabled=await this.audio.toggle();const b=this.root?.querySelector('#lake-sound');if(b){b.textContent=translateText(enabled?'声音：开':'声音：关');b.setAttribute('aria-pressed',String(enabled));}});
  this.walking=new ContinuousWalk({
   world:()=>this.context?.state.corridor??null,
   canMove:()=>!!this.root&&!this.root.hidden&&!!this.context?.state.corridor&&!this.interfacePaused&&!this.state.active&&!this.state.ferry?.aboard&&!this.renderer?.isPaused&&!this.surveying&&!this.puzzle?.open&&!this.book?.open&&!this.film?.open&&!this.root.querySelector('#corridor-map')?.closest('[inert]'),
   busy:()=>this.busy,
   toWorld:(dx,dy)=>this.renderer!.continuousMovement(dx,dy),
   predict:position=>{if(position)this.renderer?.setLocalPosition(position);else this.renderer?.clearLocalPrediction();},
   send:action=>this.sendWalk(action),
   onStart:()=>{this.ticket++;this.stopTravelPresentation();},
   onAck:()=>this.renderMotion(),
   onRouteTarget:position=>this.renderer?.setTravelTarget(position),
  });
  this.helm=new FerryInput({enabled:()=>!!this.root&&!this.root.hidden&&!!this.context?.state.corridor?.ferry?.aboard&&!this.interfacePaused&&!this.renderer?.isPaused&&!this.surveying&&!this.puzzle?.open&&!this.book?.open&&!this.film?.open,send:action=>this.sendHelm(action)});
  this.ferryPanel=new FerryPanel(this.root.querySelector('.corridor-sidebar')!,this.root.querySelector('.world-viewport')!,{act:action=>void this.ferryAct(action),approach:()=>void this.approachFerry(),explore:()=>this.setExploration(true),chartChanged:open=>{if(open)void this.pauseInterface().then(()=>{if(!this.interfacePaused)this.resumeInterface();});else this.resumeInterface();}});
  const reference=document.createElement('details');reference.id='lake-reference';
  reference.innerHTML=localizeHTML('<summary>手册与航图 <span>需要时展开</span></summary><div></div>');
  reference.querySelector('div')!.append(this.root.querySelector('#optics-mission')!,this.root.querySelector('#ferry-mission')!);
  this.root.querySelector('.corridor-sidebar')!.prepend(reference);
  this.renderer.bindMovementControls((button,dx,dy)=>{this.walking!.bindButton(button,dx,dy);this.helm!.bindButton(button,dx,dy);});
  this.renderer.onMove=(dx,dy)=>{void this.walking?.tap(dx,dy);};
  this.renderer.onInteract=()=>void this.interactNearby();
  this.renderer.onCompanion=()=>this.petCompanion();
  this.renderer.onVoyage=()=>void this.walkToShore();
  this.renderer.onEntity=id=>void this.clickEntity(id);
  this.renderer.onTile=p=>void this.walk(p);
  this.root.querySelectorAll<HTMLButtonElement>('[data-camp-target]').forEach(b=>b.onclick=()=>{const e=this.context?.state.corridor?.entities.find(e=>e.id===b.dataset.campTarget);if(e)void this.walk(e.position,e);});
  this.root.querySelector('#camp-book-open')!.addEventListener('click',()=>this.openBook());
  this.book!.addEventListener('cancel',e=>{e.preventDefault();this.book!.close();this.focusMap();});
  this.root.querySelector('#corridor-close')!.addEventListener('click',()=>this.close());
  this.root.querySelector('#corridor-interact')!.addEventListener('click',()=>void this.interactNearby());
  this.root.querySelectorAll<HTMLButtonElement>('[data-corridor-move]').forEach(b=>{const [dx,dy]=b.dataset.corridorMove!.split(',').map(Number);this.walking!.bindButton(b,dx,dy);this.helm!.bindButton(b,dx,dy);});
  this.puzzle!.addEventListener('cancel',e=>{e.preventDefault();void this.send({type:'leave'});});
  this.puzzle!.addEventListener('click',()=>queueMicrotask(()=>{const c=this.context?.state.corridor?.active;if(c)gameStorage.setItem(`geb.corridor.draft.${c.id}`,JSON.stringify(arcAnswer(c)));}));
  this.menu=new LakeMenu(this.root,this.root.querySelector('.world-viewport')!,{pause:()=>this.pauseInterface(),resume:()=>this.resumeInterface()});
  this.route=new LakeRoute(this.root.querySelector('#lake-menu .lake-menu-body')!,route=>this.chooseRoute(route),index=>this.chooseRoute('benchmark',index));
  this.renderer.onPause=()=>{void this.menu?.openMenu();};
  for(const button of this.root.querySelectorAll<HTMLButtonElement>('.world-touch-controls [data-step]')){
   button.addEventListener('pointerdown',()=>{button.dataset.held='true';});
   for(const event of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(event,()=>{delete button.dataset.held;});
  }
 }
 private async close(){
  if(this.surveying)return;this.ticket++;await this.walking?.flush();await this.helm?.flush();if(this.busy||!this.root){this.helm?.resume();return;}this.route?.destroy();this.route=null;this.menu?.destroy();this.menu=null;this.helm?.destroy();this.helm=null;this.ferryPanel?.destroy();this.ferryPanel=null;this.guide?.destroy();this.guide=null;this.guidePathKey='';this.guideWaypoint=null;this.walking?.destroy();this.walking=null;this.puzzle?.close();this.book?.close();this.film?.close();this.renderer?.destroy();this.renderer=null;this.root?.remove();this.root=null;
  this.previews?.destroy();this.previews=null;this.autoWalking=false;this.autoWalkId++;
  document.body.classList.remove('corridor-open');document.querySelector<HTMLElement>('#app')!.inert=false;
  this.hooks.close(this.context?.state.mode==='story');this.context=null;this.loadedDraft='';this.films=[];
  this.audio.destroy();this.opticalHintOpen=false;this.opticalDevice='';this.motionUiSignature='';this.footstepDistance=0;
  clearTimeout(this.recoveryTimer);this.recoveryTarget=null;this.pendingRecovery=null;this.selectedGate=null;
  clearTimeout(this.companionTimer);this.playfulUntil=0;this.companionDraft=null;this.companionNotice='';this.companionDetailsOpen=false;this.voyageUntil=0;this.displayedVoyage='';
 }
 updateFieldwork(context:JourneyContext){
  if(!this.root||context.id!==this.context?.id)return;
  const before=this.displayedSignals;
  this.context=context;
  if(context.state.signals>before){this.pendingRecovery=context.state.signals-1;this.selectedGate=null;this.saveGate();this.notice='透镜里的信标回应了。看，湖上的木桥已经接通；收起透镜，就能继续向前。';}
  else if((context.state.echo_hunt?.catches.length??0)>this.displayedCatches){
   const hunt=context.state.echo_hunt;
   this.notice=hunt.companion?`${hunt.name}睁开了眼睛！收起透镜，它想跟你去湖边散散步。`:'一束光落在湖面，又钻进了你的瓶子。小家伙离醒来更近了一点。';
  }
  const voyage=context.state.echo_hunt?.voyage;
  if(voyage&&`${voyage.status}:${voyage.step}`!==this.displayedVoyage){
   if(voyage.status==='ready')this.notice='两拍灯号传过了雾。纸船转向岸边，带着这束光回来，决定这封信的去处吧。';
   else if(voyage.status==='sailing'&&voyage.step===1)this.notice='第一拍，收到了。纸船转过了一个角度，还在等你的下一拍。';
   else if(voyage.status==='failed')this.notice=voyage.last_message;
  }
  this.render();
 }
 private setSurveying(value:boolean){
  this.surveying=value;this.root!.classList.toggle('surveying',value);
  for(const selector of ['.corridor-map-panel','.corridor-sidebar','.corridor-header','#corridor-puzzle','#camp-book'])this.root!.querySelector<HTMLElement>(selector)!.inert=value;
  this.root!.querySelector<HTMLElement>('#corridor-fieldwork')!.hidden=!value;
 }
 async resume(){
  if(!this.root||!this.context)return;
  const before=this.context.state.signals;this.busy=true;
  const host=this.root.querySelector<HTMLElement>('#corridor-fieldwork')!;
  host.innerHTML=localizeHTML('<p class="arcade-notice" role="status">正在收起透镜，接收湖边的回讯…</p>');
  document.querySelector<HTMLElement>('#app')!.inert=true;
  try{this.context.state=await fetchJourney(this.context);if(this.context.state.signals>before){this.pendingRecovery=this.context.state.signals-1;this.selectedGate=null;this.saveGate();}this.notice=this.context.state.signals>before?(this.context.state.signals===3?'三座岛的回声同时响起。沿木桥回营地，敲响归航钟。':'回声落入桥墩，断桥上铺回了木板。下一座岛已可抵达，营地手账也收到了新的来信。'):this.context.state.echo_hunt?.voyage?.status==='ready'?'两拍灯号已接通。去岸边，把灯留给归来的人，或让纸船带它去远方。':this.context.state.echo_hunt?.companion?`${this.context.state.echo_hunt.name}轻轻碰了碰你的肩膀。走几步试试——它已经学会跟着你了。`:this.context.state.field_notes?.length?'你收起透镜。带回的底片已经夹进营地手账，小屋前也挂起了它们的颜色。':'你收起透镜，仍站在湖边。环境里的每一步都已保存，下次可以接着研究。';}
  catch(e){this.reportError(e);}finally{this.busy=false;host.replaceChildren();this.setSurveying(false);this.render();if(this.context)void this.previews?.sync(this.context);if(this.selectedRoute==='benchmark'&&this.currentTask().action==='approach'){const target=this.guideWaypoint??this.currentTask().target;if(target)this.renderer?.lookAt(target.x,target.y,.6);}this.presentRecovery();this.focusMap();}
 }
 private presentRecovery(){
  if(!this.root||this.surveying||this.interfacePaused||this.renderer?.isPaused||this.book?.open||this.puzzle?.open||this.film?.open||document.hidden)return;
  const index=this.pendingRecovery;this.pendingRecovery=null;
  if(index===null||!this.context?.state.nodes[index]?.recovered)return;
  this.renderer?.presentRecovery(index);this.audio.play('light');
  const target=index===0?{x:6,y:9}:index===1?{x:9,y:4}:this.state.entities.find(e=>e.id==='bell')?.position;
  if(!target)return;
  this.recoveryTarget={...target,label:index<2?'新接通的木桥':'三枚信标已接通 · 返回归航钟'};
  this.renderer?.lookAt(target.x,target.y,.4);this.renderGuidance();
  clearTimeout(this.recoveryTimer);this.recoveryTimer=window.setTimeout(()=>{this.recoveryTarget=null;this.renderGuidance();},4200);
 }
 private focusMap(){this.root?.querySelector<HTMLCanvasElement>('#corridor-map')?.focus({preventScroll:true});}
 private setNotice(message:string){this.notice=message;if(this.menu)this.menu.record(message);else {const el=this.root?.querySelector('#corridor-notice');if(el)el.textContent=translateText(message);}}
 private reportError(error:unknown){this.notice=(error as Error).message;this.guide?.showError(this.notice);}
 private renderScene(){
  const c=this.context?.state.corridor,s=this.context?.state;if(!c||!s||!this.renderer)return;
  this.renderer!.set({run_id:this.context!.id,actor:'human',world_view:{id:'arc3',ferry:c.ferry,navigation:c.navigation,optics:c.optics,camp:c.life,field_notes:s.field_notes,voyage:{status:s.echo_hunt?.voyage?.status??'idle',step:s.echo_hunt?.voyage?.step??0,color:s.echo_hunt?.voyage?.color??11,ending:s.echo_hunt?.voyage?.ending??null,celebrate_until:this.voyageUntil},companion:s.echo_hunt?.companion?{name:s.echo_hunt.name,colors:s.echo_hunt.catches.map(c=>c.color),playful_until:this.playfulUntil}:undefined,name:'异律回廊',width:16,height:12,tiles:c.tiles,player:c.player,facing:this.facing,entities:c.entities,quest_order:['seal-0','seal-1','seal-2']},progress:{inventory:s.nodes.flatMap((n,i)=>n.recovered?[`island-${i+1}`]:[]),completed:c.seals.flatMap((v,i)=>v?[`seal-${i}`]:[]),quest_started:true,portal_open:c.restored}});
  if(!c.ferry?.aboard)this.walking?.sync();
  this.renderGuidance();
 }
 private renderGuidance(){
  const c=this.context?.state.corridor;
  if(!c||!this.renderer||!this.guide)return;
  const visible=!this.surveying&&!c.active&&!this.book?.open&&!this.film?.open;
  const task=this.currentTask();
  const device=this.nearbyOpticalDevice(),deviceAction=!!device&&device.id===task.entity?.id&&['power','observe'].includes(task.action);
  const contextAction=deviceAction||!!c.ferry?.aboard&&(task.action==='chart'||['attach','moor'].includes(task.action)&&currentLakeTask(c).action===task.action);
  this.guide.set(visible?task:null,contextAction);
  if(visible&&this.recoveryTarget&&this.selectedRoute==='benchmark'&&!c.ferry?.aboard){this.renderer.setGuidance({...this.recoveryTarget,height:.2});return;}
  if(!visible||!task.target){this.renderer.setGuidance(null);return;}
  if(deviceAction||task.action==='enter'){this.renderer.setGuidance(null);return;}
  if(c.ferry?.aboard){this.renderer.setGuidance({...task.target,label:task.label,height:.55});return;}
  const ferryTask=this.selectedRoute!=='benchmark'||c.ferry?.aboard;
  const target=ferryTask&&c.optics.restored?{x:0,y:2}:task.target;
  const key=JSON.stringify([c.player.x.toFixed(1),c.player.y.toFixed(1),target,c.optics.restored,c.bridges]);
  if(key!==this.guidePathKey){
   this.guidePathKey=key;
   const route=this.routeTo(target,task.entity);
   this.guideWaypoint=route?.find(p=>Math.hypot(p.x-c.player.x,p.y-c.player.y)>.65)??null;
  }
  const waypoint=this.guideWaypoint;
  this.renderer.setGuidance(waypoint?{...waypoint,label:`沿路去${task.label}`,height:.16,waypoint:true}:{...task.target,label:task.label,height:ferryTask&&c.optics.restored?.14:.7});
 }
 private async actOnGuidance(stop=false){
  if(!this.context?.state.corridor||this.surveying||this.state.active)return;
  if(stop||this.autoWalking){this.ticket++;this.stopTravelPresentation();await this.walking?.flush();this.focusMap();return;}
  const task=this.currentTask();
  if(task.action==='approach'){
   if(this.selectedRoute!=='benchmark'&&this.state.optics.restored)await this.approachFerry();
   else if(task.target)await this.walk(task.target,task.entity,false);
  }else if(task.action==='power')await this.interact('lamp-source');
  else if(task.action==='observe'&&task.target){
   this.ticket++;if(await this.walking?.flush()===false)return;
   this.renderer?.lookAt(task.target.x,task.target.y,.65);this.focusMap();
   if(!matchMedia('(prefers-reduced-motion: reduce)').matches)this.root?.querySelector('#optics-controls')?.animate([{boxShadow:'0 0 0 4px #efd5a1, 0 0 24px #efd5a180'},{boxShadow:'0 0 0 0 transparent'}],{duration:1800});
  }else if(task.action==='board')await this.ferryAct({type:'board'});
  else if(task.action==='attach')await this.ferryAct({type:'tow',attach:true});
  else if(task.action==='moor')await this.ferryAct({type:'moor'});
  else if(task.action==='chart')this.ferryPanel?.showChart();
  else if(task.action==='explore')this.setExploration(true);
  else if(task.action==='enter'&&task.entity)await this.interact(task.entity.id);
  else if(task.action==='route')await this.openRoute();
  else if(task.action==='next-route')this.chooseRoute('benchmark');
  this.renderGuidance();
 }
 private motionKey(){
  const c=this.context?.state.corridor;if(!c)return '';
  return JSON.stringify([c.entities.filter(e=>withinReach(e.position,c.player)).map(e=>e.id),this.interactionTarget()?.id,c.life.day,c.life.phase,c.ferry?.can_board,withinReach(c.player,{x:4,y:9}),!!c.active]);
 }
 private renderMotion(){
  if(!this.root||!this.context?.state.corridor)return;
  if(this.motionKey()!==this.motionUiSignature){this.render();return;}
  this.renderScene();
  const p=this.state.player;this.root.querySelector('#corridor-position')!.textContent=translateText(`${coordinate(p.x)} : ${coordinate(p.y)}`);
  this.setNotice(this.notice);
 }
 private async sendWalk(action:WalkAction):Promise<WalkWorld|null>{
  if(this.busy||this.surveying||!this.context?.state.corridor||!this.root)return null;
  const id=this.context.id,before={...this.state.player};this.busy=true;
  this.facing=action.dy<0?'up':action.dy>0?'down':action.dx<0?'left':'right';
  try{
   const v=await this.request('/corridor/actions',{observation_seq:this.state.seq,action});
   if(this.context?.id!==id)return null;
   this.context.state=v.state;
   this.footstepDistance+=Math.hypot(this.state.player.x-before.x,this.state.player.y-before.y);
   if(this.footstepDistance>=.22){this.playFootstep();this.footstepDistance%=.22;}
   return this.state;
  }catch(e){this.reportError(e);if(this.context?.id===id){try{this.context.state=await fetchJourney(this.context);}catch{}}return null;}
  finally{this.busy=false;}
 }
 private renderFerry(){
  if(!this.root||!this.context?.state.corridor)return;
  const c=this.state,f=c.ferry;
  this.ferryPanel?.set(f,c.navigation,c.optics.restored,c.optics.lit,this.ferryActionPending);
  this.audio.setBoat(f?Math.hypot(f.boat.vx,f.boat.vy):0,!!f?.aboard&&!this.renderer?.isPaused&&!this.interfacePaused);
  const directions:Record<string,[string,string]>=f?.aboard?{'0,-1':['推进','按住推进'],'-1,0':['左舵','向左转舵'],'0,1':['减速','按住减速'],'1,0':['右舵','向右转舵']}:{'0,-1':['↑','向前行走'],'-1,0':['←','向左行走'],'0,1':['↓','向后行走'],'1,0':['→','向右行走']};
  for(const button of this.root.querySelectorAll<HTMLButtonElement>('.world-touch-controls [data-step]')){const [text,label]=directions[button.dataset.step!]!;if(button.textContent!==text)button.textContent=translateText(text);button.setAttribute('aria-label',translateText(label));}
  this.root.classList.toggle('lake-sailing',!!f?.aboard);
  this.root.querySelector('.corridor-controls>span')!.textContent=translateText(f?.aboard?'W 加油 · S 倒车 / 减速 · A/D 转舵 · E 系缆 / 靠泊':'WASD 连续行走 · 鼠标观察 · E 交互 · Esc 释放');
  if(c.optics.restored){
   this.root.querySelector('.corridor-title h1')!.textContent=translateText(f?.phase==='returned'?'雾港，两艘归船':'雾港，循灯归航');
   this.root.querySelector('.corridor-title p')!.textContent=translateText(f?.phase==='returned'?'航灯还亮着。你带回的勘测艇，已经系在码头旁。':f?.skiff.attached?'拖缆已接好，把勘测艇带回码头。转弯时留意身后的船。':'去西北礁湾，把失去动力的勘测艇带回灯下。');
   const mobile=this.root.querySelector<HTMLButtonElement>('#optics-mobile-go')!;
   mobile.textContent=translateText(f?.can_board?'登船 →':'前往码头 →');mobile.onclick=()=>void this.approachFerry();
  }
 }
 private playFootstep(){
  const {x,y}=this.state.player,px=Math.round(x),py=Math.round(y);
  const onPier=px<=5&&py<=4||px===5&&py<=6||['6,9','7,9','9,4','10,4','0,2','0,3'].includes(`${px},${py}`);
  this.audio.play('step',onPier?'stone':'ground');
 }
 private async sendHelm(action:HelmAction):Promise<boolean>{
  if(this.busy||this.surveying||!this.context?.state.corridor?.ferry?.aboard||!this.root)return false;
  const id=this.context.id,before=this.state.ferry;this.busy=true;
  try{
   const v=await this.request('/corridor/actions',{observation_seq:this.state.seq,action});
   if(this.context?.id!==id)return false;
   this.context.state=v.state;
   if(this.state.ferry.collisions>before.collisions)this.audio.play('impact');
   if(v.message)this.notice=v.message;
   return true;
  }catch(e){this.reportError(e);try{if(this.context?.id===id)this.context.state=await fetchJourney(this.context);}catch{}return false;}
  finally{this.busy=false;if(this.root&&this.context?.id===id){this.renderScene();this.renderFerry();this.setNotice(this.notice);const p=this.state.player;this.root.querySelector('#corridor-position')!.textContent=translateText(`${coordinate(p.x)} : ${coordinate(p.y)}`);}}
 }
 private async ferryAct(action:FerryAction){
  if(this.ferryActionPending||!this.context?.state.corridor)return;
  this.ferryActionPending=true;this.ticket++;
  try{
   if(await this.walking?.flush()===false||await this.helm?.flush()===false)return;
   const ok=await this.send(action);
   if(ok){this.audio.play(action.type==='moor'&&this.state.ferry.phase==='returned'?'light':'hitch');if(action.type==='moor'){if(this.context?.state.arc_ready&&this.selectedRoute==='benchmark')this.chooseRoute('benchmark');else{gameStorage.setItem(`geb.lake.route.${this.context!.id}`,'harbor');this.renderer?.lookAt(-1.7,2.5,.06);this.renderGuidance();}}this.focusMap();}
  }finally{this.ferryActionPending=false;this.helm?.resume();this.renderFerry();}
 }
 private async ferryInteract(){
  if(this.ferryActionPending)return;
  if(await this.helm?.flush()===false){this.helm?.resume();return;}
  const f=this.context?.state.corridor?.ferry;
  if(f?.can_moor)await this.ferryAct({type:'moor'});
  else if(f?.can_attach)await this.ferryAct({type:'tow',attach:true});
  else{this.setNotice(f?.skiff.attached?'拖缆已经接好。回到暖灯旁，收油减速后按 E 靠泊。':'靠近勘测艇，先松开油门或按 S 减速，再按 E 系上拖缆。');this.helm?.resume();}
 }
 private async approachFerry(){
  if(this.state.ferry?.aboard)return;
  if(this.state.ferry?.can_board){await this.ferryAct({type:'board'});return;}
  await this.walk({x:0,y:2});
  if(this.state.ferry?.can_board){if(!this.renderer?.travelLookCancelled)this.renderer?.lookAt(-1.2,2,.05);this.setNotice('小艇就在脚边。按 E 登船；W 加油，S 倒车，A / D 掌舵。');this.focusMap();}
 }
 private render(){
  if(!this.root)return;
  this.setNotice(this.notice);
  const c=this.context?.state.corridor,s=this.context?.state;if(!c||!s)return;
  this.route?.set(s,this.selectedRoute,this.selectedGate);
  this.displayedSignals=s.signals;
  this.displayedCatches=s.echo_hunt?.catches.length??0;
  this.displayedVoyage=`${s.echo_hunt?.voyage?.status??'idle'}:${s.echo_hunt?.voyage?.step??0}`;
  this.root.querySelector<HTMLCanvasElement>('#corridor-map')!.style.visibility='visible';
  // WorldRenderer only renders this server-authored map; game state stays in Rust.
  this.renderScene();
  this.renderOpening();
  this.renderFerry();
  this.renderVoyage();
  this.renderCompanion();
  this.renderLife(c);
  this.root.querySelector('#corridor-position')!.textContent=translateText(`${coordinate(c.player.x)} : ${coordinate(c.player.y)}`);
  this.root.querySelector('#corridor-score')!.innerHTML=localizeHTML(`<span>回声</span><strong>${s.signals}<small> / 3</small></strong><span>${c.restored?'航路已连通':'每一段回声，接通一段归途'}</span>`);
  this.root.querySelector('#corridor-objective-title')!.textContent=translateText(c.restored?'归航者，欢迎回来':s.signals===3?'敲响归航钟':'去湖边展开透镜');
  this.root.querySelector('#corridor-objective')!.textContent=translateText(c.objective);
  this.root.querySelector('#corridor-stages')!.innerHTML=localizeHTML(s.nodes.map((n,i)=>`<div class="corridor-stop"><button class="corridor-stage ${n.recovered?'complete':n.unlocked?'current':''}" data-corridor-target="gate-${i}" ${!n.unlocked||this.busy?'disabled':''}><span class="corridor-stage-mark">${n.recovered?'✓':i+1}</span><span><b>${esc(n.title)}</b><small>${n.recovered?'桥已接通 · 仍可深入':!n.unlocked?'断桥彼端':'走近回声门 · 展开透镜'}</small></span></button><button class="corridor-study" data-corridor-study="seal-${i}" ${!n.unlocked||this.busy?'disabled':''}>${c.seals[i]?'重读石碑':'研究石碑'} <span>可选 · 旧日刻痕</span></button></div>`).join(''));
  this.root.querySelectorAll<HTMLButtonElement>('[data-corridor-target]').forEach(b=>b.onclick=()=>{const e=c.entities.find(e=>e.id===b.dataset.corridorTarget)!;void this.walk(e.position,e);});
  this.root.querySelectorAll<HTMLButtonElement>('[data-corridor-study]').forEach(b=>b.onclick=()=>{const e=c.entities.find(e=>e.id===b.dataset.corridorStudy)!;void this.walk(e.position,e);});
  const near=c.entities.filter(e=>!(e.kind==='find'&&e.completed)&&(e.kind!=='bell'||s.signals===3)&&withinReach(e.position,c.player));
  const goal=c.entities.find(e=>e.id===(s.signals===3?'bell':`gate-${s.signals}`))!;
  this.root.querySelector('#corridor-nearby')!.innerHTML=localizeHTML(near.map(e=>`<button class="button compact full" data-corridor-near="${e.id}" ${this.busy?'disabled':''}>${({bell:'敲响',seal:'查看',gate:'进入',guide:'交谈 · ',garden:'查看',campfire:'查看',find:'拾取'} as Record<string,string>)[e.kind]??'查看'}${esc(e.name)}</button>`).join('')||`<button class="button compact full" id="corridor-goal" ${this.busy?'disabled':''}>前往${esc(goal.name)}</button>`);
  this.root.querySelector('#corridor-goal')?.addEventListener('click',()=>void this.walk(goal.position,goal));
  this.root.querySelectorAll<HTMLButtonElement>('[data-corridor-near]').forEach(b=>b.onclick=()=>void this.interact(b.dataset.corridorNear!));
  this.root.querySelector('#corridor-journal')!.innerHTML=localizeHTML(c.journal.map(j=>`<p>${esc(j)}</p>`).join('')+s.nodes.filter(n=>n.recovered).map(n=>`<p class="complete">${esc(n.title)}：回声已带回。${n.mastered?'门内全部关卡已通过。':'可以继续挑战更深的关卡。'}</p>`).join('')+(c.restored?'<p class="corridor-reward">归航者徽记已获得。远征队的回讯，终于穿过回廊。</p>':''));
  this.renderPuzzle();
  if(this.book?.open)this.renderBook();
  this.motionUiSignature=this.motionKey();
 }
 private renderOpening(){
  const c=this.context?.state.corridor,root=this.root;if(!c||!root)return;
  const o=c.optics;if(!o)return;
  root.classList.toggle('lake-chapter-two',o.restored);
  root.classList.toggle('lake-sailing',!!c.ferry?.aboard);
  root.classList.toggle('lake-focused',!this.explorationOpen);
  root.classList.toggle('lake-lit',o.lit);
  const toggle=root.querySelector('#lake-explore')!;toggle.setAttribute('aria-expanded',String(this.explorationOpen));
  toggle.textContent=translateText(this.explorationOpen?'收起其他探索':'营地与远方');
  const offCourse=o.powered&&!o.lit&&!o.hit?.startsWith('mirror-');
  const target=opticalTarget(c);
  const device=this.interactionTarget();this.opticalDevice=device?.id??'';
  const title=o.lit?'渡口看见你了':o.restored?'灯还需要这束光':!o.powered?'先找到旧探照灯':offCourse?'光偏离了下一面镜子':o.aligned===0?'让第一面镜子接住光':o.aligned<3?'沿着光，继续往前':'把最后一束光送到灯塔';
  const text=o.lit?'航灯已经亮起。下一步去西侧码头登船，找到失去动力的勘测艇，再把它带回这里。':o.restored?'你转开了光路，渡口灯也随之熄灭。刚才发现的路还在，随时可以把光接回来。':!o.powered?'检修台在营地北面。走近探照灯，按 E 打开电源。':offCourse?`光从${target?.name??'镜面'}折向了别处。继续检查这面镜子，观察每次转动后的光束。`:o.aligned===0?`光束停在${target?.name??'第一面镜子'}。走近后用 Q / E 转动，观察亮面和黑色背板。`:`光束已到达${target?.name??'下一面镜子'}。继续检查它，让光最终照进码头接收器。`;
  const panel=root.querySelector('#optics-mission')!;
  panel.innerHTML=localizeHTML(`<div class="optics-kicker"><span>${o.restored?'渡口修复 · 已完成':'眼前的事'}</span><i class="${o.lit?'lit':''}"></i></div><h2>${title}</h2><p>${text}</p><div class="optics-circuit" aria-label="光路状态"><span class="${o.powered?'on':''}" title="探照灯">光源</span>${[0,1,2].map(i=>`<i class="${o.powered&&o.aligned>i?'on':''}"></i><span class="${o.powered&&o.aligned>i?'on':''}" title="第 ${i+1} 面镜子">${['Ⅰ','Ⅱ','Ⅲ'][i]}</span>`).join('')}<i class="${o.lit?'on':''}"></i><span class="${o.lit?'on':''}" title="渡口灯">渡口</span></div>${o.lit?'<button id="optics-view" class="button full">走到码头，准备登船</button>':target?`<button id="optics-approach" class="button full" ${this.busy?'disabled':''}>${!o.powered?'走到探照灯旁':`走到${esc(target.name)}旁`}</button>`:''}<details class="optics-help" ${this.opticalHintOpen?'open':''}><summary>需要一点线索</summary><p>镜子只有亮面反光，黑色背面会挡住光。站到侧面看一看，再用 <kbd>Q</kbd> / <kbd>E</kbd> 向两边转动。目标是让光在三面镜子之间拐弯。</p><p>用鼠标环顾或右键拖动，可以直接看见光的来路和去向。没有倒计时，慢慢试。</p></details>${o.restored?'<button id="optics-more" class="text-button">可选：营地与回声门 →</button>':''}`);
  panel.querySelector('details')?.addEventListener('toggle',e=>{this.opticalHintOpen=(e.currentTarget as HTMLDetailsElement).open;});
  const approach=()=>{if(target){this.focusMap();if(innerWidth<=760)root.querySelector('#corridor-map')!.scrollIntoView({block:'center'});void this.walk(target.position,target,false);}};
  const lookout=()=>{this.focusMap();if(innerWidth<=760)root.querySelector('#corridor-map')!.scrollIntoView({block:'center'});void this.walk({x:0,y:2});};
  panel.querySelector('#optics-approach')?.addEventListener('click',approach);
  panel.querySelector('#optics-view')?.addEventListener('click',lookout);
  const mobileGo=root.querySelector<HTMLButtonElement>('#optics-mobile-go')!;mobileGo.textContent=translateText(o.lit?'去观景台 →':o.powered?'跟着光走 →':'前往检修台 →');mobileGo.disabled=this.busy;mobileGo.onclick=o.lit?lookout:approach;
  panel.querySelector('#optics-more')?.addEventListener('click',()=>this.setExploration(true));
  const controls=root.querySelector<HTMLElement>('#optics-controls')!;
  const task=this.currentTask(),handledByGuide=task.action==='enter'&&task.entity?.id===device?.id;
  controls.hidden=!device||this.surveying||!!c.active||!!c.ferry?.aboard||handledByGuide;
  controls.dataset.pending=String(this.interactionPending);controls.setAttribute('aria-busy',String(this.interactionPending));
  this.renderGuidance();
  if(!device)return;
  const disabled=this.busy?'disabled':'';
  controls.dataset.entityId=device.id;
  controls.setAttribute('aria-label',translateText(`操作${device.name}`));
  const actionLabel=({gate:'展开透镜',seal:'查看刻痕',guide:'交谈',garden:'查看花圃',campfire:'坐到营火旁',find:'拾取',bell:'敲响归航钟'} as Record<string,string>)[device.kind]??'查看';
  controls.innerHTML=localizeHTML(`<div><small>伸手可及</small><strong>${esc(device.name)}</strong></div>${device.kind==='mirror'?`<button data-optics-turn="-1" ${disabled} aria-label="向左转动${esc(device.name)}"><kbd>Q</kbd> ↶</button><button data-optics-turn="1" ${disabled} aria-label="向右转动${esc(device.name)}">↷ <kbd>E</kbd></button>`:device.kind==='light_source'?`<button id="optics-power" ${disabled}><kbd>E</kbd> ${o.powered?'关掉电源':'打开电源'}</button>`:device.kind==='light_receiver'?`<span class="optics-receiver-status">${o.lit?'光已抵达':'等待光束'}</span>`:`<button id="lake-context-action" ${disabled}><kbd>E</kbd> ${actionLabel}</button>`}`);
  controls.querySelectorAll<HTMLButtonElement>('[data-optics-turn]').forEach(b=>b.onclick=()=>void this.send({type:'rotate',mirror:Number(device.id.split('-')[1]),delta:Number(b.dataset.opticsTurn)}));
  controls.querySelector('#optics-power')?.addEventListener('click',()=>void this.interact(device.id));
  controls.querySelector('#lake-context-action')?.addEventListener('click',()=>void this.interact(device.id));
 }
 private async rotateNearby(delta:number){
  if(!this.context?.state.corridor||this.surveying||this.interactionPending)return;
  this.ticket++;if(await this.walking?.flush()===false||this.busy)return;
  const mirror=this.nearbyOpticalDevice();
  if(mirror?.kind==='mirror')await this.send({type:'rotate',mirror:Number(mirror.id.split('-')[1]),delta});
 }
 private nearbyOpticalDevice(){
  const target=this.interactionTarget();return target&&['mirror','light_source','light_receiver'].includes(target.kind)?target:undefined;
 }
 private interactionTarget(){
  const c=this.context?.state.corridor;if(!c||c.ferry?.aboard)return;
  const nearby=c.entities.filter(e=>!e.locked&&!(e.kind==='find'&&e.completed)&&(e.kind!=='bell'||this.context!.state.signals===3)&&withinReach(e.position,c.player));
  const focused=this.renderer?.focusedEntity;
  const aimed=nearby.find(e=>e.id===focused);if(aimed)return aimed;
  // A named control remains usable when the pointer moves down to its button.
  const available=this.explorationOpen?nearby:nearby.filter(e=>!['guide','garden','campfire'].includes(e.kind));
  return available.find(e=>e.id===this.opticalDevice)??available.sort((a,b)=>Math.hypot(a.position.x-c.player.x,a.position.y-c.player.y)-Math.hypot(b.position.x-c.player.x,b.position.y-c.player.y))[0];
 }
 private renderVoyage(){
  const panel=this.root?.querySelector<HTMLElement>('#camp-voyage'),ribbon=this.root?.querySelector<HTMLElement>('#voyage-ribbon');
  if(!panel||!ribbon||!this.context)return;
  const voyage=this.context.state.echo_hunt?.voyage,story=shoreStory(voyage);
  const near=withinReach(this.state.player,{x:4,y:9});
  const next=this.nextEchoTarget();
  const nextNode=next?.kind==='gate'?this.context.state.nodes[Number(next.id.split('-')[1])]:undefined;
  const nextLabel=this.state.restored?'重访回声门':next?.kind==='bell'?'前往归航钟':`继续探索${nextNode?.title??'回声门'}`;
  panel.innerHTML=localizeHTML(shoreMarkup(voyage,near,this.busy||!!this.state.active,nextLabel));
  panel.classList.toggle('shore-celebrating',this.voyageUntil>performance.now());
  ribbon.innerHTML=localizeHTML(`${paperBoat()}<div><b>${story.title}</b><small>${voyage?.status==='sailing'?`灯号 ${voyage.step} / 2 · 雾里有人在听`:voyage?.status==='complete'?'这段湖畔故事，留下了你的选择':'雾湖来信 · 两拍灯号，一封回信'}</small></div><button id="voyage-map-cta" ${this.busy||this.state.active?'disabled':''}>${voyage?.status==='ready'?'回岸边放灯':voyage?.status==='complete'?(this.state.restored?'重访回声门':next?.kind==='bell'?'前往归航钟':'继续找回声'):'去发灯号'}</button>`);
  const go=()=>{if(voyage?.status==='complete')this.continueEcho();else if(voyage?.status==='ready')void this.walkToShore();else this.goVoyage();};
  panel.querySelector('#voyage-go')?.addEventListener('click',go);
  panel.querySelector('#voyage-next-echo')?.addEventListener('click',()=>this.continueEcho());
  panel.querySelector('#voyage-return-shore')?.addEventListener('click',()=>void this.walkToShore());
  ribbon.querySelector('#voyage-map-cta')?.addEventListener('click',go);
  panel.querySelectorAll<HTMLButtonElement>('[data-voyage-ending]').forEach(b=>b.onclick=()=>void this.endVoyage(b.dataset.voyageEnding as 'harbor'|'faraway'));
 }
 private nextEchoTarget(){
  if(!this.context)return;
  const next=this.context.state.nodes.findIndex(node=>node.unlocked&&!node.recovered);
  const id=this.state.restored?'gate-0':next>=0?`gate-${next}`:this.context.state.signals===3?'bell':'gate-0';
  return this.state.entities.find(entity=>entity.id===id);
 }
 private continueEcho(){
  if(this.busy||this.surveying||this.state.active)return;
  const target=this.nextEchoTarget();if(target)void this.walk(target.position,target);
 }
 private goVoyage(){
  if(this.busy||this.surveying||this.state.active)return;
  const gate=this.state.entities.find(e=>e.id==='gate-0');if(gate)void this.walk(gate.position,gate);
 }
 private async walkToShore(){
  if(this.busy||this.surveying||this.state.active)return;
  const ticket=this.ticket+1;
  await this.walk({x:4,y:9});
  if(!this.root||this.surveying||this.busy||ticket!==this.ticket)return;
  const near=withinReach(this.state.player,{x:4,y:9});
  if(!near)return;
  this.setNotice(this.context?.state.echo_hunt?.voyage?.status==='ready'?'你在岸边蹲下来。灯还温热：是留给归来的人，还是托纸船寄给远方？':this.context?.state.echo_hunt?.voyage?.status==='complete'?shoreStory(this.context.state.echo_hunt.voyage).text:'纸船在雾里晃了一下。先去回声门，试着用装置给它发出两拍灯号。');
  const panel=this.root.querySelector<HTMLElement>('#camp-voyage');
  panel?.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'});
  panel?.querySelector<HTMLButtonElement>('[data-voyage-ending],#voyage-go,#voyage-next-echo')?.focus({preventScroll:true});
 }
 private async endVoyage(ending:'harbor'|'faraway'){
  if(await this.walking?.flush()===false)return;
  if(this.busy||this.surveying||!this.context)return;
  this.ticket++;
  let completed=false;
  this.busy=true;this.renderVoyage();
  try{
   this.context.state=await fetchJourney(this.context,'/echo-hunt',{type:'voyage_end',ending});
   this.voyageUntil=performance.now()+4200;this.notice=shoreStory(this.context.state.echo_hunt.voyage).text;completed=true;
  }catch(e){
   this.notice=(e as Error).message;
   try{
    this.context.state=await fetchJourney(this.context);
    if(this.context.state.echo_hunt.voyage?.status==='complete'){
     completed=true;this.voyageUntil=performance.now()+4200;this.notice=shoreStory(this.context.state.echo_hunt.voyage).text;
    }
   }catch{}
  }
  finally{
   this.busy=false;this.render();
   const focus=this.root?.querySelector<HTMLElement>(completed?'#camp-voyage h2':`[data-voyage-ending="${ending}"]`);
   if(completed)focus?.setAttribute('tabindex','-1');focus?.focus({preventScroll:true});
  }
 }
 private renderCompanion(){
  const panel=this.root?.querySelector<HTMLElement>('#camp-companion'),hunt=this.context?.state.echo_hunt;
  if(!panel||!hunt)return;
  const playful=this.playfulUntil>performance.now(),awake=hunt.companion;
  const closeTo=(id:string)=>{const p=this.state.entities.find(e=>e.id===id)?.position;return p&&withinReach(p,this.state.player);};
  const remark=playful?'它在你手心蹭了一下，开心地绕着你打转。':closeTo('garden')?'它把自己藏在花叶后面，露出的两只耳朵却还在发光。':closeTo('campfire')?'它凑近营火，认真地和那团火比谁更亮。':closeTo('guide')?'艾琳笑了：「看来这趟回来的，不止你一个。」':'它慢悠悠地跟在你身后。你停下来，它也会等你。';
  panel.classList.toggle('is-awake',awake);panel.classList.toggle('is-playful',playful);
  panel.innerHTML=localizeHTML(`<div class="companion-heading"><div><span>${awake?'今天也一起走吧':'湖边的一点小心愿'}</span><h2>${awake?esc(hunt.name):'唤醒一只灯灵'}</h2></div>${companionPortrait(hunt.catches.map(c=>c.color),awake)}</div><p class="companion-dialogue">${awake?remark:'这团小光睡了好久。去透镜里捉三种回声，把它唤醒，带它一起回家。'}</p>${!awake?`<div class="companion-bottles">${([['change','跃光'],['still','静光'],['wander','远光']] as const).map(([slot,name])=>{const caught=hunt.catches.find(c=>c.slot===slot);return `<span class="${caught?'caught':''}" title="${slot==='still'?'预判一处保持原样':slot==='change'?'预判一处发生变化':'预判另一处发生变化'}"><i style="--mote:${caught?echoColors[caught.color]:'#88987b'}">${caught?'✦':'·'}</i>${name}</span>`;}).join('')}</div><button class="button compact full" id="companion-go-hunt" ${this.busy?'disabled':''}>${hunt.catches.length?'继续追光':'去捉第一束光'}</button>`:`<button class="button compact full" id="companion-pet" ${this.busy||playful?'disabled':''}>${playful?'它开心得转了个圈':'摸摸它'}</button><details id="companion-customize" ${this.companionDetailsOpen?'open':''}><summary>给它起个名字</summary><form id="companion-name-form"><label for="companion-name-input">以后就这样叫你</label><div><input id="companion-name-input" maxlength="12" value="${esc(this.companionDraft??hunt.name)}" ${this.busy?'disabled':''} autocomplete="off"><button class="button compact" id="companion-name-save" type="submit" ${this.busy?'disabled':''}>记住</button></div></form></details>`}<p id="companion-status" role="status">${esc(this.companionNotice)}</p>`);
  panel.querySelector('#companion-go-hunt')?.addEventListener('click',()=>{const e=this.state.entities.find(e=>e.id===`gate-${Math.min(this.context!.state.signals,2)}`)!;void this.walk(e.position,e);});
  panel.querySelector('#companion-pet')?.addEventListener('click',()=>this.petCompanion());
  panel.querySelector<HTMLDetailsElement>('#companion-customize')?.addEventListener('toggle',e=>{const details=e.target as HTMLDetailsElement;if(details.isConnected)this.companionDetailsOpen=details.open;});
  panel.querySelector<HTMLInputElement>('#companion-name-input')?.addEventListener('input',e=>{this.companionDraft=(e.target as HTMLInputElement).value;});
  panel.querySelector<HTMLFormElement>('#companion-name-form')?.addEventListener('submit',e=>{e.preventDefault();void this.nameCompanion();});
 }
 private petCompanion(){
  if(this.busy||this.surveying||this.book?.open||this.puzzle?.open||!this.context?.state.echo_hunt?.companion||this.playfulUntil>performance.now())return;
  this.playfulUntil=performance.now()+2400;this.companionNotice='';this.render();
  clearTimeout(this.companionTimer);this.companionTimer=window.setTimeout(()=>{this.renderCompanion();},2450);
 }
 private async nameCompanion(){
  if(await this.walking?.flush()===false)return;
  if(this.busy||this.surveying||!this.context)return;
  const name=this.companionDraft?.trim()??this.context.state.echo_hunt.name;
  if(!name){this.companionNotice='给它留一个你喜欢的名字吧。';this.renderCompanion();return;}
  this.busy=true;this.renderCompanion();
  try{this.context.state=await fetchJourney(this.context,'/echo-hunt',{type:'name',name});this.companionDraft=null;this.companionNotice=`${this.context.state.echo_hunt.name}记住了自己的名字。`;this.notice=`你轻声叫它「${this.context.state.echo_hunt.name}」，它亮了一下，像是在回答。`;}catch(e){this.companionNotice=(e as Error).message;}finally{this.busy=false;this.render();}
 }
 private renderLife(c:CorridorState){
  const life=c.life;if(!life)return;
  const near=(id:string)=>{const e=c.entities.find(e=>e.id===id)!;return withinReach(e.position,c.player);};
  this.root!.querySelector('#camp-calendar')!.innerHTML=localizeHTML(`${campIcon('sun')} 春 · 第 ${life.day} 天 <small>${{morning:'清晨',afternoon:'午后',evening:'黄昏'}[life.phase]}</small>`);
  const g=life.garden,status=!g.planted?'一小块等待播种的土地':g.growth>=2?'回声花开了，可以采摘':g.watered?'今天已浇水，过夜后生长':g.growth?'幼苗长大了，记得浇水':'种子已种下，浇一点水吧';
  const controls:{id:string;label:string;icon:string;action:Action}[]=[];
  if(near('garden')){
   if(!g.planted)controls.push({id:'plant',label:'播种回声花',icon:'seed',action:{type:'tend',task:'plant'}});
   else if(g.growth>=2)controls.push({id:'harvest',label:'采下回声花',icon:'flower',action:{type:'tend',task:'harvest'}});
   else if(!g.watered)controls.push({id:'water',label:'给花圃浇水',icon:'water',action:{type:'tend',task:'water'}});
  }
  if(near('campfire'))controls.push({id:'rest',label:'休息到明天',icon:'fire',action:{type:'rest'}});
  if(near('guide')&&life.flowers>0&&!life.gifted)controls.push({id:'gift',label:'把花送给艾琳',icon:'heart',action:{type:'gift'}});
  const panel=this.root!.querySelector('#camp-life')!;
  panel.innerHTML=localizeHTML(`<div class="camp-life-title">${campIcon('leaf')}<h2>营地小日子</h2><span>可选</span></div><div class="camp-garden-status">${campIcon(g.growth>=2?'flower':g.watered?'water':'seed')}<div><b>${status}</b><small>${g.planted?`生长 ${g.growth} / 2 · `:''}背包：回声花 × ${life.flowers}</small></div></div><p>${esc(life.objective)}</p>${life.improvements?.[1]?'<p class="camp-upgrade">听风花架已建成 · 浇水过夜一次就能开花。</p>':''}<button class="camp-book-link" id="camp-life-book">${campIcon('book')}营地手账 · ${c.community?.projects.filter(p=>p.built).length??0} / 3 项修复</button><small class="camp-hint">${controls.length?'慢慢来，远方的回声会等你。':'点击地图下方的工具，走到花圃、营火或艾琳身旁。'}</small>`);
  panel.querySelector('#camp-life-book')!.addEventListener('click',()=>this.openBook());
  const actions=this.root!.querySelector('#camp-actions')!;
  actions.innerHTML=localizeHTML(controls.map(a=>`<button class="button compact" data-camp-action="${a.id}" ${this.busy?'disabled':''}>${campIcon(a.icon)}${a.label}</button>`).join(''));
  actions.querySelectorAll<HTMLButtonElement>('[data-camp-action]').forEach(b=>b.onclick=()=>void this.send(controls.find(a=>a.id===b.dataset.campAction)!.action));
 }
 private async openBook(){
  if(this.surveying||!this.context?.state.corridor?.community||this.state.active)return;
  const id=this.context.id,ticket=++this.ticket;
  try{
   if(await this.walking?.flush()===false||await this.helm?.flush()===false)return;
   if(this.busy||this.surveying||!this.root||this.root.hidden||!this.book||this.context?.id!==id||ticket!==this.ticket||!this.context.state.corridor?.community||this.state.active)return;
   this.renderBook();if(!this.book.open)this.book.showModal();
  }finally{this.helm?.resume();}
 }
 private renderBook(){
  const modal=this.book,c=this.context?.state.corridor;if(!modal||!c?.community)return;
  const atGuide=c.entities.some(e=>e.id==='guide'&&withinReach(e.position,c.player));
  const latest=c.community.letters.at(-1)!;const scroll=modal.scrollTop;
  modal.innerHTML=localizeHTML(`<header class="camp-book-header"><div>${campIcon('book')}<div><span>回声湖 · 一起留下的改变</span><h2 id="camp-book-title">营地手账</h2></div></div><button class="button compact" id="camp-book-close">收起手账</button></header><div class="camp-book-content"><article class="camp-letter"><span>来自 ${esc(latest.from)}</span><h3>${esc(latest.title)}</h3><p>${esc(latest.body)}</p></article><div class="camp-project-heading"><h3>和艾琳一起修复</h3><span>${c.community.projects.filter(p=>p.built).length} / 3 已完成</span></div><p class="camp-book-intro">带回岛上的材料和线索，在艾琳身旁动工。修复可以慢慢做，航路探索随时继续。</p><div class="camp-projects">${c.community.projects.map(p=>{
   const source=c.entities.find(e=>e.id===p.source_id)!;
   return `<article class="camp-project ${p.built?'built':''}" data-project="${p.id}"><div class="camp-project-title">${campIcon(p.id===0?'sun':p.id===1?'flower':'fire')}<h4>${esc(p.title)}</h4><span>${p.built?'已落成':p.ready?'可以动工':'筹备中'}</span></div><p>${esc(p.description)}</p>${p.built?'<p class="camp-project-done">已成为营地的一部分。材料已用在这项修复中。</p>':`<ul>${p.requirements.map(r=>`<li class="${r.met?'met':''}"><span>${r.met?'✓':'○'}</span>${esc(r.label)}</li>`).join('')}</ul><div class="camp-project-actions">${!p.gathered?`<button class="button compact" data-book-target="${p.source_id}" ${source.locked?'disabled':''}>${source.locked?'接通航路后寻找':`去找${esc(p.material)}`}</button>`:''}${p.id===0&&!c.seals[0]?'<button class="button compact" data-book-target="seal-0">研究镜面石碑</button>':''}${p.ready?(atGuide?`<button class="button compact" data-build-project="${p.id}" ${this.busy?'disabled':''}>一起修复${esc(p.title)}</button>`:'<button class="button compact" data-book-target="guide">找艾琳一起修复</button>'):''}</div>`}</article>`;
  }).join('')}</div><p class="camp-book-feedback" role="status">${esc(this.notice)}</p>${c.community.letters.length>1?`<details class="camp-letter-archive"><summary>之前的来信 · ${c.community.letters.length-1} 封</summary>${c.community.letters.slice(0,-1).map(l=>`<article><h4>${esc(l.title)} · ${esc(l.from)}</h4><p>${esc(l.body)}</p></article>`).join('')}</details>`:''}</div>`);
  const notes=this.context!.state.field_notes??[];
  const collection=document.createElement('section');collection.id='camp-field-notes';
  collection.innerHTML=localizeHTML(`<div class="camp-project-heading"><h3>带回的发现</h3><span>${notes.length} / 12 张底片</span></div><p class="camp-book-intro">${notes.length?'艾琳把底片晾在小屋前。那些颜色来自你亲手触碰的远方；翻开一张，看看当时的猜想和回应。':'艾琳：还没找回信标也没关系。在透镜里试一个动作，把值得琢磨的那一步收进手账，回来我们一起看。'}</p><div class="camp-film-grid">${notes.map(n=>`<button class="camp-film-card" data-field-note="${esc(n.id)}"><span class="camp-film-colors" aria-hidden="true">${n.palette.map(color=>`<i style="background:${echoColors[color]??echoColors[5]}"></i>`).join('')}</span><span class="camp-film-caption">${esc(this.context!.state.nodes.find(node=>node.game_id===n.game_id)?.title??'湖畔勘察')} · 第 ${n.seq} 步</span><strong>${esc(fieldObservation(n))}</strong><span>${esc(fieldAction(n))} → 翻开底片</span>${n.note?`<q>${esc(n.note)}</q>`:''}</button>`).join('')}</div><p id="camp-film-status" role="status"></p>`);
  modal.querySelector('.camp-book-content')!.prepend(collection);
  collection.querySelectorAll<HTMLButtonElement>('[data-field-note]').forEach(b=>b.onclick=()=>void this.openFilm(b.dataset.fieldNote!));
  modal.querySelector('#camp-book-close')!.addEventListener('click',()=>{modal.close();this.focusMap();});
  modal.querySelectorAll<HTMLButtonElement>('[data-build-project]').forEach(b=>b.onclick=()=>void this.send({type:'build',project:Number(b.dataset.buildProject)}));
  modal.querySelectorAll<HTMLButtonElement>('[data-book-target]').forEach(b=>b.onclick=()=>{
   const target=c.entities.find(e=>e.id===b.dataset.bookTarget)!;modal.close();
   void this.walk(target.position,target).then(()=>{if(target.id==='guide'&&this.root&&!this.root.hidden&&withinReach(this.state.player,target.position))this.openBook();});
  });
  modal.scrollTop=scroll;
 }
 private async openFilm(id:string){
  if(this.filmLoading||!this.context)return;
  const context=this.context;this.filmLoading=true;
  const status=this.book?.querySelector('#camp-film-status');if(status)status.textContent=translateText('正在取出底片…');
  try{
   if(!this.films.some(n=>n.id===id)){
    const response=await fetch(`/api/v1/arc3/journeys/${encodeURIComponent(context.id)}/field-notes`,{headers:{Authorization:`Bearer ${context.token}`},signal:AbortSignal.timeout(40000)});
    const value=await response.json();if(!response.ok)throw new Error(value.error?.message??'底片暂时没有取出，请重试。');
    if(this.context!==context||!this.root)return;this.films=value.notes;
   }
   const note=this.films.find(n=>n.id===id),modal=this.film;if(!note||!modal||!this.book?.open)return;
   modal.innerHTML=localizeHTML(`<header class="camp-book-header"><div><div><span>从远方带回的一步</span><h2 id="camp-film-title">${esc(fieldObservation(note))}</h2></div></div><button class="button compact" id="camp-film-close">合上底片</button></header><div class="camp-film-content"><p class="camp-film-action">第 ${note.seq} 步 · ${esc(fieldAction(note))}</p><div class="camp-film-pair"><figure><canvas id="camp-film-before" aria-label="操作之前的原生画面"></canvas><figcaption>那一步之前</figcaption></figure><figure><canvas id="camp-film-after" aria-label="操作之后的原生画面"></canvas><figcaption>世界的回应</figcaption></figure></div>${note.note?`<blockquote><small>当时记下的话 · 玩家笔记</small><p>${esc(note.note)}</p></blockquote>`:''}<p class="camp-film-reflection">${note.changed_pixels===0?'艾琳：没有变化也是一条线索。这一次的画面保持原样，别急着把它当成所有地方都成立的规则。':note.levels_gained?'艾琳：这一刻，信标真的回应了。我们把通向远方的路又接长了一点。':'艾琳：把前后的画面放在一起，下一步就有了新的问题。这张底片记录了变化，规律还等你去发现。'}</p><details class="camp-film-source"><summary>这张底片的出处</summary><p>ARC-AGI-3 · ${esc(note.game_id)}<br>运行 ${esc(note.run_id)} · 序号 ${note.seq}<br>本地练习 UNVERIFIED · 底片与玩家笔记不增加原生关卡成绩。</p></details></div>`);
   paintFilm(modal.querySelector<HTMLCanvasElement>('#camp-film-before')!,note.before);
   paintFilm(modal.querySelector<HTMLCanvasElement>('#camp-film-after')!,note.after);
   modal.querySelector('#camp-film-close')!.addEventListener('click',()=>modal.close());
   if(status)status.textContent=translateText('');modal.showModal();
  }catch(e){if(status)status.textContent=translateText((e as Error).message);}finally{this.filmLoading=false;}
 }
 private renderPuzzle(){
  const modal=this.puzzle,c=this.context?.state.corridor?.active;if(!modal)return;
  if(!c){modal.close();return;}
  if(this.loadedDraft!==c.id){this.loadedDraft=c.id;try{restoreArcSubmission(c,JSON.parse(gameStorage.getItem(`geb.corridor.draft.${c.id}`)??'null'));}catch{}}
  modal.innerHTML=localizeHTML(`<div class="corridor-puzzle-heading"><div><div class="eyebrow">旧日刻痕 · 可选研究</div><h2>${esc(c.title)}</h2></div><button class="text-button" id="corridor-leave" ${this.busy?'disabled':''}>暂时离开</button></div><p class="corridor-puzzle-prompt">${esc(c.prompt)}</p><form id="corridor-answer">${arcMarkup(c,this.busy,true)}<p class="corridor-puzzle-feedback" role="status">${esc(this.notice)}</p><button class="button primary full" type="submit" ${this.busy?'disabled':''}>让石碑回应</button></form>`);
  mountArc(c,modal,()=>this.renderPuzzle(),m=>{this.setNotice(m);this.renderPuzzle();});
  modal.querySelector('#corridor-leave')!.addEventListener('click',()=>void this.send({type:'leave'}));
  modal.querySelector<HTMLFormElement>('#corridor-answer')!.onsubmit=e=>{e.preventDefault();void this.send({type:'submit',answer:arcAnswer(c)});};
  if(!modal.open)modal.showModal();
 }
 private async send(action:Action):Promise<boolean>{
  if(action.type!=='move'&&action.type!=='walk'){this.ticket++;if(await this.walking?.flush()===false)return false;}
  if(this.busy||this.surveying||!this.context?.state.corridor||this.root?.hidden)return false;
  const previousOptics=this.state.optics;
  const interactionTicket=this.ticket;
  this.busy=true;
  this.interactionPending=action.type!=='walk'&&action.type!=='move';
  const controls=this.root?.querySelector<HTMLElement>('#optics-controls');
  if(controls&&action.type!=='walk'&&action.type!=='move'){controls.dataset.pending='true';controls.setAttribute('aria-busy','true');controls.querySelectorAll<HTMLButtonElement>('button').forEach(button=>button.disabled=true);}
  if(action.type==='move')this.facing=action.dy<0?'up':action.dy>0?'down':action.dx<0?'left':'right';
  try{
   const v=await this.request('/corridor/actions',{observation_seq:this.state.seq,action});this.context.state=v.state;
   if(this.state.optics?.lit&&!previousOptics?.lit)this.audio.play('light');
   else if(action.type==='rotate'||action.type==='interact'&&action.entity_id.startsWith('mirror-'))this.audio.play('turn');
   else if(action.type==='interact'&&action.entity_id==='lamp-source')this.audio.play('power');
   else if(action.type==='move')this.playFootstep();
   if(v.message)this.notice=v.message;
   if(v.enter_game_id&&interactionTicket===this.ticket&&!this.interfacePaused&&!document.hidden){this.ticket++;this.selectedRoute='benchmark';gameStorage.setItem(`geb.lake.route.${this.context.id}`,'benchmark');this.notice='进入 ARC-AGI-3 原生环境。完成其中一关，湖上的下一段桥就会接通。';this.setSurveying(true);await this.hooks.chamber(this.context,v.enter_game_id,this.root!.querySelector<HTMLElement>('#corridor-fieldwork')!);}
   return true;
  }catch(e){this.reportError(e);try{this.context.state=await fetchJourney(this.context);}catch{}return false;}
  finally{this.busy=false;this.interactionPending=false;if(!this.root?.hidden)this.render();}
 }
 private async interact(id:string){
  if(await this.walking?.flush()===false)return;
  if(this.busy||this.surveying)return;
  if(id==='bell'&&this.context?.state.signals===3){
   this.busy=true;try{this.context.state=await fetchJourney(this.context,'/debrief',{});this.notice='钟声穿过三座岛，远征队的回讯抵达营地。你获得了归航者徽记。';}catch(e){this.reportError(e);}finally{this.busy=false;this.render();}return;
  }
  const optional=['guide','garden','campfire'].includes(this.state.entities.find(entity=>entity.id===id)?.kind??'');
  if(await this.send({type:'interact',entity_id:id})&&optional&&!this.explorationOpen){this.setExploration(true);this.root?.querySelector('#camp-actions')?.scrollIntoView({block:'nearest'});}
 }
 private async clickEntity(id:string){
  if(this.interactionPending||!this.context?.state.corridor)return;
  if(id==='ferry-boat'){await this.approachFerry();return;}
  if(id==='survey-skiff'){
   if(this.state.ferry.aboard)await this.ferryInteract();
   else{const skiff=this.state.ferry.skiff;this.renderer?.lookAt(skiff.x,skiff.y,.15);this.focusMap();}
   return;
  }
  const entity=this.state.entities.find(entity=>entity.id===id);if(!entity)return;
  if(!withinReach(entity.position,this.state.player)){await this.walk(entity.position,entity,false);return;}
  const ticket=++this.ticket;
  if(await this.walking?.flush()===false||ticket!==this.ticket||this.busy||this.surveying)return;
  if(['mirror','light_source','light_receiver'].includes(entity.kind)){
   this.renderer?.lookAt(entity.position.x,entity.position.y,.65);this.focusMap();
  }else await this.interact(id);
 }
 private async interactNearby(){
  if(!this.context?.state.corridor||this.interactionPending)return;
  if(this.state.ferry?.aboard){await this.ferryInteract();return;}
  this.ticket++;if(await this.walking?.flush()===false||!this.context?.state.corridor)return;
  const e=this.interactionTarget();
  if(this.state.ferry?.can_board&&(this.renderer?.focusedEntity==='ferry-boat'||!e)){await this.ferryAct({type:'board'});return;}
  if(e)await this.interact(e.id);else this.setNotice('走到石碑、回声门、花圃或同伴旁边，再按 E。');
 }
 private routeTo(target:Position,entity?:Entity){
  // Relay panels face the south path. Stop in front of the opening instead
  // of putting the camera beside a pillar; use another reachable side if needed.
  if(entity?.kind==='gate'){
   const front={x:target.x,y:target.y+1},route=findWalkRoute(this.state,front);
   if(route)return route;
  }
  return findWalkRoute(this.state,target,!!entity);
 }
 private async walk(target:Position,entity?:Entity,activate=true){
  if(this.surveying||!this.context?.state.corridor||this.state.active||this.state.ferry?.aboard||!this.walking)return;
  const ticket=++this.ticket;
  if(!await this.walking.flush()||ticket!==this.ticket||!this.context?.state.corridor)return;
  const route=this.routeTo(target,entity);
  if(!route){this.setNotice('那里还没有能走过去的路。沿岸边看看，或先接通当前岛屿的桥。');return;}
  const active=()=>ticket===this.ticket&&!!this.root&&!this.root.hidden&&!this.renderer?.isPaused&&!this.surveying&&!this.puzzle?.open&&!this.book?.open&&!this.film?.open&&!document.hidden&&!this.root.querySelector('#corridor-map')?.closest('[inert]');
  const travel=++this.autoWalkId;this.focusMap();this.autoWalking=true;this.guide?.setWalking(true);this.renderer?.beginTravel();
  let arrived=false;
  try{arrived=await this.walking.follow(route,active);}finally{if(travel===this.autoWalkId){this.autoWalking=false;this.guide?.setWalking(false);this.renderer?.endTravel();this.renderGuidance();}}
  if(!arrived||!active())return;
  if(entity&&ticket===this.ticket){if(!this.renderer?.travelLookCancelled)this.renderer?.lookAt(entity.position.x,entity.position.y,.65);if(activate)await this.interact(entity.id);else this.focusMap();}
  else if(!entity&&ticket===this.ticket&&this.state.optics?.restored&&target.x===0&&!this.renderer?.travelLookCancelled)this.renderer?.lookAt(1,3,1.15);
 }
}
