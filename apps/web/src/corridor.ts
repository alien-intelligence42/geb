import './corridor.css';
import { campIcon } from './pastoral';
import { WorldRenderer } from './world';
import { arcMarkup, mountArc, arcAnswer, restoreArcSubmission } from './arc';
import { fetchJourney, type JourneyContext, type Journey } from './journey';
import type { CampLife, Challenge, Entity, Observation, Position } from './types';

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
 get isOpen(){return !!this.root;}
 constructor(private hooks:{chamber:(context:JourneyContext,game:string)=>Promise<void>;close:(story:boolean)=>void}){
  window.addEventListener('keydown',e=>{
   if(!this.root||this.root.hidden||this.busy||this.puzzle?.open||this.book?.open||['INPUT','TEXTAREA','SELECT','BUTTON'].includes((e.target as HTMLElement)?.tagName))return;
   const moves:Record<string,[number,number]>={w:[0,-1],ArrowUp:[0,-1],s:[0,1],ArrowDown:[0,1],a:[-1,0],ArrowLeft:[-1,0],d:[1,0],ArrowRight:[1,0]};
   if(moves[e.key]){e.preventDefault();this.ticket++;const [dx,dy]=moves[e.key];void this.send({type:'move',dx,dy});}
   else if(['e','E',' '].includes(e.key)){e.preventDefault();void this.interactNearby();}
   else if(e.key==='Escape'){e.preventDefault();this.close();}
  });
 }
 private get state(){return this.context!.state.corridor!;}
 private get book(){return this.root?.querySelector<HTMLDialogElement>('#camp-book');}
 private get puzzle(){return this.root?.querySelector<HTMLDialogElement>('#corridor-puzzle');}
 private async request(suffix:string,body:unknown){
  const c=this.context!;
  const r=await fetch(`/api/v1/arc3/journeys/${encodeURIComponent(c.id)}${suffix}`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${c.token}`},body:JSON.stringify(body),signal:AbortSignal.timeout(40000)});
  const v=await r.json();if(!r.ok)throw new Error(v.error?.message??'回廊暂时没有回应');return v;
 }
 async open(context?:JourneyContext){
  if(this.root)return;
  this.mount();this.busy=true;this.setNotice('正在展开回廊地图…');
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
   this.notice=c.active?'你重新展开了上次的石板。留下的刻痕还在，可以继续研究。':c.seq?`已恢复远征。${c.objective}`:'艾琳：这里的每扇门，都守着自己的规律。先走到石碑旁，按 E 查看刻痕。';
  }catch(e){this.notice=(e as Error).message;}finally{this.busy=false;this.render();}
 }
 private mount(){
  document.querySelector<HTMLElement>('#app')!.inert=true;document.body.classList.add('corridor-open');
  this.root=document.createElement('section');this.root.className='corridor-shell';this.root.setAttribute('aria-label','异律回廊');
  this.root.innerHTML=`<header class="corridor-header"><div class="corridor-brand">GEB<span> ECHO LAKE</span></div><button class="button compact" id="corridor-close">保存并离开</button></header>
   <div class="corridor-title"><div><div class="eyebrow">回声湖畔 · 春日来信</div><h1>异律回廊</h1><p>种下一点日常，找回远方的回声。</p></div><div id="corridor-score" class="corridor-score"></div></div>
   <div class="corridor-layout"><section class="corridor-map-panel"><div class="corridor-map-bar"><span id="camp-calendar"></span><span id="corridor-position"></span></div><canvas id="corridor-map" tabindex="0" style="visibility:hidden" aria-label="异律回廊地图，方向键或 WASD 移动，E 交互，也可点击地图和机关"></canvas><nav class="camp-toolbelt" aria-label="营地去处"><button data-camp-target="garden">${campIcon('seed')}<span>去花圃</span></button><button data-camp-target="campfire">${campIcon('fire')}<span>去营火</span></button><button data-camp-target="guide">${campIcon('heart')}<span>找艾琳</span></button><button id="camp-book-open">${campIcon('book')}<span>营地手账</span></button></nav><div class="camp-actions" id="camp-actions" aria-label="身边的营地互动"></div><div class="corridor-controls"><span>WASD / 方向键移动 · E 交互 · 点击机关自动走近</span><button class="button compact" id="corridor-interact">交互 E</button></div><div class="corridor-touch"><button data-corridor-move="0,-1" aria-label="回廊向上">↑</button><button data-corridor-move="-1,0" aria-label="回廊向左">←</button><button data-corridor-move="0,1" aria-label="回廊向下">↓</button><button data-corridor-move="1,0" aria-label="回廊向右">→</button></div><p id="corridor-notice" class="corridor-notice" role="status"></p></section>
   <aside class="corridor-sidebar"><section class="camp-life" id="camp-life"></section><section class="corridor-objective"><div class="eyebrow">下一步</div><h2 id="corridor-objective-title">进入回廊</h2><p id="corridor-objective"></p><div id="corridor-nearby"></div></section><section class="corridor-route"><div class="eyebrow">闯关路线</div><div id="corridor-stages"></div></section><details class="corridor-journal"><summary>远征手记</summary><div id="corridor-journal"></div></details></aside></div>
   <footer class="corridor-footer">回声湖营地 · 进度自动保存 <details><summary>关卡来源</summary>石碑为 GEB 原创规律题；回声门连接 ARC-AGI-3 原生环境。本地游玩记录为 UNVERIFIED。</details></footer><dialog id="corridor-puzzle"></dialog><dialog id="camp-book" aria-labelledby="camp-book-title"></dialog>`;
  document.body.append(this.root);
  this.renderer=new WorldRenderer(this.root.querySelector<HTMLCanvasElement>('#corridor-map')!);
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
  if(this.busy)return;this.ticket++;this.puzzle?.close();this.book?.close();this.renderer?.destroy();this.renderer=null;this.root?.remove();this.root=null;
  document.body.classList.remove('corridor-open');document.querySelector<HTMLElement>('#app')!.inert=false;
  this.hooks.close(this.context?.state.mode==='story');this.context=null;this.loadedDraft='';
 }
 async resume(){
  if(!this.root||!this.context)return;
  const before=this.context.state.signals;this.root.hidden=false;this.busy=true;
  document.querySelector<HTMLElement>('#app')!.inert=true;
  try{this.context.state=await fetchJourney(this.context);this.notice=this.context.state.signals>before?(this.context.state.signals===3?'三座岛的回声同时响起。沿木桥回营地，敲响归航钟。':'回声落入桥墩，断桥上铺回了木板。下一座岛已可抵达，营地手账也收到了新的来信。'):'你回到了门前。已经解开的石碑和恢复的桥都还在。';}
  catch(e){this.notice=(e as Error).message;}finally{this.busy=false;this.render();this.focusMap();}
 }
 private focusMap(){this.root?.querySelector<HTMLCanvasElement>('#corridor-map')?.focus({preventScroll:true});}
 private setNotice(message:string){this.notice=message;const el=this.root?.querySelector('#corridor-notice');if(el)el.textContent=message;}
 private render(){
  if(!this.root)return;
  this.setNotice(this.notice);
  const c=this.context?.state.corridor,s=this.context?.state;if(!c||!s)return;
  this.root.querySelector<HTMLCanvasElement>('#corridor-map')!.style.visibility='visible';
  // WorldRenderer only renders this server-authored map; game state stays in Rust.
  this.renderer!.set({run_id:this.context!.id,actor:'human',world_view:{id:'arc3',camp:c.life,name:'异律回廊',width:16,height:12,tiles:c.tiles,player:c.player,facing:this.facing,entities:c.entities,quest_order:['seal-0','seal-1','seal-2']},progress:{inventory:s.nodes.flatMap((n,i)=>n.recovered?[`island-${i+1}`]:[]),completed:c.seals.flatMap((v,i)=>v?[`seal-${i}`]:[]),quest_started:true,portal_open:c.restored}} as Observation);
  this.renderLife(c);
  this.root.querySelector('#corridor-position')!.textContent=`${c.player.x} : ${c.player.y}`;
  this.root.querySelector('#corridor-score')!.innerHTML=`<span>回声</span><strong>${s.signals}<small> / 3</small></strong><span>${c.restored?'航路已连通':'每一段回声，接通一段归途'}</span>`;
  this.root.querySelector('#corridor-objective-title')!.textContent=c.restored?'归航者，欢迎回来':s.signals===3?'敲响归航钟':!c.seals[s.signals]?'解开门前的封印':'走进回声门';
  this.root.querySelector('#corridor-objective')!.textContent=c.objective;
  this.root.querySelector('#corridor-stages')!.innerHTML=s.nodes.map((n,i)=>`<button class="corridor-stage ${n.recovered?'complete':n.unlocked?'current':''}" data-corridor-target="${c.seals[i]?`gate-${i}`:`seal-${i}`}" ${!n.unlocked||this.busy?'disabled':''}><span class="corridor-stage-mark">${n.recovered?'✓':i+1}</span><span><b>${esc(n.title)}</b><small>${n.recovered?'回声已取回 · 可以深入':!n.unlocked?'断桥彼端':c.seals[i]?'石碑已解 · 进入门内':'解读石碑 · 开启封印'}</small></span></button>`).join('');
  this.root.querySelectorAll<HTMLButtonElement>('[data-corridor-target]').forEach(b=>b.onclick=()=>{const e=c.entities.find(e=>e.id===b.dataset.corridorTarget)!;void this.walk(e.position,e);});
  const near=c.entities.filter(e=>!(e.kind==='find'&&e.completed)&&(e.kind!=='bell'||s.signals===3)&&Math.abs(e.position.x-c.player.x)+Math.abs(e.position.y-c.player.y)<=1);
  const goal=c.entities.find(e=>e.id===(s.signals===3?'bell':c.seals[s.signals]?`gate-${s.signals}`:`seal-${s.signals}`))!;
  this.root.querySelector('#corridor-nearby')!.innerHTML=near.map(e=>`<button class="button compact full" data-corridor-near="${e.id}" ${this.busy?'disabled':''}>${({bell:'敲响',seal:'查看',gate:'进入',guide:'交谈 · ',garden:'查看',campfire:'查看',find:'拾取'} as Record<string,string>)[e.kind]??'查看'}${esc(e.name)}</button>`).join('')||`<button class="button compact full" id="corridor-goal" ${this.busy?'disabled':''}>前往${esc(goal.name)}</button>`;
  this.root.querySelector('#corridor-goal')?.addEventListener('click',()=>void this.walk(goal.position,goal));
  this.root.querySelectorAll<HTMLButtonElement>('[data-corridor-near]').forEach(b=>b.onclick=()=>void this.interact(b.dataset.corridorNear!));
  this.root.querySelector('#corridor-journal')!.innerHTML=c.journal.map(j=>`<p>${esc(j)}</p>`).join('')+s.nodes.filter(n=>n.recovered).map(n=>`<p class="complete">${esc(n.title)}：回声已带回。${n.mastered?'门内全部关卡已通过。':'可以继续挑战更深的关卡。'}</p>`).join('')+(c.restored?'<p class="corridor-reward">归航者徽记已获得。远征队的回讯，终于穿过回廊。</p>':'');
  this.renderPuzzle();
  if(this.book?.open)this.renderBook();
 }
 private renderLife(c:CorridorState){
  const life=c.life;if(!life)return;
  const near=(id:string)=>{const e=c.entities.find(e=>e.id===id)!;return Math.abs(e.position.x-c.player.x)+Math.abs(e.position.y-c.player.y)<=1;};
  this.root!.querySelector('#camp-calendar')!.innerHTML=`${campIcon('sun')} 春 · 第 ${life.day} 天 <small>${{morning:'清晨',afternoon:'午后',evening:'黄昏'}[life.phase]}</small>`;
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
  panel.innerHTML=`<div class="camp-life-title">${campIcon('leaf')}<h2>营地小日子</h2><span>可选</span></div><div class="camp-garden-status">${campIcon(g.growth>=2?'flower':g.watered?'water':'seed')}<div><b>${status}</b><small>${g.planted?`生长 ${g.growth} / 2 · `:''}背包：回声花 × ${life.flowers}</small></div></div><p>${esc(life.objective)}</p>${life.improvements?.[1]?'<p class="camp-upgrade">听风花架已建成 · 浇水过夜一次就能开花。</p>':''}<button class="camp-book-link" id="camp-life-book">${campIcon('book')}营地手账 · ${c.community?.projects.filter(p=>p.built).length??0} / 3 项修复</button><small class="camp-hint">${controls.length?'慢慢来，远方的回声会等你。':'点击地图下方的工具，走到花圃、营火或艾琳身旁。'}</small>`;
  panel.querySelector('#camp-life-book')!.addEventListener('click',()=>this.openBook());
  const actions=this.root!.querySelector('#camp-actions')!;
  actions.innerHTML=controls.map(a=>`<button class="button compact" data-camp-action="${a.id}" ${this.busy?'disabled':''}>${campIcon(a.icon)}${a.label}</button>`).join('');
  actions.querySelectorAll<HTMLButtonElement>('[data-camp-action]').forEach(b=>b.onclick=()=>void this.send(controls.find(a=>a.id===b.dataset.campAction)!.action));
 }
 private openBook(){
  if(this.busy||!this.context?.state.corridor?.community||this.state.active)return;
  this.ticket++;this.renderBook();if(!this.book!.open)this.book!.showModal();
 }
 private renderBook(){
  const modal=this.book,c=this.context?.state.corridor;if(!modal||!c?.community)return;
  const atGuide=c.entities.some(e=>e.id==='guide'&&Math.abs(e.position.x-c.player.x)+Math.abs(e.position.y-c.player.y)<=1);
  const latest=c.community.letters.at(-1)!;const scroll=modal.scrollTop;
  modal.innerHTML=`<header class="camp-book-header"><div>${campIcon('book')}<div><span>回声湖 · 一起留下的改变</span><h2 id="camp-book-title">营地手账</h2></div></div><button class="button compact" id="camp-book-close">收起手账</button></header><div class="camp-book-content"><article class="camp-letter"><span>来自 ${esc(latest.from)}</span><h3>${esc(latest.title)}</h3><p>${esc(latest.body)}</p></article><div class="camp-project-heading"><h3>和艾琳一起修复</h3><span>${c.community.projects.filter(p=>p.built).length} / 3 已完成</span></div><p class="camp-book-intro">带回岛上的材料和线索，在艾琳身旁动工。修复可以慢慢做，航路探索随时继续。</p><div class="camp-projects">${c.community.projects.map(p=>{
   const source=c.entities.find(e=>e.id===p.source_id)!;
   return `<article class="camp-project ${p.built?'built':''}" data-project="${p.id}"><div class="camp-project-title">${campIcon(p.id===0?'sun':p.id===1?'flower':'fire')}<h4>${esc(p.title)}</h4><span>${p.built?'已落成':p.ready?'可以动工':'筹备中'}</span></div><p>${esc(p.description)}</p>${p.built?'<p class="camp-project-done">已成为营地的一部分。材料已用在这项修复中。</p>':`<ul>${p.requirements.map(r=>`<li class="${r.met?'met':''}"><span>${r.met?'✓':'○'}</span>${esc(r.label)}</li>`).join('')}</ul><div class="camp-project-actions">${!p.gathered?`<button class="button compact" data-book-target="${p.source_id}" ${source.locked?'disabled':''}>${source.locked?'接通航路后寻找':`去找${esc(p.material)}`}</button>`:''}${p.id===0&&!c.seals[0]?'<button class="button compact" data-book-target="seal-0">研究镜面石碑</button>':''}${p.ready?(atGuide?`<button class="button compact" data-build-project="${p.id}" ${this.busy?'disabled':''}>一起修复${esc(p.title)}</button>`:'<button class="button compact" data-book-target="guide">找艾琳一起修复</button>'):''}</div>`}</article>`;
  }).join('')}</div><p class="camp-book-feedback" role="status">${esc(this.notice)}</p>${c.community.letters.length>1?`<details class="camp-letter-archive"><summary>之前的来信 · ${c.community.letters.length-1} 封</summary>${c.community.letters.slice(0,-1).map(l=>`<article><h4>${esc(l.title)} · ${esc(l.from)}</h4><p>${esc(l.body)}</p></article>`).join('')}</details>`:''}</div>`;
  modal.querySelector('#camp-book-close')!.addEventListener('click',()=>{modal.close();this.focusMap();});
  modal.querySelectorAll<HTMLButtonElement>('[data-build-project]').forEach(b=>b.onclick=()=>void this.send({type:'build',project:Number(b.dataset.buildProject)}));
  modal.querySelectorAll<HTMLButtonElement>('[data-book-target]').forEach(b=>b.onclick=()=>{
   const target=c.entities.find(e=>e.id===b.dataset.bookTarget)!;modal.close();
   void this.walk(target.position,target).then(()=>{if(target.id==='guide'&&this.root&&!this.root.hidden&&Math.abs(this.state.player.x-target.position.x)+Math.abs(this.state.player.y-target.position.y)<=1)this.openBook();});
  });
  modal.scrollTop=scroll;
 }
 private renderPuzzle(){
  const modal=this.puzzle,c=this.context?.state.corridor?.active;if(!modal)return;
  if(!c){modal.close();return;}
  if(this.loadedDraft!==c.id){this.loadedDraft=c.id;try{restoreArcSubmission(c,JSON.parse(localStorage.getItem(`geb.corridor.draft.${c.id}`)??'null'));}catch{}}
  modal.innerHTML=`<div class="corridor-puzzle-heading"><div><div class="eyebrow">门前封印 · GEB 原创</div><h2>${esc(c.title)}</h2></div><button class="text-button" id="corridor-leave" ${this.busy?'disabled':''}>暂时离开</button></div><p class="corridor-puzzle-prompt">${esc(c.prompt)}</p><form id="corridor-answer">${arcMarkup(c,this.busy,true)}<p class="corridor-puzzle-feedback" role="status">${esc(this.notice)}</p><button class="button primary full" type="submit" ${this.busy?'disabled':''}>让石碑回应</button></form>`;
  mountArc(c,modal,()=>this.renderPuzzle(),m=>{this.setNotice(m);this.renderPuzzle();});
  modal.querySelector('#corridor-leave')!.addEventListener('click',()=>void this.send({type:'leave'}));
  modal.querySelector<HTMLFormElement>('#corridor-answer')!.onsubmit=e=>{e.preventDefault();void this.send({type:'submit',answer:arcAnswer(c)});};
  if(!modal.open)modal.showModal();
 }
 private async send(action:Action):Promise<boolean>{
  if(this.busy||!this.context?.state.corridor||this.root?.hidden)return false;
  this.busy=true;
  if(action.type==='move')this.facing=action.dy<0?'up':action.dy>0?'down':action.dx<0?'left':'right';
  try{
   const v=await this.request('/corridor/actions',{observation_seq:this.state.seq,action});this.context.state=v.state;
   if(v.message)this.notice=v.message;
   if(v.enter_game_id){this.ticket++;this.root!.hidden=true;await this.hooks.chamber(this.context,v.enter_game_id);}
   return true;
  }catch(e){this.notice=(e as Error).message;try{this.context.state=await fetchJourney(this.context);}catch{}return false;}
  finally{this.busy=false;if(!this.root?.hidden)this.render();}
 }
 private async interact(id:string){
  if(this.busy)return;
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
  if(this.busy||!this.context?.state.corridor||this.state.active)return;
  const ticket=++this.ticket,c=this.state;const queue:{p:Position;path:Position[]}[]=[{p:c.player,path:[]}],seen=new Set<string>();let route:Position[]|null=null;
  while(queue.length){const {p,path}=queue.shift()!;if(Math.abs(p.x-target.x)+Math.abs(p.y-target.y)<=(entity?1:0)){route=path;break;}
   for(const [dx,dy] of [[0,-1],[-1,0],[1,0],[0,1]]){const n={x:p.x+dx,y:p.y+dy},key=`${n.x},${n.y}`;if(seen.has(key)||n.x<0||n.x>=16||n.y<0||n.y>=12||c.tiles[n.y][n.x]!==3||c.entities.some(e=>e.kind!=='find'&&e.position.x===n.x&&e.position.y===n.y))continue;seen.add(key);queue.push({p:n,path:[...path,n]});}
  }
  if(!route){this.setNotice('石桥还没有连到那里。先找回当前岛屿的回声。');return;}
  for(const p of route){if(ticket!==this.ticket||!this.root||this.root.hidden)return;const before=this.state.player;if(!await this.send({type:'move',dx:p.x-before.x,dy:p.y-before.y}))return;await new Promise(r=>setTimeout(r,85));}
  if(entity&&ticket===this.ticket)await this.interact(entity.id);
 }
}
