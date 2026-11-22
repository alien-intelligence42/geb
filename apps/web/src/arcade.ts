import './arcade.css';
import { fetchJourney, type JourneyContext } from './journey';

const colors=['#ffffff','#cccccc','#999999','#666666','#333333','#000000','#e53aa3','#ff7bcc','#f93c31','#1e93ff','#88d8f1','#ffdc00','#ff851b','#921231','#4fcc30','#a356d6'];
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
interface Environment {id:string;title:string;preview:number[][];available_actions:number[];environment_sha256:string}
interface NativeObservation {frame:number[][][];state:string;levels_completed:number;win_levels:number;available_actions:number[];full_reset:boolean}
interface Run {journey_id?:string;signal_recovered?:boolean;run_id:string;game_id:string;title:string;seq:number;status:string;observation:NativeObservation;actions:number;max_actions:number;resets:number;updated:number;provenance:{sdk_version:string;engine_version:string;environment_sha256:string}}
interface Saved {journey_id?:string;id:string;token:string;title:string;game_id:string;updated:number;status:string}
interface ReplayFrame {run:Run;action:{name:string;x?:number;y?:number}|null;timestamp_ms:number}
type Action={name:string;x?:number;y?:number};
const labels:Record<string,string>={NOT_FINISHED:'探索中',NOT_PLAYED:'尚未开始',GAME_OVER:'本轮结束',WIN:'已破解',STOPPED:'已保存并结束',BUDGET_EXHAUSTED:'行动预算用尽'};

function paint(canvas:HTMLCanvasElement,grid:number[][]){
 canvas.width=64;canvas.height=64;const c=canvas.getContext('2d')!;
 for(let y=0;y<64;y++)for(let x=0;x<64;x++){c.fillStyle=colors[grid[y]?.[x]??5];c.fillRect(x,y,1,1);}
}

