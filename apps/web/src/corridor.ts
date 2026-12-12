import { companionName, translateText, localizeHTML } from './i18n';
import './corridor.css';
import { campIcon } from './pastoral';
import { echoColors, paintFilm, fieldAction, fieldObservation } from './field-notes';
import { WorldRenderer } from './world';
import { companionPortrait } from './companion';
import { paperBoat, shoreMarkup, shoreStory } from './shore-voyage';
import { arcMarkup, mountArc, arcAnswer, restoreArcSubmission } from './arc';
import { fetchJourney, type JourneyContext, type Journey, type FieldFilm } from './journey';
import type { CampLife, Challenge, Entity, Position } from './types';

interface CampProject { id:number;title:string;description:string;built:boolean;ready:boolean;source_id:string;material:string;gathered:boolean;requirements:{label:string;met:boolean}[] }
export interface CorridorState {
 community:{projects:CampProject[];letters:{from:string;title:string;body:string}[]};
 life:CampLife; seq:number; player:Position; tiles:number[][]; entities:Entity[]; seals:boolean[];
 active:Challenge|null; journal:string[]; objective:string; bridges:boolean[]; restored:boolean;
}
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
type Move={type:'move';dx:number;dy:number};
type Action=Move|{type:'interact';entity_id:string}|{type:'submit';answer:unknown}|{type:'leave'}|{type:'tend';task:string}|{type:'rest'}|{type:'gift'}|{type:'build';project:number};

