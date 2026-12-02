import './farm.css';
import { FARM_WIDTH, FARM_HEIGHT, FARM_LOCATIONS, drawFarm, drawFarmForeground, isFarmWalkable, isFarmPath, type FarmLocation } from './farm-art';
import type { Pack, Position } from './types';
import { drawFarmer } from './farmer-sprite';
import { FARM_PROJECTS, FARM_QUESTS } from './farm-quests';
import { FarmProgress } from './farm-progress';
import { farmJournalMarkup } from './farm-journal';
import { drawFarmLife } from './farm-life-art';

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
 private boardOpen = false;
 private boardDestination = false;
 private noticeTimer = 0;
 private progressState: ReturnType<FarmProgress['snapshot']>;
 private motion = matchMedia('(prefers-reduced-motion: reduce)');
 constructor(private hooks: {enter:(id:string)=>Promise<void>;catalog:(id?:string)=>void;history:()=>void;guild:()=>void;native:()=>void;resume:()=>void;hasResume:()=>boolean}, private progress:FarmProgress) {
  this.progressState=progress.snapshot();
  try { const saved = JSON.parse(localStorage.getItem('geb.farm.v1') ?? 'null'); if(saved && Number.isFinite(saved.x) && Number.isFinite(saved.y) && isFarmWalkable(saved.x,saved.y))this.position={x:saved.x,y:saved.y}; if(Array.isArray(saved?.visited))this.visited=new Set(saved.visited.filter((id:string)=>FARM_LOCATIONS.some(l=>l.id===id))); } catch { /* A fresh farm is safe when local storage is unavailable. */ }
  // Older saves used a point collider; gently relocate only an overlapping footbox.
  if(!this.canStand(this.position.x,this.position.y)){
   const origin={...this.position},free:Position[]=[];
   for(let dy=-32;dy<=32;dy+=4)for(let dx=-32;dx<=32;dx+=4){const p={x:origin.x+dx,y:origin.y+dy};if(this.canStand(p.x,p.y))free.push(p);}
   free.sort((a,b)=>Math.hypot(a.x-origin.x,a.y-origin.y)-Math.hypot(b.x-origin.x,b.y-origin.y));this.position=free[0]??{x:512,y:390};this.save();
  }
  this.root.id='farm-screen';this.root.hidden=true;this.root.setAttribute('aria-label','Benchmark 农场');
  this.root.innerHTML=`<header class="farm-header"><button class="farm-brand" aria-label="回到农场">${symbol('leaf')}<span><b>GEB <i>田野之间</i></b><small>GAME FOR EVERY BENCHMARK</small></span></button><div class="farm-header-right"><span class="farm-season">${symbol('sun')}<span>春日 <small>宜探索</small></span></span><button class="farm-journal" data-farm-catalog>${symbol('book')}<span>探索手账 <b data-farm-count>0 / 10</b></span></button></div></header>
  <div class="farm-viewport"><canvas id="farm-map" tabindex="0" data-renderer="pixel" aria-label="2D 像素农场。WASD 或方向键行走，点击地点自动寻路，靠近后按 E 探索。"></canvas><div class="farm-location-labels"></div><div class="farm-intro"><span>A LITTLE FARM, A WORLD TO DISCOVER</span><h1>今天，想去哪里？</h1><p>顺着小路，发现一个新的 Benchmark。</p></div><button class="farm-overview" aria-label="查看整幅农场地图" aria-pressed="false">${symbol('map')}<span>全图</span></button><div class="farm-travel" role="status" hidden></div><div id="farm-detail" class="farm-detail" role="dialog" aria-label="探索地点" hidden></div><div class="farm-nearby" hidden><span></span><button data-farm-interact><kbd>E</kbd> 探索地点</button></div><div class="farm-touch"><div class="farm-dpad"><button data-farm-move="0,-1" aria-label="向上移动">▲</button><button data-farm-move="-1,0" aria-label="向左移动">◀</button><button data-farm-move="0,1" aria-label="向下移动">▼</button><button data-farm-move="1,0" aria-label="向右移动">▶</button></div><button class="farm-touch-action" data-farm-interact aria-label="探索附近地点">探索 <kbd>E</kbd></button></div></div>
  <footer class="farm-footer"><div class="farm-tip"><span class="farm-tip-icon">✦</span><span><b>不赶路，慢慢探索。</b><small>WASD 行走 · E 探索 · 全图查看地点</small></span></div><nav aria-label="农场菜单"><button data-farm-catalog>${symbol('book')}<span>任务图鉴</span></button><button data-farm-history>${symbol('history')}<span>冒险记录</span></button><button data-farm-guild id="start-human">${symbol('home')}<span>公会小屋</span></button><button data-farm-resume hidden>${symbol('map')}<span>继续挑战</span></button></nav><span class="farm-service" role="status">正在连接本地核心…</span></footer>`;
  document.body.append(this.root);this.canvas=this.root.querySelector('canvas')!;this.ctx=this.canvas.getContext('2d')!;this.labels=this.root.querySelector('.farm-location-labels')!;this.detail=this.root.querySelector('#farm-detail')!;
  this.labels.innerHTML=FARM_LOCATIONS.map(l=>`<button type="button" class="farm-location" data-farm-location="${l.id}" aria-label="前往${escape(l.name)} · ${escape(l.subtitle)}"><span class="farm-name"><strong>${escape(l.name)}</strong><small>${escape(l.subtitle)}</small><span class="farm-visited" aria-label="已到访" hidden>✓</span></span></button>`).join('');
  this.root.querySelectorAll<HTMLButtonElement>('[data-farm-location]').forEach(b=>b.onclick=()=>this.travel(FARM_LOCATIONS.find(l=>l.id===b.dataset.farmLocation)!));
  const journal=this.root.querySelector<HTMLButtonElement>('.farm-journal')!;
  journal.removeAttribute('data-farm-catalog');journal.setAttribute('data-farm-board','');journal.setAttribute('aria-label','查看村民委托');journal.onclick=()=>this.showBoard();
  this.root.querySelector('.farm-viewport')!.insertAdjacentHTML('beforeend',`<button class="farm-objective" data-farm-objective aria-label="查看当前农场建设"><small></small><strong></strong></button><button class="farm-board-target" data-farm-noticeboard aria-label="走到村民公告板"><span>村民公告板</span></button><div class="farm-celebration" role="status" hidden></div>`);
  this.root.querySelector<HTMLButtonElement>('[data-farm-objective]')!.onclick=()=>this.showBoard();
  this.root.querySelector<HTMLButtonElement>('[data-farm-noticeboard]')!.onclick=()=>this.travelBoard();
  this.root.querySelectorAll<HTMLButtonElement>('[data-farm-catalog]').forEach(b=>b.onclick=()=>{this.stop();this.hooks.catalog();});
  this.root.querySelector<HTMLButtonElement>('[data-farm-history]')!.onclick=()=>{this.stop();this.hooks.history();};
  this.root.querySelector<HTMLButtonElement>('[data-farm-guild]')!.onclick=()=>{this.stop();this.hooks.guild();};
  this.root.querySelector<HTMLButtonElement>('[data-farm-resume]')!.onclick=()=>{this.stop();this.hooks.resume();};
  this.root.querySelector<HTMLButtonElement>('.farm-brand')!.onclick=()=>{this.stop();this.closeDetail();this.canvas.focus();};
  this.root.querySelector<HTMLButtonElement>('.farm-overview')!.onclick=()=>{this.overview=!this.overview;this.root.querySelector('.farm-overview')!.setAttribute('aria-pressed',String(this.overview));this.canvas.focus();};
  this.root.querySelectorAll<HTMLButtonElement>('[data-farm-interact]').forEach(b=>b.onclick=()=>this.interact());
  this.root.querySelectorAll<HTMLButtonElement>('[data-farm-move]').forEach(b=>{const [x,y]=b.dataset.farmMove!.split(',').map(Number);b.addEventListener('pointerdown',e=>{if(!this.canMove())return;e.preventDefault();b.setPointerCapture(e.pointerId);this.route=[];this.destination=null;this.root.querySelector<HTMLElement>('.farm-travel')!.hidden=true;this.held.set(`pointer${e.pointerId}`,{x,y});});for(const event of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(event,e=>{this.held.delete(`pointer${(e as PointerEvent).pointerId}`);this.save();});b.addEventListener('click',e=>{if(e.detail===0&&this.canMove()){this.route=[];this.destination=null;this.root.querySelector<HTMLElement>('.farm-travel')!.hidden=true;this.held.set('tap',{x,y});clearTimeout(this.tapTimer);this.tapTimer=window.setTimeout(()=>{this.held.delete('tap');this.save();},120);}});});
  this.canvas.addEventListener('click',e=>{if(!this.canMove())return;this.boardDestination=false;const r=this.canvas.getBoundingClientRect();const target={x:(e.clientX-r.left-this.offset.x)/this.scale,y:(e.clientY-r.top-this.offset.y)/this.scale};const location=FARM_LOCATIONS.find(l=>target.x>=l.x&&target.x<=l.x+l.width&&target.y>=l.y-28&&target.y<=l.y+l.height+16);if(location)this.travel(location);else{this.destination=null;this.route=this.findPath(target);this.canvas.focus();}});
  window.addEventListener('keydown',e=>{if(!this.isOpen||document.querySelector('dialog[open]')||e.metaKey||e.ctrlKey||e.altKey)return;const key=e.key.length===1?e.key.toLowerCase():e.key; if(key==='Escape'){e.preventDefault();this.stop();this.closeDetail();return;}if((e.target as Element)?.closest('input,textarea,select,button,a'))return;if(key==='e'||key===' '){e.preventDefault();if(!e.repeat)this.interact();return;}if(keys[key]&&this.canMove()){e.preventDefault();this.route=[];this.destination=null;this.root.querySelector<HTMLElement>('.farm-travel')!.hidden=true;this.held.set(key,keys[key]);}});
  window.addEventListener('keyup',e=>{this.held.delete(e.key.length===1?e.key.toLowerCase():e.key);if(this.isOpen&&!this.held.size)this.save();});
  window.addEventListener('blur',()=>this.stop());window.addEventListener('pagehide',()=>this.save());document.addEventListener('visibilitychange',()=>{if(document.hidden)this.stop();});document.addEventListener('focusin',e=>{if((e.target as Element)?.closest('button,input,textarea,select,dialog'))this.held.clear();});
  new ResizeObserver(()=>this.resize()).observe(this.canvas);this.updateVisited();this.syncProgress();
 }
 get isOpen(){return !this.root.hidden;}
 show(){this.root.hidden=false;document.body.classList.add('farm-open');this.root.querySelector<HTMLElement>('[data-farm-resume]')!.hidden=!this.hooks.hasResume();this.resize();this.canvas.focus({preventScroll:true});this.last=performance.now();cancelAnimationFrame(this.frame);this.frame=requestAnimationFrame(this.draw);}
 hide(){this.stop();this.detail.hidden=true;this.selected=null;this.boardOpen=false;this.root.hidden=true;document.body.classList.remove('farm-open');cancelAnimationFrame(this.frame);}
 syncProgress(){
  this.progressState=this.progress.snapshot();const state=this.progressState;
  this.root.dataset.completedStages=String(state.total);this.root.dataset.restoredProjects=state.restored.join(',');
  const project=FARM_PROJECTS.find(p=>p.id===state.selected)??FARM_PROJECTS[0];
  const done=project.requirements.filter(r=>{const id=this.packs.find(p=>p.id===r.pack)?.stages?.[r.stage-1]?.id;return !!id&&!!state.completed[r.pack]?.includes(id);}).length;
  const objective=this.root.querySelector<HTMLElement>('[data-farm-objective]');
  if(objective){objective.querySelector('small')!.textContent=state.loading?'正在找回村民的委托…':state.restored.includes(project.id)?'已经布置好了 · 选一件新的事':this.progress.isReady(project.id)?'成果齐了 · 回手账一起布置':`村民委托 · ${done} / ${project.requirements.length} 份成果`;objective.querySelector('strong')!.textContent=project.title;objective.classList.toggle('is-ready',!state.restored.includes(project.id)&&this.progress.isReady(project.id));}
  if(this.boardOpen)this.renderBoard();
 }
 setPacks(packs:Pack[],ready:boolean){this.packs=packs;this.ready=ready;this.root.querySelector('.farm-service')!.textContent=ready?'本地核心已连接':'核心未连接 · 启动 npm run dev';this.syncProgress();if(this.selected)this.showDetail(this.selected);}
 private canMove(){return this.isOpen&&!document.hidden&&this.detail.hidden&&!document.querySelector('dialog[open]');}
 private save(){try{localStorage.setItem('geb.farm.v1',JSON.stringify({...this.position,visited:[...this.visited]}));}catch{/* Exploration also works without storage. */}}
 private stop(){clearTimeout(this.tapTimer);this.held.clear();this.route=[];this.destination=null;this.boardDestination=false;this.save();this.root.querySelector<HTMLElement>('.farm-travel')!.hidden=true;}
 private closeDetail(){if(this.pending)return;this.detail.hidden=true;this.selected=null;this.boardOpen=false;this.detail.classList.remove('farm-board');this.canvas.focus({preventScroll:true});}
 private resize(){const r=this.canvas.getBoundingClientRect();if(!r.width||!r.height)return;this.width=r.width;this.height=r.height;const dpr=Math.min(devicePixelRatio||1,2);this.canvas.width=Math.round(r.width*dpr);this.canvas.height=Math.round(r.height*dpr);}
 private updateVisited(){this.root.querySelector('[data-farm-count]')!.textContent=`${this.visited.size} / 10`;this.labels.querySelectorAll<HTMLButtonElement>('[data-farm-location]').forEach(b=>{const visited=this.visited.has(b.dataset.farmLocation!);b.classList.toggle('is-visited',visited);b.querySelector<HTMLElement>('.farm-visited')!.hidden=!visited;});}
 private nearby(){return FARM_LOCATIONS.find(l=>Math.hypot(this.position.x-l.door.x,this.position.y-l.door.y)<38);}
 private interact(){if(!this.canMove())return;if(Math.hypot(this.position.x-BOARD_DOOR.x,this.position.y-BOARD_DOOR.y)<34){this.showBoard();return;}const l=this.nearby();if(l)this.showDetail(l);else{const status=this.root.querySelector<HTMLElement>('.farm-travel')!;status.textContent='走近建筑或中央公告板，再按 E。';status.hidden=false;}}
 private travelBoard(){if(this.pending)return;this.closeDetail();this.stop();this.overview=false;this.root.querySelector('.farm-overview')!.setAttribute('aria-pressed','false');if(Math.hypot(this.position.x-BOARD_DOOR.x,this.position.y-BOARD_DOOR.y)<34){this.showBoard();return;}this.route=this.findPath(BOARD_DOOR);this.boardDestination=!!this.route.length;this.canvas.focus();}
 showBoard(){if(this.pending)return;this.stop();this.selected=null;this.boardOpen=true;this.detail.hidden=false;this.detail.classList.add('farm-board');this.renderBoard();this.detail.querySelector<HTMLButtonElement>('.farm-detail-close')!.focus({preventScroll:true});}
 private renderBoard(){
  const active=document.activeElement as HTMLElement|null;
  const selectedTab=active?.dataset.projectSelect;
  this.detail.innerHTML=farmJournalMarkup(this.progress,this.packs);
  this.detail.querySelector<HTMLButtonElement>('.farm-detail-close')!.onclick=()=>this.closeDetail();
  this.detail.querySelectorAll<HTMLButtonElement>('[data-project-select]').forEach(b=>b.onclick=()=>this.progress.select(b.dataset.projectSelect!));
  this.detail.querySelectorAll<HTMLButtonElement>('[data-project-go]').forEach(b=>b.onclick=()=>{const location=FARM_LOCATIONS.find(l=>l.id===b.dataset.projectGo);if(location)this.travel(location);});
  this.detail.querySelector<HTMLButtonElement>('[data-project-restore]')!.onclick=()=>{const id=this.progressState.selected;if(!this.progress.restore(id))return;this.closeDetail();const project=FARM_PROJECTS.find(p=>p.id===id)!;const notice=this.root.querySelector<HTMLElement>('.farm-celebration')!;notice.textContent=`${project.title} · ${project.result}`;notice.hidden=false;clearTimeout(this.noticeTimer);this.noticeTimer=window.setTimeout(()=>notice.hidden=true,6500);};
  if(selectedTab)this.detail.querySelector<HTMLButtonElement>(`[data-project-select="${selectedTab}"]`)?.focus({preventScroll:true});
 }
 private travel(location:FarmLocation){if(this.pending)return;this.closeDetail();this.boardDestination=false;this.held.clear();this.overview=false;this.root.querySelector('.farm-overview')!.setAttribute('aria-pressed','false');this.destination=location;this.route=this.findPath(location.door);if(!this.route.length){if(Math.hypot(this.position.x-location.door.x,this.position.y-location.door.y)<38)this.showDetail(location);return;}this.canvas.focus();const status=this.root.querySelector<HTMLElement>('.farm-travel')!;status.innerHTML=`正前往 ${escape(location.name)}<button type="button">停下</button>`;status.hidden=false;status.querySelector('button')!.onclick=()=>{this.stop();this.canvas.focus();};}
 private findPath(target:Position):Position[]{
  const step=8,cols=Math.ceil(FARM_WIDTH/step),rows=Math.ceil(FARM_HEIGHT/step),sx=Math.round(this.position.x/step),sy=Math.round(this.position.y/step),tx=Math.round(target.x/step),ty=Math.round(target.y/step);
  if(!this.canStand(tx*step,ty*step))return [];
  const start=sy*cols+sx,goal=ty*cols+tx,came=new Map<number,number>([[start,-1]]),cost=new Map<number,number>([[start,0]]);
  // A* prefers the painted paths while allowing free exploration of the grass.
  const heap:{key:number;score:number}[]=[];
  const push=(key:number,score:number)=>{heap.push({key,score});let i=heap.length-1;while(i>0){const parent=(i-1)>>1;if(heap[parent].score<=score)break;[heap[i],heap[parent]]=[heap[parent],heap[i]];i=parent;}};
  const pop=()=>{const result=heap[0],last=heap.pop()!;if(heap.length){heap[0]=last;let i=0;while(true){let child=i*2+1;if(child>=heap.length)break;if(child+1<heap.length&&heap[child+1].score<heap[child].score)child++;if(heap[i].score<=heap[child].score)break;[heap[i],heap[child]]=[heap[child],heap[i]];i=child;}}return result.key;};
  const closed=new Set<number>();push(start,0);
  while(heap.length){const key=pop();if(closed.has(key))continue;closed.add(key);if(key===goal){const result:Position[]=[];let at=key;while(at!==start){result.push({x:at%cols*step,y:Math.floor(at/cols)*step});at=came.get(at)!;}return result.reverse();}const x=key%cols,y=Math.floor(key/cols);for(const [dx,dy] of [[0,-1],[1,0],[0,1],[-1,0]]){const nx=x+dx,ny=y+dy,n=ny*cols+nx;if(nx<0||ny<0||nx>=cols||ny>=rows||closed.has(n)||!this.canStand(nx*step,ny*step))continue;const next=cost.get(key)!+(isFarmPath(nx*step,ny*step)?1:4);if(next>=(cost.get(n)??Infinity))continue;cost.set(n,next);came.set(n,key);push(n,next+Math.abs(tx-nx)+Math.abs(ty-ny));}}

  return [];
 }
 private canStand(x:number,y:number){return [-4,4].every(dx=>[-2,2].every(dy=>isFarmWalkable(x+dx,y+dy)));}
 private tryMove(dx:number,dy:number){const steps=Math.max(1,Math.ceil(Math.hypot(dx,dy)/2));for(let i=0;i<steps;i++){if(this.canStand(this.position.x+dx/steps,this.position.y))this.position.x+=dx/steps;if(this.canStand(this.position.x,this.position.y+dy/steps))this.position.y+=dy/steps;}if(Math.abs(dx)>Math.abs(dy))this.facing=dx<0?'left':'right';else if(dy)this.facing=dy<0?'up':'down';}
 private showDetail(location:FarmLocation){
  this.stop();this.boardOpen=false;this.detail.classList.remove('farm-board');this.selected=location;this.visited.add(location.id);this.updateVisited();this.save();const pack=this.packs.find(p=>p.id===location.id);
  const quest=FARM_QUESTS[location.id],completed=this.progressState.completed[location.id]??[],resume=this.progress.resumeId(location.id);
  const project=FARM_PROJECTS.find(p=>p.requirements.some(r=>r.pack===location.id));
  this.detail.hidden=false;this.detail.innerHTML=`<button class="farm-detail-close" aria-label="关闭地点介绍">×</button><div class="farm-detail-kicker">${escape(quest.resident)} · ${escape(quest.role)} <span>${completed.length} / ${pack?.stages?.length??3} 份委托</span></div><h2>${escape(location.name)}</h2><div class="farm-detail-benchmark">${escape(pack?.name??location.subtitle)}</div><p class="farm-resident">${escape(completed.length===3?quest.thanks:quest.request)}</p><div class="farm-detail-tasks"><span>帮忙之后，可以带回</span>${pack?.stages?.map((s,i)=>`<div class="${completed.includes(s.id)?'is-done':''}"><b>${completed.includes(s.id)?'✓':i+1}</b><span>${escape(s.title)}<small class="farm-stage-outcome">${escape(quest.outcomes[i])}</small></span></div>`).join('')??'<p>连接本地核心后，可以查看这里的委托。</p>'}</div>${project?`<p class="farm-delivery-note">这些成果可以帮上「${escape(project.title)}」的忙。</p>`:''}<button class="farm-enter" data-farm-enter ${this.ready?'':'disabled'}>${!this.ready?'等待本地核心连接':resume?'继续这里的委托':'进入地点 · 和村民聊聊'}</button>${location.id==='arc3'?`<button class="farm-native" ${pack?.interactive_ready?'':'disabled'}>${pack?.interactive_ready?'打开真实 ARC-AGI-3 环境':'真实环境尚未安装'}</button>`:''}<button class="farm-source" ${this.ready?'':'disabled'}>查看源任务目录${pack?` · ${pack.imported_tasks.toLocaleString('zh-CN')} 题`:''}</button><small class="farm-detail-note">${pack?.stages?.some(s=>s.origin==='upstream')?'公开原题 · 本地判定':'GEB 同协议原创挑战'} · 游戏奖励与官方成绩独立</small>`;
  this.detail.querySelector<HTMLButtonElement>('.farm-detail-close')!.onclick=()=>this.closeDetail();this.detail.querySelector<HTMLButtonElement>('.farm-source')!.onclick=()=>this.hooks.catalog(location.id);
  this.detail.querySelector<HTMLButtonElement>('.farm-native')?.addEventListener('click',()=>this.hooks.native());
  this.detail.querySelector<HTMLButtonElement>('[data-farm-enter]')!.onclick=async()=>{if(this.pending)return;this.pending=true;const button=this.detail.querySelector<HTMLButtonElement>('[data-farm-enter]')!;button.disabled=true;button.textContent='正在准备探索…';try{await this.hooks.enter(location.id);}finally{this.pending=false;if(this.isOpen)this.showDetail(location);}};
  this.detail.querySelector<HTMLButtonElement>('.farm-detail-close')!.focus({preventScroll:true});
 }
 private draw=(now:number)=>{
  if(!this.isOpen)return;const dt=Math.min((now-this.last)/1000,.04);this.last=now;const previous={...this.position};
  if(this.canMove()){
   const input=[...this.held.values()];
   if(input.length){this.boardDestination=false;const dx=Number(input.some(p=>p.x>0))-Number(input.some(p=>p.x<0)),dy=Number(input.some(p=>p.y>0))-Number(input.some(p=>p.y<0)),length=Math.max(1,Math.hypot(dx,dy));this.tryMove(dx/length*FARM_WALK_SPEED*dt,dy/length*FARM_WALK_SPEED*dt);}
   else if(this.route.length){
    let budget=FARM_WALK_SPEED*dt;
    while(this.route.length&&budget>1e-6){const p=this.route[0],dx=p.x-this.position.x,dy=p.y-this.position.y,distance=Math.hypot(dx,dy);if(distance<.001){this.route.shift();continue;}const step=Math.min(distance,budget),before={...this.position};this.tryMove(dx/distance*step,dy/distance*step);const moved=Math.hypot(this.position.x-before.x,this.position.y-before.y);budget-=step;if(moved<step-.01){this.stop();break;}if(distance<=step+.001)this.route.shift();}
    if(!this.route.length){this.save();if(this.boardDestination){this.showBoard();}else if(this.destination){const l=this.destination;this.destination=null;this.showDetail(l);}else this.root.querySelector<HTMLElement>('.farm-travel')!.hidden=true;}
   }
  }
  const distance=Math.hypot(this.position.x-previous.x,this.position.y-previous.y),moving=distance>.001;this.walkDistance+=distance;
  this.canvas.dataset.moving=String(moving);this.canvas.dataset.walkDistance=this.walkDistance.toFixed(3);this.canvas.dataset.facing=this.facing;
  if(moving)this.root.classList.add('farm-exploring');
  this.canvas.dataset.playerX=this.position.x.toFixed(1);this.canvas.dataset.playerY=this.position.y.toFixed(1);
  const mobile=this.width<700;this.scale=this.overview?Math.min(this.width/FARM_WIDTH,this.height/FARM_HEIGHT):Math.max(mobile?1.5:2,this.width/FARM_WIDTH,this.height/FARM_HEIGHT);this.offset={x:(this.width-FARM_WIDTH*this.scale)/2,y:(this.height-FARM_HEIGHT*this.scale)/2};
  if(!this.overview){this.offset.x=Math.min(0,Math.max(this.width-FARM_WIDTH*this.scale,this.width/2-this.position.x*this.scale));this.offset.y=Math.min(0,Math.max(this.height-FARM_HEIGHT*this.scale,this.height*.57-this.position.y*this.scale));}
  const artTime=this.motion.matches?0:now;
  const ratio=this.canvas.width/this.width;this.ctx.setTransform(ratio,0,0,ratio,0,0);this.ctx.imageSmoothingEnabled=false;this.ctx.fillStyle='#2f6441';this.ctx.fillRect(0,0,this.width,this.height);this.ctx.translate(Math.round(this.offset.x),Math.round(this.offset.y));this.ctx.scale(this.scale,this.scale);drawFarm(this.ctx,artTime);drawFarmLife(this.ctx,artTime,this.progressState);
  if(this.route.length){this.ctx.fillStyle='#fff5cb9c';this.route.forEach((p,i)=>{if(i%3===0)this.ctx.fillRect(p.x-1,p.y-1,3,3);});}
  drawFarmer(this.ctx,this.position.x,this.position.y,{facing:this.facing,moving:moving&&!this.motion.matches,distance:this.walkDistance});drawFarmForeground(this.ctx,this.position,surface=>drawFarmLife(surface,artTime,this.progressState));
  const nearby=this.nearby(),nearBoard=Math.hypot(this.position.x-BOARD_DOOR.x,this.position.y-BOARD_DOOR.y)<34;
  const board=this.root.querySelector<HTMLElement>('[data-farm-noticeboard]')!;board.style.left=`${this.offset.x+560*this.scale}px`;board.style.top=`${this.offset.y+350*this.scale}px`;board.style.width=`${44*this.scale}px`;board.style.height=`${43*this.scale}px`;board.classList.toggle('is-nearby',nearBoard);
  for(const l of FARM_LOCATIONS){const b=this.labels.querySelector<HTMLElement>(`[data-farm-location="${l.id}"]`)!;b.style.left=`${this.offset.x+l.x*this.scale}px`;b.style.top=`${this.offset.y+l.y*this.scale}px`;b.style.width=`${l.width*this.scale}px`;b.style.height=`${l.height*this.scale}px`;b.classList.toggle('is-target',this.destination?.id===l.id);b.classList.toggle('is-nearby',nearby?.id===l.id);}
  const near=this.root.querySelector<HTMLElement>('.farm-nearby')!;near.hidden=(!nearby&&!nearBoard)||!this.detail.hidden||!!this.route.length||this.overview;
  if(near.dataset.board!==String(nearBoard)){near.dataset.board=String(nearBoard);near.querySelector('button')!.innerHTML=`<kbd>E</kbd> ${nearBoard?'查看委托':'和村民聊聊'}`;}
  near.style.left=`${this.offset.x+this.position.x*this.scale}px`;near.style.top=`${this.offset.y+(this.position.y-51)*this.scale}px`;
  if(nearby)near.querySelector('span')!.textContent=nearby.name;
  this.root.classList.toggle('farm-is-overview',this.overview);this.frame=requestAnimationFrame(this.draw);
 };
}
