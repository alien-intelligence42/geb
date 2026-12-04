import { gameStorage } from './browser-save-slots';
import { languageMenu } from './i18n';
import { translateText, localizeHTML } from './i18n';
import './farm.css';
import { FARM_WIDTH, FARM_HEIGHT, FARM_LOCATIONS, drawFarm, drawFarmForeground, isFarmGroundClear, type FarmLocation } from './farm-art';
import type { Pack, Position } from './types';
import { canStandOnFarm, findFarmRoute, nearestFarmPosition } from './farm-navigation';
import { drawFarmer } from './farmer-sprite';
import { FARM_PROJECTS, FARM_QUESTS } from './farm-quests';
import { FarmProgress } from './farm-progress';
import { farmJournalMarkup } from './farm-journal';
import { drawFarmLife } from './farm-life-art';
import { drawResident, residentPortrait } from './resident-sprite';
import { isWalkInputTarget } from './walk-input';
import type { FarmRewards } from './farm-rewards';

const FARM_WALK_SPEED=96;
const BOARD_DOOR={x:584,y:408};

const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const symbol = (name: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true">${({map:'<path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16"/>',book:'<path d="M12 5C8 2 3 3 3 3v16s5-1 9 2c4-3 9-2 9-2V3s-5-1-9 2zm0 0v16"/>',home:'<path d="m3 11 9-8 9 8M5 10v11h14V10M10 21v-7h4v7"/>',history:'<path d="M3 10a9 9 0 1 1 1 7M3 4v6h6m3-4v6l4 2"/>',leaf:'<path d="M12 21V10M12 15C3 16 3 7 3 7s9-1 9 8Zm0-4c0-8 9-9 9-9s1 9-9 9Z"/>',sun:'<circle cx="12" cy="12" r="4"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2"/>'} as Record<string,string>)[name] ?? ''}</svg>`;
const keys: Record<string, Position> = { w:{x:0,y:-1},ArrowUp:{x:0,y:-1},s:{x:0,y:1},ArrowDown:{x:0,y:1},a:{x:-1,y:0},ArrowLeft:{x:-1,y:0},d:{x:1,y:0},ArrowRight:{x:1,y:0} };

export class FarmView {
 private root = document.createElement('section');
 private canvas: HTMLCanvasElement;
 private ctx: CanvasRenderingContext2D;
 private labels: HTMLElement;
 private detail: HTMLElement;
 private packs: Pack[] = [];
 private ready = false;
 private position: Position = {x:512,y:390};
 private facing: 'up'|'down'|'left'|'right' = 'down';
 private visited = new Set<string>();
 private held = new Map<string,Position>();
 private route: Position[] = [];
 private destination: FarmLocation | null = null;
 private selected: FarmLocation | null = null;
 private scale = 1;
 private offset = {x:0,y:0};
 private width = 0;
 private height = 0;
 private last = 0;
 private walkDistance = 0;
 private frame = 0;
 private tapTimer = 0;
 private overview = false;
 private pending = false;
 private savingEnabled = true;
 private boardOpen = false;
 private decorations:string[]=[];
 private boardDestination = false;
 private noticeTimer = 0;
 private spotlight:{position:Position;until:number}|null=null;
 private progressState: ReturnType<FarmProgress['snapshot']>;
 private motion = matchMedia('(prefers-reduced-motion: reduce)');
 constructor(private hooks: {browser?:boolean;newGame:()=>void;saves:()=>void;enter:(id:string,help?:boolean)=>Promise<void>;catalog:(id?:string)=>void;history:()=>void;guild:()=>void;native:()=>void;resume:()=>void;hasResume:()=>boolean;inventory:()=>void}, private progress:FarmProgress, private rewards:FarmRewards) {
  this.progressState=progress.snapshot();
  try { const saved = JSON.parse(gameStorage.getItem('geb.farm.v1') ?? 'null'); if(saved && Number.isFinite(saved.x) && Number.isFinite(saved.y))this.position={x:saved.x,y:saved.y}; if(Array.isArray(saved?.visited))this.visited=new Set(saved.visited.filter((id:string)=>FARM_LOCATIONS.some(l=>l.id===id))); } catch { /* A fresh farm is safe when local storage is unavailable. */ }
  // Keep old exploration, but bring feet saved on grass or props back to a lane.
  if(!this.canStand(this.position.x,this.position.y)){
   this.position=nearestFarmPosition(this.position);this.save();
  }
  this.root.id='farm-screen';this.root.hidden=true;this.root.setAttribute('aria-label',translateText('Benchmark 农场'));
  this.root.innerHTML=localizeHTML(`<header class="farm-header"><button class="farm-brand" aria-label="回到农场">${symbol('leaf')}<span><b>GEB <i>田野之间</i></b><small>GAME FOR EVERY BENCHMARK</small></span></button>${languageMenu()}<div class="farm-header-right"><button class="farm-wallet" data-farm-inventory aria-label="查看农场背包与金币"><span class="reward-coin" aria-hidden="true">G</span><b>0</b><span>背包</span></button><span class="farm-season">${symbol('sun')}<span>春日 <small>宜探索</small></span></span><button class="farm-journal" data-farm-catalog>${symbol('book')}<span>探索手账 <b data-farm-count>0 / 10</b></span></button></div></header>
  <div class="farm-viewport"><canvas id="farm-map" tabindex="0" data-renderer="pixel" aria-label="2D 像素农场。WASD 或方向键行走，点击地点自动寻路，靠近后按 E 进屋。"></canvas><div class="farm-location-labels"></div><div class="farm-intro"><span>A LITTLE FARM, A WORLD TO DISCOVER</span><h1>今天，想去哪里？</h1><p>顺着小路，发现一个新的 Benchmark。</p></div><button class="farm-overview" aria-label="查看整幅农场地图" aria-pressed="false">${symbol('map')}<span>全图</span></button><div class="farm-travel" role="status" hidden></div><div id="farm-detail" class="farm-detail" role="dialog" aria-label="探索地点" hidden></div><div class="farm-nearby" hidden><span></span><button data-farm-interact><kbd>E</kbd> 进屋</button><button data-farm-talk aria-label="和门口的村民聊聊">聊聊</button></div><div class="farm-touch"><div class="farm-dpad"><button data-farm-move="0,-1" aria-label="向上移动">▲</button><button data-farm-move="-1,0" aria-label="向左移动">◀</button><button data-farm-move="0,1" aria-label="向下移动">▼</button><button data-farm-move="1,0" aria-label="向右移动">▶</button></div><button class="farm-touch-action" data-farm-interact aria-label="与附近地点交互">交互 <kbd>E</kbd></button></div></div>
  <footer class="farm-footer">${this.hooks.browser?`<div class="farm-save-actions" aria-label="游戏存档"><span data-current-save-name translate="no">${escape(translateText('存档 1'))}</span><button type="button" data-farm-new-game>新游戏</button><button type="button" data-farm-saves>存档</button></div>`:''}<div class="farm-tip"><span class="farm-tip-icon">✦</span><span><b>不赶路，慢慢探索。</b><small>WASD 行走 · E 进出 / 交互 · 点击走近</small></span></div><nav aria-label="农场菜单"><button data-farm-catalog>${symbol('book')}<span>任务图鉴</span></button><button data-farm-history>${symbol('history')}<span>冒险记录</span></button><button data-farm-guild id="start-human">${symbol('home')}<span>公会小屋</span></button><button data-farm-resume hidden>${symbol('map')}<span>继续挑战</span></button></nav><span class="farm-service" role="status">正在连接本地核心…</span></footer>`);
  document.body.append(this.root);this.canvas=this.root.querySelector('canvas')!;this.ctx=this.canvas.getContext('2d')!;this.labels=this.root.querySelector('.farm-location-labels')!;this.detail=this.root.querySelector('#farm-detail')!;
  this.labels.innerHTML=localizeHTML(FARM_LOCATIONS.map(l=>`<button type="button" class="farm-location" data-farm-location="${l.id}" aria-label="前往${escape(l.name)} · ${escape(l.subtitle)}"><span class="farm-name"><strong>${escape(l.name)}</strong><small>${escape(l.subtitle)}</small><span class="farm-visited" aria-label="已到访" hidden>✓</span></span></button>`).join(''));
  this.root.querySelectorAll<HTMLButtonElement>('[data-farm-location]').forEach(b=>b.onclick=()=>this.travel(FARM_LOCATIONS.find(l=>l.id===b.dataset.farmLocation)!));
  const journal=this.root.querySelector<HTMLButtonElement>('.farm-journal')!;
  journal.removeAttribute('data-farm-catalog');journal.setAttribute('data-farm-board','');journal.setAttribute('aria-label',translateText('查看村民委托'));journal.onclick=()=>this.showBoard();
  this.root.querySelector('.farm-viewport')!.insertAdjacentHTML('beforeend',localizeHTML(`<button class="farm-objective" data-farm-objective aria-label="查看当前农场建设"><small></small><strong></strong></button><button class="farm-board-target" data-farm-noticeboard aria-label="走到村民公告板"><span>村民公告板</span></button><div class="farm-celebration" role="status" hidden></div>`));
  this.root.querySelector<HTMLButtonElement>('[data-farm-objective]')!.onclick=()=>{const location=this.nextDestination();if(location&&!this.progressState.loading)this.travel(location);else this.showBoard();};
  this.root.querySelector<HTMLButtonElement>('[data-farm-noticeboard]')!.onclick=()=>this.travelBoard();
  this.root.querySelector<HTMLButtonElement>('[data-farm-new-game]')?.addEventListener('click',()=>{this.stop();this.closeDetail();this.hooks.newGame();});
  this.root.querySelector<HTMLButtonElement>('[data-farm-saves]')?.addEventListener('click',()=>{this.stop();this.closeDetail();this.hooks.saves();});
  this.root.querySelector<HTMLButtonElement>('[data-farm-inventory]')!.onclick=()=>{this.stop();this.closeDetail();this.hooks.inventory();};
  this.root.querySelectorAll<HTMLButtonElement>('[data-farm-catalog]').forEach(b=>b.onclick=()=>{this.stop();this.hooks.catalog();});
  this.root.querySelector<HTMLButtonElement>('[data-farm-history]')!.onclick=()=>{this.stop();this.hooks.history();};
  this.root.querySelector<HTMLButtonElement>('[data-farm-guild]')!.onclick=()=>{this.stop();this.hooks.guild();};
  this.root.querySelector<HTMLButtonElement>('[data-farm-resume]')!.onclick=()=>{this.stop();this.hooks.resume();};
  this.root.querySelector<HTMLButtonElement>('.farm-brand')!.onclick=()=>{this.stop();this.closeDetail();this.canvas.focus();};
  this.root.querySelector<HTMLButtonElement>('.farm-overview')!.onclick=()=>{this.overview=!this.overview;this.root.querySelector('.farm-overview')!.setAttribute('aria-pressed',String(this.overview));this.canvas.focus();};
  this.root.querySelectorAll<HTMLButtonElement>('[data-farm-interact]').forEach(b=>b.onclick=()=>this.interact());
  this.root.querySelector<HTMLButtonElement>('[data-farm-talk]')!.onclick=()=>{const location=this.nearby();if(location&&this.canMove())this.showDetail(location);};
  this.root.querySelectorAll<HTMLButtonElement>('[data-farm-move]').forEach(b=>{const [x,y]=b.dataset.farmMove!.split(',').map(Number);b.addEventListener('pointerdown',e=>{if(!this.canMove())return;e.preventDefault();b.setPointerCapture(e.pointerId);this.route=[];this.destination=null;this.root.querySelector<HTMLElement>('.farm-travel')!.hidden=true;this.held.set(`pointer${e.pointerId}`,{x,y});});for(const event of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(event,e=>{this.held.delete(`pointer${(e as PointerEvent).pointerId}`);this.save();});b.addEventListener('click',e=>{if(e.detail===0&&this.canMove()){this.route=[];this.destination=null;this.root.querySelector<HTMLElement>('.farm-travel')!.hidden=true;this.held.set('tap',{x,y});clearTimeout(this.tapTimer);this.tapTimer=window.setTimeout(()=>{this.held.delete('tap');this.save();},120);}});});
  this.canvas.addEventListener('click',e=>{if(!this.canMove())return;this.boardDestination=false;const r=this.canvas.getBoundingClientRect();const target={x:(e.clientX-r.left-this.offset.x)/this.scale,y:(e.clientY-r.top-this.offset.y)/this.scale};const location=FARM_LOCATIONS.find(l=>target.x>=l.x&&target.x<=l.x+l.width&&target.y>=l.y-28&&target.y<=l.y+l.height+16);if(location)this.travel(location);else{this.destination=null;this.route=this.findPath(target);this.canvas.focus();}});
  window.addEventListener('keydown',e=>{if(!this.isOpen||document.querySelector('dialog[open]')||e.isComposing||e.metaKey||e.ctrlKey||e.altKey)return;const key=e.key.length===1?e.key.toLowerCase():e.key; if(key==='Escape'){e.preventDefault();this.stop();this.closeDetail();return;}if(isWalkInputTarget(e.target))return;if(key==='e'||key===' '){e.preventDefault();if(!e.repeat)this.interact();return;}if(keys[key]&&this.canMove()){e.preventDefault();this.route=[];this.destination=null;this.root.querySelector<HTMLElement>('.farm-travel')!.hidden=true;this.held.set(key,keys[key]);}});
  window.addEventListener('keyup',e=>{this.held.delete(e.key.length===1?e.key.toLowerCase():e.key);if(this.isOpen&&!this.held.size)this.save();});
  window.addEventListener('blur',()=>this.stop());window.addEventListener('pagehide',()=>this.save());document.addEventListener('visibilitychange',()=>{if(document.hidden)this.stop();});document.addEventListener('focusin',e=>{if((e.target as Element)?.closest('button,input,textarea,select,dialog'))this.held.clear();});
  new ResizeObserver(()=>this.resize()).observe(this.canvas);this.updateVisited();this.syncProgress();
 }
 get isOpen(){return !this.root.hidden;}
 show(){this.root.hidden=false;document.body.classList.add('farm-open');this.root.querySelector<HTMLElement>('[data-farm-resume]')!.hidden=!this.hooks.hasResume();this.resize();this.canvas.focus({preventScroll:true});this.last=performance.now();cancelAnimationFrame(this.frame);this.frame=requestAnimationFrame(this.draw);}
 hide(){this.stop();this.detail.hidden=true;this.selected=null;this.boardOpen=false;this.root.hidden=true;document.body.classList.remove('farm-open');cancelAnimationFrame(this.frame);}
 syncProgress(){
  this.progressState=this.progress.snapshot();this.syncRewards();const state=this.progressState;
  this.root.dataset.completedStages=String(state.total);this.root.dataset.restoredProjects=state.restored.join(',');
  const project=FARM_PROJECTS.find(p=>p.id===state.selected)??FARM_PROJECTS[0];
  const done=project.requirements.filter(r=>{const id=this.packs.find(p=>p.id===r.pack)?.stages?.[r.stage-1]?.id;return !!id&&!!state.completed[r.pack]?.includes(id);}).length;
  const objective=this.root.querySelector<HTMLElement>('[data-farm-objective]');
  const next=this.nextDestination();
  if(objective){objective.querySelector('small')!.textContent=translateText(state.loading?'正在找回村民的委托…':`${project.title} · ${done} / ${project.requirements.length}`);objective.querySelector('strong')!.textContent=translateText(state.restored.includes(project.id)?'已经布置好了 · 挑件新的事':this.progress.isReady(project.id)?'成果齐了 · 一起布置':next?`去${next.name}找${FARM_QUESTS[next.id].resident}`:'查看委托手账');objective.classList.toggle('is-ready',!state.restored.includes(project.id)&&this.progress.isReady(project.id));}
  this.labels.querySelectorAll<HTMLElement>('[data-farm-location]').forEach(label=>label.classList.toggle('has-commission',label.dataset.farmLocation===next?.id));
  if(this.boardOpen)this.renderBoard();
 }
 syncRewards(){const state=this.rewards.snapshot();this.decorations=state.placed;this.root.dataset.decorations=state.placed.join(',');this.root.dataset.rewardCoins=String(state.coins);const wallet=this.root.querySelector<HTMLButtonElement>('[data-farm-inventory]');if(wallet){wallet.querySelector('b')!.textContent=translateText(state.loading?'…':String(state.coins));wallet.setAttribute('aria-label',translateText(`农场背包 · ${state.coins} 金币 · ${state.gifts.length} 份谢礼`));}}
 reveal(position:Position,message:string){this.overview=false;this.root.querySelector('.farm-overview')!.setAttribute('aria-pressed','false');this.spotlight={position,until:performance.now()+5000};const notice=this.root.querySelector<HTMLElement>('.farm-celebration')!;notice.textContent=translateText(message);notice.hidden=false;clearTimeout(this.noticeTimer);this.noticeTimer=window.setTimeout(()=>notice.hidden=true,5000);}
 private nextDestination(){const state=this.progressState,project=FARM_PROJECTS.find(p=>p.id===state.selected);if(!project||state.restored.includes(project.id))return;const requirement=project.requirements.find(r=>{const stage=this.packs.find(p=>p.id===r.pack)?.stages?.[r.stage-1];return !stage||!state.completed[r.pack]?.includes(stage.id);});return FARM_LOCATIONS.find(l=>l.id===requirement?.pack);}
 setPacks(packs:Pack[],ready:boolean){this.packs=packs;this.ready=ready;this.root.querySelector('.farm-service')!.textContent=translateText(this.hooks.browser?(ready?'自动保存在此浏览器':'存档未就绪 · 请刷新重试'):(ready?'本地核心已连接':'核心未连接 · 启动 npm run dev'));this.syncProgress();if(this.selected)this.showDetail(this.selected);}
 private canMove(){return this.isOpen&&!this.pending&&!document.hidden&&this.detail.hidden&&!document.querySelector('dialog[open]');}
 setSavingEnabled(enabled:boolean){this.savingEnabled=enabled;}
 private save(){if(!this.savingEnabled)return;try{gameStorage.setItem('geb.farm.v1',JSON.stringify({...this.position,visited:[...this.visited]}));}catch{/* Exploration also works without storage. */}}
 private stop(){clearTimeout(this.tapTimer);this.held.clear();this.route=[];this.destination=null;this.boardDestination=false;this.spotlight=null;this.save();this.root.querySelector<HTMLElement>('.farm-travel')!.hidden=true;}
 private closeDetail(){if(this.pending)return;this.detail.hidden=true;this.selected=null;this.boardOpen=false;this.detail.classList.remove('farm-board');this.canvas.focus({preventScroll:true});}
 private resize(){const r=this.canvas.getBoundingClientRect();if(!r.width||!r.height)return;this.width=r.width;this.height=r.height;const dpr=Math.min(devicePixelRatio||1,2);this.canvas.width=Math.round(r.width*dpr);this.canvas.height=Math.round(r.height*dpr);}
 private updateVisited(){this.root.querySelector('[data-farm-count]')!.textContent=translateText(`${this.visited.size} / 10`);this.labels.querySelectorAll<HTMLButtonElement>('[data-farm-location]').forEach(b=>{const visited=this.visited.has(b.dataset.farmLocation!);b.classList.toggle('is-visited',visited);b.querySelector<HTMLElement>('.farm-visited')!.hidden=!visited;});}
 private nearby(){return FARM_LOCATIONS.find(l=>Math.hypot(this.position.x-l.door.x,this.position.y-l.door.y)<38);}
 private interact(){if(!this.canMove())return;this.canvas.focus({preventScroll:true});if(Math.hypot(this.position.x-BOARD_DOOR.x,this.position.y-BOARD_DOOR.y)<34){this.showBoard();return;}const l=this.nearby();if(l)void this.enterLocation(l);else{const status=this.root.querySelector<HTMLElement>('.farm-travel')!;status.textContent=translateText('走近建筑或中央公告板，再按 E。');status.hidden=false;}}
 private async enterLocation(location:FarmLocation,help=false){
  if(this.pending||!this.ready)return;
  this.stop();this.pending=true;this.visited.add(location.id);this.updateVisited();this.save();
  this.detail.querySelectorAll<HTMLButtonElement>('[data-farm-help],[data-farm-enter]').forEach(button=>button.disabled=true);
  const status=this.root.querySelector<HTMLElement>('.farm-travel')!;status.textContent=translateText('正在进屋…');status.hidden=false;
  try{await this.hooks.enter(location.id,help);}finally{this.pending=false;status.hidden=true;if(this.isOpen&&this.selected?.id===location.id)this.showDetail(location);}
 }
 private travelBoard(){if(this.pending)return;this.closeDetail();this.stop();this.overview=false;this.root.querySelector('.farm-overview')!.setAttribute('aria-pressed','false');this.route=this.findPath(BOARD_DOOR);this.boardDestination=!!this.route.length;this.canvas.focus();}
 showBoard(){if(this.pending)return;this.stop();this.selected=null;this.boardOpen=true;this.detail.hidden=false;this.detail.classList.add('farm-board');this.renderBoard();this.detail.querySelector<HTMLButtonElement>('.farm-detail-close')!.focus({preventScroll:true});}
 private renderBoard(){
  const active=document.activeElement as HTMLElement|null;
  const selectedTab=active?.dataset.projectSelect;
  this.detail.innerHTML=localizeHTML(farmJournalMarkup(this.progress,this.packs));
  this.detail.querySelector<HTMLButtonElement>('.farm-detail-close')!.onclick=()=>this.closeDetail();
  this.detail.querySelectorAll<HTMLButtonElement>('[data-project-select]').forEach(b=>b.onclick=()=>this.progress.select(b.dataset.projectSelect!));
  this.detail.querySelectorAll<HTMLButtonElement>('[data-project-go]').forEach(b=>b.onclick=()=>{const location=FARM_LOCATIONS.find(l=>l.id===b.dataset.projectGo);if(location)this.travel(location);});
  this.detail.querySelector<HTMLButtonElement>('[data-project-restore]')!.onclick=()=>{const id=this.progressState.selected;if(!this.progress.restore(id))return;this.closeDetail();const project=FARM_PROJECTS.find(p=>p.id===id)!;const notice=this.root.querySelector<HTMLElement>('.farm-celebration')!;notice.textContent=translateText(`${project.title} · ${project.result}`);notice.hidden=false;const at:Record<string,Position>={'first-stall':{x:160,y:204},garden:{x:542,y:364},water:{x:518,y:320},festival:{x:350,y:150}};this.overview=false;this.root.querySelector('.farm-overview')!.setAttribute('aria-pressed','false');this.spotlight={position:at[id],until:performance.now()+4200};clearTimeout(this.noticeTimer);this.noticeTimer=window.setTimeout(()=>notice.hidden=true,6500);};
  if(selectedTab)this.detail.querySelector<HTMLButtonElement>(`[data-project-select="${selectedTab}"]`)?.focus({preventScroll:true});
 }
 private travel(location:FarmLocation){if(this.pending)return;this.closeDetail();this.stop();this.overview=false;this.root.querySelector('.farm-overview')!.setAttribute('aria-pressed','false');this.destination=location;this.route=this.findPath(location.door);this.canvas.focus();if(!this.route.length){this.destination=null;return;}const status=this.root.querySelector<HTMLElement>('.farm-travel')!;status.innerHTML=localizeHTML(`正前往 ${escape(location.name)}<button type="button">停下</button>`);status.hidden=false;status.querySelector('button')!.onclick=()=>{this.stop();this.canvas.focus();};}
 private findPath(target:Position):Position[]{return findFarmRoute(this.position,target);}
 private canStand(x:number,y:number){return canStandOnFarm(x,y);}
 private tryMove(dx:number,dy:number){const steps=Math.max(1,Math.ceil(Math.hypot(dx,dy)/2));for(let i=0;i<steps;i++){if(this.canStand(this.position.x+dx/steps,this.position.y))this.position.x+=dx/steps;if(this.canStand(this.position.x,this.position.y+dy/steps))this.position.y+=dy/steps;}}
 private showDetail(location:FarmLocation){
  this.stop();this.boardOpen=false;this.detail.classList.remove('farm-board');this.selected=location;this.visited.add(location.id);this.updateVisited();this.save();const pack=this.packs.find(p=>p.id===location.id);
  const quest=FARM_QUESTS[location.id],completed=this.progressState.completed[location.id]??[],resume=this.progress.resumeId(location.id);
  const next=pack?.stages?.findIndex(stage=>!completed.includes(stage.id))??0;
  const project=FARM_PROJECTS.find(p=>p.requirements.some(r=>r.pack===location.id));
  this.detail.hidden=false;this.detail.innerHTML=localizeHTML(`<header class="farm-door-head"><img src="${residentPortrait(location.id)}" alt="${escape(quest.resident)}" width="72" height="72"><div><small>${escape(quest.role)} · ${escape(location.subtitle)}</small><h2>${escape(quest.resident)}</h2><span>${escape(location.name)}</span></div><button class="farm-detail-close" aria-label="关闭地点介绍">×</button></header>
   <div class="farm-door-body"><p class="farm-door-greeting">${escape(completed.length===3?quest.thanks:resume?'回来啦，屋里的工作台还替你留着。':location.description)}</p>
    ${next>=0?`<div class="farm-door-reward"><small>帮上忙后，带回农场</small><strong>${escape(quest.outcomes[next])}</strong>${project?`<span>用来${escape(project.title)}</span>`:''}</div>`:'<p class="farm-door-reward">三份谢礼都已带回，随时欢迎你再来练练。</p>'}
    <details class="farm-door-more"><summary>这里的 ${pack?.stages?.length??3} 份委托 · 已完成 ${completed.length} 份</summary><div class="farm-detail-tasks">${pack?.stages?.map((stage,i)=>`<div class="${completed.includes(stage.id)?'is-done':''}"><b>${completed.includes(stage.id)?'✓':i+1}</b><span>${escape(stage.title)}<small class="farm-stage-outcome">${escape(quest.outcomes[i])}</small></span></div>`).join('')??'<p>正在连接本地核心…</p>'}</div><p>${escape(quest.request)}</p></details>
   </div><footer class="farm-door-actions"><button class="farm-enter" data-farm-help ${this.ready?'':'disabled'}>${!this.ready?'等待本地核心连接':resume?'继续这份委托':`进去帮${escape(quest.resident)}`}</button><div><button data-farm-enter ${this.ready?'':'disabled'}>先逛逛</button><button class="farm-source" ${this.ready?'':'disabled'}>查看源任务</button>${location.id==='arc3'?`<button class="farm-native" ${pack?.interactive_ready?'':'disabled'}>真实环境</button>`:''}</div><small>${pack?.stages?.some(s=>s.origin==='upstream')?'公开原题 · 本地判定':'同协议原创挑战'} · 随时可以离开</small></footer>`);
  this.detail.querySelector<HTMLButtonElement>('.farm-detail-close')!.onclick=()=>this.closeDetail();this.detail.querySelector<HTMLButtonElement>('.farm-source')!.onclick=()=>this.hooks.catalog(location.id);
  this.detail.querySelector<HTMLButtonElement>('.farm-native')?.addEventListener('click',()=>this.hooks.native());
  for(const selector of ['[data-farm-help]','[data-farm-enter]'])this.detail.querySelector<HTMLButtonElement>(selector)!.onclick=()=>void this.enterLocation(location,selector==='[data-farm-help]');
  this.detail.querySelector<HTMLButtonElement>('[data-farm-help]')!.focus({preventScroll:true});
 }
 private draw=(now:number)=>{
  if(!this.isOpen)return;const dt=Math.min((now-this.last)/1000,.04);this.last=now;const previous={...this.position};
  if(this.canMove()){
   const input=[...this.held.values()];
   if(input.length){this.boardDestination=false;const dx=Number(input.some(p=>p.x>0))-Number(input.some(p=>p.x<0)),dy=Number(input.some(p=>p.y>0))-Number(input.some(p=>p.y<0)),length=Math.max(1,Math.hypot(dx,dy));this.tryMove(dx/length*FARM_WALK_SPEED*dt,dy/length*FARM_WALK_SPEED*dt);}
   else if(this.route.length){
    let budget=FARM_WALK_SPEED*dt;
    while(this.route.length&&budget>1e-6){const p=this.route[0],dx=p.x-this.position.x,dy=p.y-this.position.y,distance=Math.hypot(dx,dy);if(distance<.001){this.route.shift();continue;}const step=Math.min(distance,budget),before={...this.position};this.tryMove(dx/distance*step,dy/distance*step);const moved=Math.hypot(this.position.x-before.x,this.position.y-before.y);budget-=step;if(moved<step-.01){this.stop();break;}if(distance<=step+.001)this.route.shift();}
    if(!this.route.length){this.save();this.boardDestination=false;this.destination=null;this.root.querySelector<HTMLElement>('.farm-travel')!.hidden=true;}
   }
  }
  const dx=this.position.x-previous.x,dy=this.position.y-previous.y,distance=Math.hypot(dx,dy),moving=distance>.001;this.walkDistance+=distance;
  if(moving){
   // Face the feet's actual travel, including sliding along an obstacle. Keep
   // the current axis around a diagonal instead of flipping on tiny differences.
   const ax=Math.abs(dx),ay=Math.abs(dy),side=this.facing==='left'||this.facing==='right';
   const horizontal=ax>ay*1.2||ay<.001,vertical=ay>ax*1.2||ax<.001;
   this.facing=horizontal||!vertical&&side?(dx<0?'left':'right'):(dy<0?'up':'down');
  }
  this.canvas.dataset.moving=String(moving);this.canvas.dataset.walkDistance=this.walkDistance.toFixed(3);this.canvas.dataset.facing=this.facing;
  if(moving){this.root.classList.add('farm-exploring');this.spotlight=null;}
  this.canvas.dataset.playerX=this.position.x.toFixed(1);this.canvas.dataset.playerY=this.position.y.toFixed(1);
  const mobile=this.width<700;this.scale=this.overview?Math.min(this.width/FARM_WIDTH,this.height/FARM_HEIGHT):Math.max(mobile?1.5:2,this.width/FARM_WIDTH,this.height/FARM_HEIGHT);this.offset={x:(this.width-FARM_WIDTH*this.scale)/2,y:(this.height-FARM_HEIGHT*this.scale)/2};
  if(this.spotlight&&now>=this.spotlight.until)this.spotlight=null;
  if(!this.overview){const focus=this.spotlight?.position??this.position;this.offset.x=Math.min(0,Math.max(this.width-FARM_WIDTH*this.scale,this.width/2-focus.x*this.scale));this.offset.y=Math.min(0,Math.max(this.height-FARM_HEIGHT*this.scale,this.height*.57-focus.y*this.scale));}
  const artTime=this.motion.matches?0:now;
  const ratio=this.canvas.width/this.width;this.ctx.setTransform(ratio,0,0,ratio,0,0);this.ctx.imageSmoothingEnabled=false;this.ctx.fillStyle='#2f6441';this.ctx.fillRect(0,0,this.width,this.height);this.ctx.translate(Math.round(this.offset.x),Math.round(this.offset.y));this.ctx.scale(this.scale,this.scale);drawFarm(this.ctx,artTime);drawFarmLife(this.ctx,artTime,{...this.progressState,decorations:this.decorations});
  if(this.route.length){this.ctx.fillStyle='#fff5cb9c';this.route.forEach((p,i)=>{if(i%3===0)this.ctx.fillRect(p.x-1,p.y-1,3,3);});}
  const residents=FARM_LOCATIONS.map(location=>{const x=location.door.x-28,y=location.door.y+3;return {location,x,y};}).filter(person=>isFarmGroundClear(person.x,person.y));
  const paintResident=(person:typeof residents[number])=>{const dx=this.position.x-person.x,dy=this.position.y-person.y;const facing=Math.hypot(dx,dy)<90?(Math.abs(dx)>Math.abs(dy)?dx<0?'left':'right':dy<0?'up':'down'):'down';drawResident(this.ctx,person.x,person.y,person.location.id,artTime,facing);};
  residents.filter(person=>person.y<=this.position.y).forEach(paintResident);
  drawFarmer(this.ctx,this.position.x,this.position.y,{facing:this.facing,moving:moving&&!this.motion.matches,distance:this.walkDistance});
  residents.filter(person=>person.y>this.position.y).forEach(paintResident);
  drawFarmForeground(this.ctx,this.position,surface=>drawFarmLife(surface,artTime,{...this.progressState,decorations:this.decorations}));
  const nearby=this.nearby(),nearBoard=Math.hypot(this.position.x-BOARD_DOOR.x,this.position.y-BOARD_DOOR.y)<34;
  const board=this.root.querySelector<HTMLElement>('[data-farm-noticeboard]')!;board.style.left=`${this.offset.x+560*this.scale}px`;board.style.top=`${this.offset.y+350*this.scale}px`;board.style.width=`${44*this.scale}px`;board.style.height=`${43*this.scale}px`;board.classList.toggle('is-nearby',nearBoard);
  for(const l of FARM_LOCATIONS){const b=this.labels.querySelector<HTMLElement>(`[data-farm-location="${l.id}"]`)!;b.style.left=`${this.offset.x+l.x*this.scale}px`;b.style.top=`${this.offset.y+l.y*this.scale}px`;b.style.width=`${l.width*this.scale}px`;b.style.height=`${l.height*this.scale}px`;b.classList.toggle('is-target',this.destination?.id===l.id);b.classList.toggle('is-nearby',nearby?.id===l.id);}
  const near=this.root.querySelector<HTMLElement>('.farm-nearby')!;near.hidden=(!nearby&&!nearBoard)||!this.detail.hidden||!!this.route.length||this.overview||this.pending;
  const action=nearBoard?'查看公告板':nearby?'进屋':'交互';
  if(near.dataset.action!==action){near.dataset.action=action;near.querySelector('[data-farm-interact]')!.innerHTML=localizeHTML(`<kbd>E</kbd> ${action}`);near.querySelector<HTMLElement>('[data-farm-talk]')!.hidden=nearBoard||!nearby;this.root.querySelector('.farm-touch-action')!.innerHTML=localizeHTML(`${action} <kbd>E</kbd>`);}
  this.root.querySelector<HTMLButtonElement>('.farm-touch-action')!.disabled=this.pending;
  near.style.left=`${this.offset.x+this.position.x*this.scale}px`;near.style.top=`${this.offset.y+(this.position.y-51)*this.scale}px`;
  if(nearby)near.querySelector('span')!.textContent=translateText(nearby.name);
  this.root.classList.toggle('farm-is-overview',this.overview);this.frame=requestAnimationFrame(this.draw);
 };
}