export class CorridorView {
 private root:HTMLElement|null=null;
 private renderer:WorldRenderer|null=null;
 private context:JourneyContext|null=null;
 private busy=false;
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
 get isOpen(){return !!this.root;}
 constructor(private hooks:{chamber:(context:JourneyContext,game:string,host:HTMLElement)=>Promise<void>;close:(story:boolean)=>void}){
  window.addEventListener('keydown',e=>{
   const interactive=e.target instanceof Element&&e.target.closest('input,textarea,select,button,summary,a[href],[contenteditable]:not([contenteditable="false"]),[role="button"],[role="slider"],[role="textbox"]');
   if(e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||interactive||!this.root||this.root.hidden||this.surveying||this.busy||this.puzzle?.open||this.book?.open||this.film?.open)return;
   const moves:Record<string,[number,number]>={w:[0,-1],ArrowUp:[0,-1],s:[0,1],ArrowDown:[0,1],a:[-1,0],ArrowLeft:[-1,0],d:[1,0],ArrowRight:[1,0]};
   if(moves[e.key]){e.preventDefault();this.ticket++;const [dx,dy]=moves[e.key];void this.send({type:'move',dx,dy});}
   else if(['e','E',' '].includes(e.key)){e.preventDefault();void this.interactNearby();}
   else if(e.key==='Escape'){e.preventDefault();this.close();}
  });
 }
 private get state(){return this.context!.state.corridor!;}
 private get book(){return this.root?.querySelector<HTMLDialogElement>('#camp-book');}
 private get film(){return this.root?.querySelector<HTMLDialogElement>('#camp-film');}
 private get puzzle(){return this.root?.querySelector<HTMLDialogElement>('#corridor-puzzle');}
 private async request(suffix:string,body:unknown){
  const c=this.context!;
  const r=await fetch(`/api/v1/arc3/journeys/${encodeURIComponent(c.id)}${suffix}`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${c.token}`},body:JSON.stringify(body),signal:AbortSignal.timeout(40000)});
  const v=await r.json();if(!r.ok)throw new Error(v.error?.message??'回廊暂时没有回应');return v;
 }
 async open(context?:JourneyContext){
  if(this.root)return;
  this.mount();this.setMapLoading(true);this.setNotice('正在展开回廊地图…');
  try{
   if(context)this.context=context;
   else {
    let saved:{id:string;token:string}|null=null;
    try{saved=JSON.parse(localStorage.getItem('geb.corridor.trial')??'null');}catch{}
    if(saved?.id&&saved.token){
     try{this.context={...saved,state:await fetchJourney(saved)};}
     catch(e){if((e as {status?:number}).status!==404)throw e;localStorage.removeItem('geb.corridor.trial');}
    }
    if(!this.context){
     const r=await fetch('/api/v1/arc3/trials',{method:'POST',signal:AbortSignal.timeout(40000)});const v=await r.json();
     if(!r.ok)throw new Error(v.error?.message??'无法开始回廊远征');
     this.context=v;localStorage.setItem('geb.corridor.trial',JSON.stringify({id:v.id,token:v.token}));
    }
   }
   this.context!.state=await this.request('/corridor',{});
   const c=this.context!.state.corridor!;
   this.notice=c.active?'你重新展开了上次的石板。留下的刻痕还在，可以继续研究。':c.seq?`已恢复远征。${c.objective}`:'艾琳展开湿漉漉的纸条：「如果岸上还有人，请亮两次灯。」雾里的纸船，正在等你的回信。';
  }catch(e){this.notice=(e as Error).message;}finally{this.setMapLoading(false);this.render();}
 }
 private setMapLoading(loading:boolean){
  this.busy=loading;
  // These controls mount before the saved journey arrives. Do not silently drop an early tap.
  const unavailable=loading||!this.context?.state.corridor;
  this.root?.querySelectorAll<HTMLButtonElement>('.camp-toolbelt button, #camp-life-book, #corridor-interact, [data-corridor-move]')
   .forEach(button=>button.disabled=unavailable);
 }
 private mount(){
  document.querySelector<HTMLElement>('#app')!.inert=true;document.body.classList.add('corridor-open');
  this.root=document.createElement('section');this.root.className='corridor-shell';this.root.setAttribute('aria-label',translateText('异律回廊'));
  this.root.innerHTML=localizeHTML(`<header class="corridor-header"><div class="corridor-brand">GEB<span> ECHO LAKE</span></div><button class="button compact" id="corridor-close">保存并离开</button></header>
   <div class="corridor-title"><div><div class="eyebrow">回声湖畔 · 雾湖来信</div><h1>异律回廊</h1><p>雾里漂来一只纸船，它在等岸上的人回信。</p></div><div id="corridor-score" class="corridor-score"></div></div>
   <div class="corridor-layout"><section class="corridor-map-panel"><div class="corridor-map-bar"><span id="camp-calendar"></span><span id="corridor-position"></span></div><canvas id="corridor-map" tabindex="0" style="visibility:hidden" aria-label="异律回廊地图，方向键或 WASD 移动，E 交互，也可点击地图和机关"></canvas><nav class="camp-toolbelt" aria-label="营地去处"><button data-camp-target="garden">${campIcon('seed')}<span>去花圃</span></button><button data-camp-target="campfire">${campIcon('fire')}<span>去营火</span></button><button data-camp-target="guide">${campIcon('heart')}<span>找艾琳</span></button><button id="camp-book-open">${campIcon('book')}<span>营地手账</span></button></nav><div class="camp-actions" id="camp-actions" aria-label="身边的营地互动"></div><div class="corridor-controls"><span>WASD / 方向键移动 · E 交互 · 点击机关自动走近</span><button class="button compact" id="corridor-interact">交互 E</button></div><div class="corridor-touch"><button data-corridor-move="0,-1" aria-label="回廊向上">↑</button><button data-corridor-move="-1,0" aria-label="回廊向左">←</button><button data-corridor-move="0,1" aria-label="回廊向下">↓</button><button data-corridor-move="1,0" aria-label="回廊向右">→</button></div><p id="corridor-notice" class="corridor-notice" role="status"></p></section>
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
  this.renderer.onCompanion=()=>this.petCompanion();
  this.renderer.onVoyage=()=>void this.walkToShore();
  this.renderer.onEntity=id=>{const e=this.context?.state.corridor?.entities.find(e=>e.id===id);if(e)void this.walk(e.position,e);};
  this.renderer.onTile=p=>void this.walk(p);
  this.root.querySelectorAll<HTMLButtonElement>('[data-camp-target]').forEach(b=>b.onclick=()=>{const e=this.context?.state.corridor?.entities.find(e=>e.id===b.dataset.campTarget);if(e)void this.walk(e.position,e);});
  this.root.querySelector('#camp-book-open')!.addEventListener('click',()=>this.openBook());
  this.book!.addEventListener('cancel',e=>{e.preventDefault();this.book!.close();this.focusMap();});
  this.root.querySelector('#corridor-close')!.addEventListener('click',()=>this.close());
  this.root.querySelector('#corridor-interact')!.addEventListener('click',()=>void this.interactNearby());
  this.root.querySelectorAll<HTMLButtonElement>('[data-corridor-move]').forEach(b=>b.onclick=()=>{this.ticket++;const [dx,dy]=b.dataset.corridorMove!.split(',').map(Number);void this.send({type:'move',dx,dy});});
  this.puzzle!.addEventListener('cancel',e=>{e.preventDefault();void this.send({type:'leave'});});
  this.puzzle!.addEventListener('click',()=>queueMicrotask(()=>{const c=this.context?.state.corridor?.active;if(c)localStorage.setItem(`geb.corridor.draft.${c.id}`,JSON.stringify(arcAnswer(c)));}));
 }
 private close(){
  if(this.busy||this.surveying)return;this.ticket++;this.puzzle?.close();this.book?.close();this.film?.close();this.renderer?.destroy();this.renderer=null;this.root?.remove();this.root=null;
  document.body.classList.remove('corridor-open');document.querySelector<HTMLElement>('#app')!.inert=false;
  this.hooks.close(this.context?.state.mode==='story');this.context=null;this.loadedDraft='';this.films=[];
  clearTimeout(this.companionTimer);this.playfulUntil=0;this.companionDraft=null;this.companionNotice='';this.companionDetailsOpen=false;this.voyageUntil=0;this.displayedVoyage='';
 }
 updateFieldwork(context:JourneyContext){
  if(!this.root||context.id!==this.context?.id)return;
  const before=this.displayedSignals;
  this.context=context;
  if(context.state.signals>before)this.notice='透镜里的信标回应了。看，湖上的木桥已经接通；收起透镜，就能继续向前。';
  else if((context.state.echo_hunt?.catches.length??0)>this.displayedCatches){
   const hunt=context.state.echo_hunt;
   this.notice=hunt.companion?`${companionName(hunt.name)}睁开了眼睛！收起透镜，它想跟你去湖边散散步。`:'一束光落在湖面，又钻进了你的瓶子。小家伙离醒来更近了一点。';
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
  const before=this.context.state.signals;this.setSurveying(false);this.setMapLoading(true);
  document.querySelector<HTMLElement>('#app')!.inert=true;
  try{this.context.state=await fetchJourney(this.context);this.notice=this.context.state.signals>before?(this.context.state.signals===3?'三座岛的回声同时响起。沿木桥回营地，敲响归航钟。':'回声落入桥墩，断桥上铺回了木板。下一座岛已可抵达，营地手账也收到了新的来信。'):this.context.state.echo_hunt?.voyage?.status==='ready'?'两拍灯号已接通。去岸边，把灯留给归来的人，或让纸船带它去远方。':this.context.state.echo_hunt?.companion?`${companionName(this.context.state.echo_hunt.name)}轻轻碰了碰你的肩膀。走几步试试——它已经学会跟着你了。`:this.context.state.field_notes?.length?'你收起透镜。带回的底片已经夹进营地手账，小屋前也挂起了它们的颜色。':'你收起透镜，仍站在湖边。环境里的每一步都已保存，下次可以接着研究。';}
  catch(e){this.notice=(e as Error).message;}finally{this.setMapLoading(false);this.render();this.focusMap();}
 }
 private focusMap(){this.root?.querySelector<HTMLCanvasElement>('#corridor-map')?.focus({preventScroll:true});}
 private setNotice(message:string){this.notice=message;const el=this.root?.querySelector('#corridor-notice');if(el)el.textContent=translateText(message);}
 private render(){
  if(!this.root)return;
  this.setNotice(this.notice);
  const c=this.context?.state.corridor,s=this.context?.state;if(!c||!s)return;
  this.displayedSignals=s.signals;
  this.displayedCatches=s.echo_hunt?.catches.length??0;
  this.displayedVoyage=`${s.echo_hunt?.voyage?.status??'idle'}:${s.echo_hunt?.voyage?.step??0}`;
  this.root.querySelector<HTMLCanvasElement>('#corridor-map')!.style.visibility='visible';
  // WorldRenderer only renders this server-authored map; game state stays in Rust.
  this.renderer!.set({run_id:this.context!.id,actor:'human',world_view:{id:'arc3',camp:c.life,field_notes:s.field_notes,voyage:{status:s.echo_hunt?.voyage?.status??'idle',step:s.echo_hunt?.voyage?.step??0,color:s.echo_hunt?.voyage?.color??11,ending:s.echo_hunt?.voyage?.ending??null,celebrate_until:this.voyageUntil},companion:s.echo_hunt?.companion?{name:s.echo_hunt.name,colors:s.echo_hunt.catches.map(c=>c.color),playful_until:this.playfulUntil}:undefined,name:'异律回廊',width:16,height:12,tiles:c.tiles,player:c.player,facing:this.facing,entities:c.entities,quest_order:['seal-0','seal-1','seal-2']},progress:{inventory:s.nodes.flatMap((n,i)=>n.recovered?[`island-${i+1}`]:[]),completed:c.seals.flatMap((v,i)=>v?[`seal-${i}`]:[]),quest_started:true,portal_open:c.restored}});
  this.renderVoyage();
  this.renderCompanion();
  this.renderLife(c);
  this.root.querySelector('#corridor-position')!.textContent=translateText(`${c.player.x} : ${c.player.y}`);
  this.root.querySelector('#corridor-score')!.innerHTML=localizeHTML(`<span>回声</span><strong>${s.signals}<small> / 3</small></strong><span>${c.restored?'航路已连通':'每一段回声，接通一段归途'}</span>`);
  this.root.querySelector('#corridor-objective-title')!.textContent=translateText(c.restored?'归航者，欢迎回来':s.signals===3?'敲响归航钟':'去湖边展开透镜');
  this.root.querySelector('#corridor-objective')!.textContent=translateText(c.objective);
  this.root.querySelector('#corridor-stages')!.innerHTML=localizeHTML(s.nodes.map((n,i)=>`<div class="corridor-stop"><button class="corridor-stage ${n.recovered?'complete':n.unlocked?'current':''}" data-corridor-target="gate-${i}" ${!n.unlocked||this.busy?'disabled':''}><span class="corridor-stage-mark">${n.recovered?'✓':i+1}</span><span><b>${esc(n.title)}</b><small>${n.recovered?'桥已接通 · 仍可深入':!n.unlocked?'断桥彼端':'走近回声门 · 展开透镜'}</small></span></button><button class="corridor-study" data-corridor-study="seal-${i}" ${!n.unlocked||this.busy?'disabled':''}>${c.seals[i]?'重读石碑':'研究石碑'} <span>可选 · 旧日刻痕</span></button></div>`).join(''));
  this.root.querySelectorAll<HTMLButtonElement>('[data-corridor-target]').forEach(b=>b.onclick=()=>{const e=c.entities.find(e=>e.id===b.dataset.corridorTarget)!;void this.walk(e.position,e);});
  this.root.querySelectorAll<HTMLButtonElement>('[data-corridor-study]').forEach(b=>b.onclick=()=>{const e=c.entities.find(e=>e.id===b.dataset.corridorStudy)!;void this.walk(e.position,e);});
  const near=c.entities.filter(e=>!(e.kind==='find'&&e.completed)&&(e.kind!=='bell'||s.signals===3)&&Math.abs(e.position.x-c.player.x)+Math.abs(e.position.y-c.player.y)<=1);
  const goal=c.entities.find(e=>e.id===(s.signals===3?'bell':`gate-${s.signals}`))!;
  this.root.querySelector('#corridor-nearby')!.innerHTML=localizeHTML(near.map(e=>`<button class="button compact full" data-corridor-near="${e.id}" ${this.busy?'disabled':''}>${({bell:'敲响',seal:'查看',gate:'进入',guide:'交谈 · ',garden:'查看',campfire:'查看',find:'拾取'} as Record<string,string>)[e.kind]??'查看'}${esc(e.name)}</button>`).join('')||`<button class="button compact full" id="corridor-goal" ${this.busy?'disabled':''}>前往${esc(goal.name)}</button>`);
  this.root.querySelector('#corridor-goal')?.addEventListener('click',()=>void this.walk(goal.position,goal));
  this.root.querySelectorAll<HTMLButtonElement>('[data-corridor-near]').forEach(b=>b.onclick=()=>void this.interact(b.dataset.corridorNear!));
  this.root.querySelector('#corridor-journal')!.innerHTML=localizeHTML(c.journal.map(j=>`<p>${esc(j)}</p>`).join('')+s.nodes.filter(n=>n.recovered).map(n=>`<p class="complete">${esc(n.title)}：回声已带回。${n.mastered?'门内全部关卡已通过。':'可以继续挑战更深的关卡。'}</p>`).join('')+(c.restored?'<p class="corridor-reward">归航者徽记已获得。远征队的回讯，终于穿过回廊。</p>':''));
  this.renderPuzzle();
  if(this.book?.open)this.renderBook();
 }
 private renderVoyage(){
  const panel=this.root?.querySelector<HTMLElement>('#camp-voyage'),ribbon=this.root?.querySelector<HTMLElement>('#voyage-ribbon');
  if(!panel||!ribbon||!this.context)return;
  const voyage=this.context.state.echo_hunt?.voyage,story=shoreStory(voyage);
  const near=Math.abs(this.state.player.x-4)+Math.abs(this.state.player.y-9)<=1;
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
  const near=Math.abs(this.state.player.x-4)+Math.abs(this.state.player.y-9)<=1;
  if(!near)return;
  this.setNotice(this.context?.state.echo_hunt?.voyage?.status==='ready'?'你在岸边蹲下来。灯还温热：是留给归来的人，还是托纸船寄给远方？':this.context?.state.echo_hunt?.voyage?.status==='complete'?shoreStory(this.context.state.echo_hunt.voyage).text:'纸船在雾里晃了一下。先去回声门，试着用装置给它发出两拍灯号。');
  const panel=this.root.querySelector<HTMLElement>('#camp-voyage');
  panel?.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'});
  panel?.querySelector<HTMLButtonElement>('[data-voyage-ending],#voyage-go,#voyage-next-echo')?.focus({preventScroll:true});
 }
 private async endVoyage(ending:'harbor'|'faraway'){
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
  const closeTo=(id:string)=>{const p=this.state.entities.find(e=>e.id===id)?.position;return p&&Math.abs(p.x-this.state.player.x)+Math.abs(p.y-this.state.player.y)<=1;};
  const remark=playful?'它在你手心蹭了一下，开心地绕着你打转。':closeTo('garden')?'它把自己藏在花叶后面，露出的两只耳朵却还在发光。':closeTo('campfire')?'它凑近营火，认真地和那团火比谁更亮。':closeTo('guide')?'艾琳笑了：「看来这趟回来的，不止你一个。」':'它慢悠悠地跟在你身后。你停下来，它也会等你。';
  panel.classList.toggle('is-awake',awake);panel.classList.toggle('is-playful',playful);
  panel.innerHTML=localizeHTML(`<div class="companion-heading"><div><span>${awake?'今天也一起走吧':'湖边的一点小心愿'}</span><h2>${awake?esc(companionName(hunt.name)):'唤醒一只灯灵'}</h2></div>${companionPortrait(hunt.catches.map(c=>c.color),awake)}</div><p class="companion-dialogue">${awake?remark:'这团小光睡了好久。去透镜里捉三种回声，把它唤醒，带它一起回家。'}</p>${!awake?`<div class="companion-bottles">${([['change','跃光'],['still','静光'],['wander','远光']] as const).map(([slot,name])=>{const caught=hunt.catches.find(c=>c.slot===slot);return `<span class="${caught?'caught':''}" title="${slot==='still'?'预判一处保持原样':slot==='change'?'预判一处发生变化':'预判另一处发生变化'}"><i style="--mote:${caught?echoColors[caught.color]:'#88987b'}">${caught?'✦':'·'}</i>${name}</span>`;}).join('')}</div><button class="button compact full" id="companion-go-hunt" ${this.busy?'disabled':''}>${hunt.catches.length?'继续追光':'去捉第一束光'}</button>`:`<button class="button compact full" id="companion-pet" ${this.busy||playful?'disabled':''}>${playful?'它开心得转了个圈':'摸摸它'}</button><details id="companion-customize" ${this.companionDetailsOpen?'open':''}><summary>给它起个名字</summary><form id="companion-name-form"><label for="companion-name-input">以后就这样叫你</label><div><input id="companion-name-input" maxlength="12" value="${esc(this.companionDraft??hunt.name)}" ${this.busy?'disabled':''} autocomplete="off"><button class="button compact" id="companion-name-save" type="submit" ${this.busy?'disabled':''}>记住</button></div></form></details>`}<p id="companion-status" role="status">${esc(this.companionNotice)}</p>`);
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
  if(this.busy||this.surveying||!this.context)return;
  const name=this.companionDraft?.trim()??this.context.state.echo_hunt.name;
  if(!name){this.companionNotice='给它留一个你喜欢的名字吧。';this.renderCompanion();return;}
  this.busy=true;this.renderCompanion();
  try{this.context.state=await fetchJourney(this.context,'/echo-hunt',{type:'name',name});this.companionDraft=null;this.companionNotice=`${companionName(this.context.state.echo_hunt.name)}记住了自己的名字。`;this.notice=`你轻声叫它「${companionName(this.context.state.echo_hunt.name)}」，它亮了一下，像是在回答。`;}catch(e){this.companionNotice=(e as Error).message;}finally{this.busy=false;this.render();}
 }
 private renderLife(c:CorridorState){
  const life=c.life;if(!life)return;
  const near=(id:string)=>{const e=c.entities.find(e=>e.id===id)!;return Math.abs(e.position.x-c.player.x)+Math.abs(e.position.y-c.player.y)<=1;};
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
 private openBook(){
  if(this.busy||this.surveying||!this.context?.state.corridor?.community||this.state.active)return;
  this.ticket++;this.renderBook();if(!this.book!.open)this.book!.showModal();
 }
 private renderBook(){
  const modal=this.book,c=this.context?.state.corridor;if(!modal||!c?.community)return;
  const atGuide=c.entities.some(e=>e.id==='guide'&&Math.abs(e.position.x-c.player.x)+Math.abs(e.position.y-c.player.y)<=1);
  const latest=c.community.letters.at(-1)!;const scroll=modal.scrollTop;
  modal.innerHTML=localizeHTML(`<header class="camp-book-header"><div>${campIcon('book')}<div><span>回声湖 · 一起留下的改变</span><h2 id="camp-book-title">营地手账</h2></div></div><button class="button compact" id="camp-book-close">收起手账</button></header><div class="camp-book-content"><article class="camp-letter"><span>来自 ${esc(latest.from)}</span><h3>${esc(latest.title)}</h3><p>${esc(latest.body)}</p></article><div class="camp-project-heading"><h3>和艾琳一起修复</h3><span>${c.community.projects.filter(p=>p.built).length} / 3 已完成</span></div><p class="camp-book-intro">带回岛上的材料和线索，在艾琳身旁动工。修复可以慢慢做，航路探索随时继续。</p><div class="camp-projects">${c.community.projects.map(p=>{
   const source=c.entities.find(e=>e.id===p.source_id)!;
   return `<article class="camp-project ${p.built?'built':''}" data-project="${p.id}"><div class="camp-project-title">${campIcon(p.id===0?'sun':p.id===1?'flower':'fire')}<h4>${esc(p.title)}</h4><span>${p.built?'已落成':p.ready?'可以动工':'筹备中'}</span></div><p>${esc(p.description)}</p>${p.built?'<p class="camp-project-done">已成为营地的一部分。材料已用在这项修复中。</p>':`<ul>${p.requirements.map(r=>`<li class="${r.met?'met':''}"><span>${r.met?'✓':'○'}</span>${esc(r.label)}</li>`).join('')}</ul><div class="camp-project-actions">${!p.gathered?`<button class="button compact" data-book-target="${p.source_id}" ${source.locked?'disabled':''}>${source.locked?'接通航路后寻找':`去找${esc(p.material)}`}</button>`:''}${p.id===0&&!c.seals[0]?'<button class="button compact" data-book-target="seal-0">研究镜面石碑</button>':''}${p.ready?(atGuide?`<button class="button compact" data-build-project="${p.id}" ${this.busy?'disabled':''}>一起修复${esc(p.title)}</button>`:'<button class="button compact" data-book-target="guide">找艾琳一起修复</button>'):''}</div>`}</article>`;
  }).join('')}</div><p class="camp-book-feedback" role="status">${esc(this.notice)}</p>${c.community.letters.length>1?`<details class="camp-letter-archive"><summary>之前的来信 · ${c.community.letters.length-1} 封</summary>${c.community.letters.slice(0,-1).map(l=>`<article><h4>${esc(l.title)} · ${esc(l.from)}</h4><p>${esc(l.body)}</p></article>`).join('')}</details>`:''}</div>`);
  const notes=this.context!.state.field_notes??[];
  const collection=document.createElement('section');collection.id='camp-field-notes';
  collection.innerHTML=localizeHTML(`<div class="camp-project-heading"><h3>带回的发现</h3><span>${notes.length} / 12 张底片</span></div><p class="camp-book-intro">${notes.length?'艾琳把底片晾在小屋前。那些颜色来自你亲手触碰的远方；翻开一张，看看当时的猜想和回应。':'艾琳：还没找回信标也没关系。在透镜里试一个动作，把值得琢磨的那一步收进手账，回来我们一起看。'}</p><div class="camp-film-grid">${notes.map(n=>`<button class="camp-film-card" data-field-note="${esc(n.id)}"><span class="camp-film-colors" aria-hidden="true">${n.palette.map(color=>`<i style="background:${echoColors[color]??echoColors[5]}"></i>`).join('')}</span><span class="camp-film-caption">${esc(this.context!.state.nodes.find(node=>node.game_id===n.game_id)?.title??'湖畔勘察')} · 第 ${n.seq} 步</span><strong>${esc(fieldObservation(n))}</strong><span>${esc(fieldAction(n))} → 翻开底片</span>${n.note?`<q translate="no">${esc(n.note)}</q>`:''}</button>`).join('')}</div><p id="camp-film-status" role="status"></p>`);
  modal.querySelector('.camp-book-content')!.prepend(collection);
  collection.querySelectorAll<HTMLButtonElement>('[data-field-note]').forEach(b=>b.onclick=()=>void this.openFilm(b.dataset.fieldNote!));
  modal.querySelector('#camp-book-close')!.addEventListener('click',()=>{modal.close();this.focusMap();});
  modal.querySelectorAll<HTMLButtonElement>('[data-build-project]').forEach(b=>b.onclick=()=>void this.send({type:'build',project:Number(b.dataset.buildProject)}));
  modal.querySelectorAll<HTMLButtonElement>('[data-book-target]').forEach(b=>b.onclick=()=>{
   const target=c.entities.find(e=>e.id===b.dataset.bookTarget)!;modal.close();
   void this.walk(target.position,target).then(()=>{if(target.id==='guide'&&this.root&&!this.root.hidden&&Math.abs(this.state.player.x-target.position.x)+Math.abs(this.state.player.y-target.position.y)<=1)this.openBook();});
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
   modal.innerHTML=localizeHTML(`<header class="camp-book-header"><div><div><span>从远方带回的一步</span><h2 id="camp-film-title">${esc(fieldObservation(note))}</h2></div></div><button class="button compact" id="camp-film-close">合上底片</button></header><div class="camp-film-content"><p class="camp-film-action">第 ${note.seq} 步 · ${esc(fieldAction(note))}</p><div class="camp-film-pair"><figure><canvas id="camp-film-before" aria-label="操作之前的原生画面"></canvas><figcaption>那一步之前</figcaption></figure><figure><canvas id="camp-film-after" aria-label="操作之后的原生画面"></canvas><figcaption>世界的回应</figcaption></figure></div>${note.note?`<blockquote><small>当时记下的话 · 玩家笔记</small><p translate="no">${esc(note.note)}</p></blockquote>`:''}<p class="camp-film-reflection">${note.changed_pixels===0?'艾琳：没有变化也是一条线索。这一次的画面保持原样，别急着把它当成所有地方都成立的规则。':note.levels_gained?'艾琳：这一刻，信标真的回应了。我们把通向远方的路又接长了一点。':'艾琳：把前后的画面放在一起，下一步就有了新的问题。这张底片记录了变化，规律还等你去发现。'}</p><details class="camp-film-source"><summary>这张底片的出处</summary><p>ARC-AGI-3 · ${esc(note.game_id)}<br>运行 ${esc(note.run_id)} · 序号 ${note.seq}<br>本地练习 UNVERIFIED · 底片与玩家笔记不增加原生关卡成绩。</p></details></div>`);
   paintFilm(modal.querySelector<HTMLCanvasElement>('#camp-film-before')!,note.before);
   paintFilm(modal.querySelector<HTMLCanvasElement>('#camp-film-after')!,note.after);
   modal.querySelector('#camp-film-close')!.addEventListener('click',()=>modal.close());
   if(status)status.textContent=translateText('');modal.showModal();
  }catch(e){if(status)status.textContent=translateText((e as Error).message);}finally{this.filmLoading=false;}
 }
 private renderPuzzle(){
  const modal=this.puzzle,c=this.context?.state.corridor?.active;if(!modal)return;
  if(!c){modal.close();return;}
  if(this.loadedDraft!==c.id){this.loadedDraft=c.id;try{restoreArcSubmission(c,JSON.parse(localStorage.getItem(`geb.corridor.draft.${c.id}`)??'null'));}catch{}}
  modal.innerHTML=localizeHTML(`<div class="corridor-puzzle-heading"><div><div class="eyebrow">旧日刻痕 · 可选研究</div><h2>${esc(c.title)}</h2></div><button class="text-button" id="corridor-leave" ${this.busy?'disabled':''}>暂时离开</button></div><p class="corridor-puzzle-prompt">${esc(c.prompt)}</p><form id="corridor-answer">${arcMarkup(c,this.busy,true)}<p class="corridor-puzzle-feedback" role="status">${esc(this.notice)}</p><button class="button primary full" type="submit" ${this.busy?'disabled':''}>让石碑回应</button></form>`);
  mountArc(c,modal,()=>this.renderPuzzle(),m=>{this.setNotice(m);this.renderPuzzle();});
  modal.querySelector('#corridor-leave')!.addEventListener('click',()=>void this.send({type:'leave'}));
  modal.querySelector<HTMLFormElement>('#corridor-answer')!.onsubmit=e=>{e.preventDefault();void this.send({type:'submit',answer:arcAnswer(c)});};
  if(!modal.open)modal.showModal();
 }
 private async send(action:Action):Promise<boolean>{
  if(this.busy||this.surveying||!this.context?.state.corridor||this.root?.hidden)return false;
  this.busy=true;
  if(action.type==='move')this.facing=action.dy<0?'up':action.dy>0?'down':action.dx<0?'left':'right';
  try{
   const v=await this.request('/corridor/actions',{observation_seq:this.state.seq,action});this.context.state=v.state;
   if(v.message)this.notice=v.message;
   if(v.enter_game_id){this.ticket++;this.notice='你仍站在湖边。透镜里的每一步，都来自远方装置的真实回应。找到信标，眼前的桥就会接通。';this.setSurveying(true);await this.hooks.chamber(this.context,v.enter_game_id,this.root!.querySelector<HTMLElement>('#corridor-fieldwork')!);}
   return true;
  }catch(e){this.notice=(e as Error).message;try{this.context.state=await fetchJourney(this.context);}catch{}return false;}
  finally{this.busy=false;if(!this.root?.hidden)this.render();}
 }
 private async interact(id:string){
  if(this.busy||this.surveying)return;
  if(id==='bell'&&this.context?.state.signals===3){
   this.busy=true;try{this.context.state=await fetchJourney(this.context,'/debrief',{});this.notice='钟声穿过三座岛，远征队的回讯抵达营地。你获得了归航者徽记。';}catch(e){this.notice=(e as Error).message;}finally{this.busy=false;this.render();}return;
  }
  await this.send({type:'interact',entity_id:id});
 }
 private async interactNearby(){
  if(!this.context?.state.corridor)return;
  const c=this.state,e=c.entities.find(e=>Math.abs(e.position.x-c.player.x)+Math.abs(e.position.y-c.player.y)<=1);
  if(e)await this.interact(e.id);else this.setNotice('走到石碑、回声门、花圃或同伴旁边，再按 E。');
 }
 private async walk(target:Position,entity?:Entity){
  if(this.busy||this.surveying||!this.context?.state.corridor||this.state.active)return;
  const ticket=++this.ticket,c=this.state;const queue:{p:Position;path:Position[]}[]=[{p:c.player,path:[]}],seen=new Set<string>();let route:Position[]|null=null;
  while(queue.length){const {p,path}=queue.shift()!;if(Math.abs(p.x-target.x)+Math.abs(p.y-target.y)<=(entity?1:0)){route=path;break;}
   for(const [dx,dy] of [[0,-1],[-1,0],[1,0],[0,1]]){const n={x:p.x+dx,y:p.y+dy},key=`${n.x},${n.y}`;if(seen.has(key)||n.x<0||n.x>=16||n.y<0||n.y>=12||c.tiles[n.y][n.x]!==3||c.entities.some(e=>e.kind!=='find'&&e.position.x===n.x&&e.position.y===n.y))continue;seen.add(key);queue.push({p:n,path:[...path,n]});}
  }
  if(!route){this.setNotice('石桥还没有连到那里。先找回当前岛屿的回声。');return;}
  for(const p of route){if(ticket!==this.ticket||!this.root||this.root.hidden)return;const before=this.state.player;if(!await this.send({type:'move',dx:p.x-before.x,dy:p.y-before.y}))return;await new Promise(r=>setTimeout(r,85));}
  if(entity&&ticket===this.ticket)await this.interact(entity.id);
 }
}