export class ArcadeView {
 private root:HTMLElement|null=null;
 private games:Environment[]=[];
 private run:Run|null=null;
 private saved:Saved[]=[];
 private busy=false;
 private notice='';
 private playback:ReplayFrame[]|null=null;
 private replayIndex=0;
 private animation=0;
 private frameTimer=0;
 private ready=false;
 private journey:JourneyContext|null=null;
 private chamberGame:string|null=null;
 get isOpen(){return !!this.root;}
 constructor(private onClose:(story:boolean)=>void){
  try{const data=JSON.parse(localStorage.getItem('geb.arc3.runs')??'[]');if(Array.isArray(data))this.saved=data.filter(s=>typeof s?.id==='string'&&typeof s?.token==='string');}catch{}
  window.addEventListener('keydown',e=>{
   if(!this.root||!this.run||this.busy||this.playback||this.run.status!=='RUNNING'||['WIN','GAME_OVER'].includes(this.run.observation.state)||['INPUT','TEXTAREA','SELECT','BUTTON'].includes((e.target as HTMLElement)?.tagName))return;
   const keys:Record<string,string>={ArrowUp:'ACTION1',w:'ACTION1',ArrowDown:'ACTION2',s:'ACTION2',ArrowLeft:'ACTION3',a:'ACTION3',ArrowRight:'ACTION4',d:'ACTION4',' ':'ACTION5',z:'ACTION7'};
   const name=keys[e.key];if(name){e.preventDefault();e.stopImmediatePropagation();if(this.run.observation.available_actions.includes(Number(name.slice(6))))void this.act({name});}
  });
 }
 private async api(path:string,method='GET',body?:unknown,key?:string){
  const token=path==='/runs'&&this.journey?this.journey.token:this.saved.find(s=>s.id===this.run?.run_id)?.token;
  const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),40000);
  try{const r=await fetch(`/api/v1/arc3${path}`,{method,signal:controller.signal,headers:{...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:`Bearer ${token}`} :{}),...(key?{'Idempotency-Key':key}:{})},body:body?JSON.stringify(body):undefined});const v=await r.json();if(!r.ok)throw new Error(v.error?.message??'请求失败');return v;}finally{clearTimeout(timeout);}
 }
 async open(journey:JourneyContext|null=null,gameId:string|null=null){
  if(this.root)return;
  this.journey=journey;this.chamberGame=gameId;this.games=[];this.ready=false;
  document.querySelector<HTMLElement>('#app')!.inert=true;document.body.classList.add('arc3-open');
  this.root=document.createElement('section');this.root.className='arcade-shell';this.root.setAttribute('aria-label',this.journey?'未知迷宫 · 失联的航路':'未知迷宫 · 自由探索');document.body.append(this.root);
  this.notice='正在连接本地 ARC 环境…';this.renderCatalog();
  try{const catalog=await this.api('/environments');if(!this.root)return;this.games=catalog.games;this.ready=catalog.ready;this.notice=this.ready?'':'尚未安装 ARC 环境。运行 npm run setup:arc3 后重启服务。';if(gameId&&this.ready){const saved=this.saved.find(s=>s.journey_id===journey?.id&&s.game_id===gameId&&s.status==='RUNNING');if(saved)await this.restore(saved.id);else await this.start(gameId);}else this.renderCatalog();}catch(e){this.error(e);}
 }
 private close(){if(this.busy)return;this.animation++;clearTimeout(this.frameTimer);this.root?.remove();this.root=null;this.run=null;this.playback=null;document.body.classList.remove('arc3-open');document.querySelector<HTMLElement>('#app')!.inert=false;this.onClose(!!this.journey);}
 private header(title:string){return `<header class="arcade-header"><button class="arcade-brand" id="arc-home">GEB<span> / UNKNOWN LABYRINTH</span></button><span class="arcade-local">${this.chamberGame?'异律回廊 · 回声试炼':this.journey?'主线 · 失联的航路':'公会演练 · 自由探索'}</span><button class="button compact" id="arc-close" ${this.busy?'disabled':''}>${this.chamberGame?'退回回廊':'返回公会'}</button></header><div class="arcade-heading"><div class="eyebrow">${this.chamberGame?'THE ECHO PASSAGE · INNER CHAMBER':this.journey?'THE LOST ROUTE · CHAPTER 02':'OBSERVE · EXPERIMENT · DISCOVER'}</div><h1>${title}</h1></div>`;}
 private bindHeader(){this.root!.querySelector<HTMLButtonElement>('#arc-close')!.onclick=()=>this.close();this.root!.querySelector<HTMLButtonElement>('#arc-home')!.onclick=()=>{if(this.busy)return;if(this.chamberGame){this.close();return;}this.animation++;this.run=null;this.playback=null;this.notice='';void this.refreshCatalog();};}
 private async refreshCatalog(){
  if(this.journey){try{this.journey.state=await fetchJourney(this.journey);}catch(e){this.notice=(e as Error).message;}}
  this.renderCatalog();
 }
 private renderCatalog(){
  if(!this.root)return;
  if(this.chamberGame){this.root.innerHTML=`${this.header('正在穿过回声门')}<p class="arcade-notice" role="status">${esc(this.notice)}</p><p class="arcade-intro">石碑解除了封印。门后的世界，有等待你重新发现的规律。</p>${!this.busy?'<button class="button" id="arc-retry-door">再次进入</button>':''}`;this.bindHeader();this.root.querySelector('#arc-retry-door')?.addEventListener('click',()=>void this.start(this.chamberGame!));return;}
  const saved=this.saved.filter(s=>this.journey?s.journey_id===this.journey.id:!s.journey_id);
  this.root.innerHTML=`${this.header(this.journey?'沿着回声，找回失联的航路。':'未知迷宫 · 公会演练')}<div class="arcade-intro"><p>${this.journey?'艾琳：你在遗迹复原的拓印已标出三处节点。每恢复一枚信标，下一段航路就会显现。三个节点各完成一关后，回公会找诺瓦校准航路。':'在出发前熟悉陌生世界的探索方法。这里可自由选择环境；主线委托请从公会的「失联的航路」出发。'}</p><span>无需模型密钥</span></div><p class="arcade-notice" role="status">${esc(this.notice)}</p><div class="arcade-catalog">${this.games.map((g,i)=>{const node=this.journey?.state.nodes.find(n=>n.game_id===g.id);return `<article class="arcade-card"><button data-arc-game="${esc(g.id)}" ${this.busy||!this.ready||this.journey&&!node?.unlocked?'disabled':''}><div class="arcade-preview"><canvas data-preview="${i}" aria-label="${esc(g.title)} 初始画面"></canvas><span class="arcade-preview-tag">LIVE ENVIRONMENT</span></div><div class="arcade-card-body"><div><span class="arcade-card-type">${node?(node.recovered?'信标已恢复':node.unlocked?'航路已解锁':'等待前一枚信标'):(g.available_actions.includes(1)?'按键与探索':'点击与观察')}</span><h2>${esc(node?.title??g.title)}</h2></div><span class="arcade-enter">${node?node.recovered?'重访节点':'寻找信标':'进入环境'}</span></div>${node?`<p class="arcade-node-brief">${esc(node.unlocked?node.briefing:'恢复前一处节点的信标后，这段航路才会显现。')}</p>`:''}</button></article>`;}).join('')}</div>${saved.length?`<section class="arcade-saved"><div class="arcade-section-heading"><h2>你的探索记录</h2><span>进度自动保存 · 点击继续或回看</span></div>${saved.slice(0,12).map(s=>`<div class="arcade-saved-row"><div><strong>${esc(s.title)}</strong><span>${esc(s.game_id)} · ${s.status==='RUNNING'?'进行中':labels[s.status]??s.status}</span></div><button class="button compact" data-arc-resume="${esc(s.id)}" ${this.busy?'disabled':''}>${s.status==='RUNNING'?'继续探索':'查看记录'}</button></div>`).join('')}</section>`:''}<footer class="arcade-footnote">使用官方环境与原生反馈。这里是可重试的本地练习，记录标记为 UNVERIFIED，不上传排行榜。</footer>`;
  this.bindHeader();this.games.forEach((g,i)=>paint(this.root!.querySelector<HTMLCanvasElement>(`[data-preview="${i}"]`)!,g.preview));
  this.root.querySelectorAll<HTMLButtonElement>('[data-arc-game]').forEach(b=>b.onclick=()=>void this.start(b.dataset.arcGame!));
  this.root.querySelectorAll<HTMLButtonElement>('[data-arc-resume]').forEach(b=>b.onclick=()=>void this.restore(b.dataset.arcResume!));
 }
 private save(){if(!this.run)return;const entry=this.saved.find(s=>s.id===this.run!.run_id);if(entry){entry.updated=this.run.updated;entry.status=this.run.status;}this.saved.sort((a,b)=>b.updated-a.updated);localStorage.setItem('geb.arc3.runs',JSON.stringify(this.saved));}
 private async start(id:string){
  if(this.busy)return;this.busy=true;this.notice='正在唤醒真实环境…';this.renderCatalog();
  try{const v=await this.api('/runs','POST',{game_id:id,seed:0,max_actions:500,...(this.journey?{journey_id:this.journey.id}:{})});this.run=v.run;this.saved.unshift({journey_id:v.run.journey_id,id:v.run.run_id,token:v.token,title:v.run.title,game_id:id,updated:v.run.updated,status:v.run.status});this.save();this.notice='尝试一个动作，观察画面发生了什么变化。';this.playback=null;}catch(e){this.notice=(e as Error).message;}finally{this.busy=false;this.run?this.renderRun():this.renderCatalog();}
 }
 private async restore(id:string){
  if(this.busy)return;this.busy=true;this.notice='正在恢复探索记录…';this.renderCatalog();
  // api() chooses the saved credential by run ID, before the observation is fetched.
  this.run={run_id:id} as Run;
  try{this.run=await this.api(`/runs/${id}`);this.save();this.notice='已恢复上次画面。';this.playback=null;}catch(e){this.run=null;this.notice=(e as Error).message;}finally{this.busy=false;this.run?this.renderRun():this.renderCatalog();}
 }
 private renderRun(){
  if(!this.root||!this.run)return;const r=this.playback?.[this.replayIndex].run??this.run,o=r.observation;
  const readonly=!!this.playback||this.busy||r.status!=='RUNNING';const terminal=['WIN','GAME_OVER'].includes(o.state);
  const buttons:[[number,string,string],[number,string,string],[number,string,string],[number,string,string],[number,string,string],[number,string,string]]=[[1,'↑','W / ↑'],[3,'←','A / ←'],[2,'↓','S / ↓'],[4,'→','D / →'],[5,'●','空格'],[7,'↶','Z']];
  const outcome=this.playback?'只读回放':r.status!=='RUNNING'?labels[r.status]??(r.status==='FINISHED'?'全部关卡已破解':r.status):labels[o.state];
  const node=this.journey?.state.nodes.find(n=>n.game_id===r.game_id);
  const recovered=!!r.signal_recovered;
  this.root.innerHTML=`${this.header(`${esc(node?.title??r.title)} <span>${this.chamberGame?'异律回廊 · 门内试炼':node?'失联的航路':'公会演练'}</span>`)}<div class="arcade-play"><section class="arcade-stage"><div class="arcade-stage-bar"><span>${esc(r.game_id)}</span><span>${esc(outcome)}</span></div><div class="arcade-screen"><canvas id="arc-board" tabindex="0" aria-label="${esc(r.title)} 官方游戏画面，64 × 64。${o.available_actions.includes(6)?'可以点击画面操作。':'使用方向键或下方动作按钮。'}"></canvas></div><div class="arcade-inputs">${buttons.filter(([id])=>o.available_actions.includes(id)).map(([id,symbol,key])=>`<button class="arcade-key" data-arc-action="ACTION${id}" aria-label="动作 ${id}" ${readonly||terminal?'disabled':''}><b>${symbol}</b><span>${key}</span></button>`).join('')}${o.available_actions.includes(6)?'<span class="arcade-click-hint">点击画面中的格子<br><small>ACTION6 · 鼠标 / 触屏</small></span>':''}</div><p id="arc-feedback" class="arcade-feedback" role="status">${esc(this.notice)}</p></section><aside class="arcade-sidebar">${node?`<div class="arcade-story-card"><span class="eyebrow">${esc(node.speaker)} · 航路委托</span><h2>${recovered?'信标已恢复':'让信标再次响应'}</h2><p>${recovered?'回声已经传到门外，断桥正在重新接通。退回回廊，可以继续走向下一座岛；也可以留在门内挑战更深的关卡。':esc(node.briefing)}</p><p class="story-objective">${recovered?'主线目标已完成；完整通关进度见下方。':'当前目标：完成一个原生关卡。尝试动作本身不会恢复信标。'}</p><button class="button compact full" id="arc-route" ${this.busy?'disabled':''}>${this.chamberGame?(recovered?'带着回声退回回廊':'暂退回廊，保留进度'):'查看航路与信标'}</button></div>`:''}<div class="arcade-progress-card"><span class="eyebrow">YOUR EXPEDITION</span><h2>${o.state==='WIN'?'规则已被你发现。':'观察，让未知变得清晰。'}</h2><div class="arcade-levels">${Array.from({length:o.win_levels},(_,i)=>`<span class="${i<o.levels_completed?'complete':''}" title="第 ${i+1} 关">${i+1}</span>`).join('')}</div><div class="arcade-metrics"><div><span>已完成关卡</span><strong id="arc-level-count">${o.levels_completed} <small>/ ${o.win_levels}</small></strong></div><div><span>行动次数</span><strong id="arc-action-count">${r.actions} <small>/ ${r.max_actions}</small></strong></div><div><span>重置次数</span><strong>${r.resets}</strong></div></div></div><div class="arcade-observe-card"><h3>${o.state==='GAME_OVER'?'可以再尝试一次':'试着发现规则'}</h3><p>${o.state==='GAME_OVER'?'本轮已结束。重置会使用环境原生的 RESET 动作，保留本次探索的行动记录。':'留意位置、颜色和形状的变化。相同动作在不同位置，会带来什么结果？'}</p><button class="button compact full" id="arc-reset" ${readonly?'disabled':''}>重置环境</button></div><div class="arcade-run-tools"><button class="button compact" id="arc-replay" ${this.busy?'disabled':''}>${this.playback?'返回当前进度':'查看逐步回放'}</button><button class="button compact" id="arc-export" ${this.busy?'disabled':''}>导出记录</button>${r.status==='RUNNING'&&!this.playback?`<button class="text-button" id="arc-finish" ${this.busy?'disabled':''}>结束本次探索</button>`:''}</div><p class="arcade-source">ARC-AGI-3 · 原生环境<br>SDK ${esc(r.provenance.sdk_version)} · 本地练习<br><span>UNVERIFIED · 不计入官方排行榜</span></p></aside></div>${this.playback?`<div class="arcade-timeline"><button class="button compact" id="arc-prev" ${this.replayIndex===0?'disabled':''}>上一帧</button><input id="arc-timeline" type="range" aria-label="回放帧" min="0" max="${this.playback.length-1}" value="${this.replayIndex}"><span id="arc-frame-label">${this.replayIndex+1} / ${this.playback.length}</span><button class="button compact" id="arc-next" ${this.replayIndex===this.playback.length-1?'disabled':''}>下一帧</button><p>${esc(this.actionLabel(this.playback[this.replayIndex].action))}</p></div>`:''}`;
  this.bindHeader();this.root.querySelector('#arc-route')?.addEventListener('click',()=>{if(this.chamberGame){this.close();return;}this.run=null;this.playback=null;void this.refreshCatalog();});const board=this.root.querySelector<HTMLCanvasElement>('#arc-board')!;paint(board,o.frame[o.frame.length-1]);
  board.onclick=e=>{if(readonly||terminal||!o.available_actions.includes(6))return;const box=board.getBoundingClientRect();const x=Math.floor((e.clientX-box.left)/box.width*64),y=Math.floor((e.clientY-box.top)/box.height*64);if(x>=0&&y>=0&&x<64&&y<64)void this.act({name:'ACTION6',x,y});};
  this.root.querySelectorAll<HTMLButtonElement>('[data-arc-action]').forEach(b=>b.onclick=()=>void this.act({name:b.dataset.arcAction!}));
  this.root.querySelector<HTMLButtonElement>('#arc-reset')!.onclick=()=>void this.act({name:'RESET'});
  this.root.querySelector<HTMLButtonElement>('#arc-replay')!.onclick=()=>void this.replay();
  this.root.querySelector<HTMLButtonElement>('#arc-export')!.onclick=()=>void this.export();
  this.root.querySelector<HTMLButtonElement>('#arc-finish')?.addEventListener('click',()=>void this.finish());
  if(this.playback){const move=(index:number)=>{this.replayIndex=index;this.renderRun();};this.root.querySelector<HTMLInputElement>('#arc-timeline')!.oninput=e=>move(Number((e.target as HTMLInputElement).value));this.root.querySelector<HTMLButtonElement>('#arc-prev')!.onclick=()=>move(this.replayIndex-1);this.root.querySelector<HTMLButtonElement>('#arc-next')!.onclick=()=>move(this.replayIndex+1);}
 }
 private actionLabel(a:ReplayFrame['action']){return a?`${a.name}${a.name==='ACTION6'?` · (${a.x}, ${a.y})`:''}`:'初始画面 / 运行状态';}
 private async animate(frames:number[][][]){
  const generation=++this.animation;
  for(const frame of frames){if(generation!==this.animation||!this.root)return;const canvas=this.root.querySelector<HTMLCanvasElement>('#arc-board');if(!canvas)return;paint(canvas,frame);if(frames.length>1)await new Promise<void>(resolve=>{this.frameTimer=window.setTimeout(resolve,Math.min(75,1800/frames.length));});}
 }
 private async act(action:Action){
  if(this.busy||!this.run||this.playback||this.run.status!=='RUNNING')return;
  this.busy=true;this.notice='环境正在响应…';this.renderRun();const before=this.run;
  try{const r:Run=await this.api(`/runs/${before.run_id}/actions`,'POST',{observation_seq:before.seq,action},crypto.randomUUID());this.run=r;this.save();this.notice=this.journey&&r.signal_recovered&&!before.signal_recovered?'信标已恢复！下一段航路已解锁，可以查看航路或继续深入。':r.observation.levels_completed>before.observation.levels_completed?'新关卡已解锁。继续观察新的变化。':r.observation.state==='GAME_OVER'?'本轮探索中断。可以重置后再试，已恢复的信标不会丢失。':action.name==='RESET'?'环境已重置，探索记录与已恢复的信标仍然保留。':`已执行 ${this.actionLabel(action)}。`;this.renderRun();await this.animate(r.observation.frame);}catch(e){this.notice=(e as Error).message;try{this.run=await this.api(`/runs/${before.run_id}`);this.save();}catch{}}finally{this.busy=false;this.renderRun();this.root?.querySelector<HTMLCanvasElement>('#arc-board')?.focus({preventScroll:true});}
 }
 private async replay(){if(this.busy||!this.run)return;if(this.playback){this.playback=null;this.notice='已返回当前进度。';this.renderRun();return;}this.busy=true;this.renderRun();try{const v=await this.api(`/runs/${this.run.run_id}/replay`);this.playback=v.frames;this.replayIndex=0;this.notice='只读回放不会执行新动作，也不会消耗预算。';}catch(e){this.notice=(e as Error).message;}finally{this.busy=false;this.renderRun();}}
 private async export(){if(!this.run||this.busy)return;try{const v=await this.api(`/runs/${this.run.run_id}/replay`);const url=URL.createObjectURL(new Blob([JSON.stringify(v,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=`${this.run.run_id}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){this.error(e);}}
 private async finish(){if(!this.run||this.busy)return;this.busy=true;this.renderRun();try{this.run=await this.api(`/runs/${this.run.run_id}/finish`,'POST',{});this.save();this.notice='探索记录已保存，可以回看或开启新的环境。';}catch(e){this.notice=(e as Error).message;}finally{this.busy=false;this.renderRun();}}
 private error(e:unknown){this.notice=(e as Error).message;this.run?this.renderRun():this.renderCatalog();}
}
