import { gameStorage } from './browser-save-slots';
import { translateText, localizeHTML } from './i18n';
import './arcade.css';
import './fieldwork.css';
import './native-stage.css';
import { fetchJourney, type JourneyContext } from './journey';
import { emptyHunt, emptyVoyage, huntMarkup, paintEchoCrop, strongestChange, resultText, echoSpirit, type EchoTarget, type EchoExpectation, type EchoVoyageRoute } from './echo-hunt';
import { voyageMarkup, voyageQuickMarkup, nextVoyageBeat } from './voyage';
import { paperBoat } from './shore-voyage';

const colors=['#ffffff','#cccccc','#999999','#666666','#333333','#000000','#e53aa3','#ff7bcc','#f93c31','#1e93ff','#88d8f1','#ffdc00','#ff851b','#921231','#4fcc30','#a356d6'];
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
interface Environment {id:string;title:string;preview:number[][];available_actions:number[];environment_sha256:string}
interface NativeObservation {frame:number[][][];state:string;levels_completed:number;win_levels:number;available_actions:number[];full_reset:boolean}
interface Run {journey_id?:string;signal_recovered?:boolean;run_id:string;game_id:string;title:string;seq:number;status:string;observation:NativeObservation;actions:number;max_actions:number;resets:number;updated:number;provenance:{sdk_version:string;engine_version:string;environment_sha256:string}}
interface Saved {journey_id?:string;id:string;token:string;title:string;game_id:string;updated:number;status:string}
interface ReplayFrame {run:Run;action:{name:string;x?:number;y?:number}|null;timestamp_ms:number}
type Action={name:string;x?:number;y?:number};
type LensView='now'|'before'|'changes';
interface Comparison {before:Run;after:Run;action:Action;changed:number}
const labels:Record<string,string>={NOT_FINISHED:'探索中',NOT_PLAYED:'尚未开始',GAME_OVER:'本轮结束',WIN:'已破解',STOPPED:'已保存并结束',BUDGET_EXHAUSTED:'行动预算用尽'};

function paint(canvas:HTMLCanvasElement,grid:number[][]){
 canvas.width=64;canvas.height=64;const c=canvas.getContext('2d')!;
 for(let y=0;y<64;y++)for(let x=0;x<64;x++){c.fillStyle=colors[grid[y]?.[x]??5];c.fillRect(x,y,1,1);}
}

// Update the instrument without replacing its canvas, focused controls or notes.
// Keys belong to visible controls; the public game frame remains an opaque bitmap.
function patchNativeView(current:Element,next:Element){
 const key=(node:Node)=>node instanceof Element?node.id||['data-arc-action','data-arc-view','data-echo-predict','data-echo-quick','data-voyage-route','data-voyage-quick'].map(name=>node.hasAttribute(name)?`${name}:${node.getAttribute(name)}`:'').find(Boolean)||`${node.tagName}:${node.classList[0]??''}`:'';
 const matches=(a:Node,b:Node)=>a.nodeType===b.nodeType&&(!(a instanceof Element)||b instanceof Element&&a.tagName===b.tagName&&key(a)===key(b));
 let cursor=current.firstChild;
 for(const wanted of Array.from(next.childNodes)){
  let found=cursor;
  while(found&&!matches(found,wanted))found=found.nextSibling;
  if(!found){current.insertBefore(wanted.cloneNode(true),cursor);continue;}
  if(found!==cursor)current.insertBefore(found,cursor);
  if(found instanceof Element&&wanted instanceof Element){
   for(const attr of Array.from(found.attributes))if(!wanted.hasAttribute(attr.name)&&!(found instanceof HTMLCanvasElement&&['width','height'].includes(attr.name))&&!(found instanceof HTMLDetailsElement&&found.classList.contains('arcade-source')&&attr.name==='open'))found.removeAttribute(attr.name);
   for(const attr of Array.from(wanted.attributes))if(found.getAttribute(attr.name)!==attr.value)found.setAttribute(attr.name,attr.value);
   if(found instanceof HTMLTextAreaElement&&wanted instanceof HTMLTextAreaElement){if(found.value!==wanted.value&&document.activeElement!==found)found.value=wanted.value;}
   else if(!(found instanceof HTMLCanvasElement))patchNativeView(found,wanted);
  }else if(found.nodeValue!==wanted.nodeValue)found.nodeValue=wanted.nodeValue;
  cursor=found.nextSibling;
 }
 while(cursor){const next=cursor.nextSibling;cursor.remove();cursor=next;}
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
 private embedded=false;
 private onProgress:((context:JourneyContext)=>void)|undefined;
 private lens:LensView='now';
 private comparison:Comparison|null=null;
 private note='';
 private noteStatus='';
 private lifetime=0;
 private aiming=false;
 private target:EchoTarget|null=null;
 private huntNotice='';
 private revealUntil=0;
 private fieldToolsOpen=false;
 private voyageRoute:EchoVoyageRoute|null=null;
 private voyageNotice='';
 private voyageRevealUntil=0;
 private voyageAiming=false;
 private extraHuntOpen:boolean|null=null;
 private optionalToolsOpen=false;
 private optionalActivity='';
 private nativePending=false;
 private queuedAction:Action|null=null;
 private canQueue=false;
 private activeAction:Action|null=null;
 private checkpoint=false;
 private toolsOpen=false;
 private peekOwner:string|null=null;
 private clickMarkTimer=0;
 private renderEvents=new AbortController();
 private get voyage(){return this.journey?.state.echo_hunt?.voyage??emptyVoyage();}
 private get focusedNative(){return this.embedded&&!!this.root?.closest('.corridor-shell.lake-focused');}
 get isOpen(){return !!this.root;}
 constructor(private onClose:(story:boolean)=>void){
  this.readSaved();
  window.addEventListener('keydown',e=>{
   const key=e.key.length===1?e.key.toLowerCase():e.key;
   const interactive=e.target instanceof Element&&e.target.closest('input,textarea,select,button,summary,a[href],[contenteditable]:not([contenteditable="false"]),[role="button"],[role="slider"],[role="textbox"]');
   const nativeButton=interactive instanceof Element&&interactive.matches('[data-arc-action],#arc-peek')&&!['Enter',' '].includes(key);
   if(e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||interactive&&!nativeButton||!this.root||!this.run)return;
   const keys:Record<string,string>={ArrowUp:'ACTION1',w:'ACTION1',ArrowDown:'ACTION2',s:'ACTION2',ArrowLeft:'ACTION3',a:'ACTION3',ArrowRight:'ACTION4',d:'ACTION4',' ':'ACTION5',z:'ACTION7'};
   if(key==='v'){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)this.beginPeek('v');return;}
   if(!keys[key]&&!(this.aiming&&['Enter','Escape'].includes(key)))return;
   e.preventDefault();e.stopImmediatePropagation();
   if(e.repeat||this.peekOwner||this.playback||this.lens!=='now'||this.run.status!=='RUNNING'||['WIN','GAME_OVER'].includes(this.run.observation.state))return;
   if(this.aiming){
    if(this.busy)return;
    const moves:Record<string,[number,number]>={ArrowUp:[0,-8],w:[0,-8],ArrowDown:[0,8],s:[0,8],ArrowLeft:[-8,0],a:[-8,0],ArrowRight:[8,0],d:[8,0]};
    if(moves[key]){const [dx,dy]=moves[key],target=this.target??{x:24,y:24};this.target={x:Math.min(56,Math.max(0,target.x+dx)),y:Math.min(56,Math.max(0,target.y+dy))};this.renderRun();this.root.querySelector<HTMLCanvasElement>('#arc-board')?.focus({preventScroll:true});}
    else if(['Enter','Escape'].includes(e.key)){e.preventDefault();e.stopImmediatePropagation();this.aiming=false;this.renderRun();if(e.key==='Enter')this.focusAimChoice();else this.root.querySelector<HTMLCanvasElement>('#arc-board')?.focus({preventScroll:true});}
    return;
   }
   const name=keys[key];if(name)this.requestAction({name});
  });
  window.addEventListener('keyup',e=>{if(e.key.toLowerCase()==='v')this.endPeek('v');else if(['Enter',' '].includes(e.key))this.endPeek('button');});
  window.addEventListener('pointerup',()=>this.endPeek('pointer'));
  window.addEventListener('pointercancel',()=>this.endPeek('pointer'));
  window.addEventListener('blur',()=>{this.endPeek();this.clearBufferedAction();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden){this.endPeek();this.clearBufferedAction();}});
 }
 private async api(path:string,method='GET',body?:unknown,key?:string){
  const token=path==='/runs'&&this.journey?this.journey.token:this.saved.find(s=>s.id===this.run?.run_id)?.token;
  const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),40000);
  try{const r=await fetch(`/api/v1/arc3${path}`,{method,signal:controller.signal,headers:{...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:`Bearer ${token}`} :{}),...(key?{'Idempotency-Key':key}:{})},body:body?JSON.stringify(body):undefined});const v=await r.json();if(!r.ok)throw new Error(v.error?.message??'请求失败');return v;}finally{clearTimeout(timeout);}
 }
 async open(journey:JourneyContext|null=null,gameId:string|null=null,host?:HTMLElement,onProgress?:(context:JourneyContext)=>void){
  if(this.root)return;
  const lifetime=++this.lifetime;
  this.endPeek();this.clearBufferedAction();this.nativePending=false;this.activeAction=null;this.checkpoint=false;this.toolsOpen=false;
  this.journey=journey;this.chamberGame=gameId;this.games=[];this.ready=false;this.embedded=!!host;this.onProgress=onProgress;this.comparison=null;this.lens='now';this.note='';this.noteStatus='';this.aiming=false;this.target=null;this.huntNotice='';this.revealUntil=0;this.fieldToolsOpen=false;this.voyageRoute=null;this.voyageNotice='';this.voyageRevealUntil=0;this.voyageAiming=false;this.extraHuntOpen=null;this.optionalToolsOpen=false;this.optionalActivity='';
  if(!this.embedded){document.querySelector<HTMLElement>('#app')!.inert=true;document.body.classList.add('arc3-open');}
  this.root=document.createElement('section');this.root.className=`arcade-shell${this.embedded?' arcade-embedded':''}`;this.root.setAttribute('aria-label',translateText(this.embedded?'湖畔回声透镜':this.journey?'未知迷宫 · 失联的航路':'未知迷宫 · 自由探索'));(host??document.body).append(this.root);
  this.notice='正在连接本地 ARC 环境…';this.renderCatalog();
  try{const catalog=await this.api('/environments');if(!this.root||lifetime!==this.lifetime)return;this.games=catalog.games;this.ready=catalog.ready;this.notice=this.ready?'':'尚未安装 ARC 环境。运行 npm run setup:arc3 后重启服务。';if(gameId&&this.ready)await this.enterChamber(gameId);else this.renderCatalog();}catch(e){if(lifetime===this.lifetime)this.error(e);}
 }
 private close(){
  if(this.busy)return;
  this.endPeek();this.clearBufferedAction();this.checkpoint=false;this.renderEvents.abort();clearTimeout(this.clickMarkTimer);
  this.lifetime++;this.animation++;clearTimeout(this.frameTimer);this.root?.remove();this.root=null;this.run=null;this.playback=null;this.comparison=null;
  if(!this.embedded){document.body.classList.remove('arc3-open');document.querySelector<HTMLElement>('#app')!.inert=false;}
  this.onProgress=undefined;this.onClose(!!this.journey);
 }
 private header(title:string){
  if(this.focusedNative)return `<header class="arcade-header"><div><button class="arcade-brand" id="arc-home">ARC-AGI-3 <span>原生环境</span></button><h2>${title}</h2></div><nav class="native-header-actions" aria-label="挑战菜单">${this.run?.observation?`<button class="button compact" id="arc-tools-toggle" aria-expanded="${this.toolsOpen}" aria-controls="arc-tools" ${this.busy?'disabled':''}>${this.toolsOpen?'收起工具':'观察与记录'}</button>`:''}<button class="button compact" id="arc-close" ${this.busy?'disabled':''}>返回湖边</button></nav></header>`;
  if(this.embedded)return `<header class="arcade-header"><div><button class="arcade-brand" id="arc-home">回声透镜 <span>湖畔 · 现场勘察</span></button><h2>${title}</h2></div><button class="button compact" id="arc-close" ${this.busy?'disabled':''}>退回回廊</button></header>`;
  return `<header class="arcade-header"><button class="arcade-brand" id="arc-home">GEB<span> / UNKNOWN LABYRINTH</span></button><span class="arcade-local">${this.chamberGame?'异律回廊 · 回声试炼':this.journey?'主线 · 失联的航路':'公会演练 · 自由探索'}</span><button class="button compact" id="arc-close" ${this.busy?'disabled':''}>${this.chamberGame?'退回回廊':'返回公会'}</button></header><div class="arcade-heading"><div class="eyebrow">${this.chamberGame?'THE ECHO PASSAGE · INNER CHAMBER':this.journey?'THE LOST ROUTE · CHAPTER 02':'OBSERVE · EXPERIMENT · DISCOVER'}</div><h1>${title}</h1></div>`;
 }
 private bindHeader(){this.root!.querySelector<HTMLButtonElement>('#arc-close')!.onclick=()=>this.close();this.root!.querySelector<HTMLButtonElement>('#arc-home')!.onclick=()=>{if(this.busy)return;if(this.chamberGame){this.close();return;}this.animation++;this.run=null;this.playback=null;this.notice='';void this.refreshCatalog();};}
 private async refreshCatalog(){
  if(this.journey){try{this.journey.state=await fetchJourney(this.journey);}catch(e){this.notice=(e as Error).message;}}
  this.renderCatalog();
 }
 private renderCatalog(){
  if(!this.root)return;
  this.root.classList.remove('native-stage');
  if(this.chamberGame){this.root.innerHTML=localizeHTML(`${this.header(this.embedded?'湖面另一端，正在回应':'正在穿过回声门')}<p class="arcade-notice" role="status">${esc(this.notice)}</p><p class="arcade-intro">把透镜对准远方的装置。从一个动作开始，看看它怎样回应。</p>${!this.busy&&this.ready?'<button class="button" id="arc-retry-door">再次进入</button>':''}`);this.bindHeader();this.listen('#arc-retry-door','click',()=>void this.enterChamber(this.chamberGame!));return;}
  const games=this.journey?this.games.filter(g=>this.journey!.state.nodes.some(n=>n.game_id===g.id)):this.games;
  const saved=this.saved.filter(s=>this.journey?s.journey_id===this.journey.id:!s.journey_id);
  this.root.innerHTML=localizeHTML(`${this.header(this.journey?'沿着回声，找回失联的航路。':'未知迷宫 · 公会演练')}<div class="arcade-intro"><p>${this.journey?'艾琳：你在遗迹复原的拓印已标出三处节点。每恢复一枚信标，下一段航路就会显现。三个节点各完成一关后，回公会找诺瓦校准航路。':'在出发前熟悉陌生世界的探索方法。这里可自由选择环境；主线委托请从公会的「失联的航路」出发。'}</p><span>无需模型密钥</span></div><p class="arcade-notice" role="status">${esc(this.notice)}</p><div class="arcade-catalog">${games.map((g,i)=>{const node=this.journey?.state.nodes.find(n=>n.game_id===g.id);return `<article class="arcade-card"><button data-arc-game="${esc(g.id)}" ${this.busy||!this.ready||this.journey&&!node?.unlocked?'disabled':''}><div class="arcade-preview"><canvas data-preview="${i}" aria-label="${esc(g.title)} 初始画面"></canvas><span class="arcade-preview-tag">LIVE ENVIRONMENT</span></div><div class="arcade-card-body"><div><span class="arcade-card-type">${node?(node.recovered?'信标已恢复':node.unlocked?'航路已解锁':'等待前一枚信标'):(g.available_actions.includes(1)?'按键与探索':'点击与观察')}</span><h2>${esc(node?.title??g.title)}</h2></div><span class="arcade-enter">${node?node.recovered?'重访节点':'寻找信标':'进入环境'}</span></div>${node?`<p class="arcade-node-brief">${esc(node.unlocked?node.briefing:'恢复前一处节点的信标后，这段航路才会显现。')}</p>`:''}</button></article>`;}).join('')}</div>${saved.length?`<section class="arcade-saved"><div class="arcade-section-heading"><h2>你的探索记录</h2><span>进度自动保存 · 点击继续或回看</span></div>${saved.slice(0,12).map(s=>`<div class="arcade-saved-row"><div><strong>${esc(s.title)}</strong><span>${esc(s.game_id)} · ${s.status==='RUNNING'?'进行中':labels[s.status]??s.status}</span></div><button class="button compact" data-arc-resume="${esc(s.id)}" ${this.busy?'disabled':''}>${s.status==='RUNNING'?'继续探索':'查看记录'}</button></div>`).join('')}</section>`:''}<footer class="arcade-footnote">使用官方环境与原生反馈。这里是可重试的本地练习，记录标记为 UNVERIFIED，不上传排行榜。</footer>`);
  this.bindHeader();games.forEach((g,i)=>paint(this.root!.querySelector<HTMLCanvasElement>(`[data-preview="${i}"]`)!,g.preview));
  this.root.querySelectorAll<HTMLButtonElement>('[data-arc-game]').forEach(b=>b.onclick=()=>void this.start(b.dataset.arcGame!));
  this.root.querySelectorAll<HTMLButtonElement>('[data-arc-resume]').forEach(b=>b.onclick=()=>void this.restore(b.dataset.arcResume!));
 }
 private readSaved(){
  try{
   const data=JSON.parse(gameStorage.getItem('geb.arc3.runs')??'[]');if(!Array.isArray(data))return;
   for(const saved of data){
    if(typeof saved?.id!=='string'||typeof saved?.token!=='string')continue;
    const index=this.saved.findIndex(item=>item.id===saved.id);
    if(index<0)this.saved.push(saved);else if(saved.updated>=this.saved[index].updated)this.saved[index]=saved;
   }
   this.saved.sort((a,b)=>b.updated-a.updated);
  }catch{}
 }
 private boundRun(gameId:string){
  if(this.voyage.status==='sailing'&&gameId===this.journey?.state.nodes[0]?.game_id)return this.voyage.run_id;
  const pending=this.journey?.state.echo_hunt.pending;
  if(pending&&this.saved.some(saved=>saved.id===pending.run_id&&saved.game_id===gameId&&saved.journey_id===this.journey?.id))return pending.run_id;
  return this.saved.find(saved=>saved.id===this.voyage.run_id&&saved.game_id===gameId&&saved.journey_id===this.journey?.id&&saved.status==='RUNNING')?.id??null;
 }
 private async enterChamber(gameId:string){
  if(this.busy||!this.root||!this.ready)return;
  this.run=null;this.playback=null;this.comparison=null;this.aiming=false;this.target=null;
  this.busy=true;this.notice='正在找回这扇门里的进度…';this.renderCatalog();
  try{if(this.journey)await this.syncJourney();this.readSaved();}
  catch(e){this.notice=(e as Error).message;this.busy=false;this.renderCatalog();return;}
  this.busy=false;
  const bound=this.boundRun(gameId);
  const saved=bound?this.saved.find(saved=>saved.id===bound&&saved.journey_id===this.journey?.id):this.saved.find(saved=>saved.journey_id===this.journey?.id&&saved.game_id===gameId&&saved.status==='RUNNING');
  if(bound&&!saved){this.notice='正在进行的灯号留在另一次探索里，但这里没有它的恢复记录。请回到开启灯号的标签页继续或取消，再重新进入。';this.renderCatalog();return;}
  if(saved)await this.restore(saved.id);else await this.start(gameId);
 }
 private save(){if(!this.run)return;this.readSaved();const entry=this.saved.find(s=>s.id===this.run!.run_id);if(entry){entry.updated=this.run.updated;entry.status=this.run.status;}this.saved.sort((a,b)=>b.updated-a.updated);gameStorage.setItem('geb.arc3.runs',JSON.stringify(this.saved));}
 private async start(id:string){
  if(this.busy)return;this.clearBufferedAction();this.checkpoint=false;this.busy=true;this.notice='正在唤醒真实环境…';this.renderCatalog();
  try{const v=await this.api('/runs','POST',{game_id:id,seed:0,max_actions:500,...(this.journey?{journey_id:this.journey.id}:{})});this.run=v.run;this.saved.unshift({journey_id:v.run.journey_id,id:v.run.run_id,token:v.token,title:v.run.title,game_id:id,updated:v.run.updated,status:v.run.status});this.save();this.notice='尝试一个动作，观察画面发生了什么变化。';this.playback=null;this.comparison=null;this.lens='now';this.note='';this.noteStatus='';}catch(e){this.notice=(e as Error).message;}finally{this.busy=false;this.run?this.renderRun():this.renderCatalog();}
 }
 private async restore(id:string){
  if(this.busy)return;this.clearBufferedAction();this.checkpoint=false;this.busy=true;this.notice='正在恢复探索记录…';this.renderCatalog();
  // api() chooses the saved credential by run ID, before the observation is fetched.
  this.run={run_id:id} as Run;
  try{this.run=await this.api(`/runs/${id}`);this.save();this.notice='已恢复上次画面。';this.playback=null;this.lens='now';await this.restoreComparison();if(this.journey)await this.syncJourney();}catch(e){this.run=null;this.notice=(e as Error).message;}finally{this.busy=false;this.run?this.renderRun():this.renderCatalog();}
 }
 private renderRun(preserve=false){
  if(!this.root||!this.run)return;
  if(this.nativePending){this.updatePendingControls();return;}
  this.endPeek();
  const focused=this.focusedNative;
  this.root.classList.toggle('native-stage',focused);
  const r=this.playback?.[this.replayIndex].run??this.run,o=r.observation;
  const observing=this.lens!=='now'&&!this.playback;
  const readonly=!!this.playback||this.busy||observing||r.status!=='RUNNING';
  const terminal=['WIN','GAME_OVER'].includes(o.state);
  const buttons:[number,string,string][]=[[1,'↑','W / ↑'],[3,'←','A / ←'],[2,'↓','S / ↓'],[4,'→','D / →'],[5,'●','空格'],[7,'↶','Z']];
  const outcome=this.playback?'只读回放':observing?this.lens==='before'?'上一步 · 只观察':'变化底片 · 只观察':r.status!=='RUNNING'?labels[r.status]??(r.status==='FINISHED'?'全部关卡已破解':r.status):labels[o.state];
  const node=this.journey?.state.nodes.find(n=>n.game_id===r.game_id);
  const recovered=!!r.signal_recovered||!!node?.recovered;
  const comparison=this.comparison;
  const hunt=this.journey?.state.echo_hunt??emptyHunt();
  const voyage=this.voyage;
  const hasVoyage=this.embedded&&this.run.game_id===this.journey?.state.nodes[0]?.game_id;
  const voyageSailing=voyage.status==='sailing',voyageHere=voyageSailing&&voyage.run_id===this.run.run_id;
  const route=this.voyageRoute??voyage.route??'steady';
  this.root.classList.toggle('voyage-sailing',voyageSailing);
  const pending=hunt.pending?.run_id===this.run.run_id?hunt.pending:null;
  const result=hunt.last_result?.run_id===r.run_id&&hunt.last_result.seq===r.seq&&!this.playback?hunt.last_result:null;
  const activity=pending?`hunt:${pending.run_id}:${pending.observation_seq}`:voyageSailing?`voyage:${voyage.attempts}`:'';
  // Restoring an unfinished optional plan exposes its continue/cancel controls.
  // Subsequent native actions preserve the player's choice to fold the tools.
  if(activity&&activity!==this.optionalActivity){this.optionalToolsOpen=true;this.toolsOpen=true;}
  this.optionalActivity=activity;
  const activeTarget=!observing&&!this.playback&&(this.optionalToolsOpen||pending||voyageHere)?(voyageHere?voyage:pending??this.target??result):null;
  const hunting=!!this.chamberGame&&!!this.journey;
  const huntCard=hunting?huntMarkup(hunt,{disabled:readonly||terminal||voyageSailing,aiming:this.aiming,target:this.target,pending,result,notice:this.playback?`只读回放中。回到当前进度，再和${hunt.name}一起追光。`:observing?'正在比较已经发生的变化。回到此刻后才能锁定新的预判。':voyageSailing?'先给纸船发完这两拍灯号，再回来追光。':this.huntNotice,hasComparison:!!comparison?.changed,celebrating:Date.now()<this.revealUntil}):'';
  const voyageElsewhere=voyageSailing&&!voyageHere;
  const voyageCard=hasVoyage?voyageElsewhere?`<section class="voyage-panel" id="voyage-panel" aria-label="雾湖来信"><h3>灯号留在另一轮探索里</h3><p id="voyage-message" class="voyage-message">${esc(this.voyageNotice||'这幅画面没有参加那两拍灯号。先切回原来的画面，才能继续给纸船回信。')}</p><button class="button compact full" id="voyage-resume" ${readonly?'disabled':''}>切回正在发灯号的画面</button><button class="voyage-cancel" id="voyage-cancel" ${readonly?'disabled':''}>取消本次灯号，从第一拍重来</button></section>`:voyageMarkup(voyage,{route,target:this.target,disabled:readonly||terminal,busy:this.busy,blockedByHunt:!!hunt.pending,notice:this.voyageNotice,revealing:Date.now()<this.voyageRevealUntil,readonly:!!this.playback||observing}):'';
  const voyageQuick=hasVoyage?voyageElsewhere?`<div class="voyage-quick"><strong>灯号在另一轮探索里，先切回原画面。</strong><button data-voyage-quick="resume" ${readonly?'disabled':''}>切回灯号</button></div>`:voyageQuickMarkup(voyage,{route,target:this.target,disabled:readonly||terminal,busy:this.busy,blockedByHunt:!!hunt.pending}):'';
  const showVoyageIntro=hasVoyage&&voyage.status!=='complete'&&!hunt.pending;
  const pinned=!!comparison&&this.journey?.state.field_notes?.some(n=>n.run_id===comparison.after.run_id&&n.seq===comparison.after.seq);
  const fieldwork=this.chamberGame?`<details id="arc-field-tools" ${this.fieldToolsOpen?'open':''}><summary>观察手账 · 留下这一步</summary><section class="arcade-fieldbook"><div class="fieldbook-heading"><span>观察 → 尝试 → 留下线索</span><b>回声底片</b></div><p id="arc-observation-summary">${this.playback?'正在回看已发生的行动。回到当前进度后，再选择要带回的底片。':comparison?`${esc(this.actionLabel(comparison.action))} 之后，${comparison.changed===0?'画面没有变化。没有变化也值得留意。':`${comparison.changed} 个像素发生了变化。`}`:'先尝试一个动作。透镜会留下前后的画面，供你慢慢比较。'}</p><label class="fieldbook-note-label" for="arc-note-input">我的猜想 <span>可选，留给下次探索的自己</span></label><textarea id="arc-note-input" maxlength="160" rows="2" placeholder="我想试试：相同的动作，换个位置会怎样？" ${this.busy||this.playback?'disabled':''}>${esc(this.note)}</textarea><button class="button compact full" id="arc-pin-note" ${this.busy||!!this.playback||!comparison||pinned?'disabled':''}>${pinned?'这张底片已在手账里':'收进手账'}</button><p id="arc-note-status" class="fieldbook-status" role="status">${esc(this.noteStatus||'只收下亲眼看到的变化。猜想可以留待以后验证。')}</p></section></details>`:'';
  const optionalTools=hunting?`<details id="arc-optional-tools" ${this.optionalToolsOpen?'open':''}><summary><strong>可选 · ${hasVoyage?'纸船来信与追光捉萤':'追光捉萤'}</strong><span>${voyageSailing?'灯号进行中 · 展开可继续或取消':pending?'预判已锁定 · 展开可查看或撤回':'GEB 湖畔小游戏 · 不影响原生通关'}</span></summary><div class="arcade-optional-content">
${hunting?showVoyageIntro?`<div class="echo-mobile-intro"><span class="echo-mobile-spirit">${paperBoat()}</span><div><b>雾湖来信</b><small>两拍灯号，把纸船带回岸</small></div><button id="voyage-jump">看灯号 ↓</button></div>`:`<div class="echo-mobile-intro"><span class="echo-mobile-spirit">${echoSpirit(hunt.catches.at(-1)?.color??11,pending?'watching':hunt.companion?'happy':'sleepy')}</span><div><b>${hunt.companion?`${esc(hunt.name)}醒来了`:`帮${esc(hunt.name)}找回三束光`}</b><small>${pending?'预判已锁定，下一步就揭晓':`${hunt.catches.length} / 3 束 · 猜回应，捉萤光`}</small></div><button id="echo-jump">${pending?'看预判':'去捉萤'} ↓</button></div>`:''}
    ${voyageQuick}
${hunting?`<div class="echo-quick-tools" aria-label="画面旁追光"><div>${pending?`<b>已猜${pending.expectation==='change'?'会变化':'保持原样'} · 试一手揭晓</b><button data-echo-quick="cancel" ${readonly||terminal||voyageSailing?'disabled':''}>撤回</button>`:`<button data-echo-quick="aim" aria-pressed="${this.aiming}" ${readonly||terminal||voyageSailing?'disabled':''}>${this.aiming?'不圈了':this.target?'换个圈':'圈一处'}</button><button data-echo-quick="change" ${readonly||terminal||voyageSailing||!this.target?'disabled':''}>会变化</button><button data-echo-quick="still" ${readonly||terminal||voyageSailing||!this.target?'disabled':''}>保持原样</button>`}</div><p>${esc(this.playback?'正在回放，回到当前进度再追光。':observing?'回到此刻，就可以继续追光。':this.aiming?'点击画面的一小块，放好捕光圈。':pending?'预判已锁定。点下面的动作，或直接操作画面。':this.huntNotice||(result?resultText(result):'圈一个地方，猜下一步，再试一个动作。'))}</p></div>`:''}
    ${voyageCard}
${hasVoyage?`<details class="voyage-extra-hunt" ${!voyageSailing&&(this.extraHuntOpen??true)?'open':''}><summary>追光捉萤 · 和${esc(hunt.name)}的小游戏</summary>${huntCard}</details>`:huntCard}
   </div></details>`:'';
  const lastNode=!!node&&node.game_id===this.journey?.state.nodes.at(-1)?.game_id;
  const nativeObjective=recovered?'信标已恢复 · 可以返回湖边，也可继续挑战这个环境。':lastNode?'完成这个原生环境的一关 → 取回最后一枚信标，再返回归航钟。':'完成这个原生环境的一关 → 接通下一座桥。';
  const checkpoint=this.checkpoint&&!this.playback&&recovered;
  const lensTabs=this.chamberGame?`<nav class="arcade-lens-tabs" aria-label="观察画面">${([['now','此刻'],['before','上一步'],['changes','变化']] as const).map(([view,label])=>`<button data-arc-view="${view}" aria-pressed="${this.lens===view}" ${this.busy||this.playback||view!=='now'&&!comparison?'disabled':''}>${label}</button>`).join('')}<span>${observing?'观察不消耗行动':'持续观察'}</span></nav>`:'';
  const screen=`<div class="arcade-screen${observing?' is-observing':''}"><div class="arcade-board-wrap ${this.aiming?'is-aiming':''}" data-clickable="${o.available_actions.includes(6)&&!observing&&!this.playback&&!terminal}"><canvas id="arc-board" data-peeking="false" tabindex="0" aria-label="${this.aiming?'捕光圈选：点击一个位置，或方向键移动捕光圈。':observing?(this.lens==='before'?'上一步的画面，只读':'变化底片，亮点标出发生变化的像素，只读'):`${esc(r.title)} 官方游戏画面，64 × 64。${o.available_actions.includes(6)?'可以点击画面操作。':'使用方向键或下方动作按钮。'}`}"></canvas><span id="arc-peek-label" hidden>上一步 · 松开回到当前</span><span id="arc-click-mark" hidden aria-hidden="true"></span>${hunting&&activeTarget?`<span id="echo-target" class="${pending||voyageHere?'locked':result?.matched&&Date.now()<this.revealUntil?'caught':result&&!result.matched&&Date.now()<this.revealUntil?'missed':''}" data-x="${activeTarget.x}" data-y="${activeTarget.y}" style="left:${activeTarget.x/64*100}%;top:${activeTarget.y/64*100}%" aria-hidden="true"></span>`:''}</div></div>`;
  const actionButtons=(direction:boolean)=>buttons.filter(([id])=>o.available_actions.includes(id)&&(id<=4)===direction).map(([id,symbol,key])=>`<button class="arcade-key" data-arc-action="ACTION${id}" aria-label="${symbol} · 原生动作 ${id}" ${readonly||terminal||this.aiming?'disabled':''}><b>${symbol}</b><span>${key}</span></button>`).join('');
  const markup=`${this.header(`${esc(node?.title??r.title)}${this.embedded?'':` <span>${this.chamberGame?'异律回廊 · 门内试炼':node?'失联的航路':'公会演练'}</span>`}`)}
   <div class="arcade-play"><section class="arcade-stage" aria-busy="${this.busy}" data-buffered="false">
    ${focused?screen:''}<div class="${focused?'native-console':'native-console-flat'}">
    <div class="arcade-stage-bar"><div id="arc-native-identity"><strong>ARC-AGI-3 · 原生环境</strong><code>${esc(r.game_id)}</code></div><span>${esc(outcome)}</span></div>
    <div class="arcade-native-progress" aria-label="原生环境进度"><span>已通过 <strong id="arc-level-count">${o.levels_completed} <small>/ ${o.win_levels}</small></strong></span><span>行动 <strong id="arc-action-count">${r.actions} <small>/ ${r.max_actions}</small></strong></span></div>
    ${this.embedded||checkpoint?`<div id="arc-native-objective" class="arcade-native-objective" data-checkpoint="${checkpoint}">${checkpoint?`<div class="arcade-checkpoint-heading"><strong>信标已恢复</strong><span>本环境已通过 ${o.levels_completed} / ${o.win_levels} 关</span></div><p>${lastNode?'三枚信标已接通，可以回营地敲响归航钟。':'通往下一座岛的桥已接通。'}</p><div class="arcade-checkpoint-actions"><button id="arc-checkpoint-return" class="button compact">返回湖边，查看新航路</button>${!terminal&&r.status==='RUNNING'?'<button id="arc-checkpoint-continue" class="text-button">继续挑战本环境</button>':''}</div>`:nativeObjective}</div>`:''}
    ${focused?'':lensTabs+screen}
    ${this.aiming?'<div class="echo-aim-banner"><span>圈选中 · 点击一处，或用方向键移动捕光圈</span><button id="echo-stop-aim">先不圈了</button></div>':pending?`<div class="echo-aim-banner"><span>${esc(hunt.name)}屏住了呼吸。试一手，看看你猜得对不对。</span></div>`:''}
    ${observing?`<div class="arcade-observation-banner"><span>${this.lens==='changes'?'亮点标出前后不同的像素，不代表解法。':'这是执行上个动作之前的画面。'}</span><button class="button compact" id="arc-return-now">回到此刻，继续尝试</button></div>`:''}
    <div class="native-control-deck"><div class="arcade-inputs"><div class="native-directions">${actionButtons(true)}</div><div class="native-extra-actions">${actionButtons(false)}</div>${o.available_actions.includes(6)?`<span class="arcade-click-hint">${this.aiming?'点击圈选，不会操作装置':observing?'回到此刻后可点击操作':'点击画面操作'}<br><small>鼠标 / 触屏</small></span>`:''}</div>
    <div class="native-quick-tools"><button id="arc-peek" class="button compact" aria-pressed="false" ${this.busy||this.playback||observing||!comparison||this.aiming?'disabled':''}>按住看上一步 <kbd>V</kbd></button><div class="echo-stage-metrics"><span>重置 ${r.resets} 次</span><button class="button compact" id="arc-reset" ${readonly||this.aiming?'disabled':''}>${o.state==='GAME_OVER'?'重新尝试':'重置环境'}</button></div></div></div>
    <p id="arc-feedback" class="arcade-feedback" role="status">${esc(this.notice)}</p>
   </div></section><aside id="arc-tools" class="arcade-sidebar" ${focused&&!this.toolsOpen?'hidden':''}>
    ${focused?`<div class="native-tools-heading"><h3>观察与记录</h3><button id="arc-tools-close" class="button compact">收起工具</button></div>${lensTabs}`:''}
    ${!this.embedded&&node?`<div class="arcade-story-card"><span class="eyebrow">${esc(node.speaker)} · 湖畔传讯</span><h2>${recovered?'桥上又亮起了回声':'把远方重新连起来'}</h2><p>${recovered?'你眼前的装置传回了信号。湖上的桥已接通，可以动身去下一座岛，也可以继续研究这里的规律。':this.embedded?'艾琳把手账放在门边：「先试一下。不必急着猜中，把发生的变化带回来，我们再一起看。」':esc(node.briefing)}</p><p class="story-objective">${recovered?'航路已接通 · 仍可继续探索深处':'让装置完成一个关卡，就能接通这一段航路。'}</p>${this.embedded?'':`<button class="button compact full" id="arc-route" ${this.busy?'disabled':''}>${this.chamberGame?(recovered?'带着回声退回回廊':'暂退回廊，保留进度'):'查看航路与信标'}</button>`}</div>`:''}
    ${fieldwork}
    ${optionalTools}
    ${!this.embedded?`<div class="arcade-progress-card"><span class="eyebrow">${this.embedded?'这一次探索':'YOUR EXPEDITION'}</span>${this.embedded?'':`<h2>${o.state==='WIN'?'规则已被你发现。':'观察，让未知变得清晰。'}</h2>`}<div class="arcade-levels">${Array.from({length:o.win_levels},(_,i)=>`<span class="${i<o.levels_completed?'complete':''}" title="第 ${i+1} 关">${i+1}</span>`).join('')}</div></div>
    <div class="arcade-observe-card"><h3>${o.state==='GAME_OVER'?'可以再尝试一次':'留意每一次回应'}</h3><p>${o.state==='GAME_OVER'?'本轮已结束。可以重置后再试，已收集的底片和接通的航路都会保留。':'重置回到装置的起点。行动记录与已经带回的发现会留下。'}</p></div>`:''}
    <div class="arcade-run-tools"><button class="button compact" id="arc-replay" ${this.busy?'disabled':''}>${this.playback?'返回当前进度':'查看逐步回放'}</button><button class="button compact" id="arc-export" ${this.busy?'disabled':''}>导出记录</button>${r.status==='RUNNING'&&!this.playback?`<button class="text-button" id="arc-finish" ${this.busy?'disabled':''}>结束本次探索</button>`:''}</div>
    <details class="arcade-source"><summary>环境与记录来源</summary><p>ARC-AGI-3 · 原生环境<br>SDK ${esc(r.provenance.sdk_version)} · 本地练习<br><span>UNVERIFIED · 不计入官方排行榜</span><br>底片比较公开画面，不判断隐藏规则；收藏与猜想不计入原生成绩。</p></details>
   </aside></div>
   ${this.playback?`<div class="arcade-timeline"><button class="button compact" id="arc-prev" ${this.replayIndex===0?'disabled':''}>上一帧</button><input id="arc-timeline" type="range" aria-label="回放帧" min="0" max="${this.playback.length-1}" value="${this.replayIndex}"><span id="arc-frame-label">${this.replayIndex+1} / ${this.playback.length}</span><button class="button compact" id="arc-next" ${this.replayIndex===this.playback.length-1?'disabled':''}>下一帧</button><p>${esc(this.actionLabel(this.playback[this.replayIndex].action))}</p></div>`:''}`;
  if((preserve||focused)&&this.root.querySelector('#arc-board')){const next=document.createElement('div');next.innerHTML=localizeHTML(markup);patchNativeView(this.root,next);}
  else this.root.innerHTML=localizeHTML(markup);
  this.renderEvents.abort();this.renderEvents=new AbortController();
  this.root.addEventListener('focusin',event=>{const target=event.target;if(!(target instanceof Element))return;if(this.peekOwner&&!target.matches('#arc-board,#arc-peek,[data-arc-action]'))this.endPeek();if(this.nativePending&&!target.matches('#arc-board,[data-arc-action]'))this.clearBufferedAction();},{signal:this.renderEvents.signal});
  this.bindHeader();
  this.listen('#arc-tools-toggle','click',()=>this.toggleTools());
  this.listen('#arc-tools-close','click',()=>this.toggleTools(false));
  const peek=this.root.querySelector<HTMLButtonElement>('#arc-peek')!;
  peek.onpointerdown=e=>{if(e.button!==0||!this.beginPeek('pointer'))return;e.preventDefault();peek.focus({preventScroll:true});try{peek.setPointerCapture(e.pointerId);}catch{}};
  peek.onpointerup=peek.onpointercancel=peek.onlostpointercapture=()=>this.endPeek('pointer');
  peek.onkeydown=e=>{if(!['Enter',' '].includes(e.key))return;e.preventDefault();if(!e.repeat)this.beginPeek('button');};
  peek.onkeyup=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();this.endPeek('button');}};
  peek.onblur=()=>this.endPeek();
  this.listen('#arc-checkpoint-return','click',()=>this.close());
  this.listen('#arc-checkpoint-continue','click',()=>{this.checkpoint=false;this.clearBufferedAction();this.renderRun(true);this.root?.querySelector<HTMLCanvasElement>('#arc-board')?.focus({preventScroll:true});});
  this.listen('#arc-route','click',()=>{if(this.chamberGame){this.close();return;}this.run=null;this.playback=null;void this.refreshCatalog();});
  const board=this.root.querySelector<HTMLCanvasElement>('#arc-board')!;
  if(observing&&comparison){
   const before=this.lastGrid(comparison.before),after=this.lastGrid(comparison.after);
   if(this.lens==='before')paint(board,before);
   else{board.width=64;board.height=64;const context=board.getContext('2d')!;for(let y=0;y<64;y++)for(let x=0;x<64;x++){context.fillStyle=before[y][x]===after[y][x]?'#17232a':'#f2d284';context.fillRect(x,y,1,1);}}
  }else paint(board,this.lastGrid(r));
  board.onclick=e=>{
   if(this.peekOwner||this.playback||this.lens!=='now'||this.run?.status!=='RUNNING'||terminal)return;const box=board.getBoundingClientRect(),x=Math.floor((e.clientX-box.left)/box.width*64),y=Math.floor((e.clientY-box.top)/box.height*64);
   if(x<0||y<0||x>=64||y>=64)return;
   if(this.aiming){this.target={x:Math.floor(x/8)*8,y:Math.floor(y/8)*8};this.aiming=false;this.revealUntil=0;this.huntNotice='圈好了。先猜下一步的回应，再试一个动作。';this.renderRun();this.focusAimChoice();return;}
   if(o.available_actions.includes(6)){board.focus({preventScroll:true});this.requestAction({name:'ACTION6',x,y});}
  };
  this.root.querySelectorAll<HTMLButtonElement>('[data-arc-action]').forEach(b=>{
   b.onclick=e=>{if(e.detail>0)board.focus({preventScroll:true});this.requestAction({name:b.dataset.arcAction!});};
   b.onkeydown=e=>{if(e.repeat&&['Enter',' '].includes(e.key)){e.preventDefault();e.stopPropagation();}};
  });
  this.root.querySelectorAll<HTMLButtonElement>('[data-arc-view]').forEach(b=>b.onclick=()=>{this.clearBufferedAction();this.lens=b.dataset.arcView as LensView;this.aiming=false;this.renderRun();this.root?.querySelector<HTMLElement>(this.lens==='now'?'#arc-board':`[data-arc-view="${this.lens}"]`)?.focus({preventScroll:true});});
  this.listen('#arc-return-now','click',()=>{this.clearBufferedAction();this.lens='now';this.renderRun();this.root?.querySelector<HTMLCanvasElement>('#arc-board')?.focus({preventScroll:true});});
  this.listen('#arc-note-input','input',e=>{this.note=(e.target as HTMLTextAreaElement).value;this.noteStatus='';});
  this.listen('#arc-note-input','focus',()=>this.clearBufferedAction());
  this.listen('#arc-pin-note','click',()=>void this.pinNote());
  this.listen('#arc-field-tools','toggle',e=>{const details=e.target as HTMLDetailsElement;if(details.isConnected)this.fieldToolsOpen=details.open;});
  this.listen('#arc-optional-tools','toggle',e=>{
   const details=e.target as HTMLDetailsElement;if(!details.isConnected||this.optionalToolsOpen===details.open)return;
   this.optionalToolsOpen=details.open;
   this.clearBufferedAction();
   if(!details.open){this.aiming=false;this.voyageAiming=false;}
   this.renderRun();this.root?.querySelector<HTMLElement>('#arc-optional-tools summary')?.focus({preventScroll:true});
  });
  this.listen('#echo-jump','click',()=>this.focusHuntBoard());
  this.listen('#voyage-jump','click',()=>this.root?.querySelector('#voyage-panel')?.scrollIntoView({behavior:'auto',block:'start'}));
  this.listen('#echo-aim','click',()=>this.toggleAim());
  this.listen('#echo-stop-aim','click',()=>{this.aiming=false;this.renderRun();});
  this.listen('#echo-suggest','click',()=>{if(!this.comparison)return;this.target=strongestChange(this.lastGrid(this.comparison.before),this.lastGrid(this.comparison.after));this.aiming=false;this.revealUntil=0;this.huntNotice='圈住了刚才变化最多的一小块。它下一步还会变吗？';this.renderRun();this.focusHuntBoard();});
  this.root.querySelectorAll<HTMLButtonElement>('[data-echo-predict]').forEach(b=>b.onclick=()=>void this.predict(b.dataset.echoPredict as EchoExpectation));
  this.listen('#echo-cancel','click',()=>void this.cancelPrediction());
  this.root.querySelectorAll<HTMLButtonElement>('[data-echo-quick]').forEach(button=>button.onclick=()=>{
   const action=button.dataset.echoQuick;
   if(action==='aim')this.toggleAim();else if(action==='cancel')void this.cancelPrediction();else void this.predict(action as EchoExpectation);
  });
  this.listen('.voyage-extra-hunt','toggle',e=>{const details=e.target as HTMLDetailsElement;if(details.isConnected)this.extraHuntOpen=details.open;});
  this.root.querySelectorAll<HTMLButtonElement>('[data-voyage-route]').forEach(button=>button.onclick=()=>this.chooseVoyageRoute(button.dataset.voyageRoute as EchoVoyageRoute));
  this.listen('#voyage-aim','click',()=>this.toggleAim('voyage'));
  this.listen('#voyage-start','click',()=>void this.startVoyage());
  this.listen('#voyage-cancel','click',()=>void this.cancelVoyage());
  this.listen('#voyage-return','click',()=>this.close());
  this.listen('#voyage-resume','click',()=>void this.resumeVoyage());
  this.root.querySelectorAll<HTMLButtonElement>('[data-voyage-quick]').forEach(button=>button.onclick=()=>{
   const action=button.dataset.voyageQuick;
   if(action==='steady'||action==='return')this.chooseVoyageRoute(action);
   else if(action==='aim')this.toggleAim('voyage');
   else if(action==='start')void this.startVoyage();
   else if(action==='cancel')void this.cancelVoyage();
   else if(action==='shore')this.close();
   else if(action==='resume')void this.resumeVoyage();
  });
  if(voyageSailing)this.root.querySelector('#echo-status')?.removeAttribute('role');
  if(result&&!result.cancelled&&comparison&&comparison.after.seq===result.seq){
   paintEchoCrop(this.root.querySelector<HTMLCanvasElement>('#echo-before')!,this.lastGrid(comparison.before),result);
   paintEchoCrop(this.root.querySelector<HTMLCanvasElement>('#echo-after')!,this.lastGrid(comparison.after),result);
  }
  this.root.querySelector<HTMLButtonElement>('#arc-reset')!.onclick=()=>this.requestAction({name:'RESET'});
  this.root.querySelector<HTMLButtonElement>('#arc-replay')!.onclick=()=>void this.replay();
  this.root.querySelector<HTMLButtonElement>('#arc-export')!.onclick=()=>void this.export();
  this.listen('#arc-finish','click',()=>void this.finish());
  if(this.playback){
   const move=(index:number,focus:string)=>{this.replayIndex=index;this.renderRun();const target=this.root?.querySelector<HTMLButtonElement>(focus);(target&&!target.disabled?target:this.root?.querySelector<HTMLInputElement>('#arc-timeline'))?.focus({preventScroll:true});};
   const timeline=this.root.querySelector<HTMLInputElement>('#arc-timeline')!;
   timeline.oninput=()=>{
    this.replayIndex=Number(timeline.value);
    const frame=this.playback![this.replayIndex];paint(board,this.lastGrid(frame.run));
    this.root!.querySelector('#arc-frame-label')!.textContent=translateText(`${this.replayIndex+1} / ${this.playback!.length}`);
    this.root!.querySelector('.arcade-timeline p')!.textContent=translateText(this.actionLabel(frame.action));
    this.root!.querySelector('#arc-level-count')!.innerHTML=localizeHTML(`${frame.run.observation.levels_completed} <small>/ ${frame.run.observation.win_levels}</small>`);
    this.root!.querySelector('#arc-action-count')!.innerHTML=localizeHTML(`${frame.run.actions} <small>/ ${frame.run.max_actions}</small>`);
   };
   timeline.onchange=()=>move(Number(timeline.value),'#arc-timeline');
   this.root.querySelector<HTMLButtonElement>('#arc-prev')!.onclick=()=>move(this.replayIndex-1,'#arc-prev');
   this.root.querySelector<HTMLButtonElement>('#arc-next')!.onclick=()=>move(this.replayIndex+1,'#arc-next');
  }
 }
 private listen(selector:string,type:string,listener:EventListener){this.root?.querySelector(selector)?.addEventListener(type,listener,{signal:this.renderEvents.signal});}
 private toggleTools(open=!this.toolsOpen){
  if(this.busy)return;
  this.endPeek();this.clearBufferedAction();this.toolsOpen=open;this.renderRun(true);
  if(open)this.root?.querySelector('#arc-tools')?.scrollIntoView({block:'nearest',behavior:'instant'});
  else this.root?.querySelector<HTMLCanvasElement>('#arc-board')?.focus({preventScroll:true});
 }
 private beginPeek(owner:string){
  if(this.peekOwner||this.busy||!this.run||!this.comparison||this.playback||this.lens!=='now'||this.aiming)return false;
  const board=this.root?.querySelector<HTMLCanvasElement>('#arc-board');if(!board)return false;
  this.clearBufferedAction();this.peekOwner=owner;
  paint(board,this.lastGrid(this.comparison.before));board.dataset.peeking='true';
  this.root?.querySelector('#arc-peek')?.setAttribute('aria-pressed','true');
  const label=this.root?.querySelector<HTMLElement>('#arc-peek-label');if(label)label.hidden=false;
  const mark=this.root?.querySelector<HTMLElement>('#arc-click-mark');if(mark)mark.hidden=true;
  this.root?.querySelectorAll<HTMLButtonElement>('[data-arc-action],#arc-reset').forEach(button=>button.disabled=true);
  return true;
 }
 private endPeek(owner?:string){
  if(!this.peekOwner||owner&&owner!==this.peekOwner)return;
  this.peekOwner=null;
  const board=this.root?.querySelector<HTMLCanvasElement>('#arc-board');
  if(board){board.dataset.peeking='false';if(this.run&&!this.playback&&this.lens==='now')paint(board,this.lastGrid(this.run));}
  this.root?.querySelector('#arc-peek')?.setAttribute('aria-pressed','false');
  const label=this.root?.querySelector<HTMLElement>('#arc-peek-label');if(label)label.hidden=true;
  const blocked=this.busy||!!this.playback||this.lens!=='now'||this.aiming||this.run?.status!=='RUNNING';
  this.root?.querySelectorAll<HTMLButtonElement>('[data-arc-action]').forEach(button=>button.disabled=blocked||['WIN','GAME_OVER'].includes(this.run?.observation.state??''));
  const reset=this.root?.querySelector<HTMLButtonElement>('#arc-reset');if(reset)reset.disabled=blocked;
 }
 private showClickMark(action:Action){
  const mark=this.root?.querySelector<HTMLElement>('#arc-click-mark');if(!mark)return;
  clearTimeout(this.clickMarkTimer);mark.hidden=true;
  if(action.name!=='ACTION6'||action.x===undefined||action.y===undefined)return;
  mark.style.left=`${(action.x+.5)/64*100}%`;mark.style.top=`${(action.y+.5)/64*100}%`;
  mark.dataset.x=String(action.x);mark.dataset.y=String(action.y);mark.hidden=false;
  this.clickMarkTimer=window.setTimeout(()=>{mark.hidden=true;},400);
 }
 private lastGrid(run:Run){return run.observation.frame[run.observation.frame.length-1];}
 private compare(before:Run,after:Run,action:Action){
  if(action.name==='RESET'){this.comparison=null;this.lens='now';this.noteStatus='';return;}
  const first=this.lastGrid(before),last=this.lastGrid(after);
  let changed=0;for(let y=0;y<64;y++)for(let x=0;x<64;x++)if(first[y][x]!==last[y][x])changed++;
  this.comparison={before,after,action,changed};this.lens='now';this.noteStatus='';
 }
 private async restoreComparison(){
  this.comparison=null;
  if(!this.run||!this.chamberGame||this.run.actions===0)return;
  try{
   const replay:{frames:ReplayFrame[]}=await this.api(`/runs/${this.run.run_id}/replay`);
   for(let i=replay.frames.length-1;i>0;i--){const frame=replay.frames[i];if(frame.action){this.compare(replay.frames[i-1].run,frame.run,frame.action);break;}}
  }catch{this.noteStatus='上次底片暂时未能取回。可以继续探索，留下新的观察。';}
 }
 private async syncJourney(){
  if(!this.journey)return;
  this.journey.state=await fetchJourney(this.journey);this.onProgress?.(this.journey);
 }
 private focusHuntBoard(){
  const board=this.root?.querySelector<HTMLCanvasElement>('#arc-board');if(!board)return;
  if(this.focusedNative)board.scrollIntoView({block:'nearest',behavior:'instant'});
  else if(matchMedia('(max-width:600px)').matches)window.scrollTo({top:Math.max(0,window.scrollY+board.getBoundingClientRect().top-16),behavior:'instant'});
  board.focus({preventScroll:true});
 }
 private focusAimChoice(){
  const mobile=matchMedia('(max-width:600px)').matches;
  const selector=this.voyageAiming?(mobile?'[data-voyage-quick="start"]':'#voyage-start'):(mobile?'[data-echo-quick="change"]':'[data-echo-predict="change"]');
  const button=this.root?.querySelector<HTMLButtonElement>(selector);
  (button&&!button.disabled?button:this.root?.querySelector<HTMLCanvasElement>('#arc-board'))?.focus({preventScroll:true});
  if(button&&!button.disabled)button.scrollIntoView({block:'nearest'});
 }
 private toggleAim(kind:'hunt'|'voyage'='hunt'){
  if(this.busy||this.playback||this.lens!=='now'||this.voyage.status==='sailing')return;
  this.aiming=!this.aiming;if(this.aiming&&!this.target)this.target={x:24,y:24};this.voyageAiming=kind==='voyage';this.revealUntil=0;this.huntNotice='';this.renderRun();
  if(this.aiming)this.focusHuntBoard();
 }
 private chooseVoyageRoute(route:EchoVoyageRoute){
  if(this.busy||this.playback||this.lens!=='now'||this.voyage.status==='sailing')return;
  const quick=document.activeElement?.hasAttribute('data-voyage-quick');
  this.voyageRoute=route;this.voyageNotice='';this.renderRun();this.root?.querySelector<HTMLButtonElement>(`[data-voyage-${quick?'quick':'route'}="${route}"]`)?.focus({preventScroll:true});
 }
 private async resumeVoyage(){
  if(this.busy||this.playback||this.lens!=='now'||!this.chamberGame)return;
  await this.enterChamber(this.chamberGame);
 }
 private async startVoyage(){
  if(this.busy||!this.run||!this.journey||!this.target||this.playback||this.lens!=='now'||this.run.status!=='RUNNING'||['WIN','GAME_OVER'].includes(this.run.observation.state)||['sailing','ready','complete'].includes(this.voyage.status)||this.journey.state.echo_hunt.pending)return;
  this.busy=true;this.voyageNotice='把说好的两拍灯号，写在纸船能看见的地方…';this.renderRun();
  try{
   this.journey.state=await fetchJourney(this.journey,'/echo-hunt',{type:'voyage_start',route:this.voyageRoute??this.voyage.route??'steady',run_id:this.run.run_id,observation_seq:this.run.seq,...this.target});
   this.aiming=false;this.voyageNotice='';this.voyageRevealUntil=0;this.onProgress?.(this.journey);this.notice=nextVoyageBeat(this.voyage);
  }catch(e){this.voyageNotice=(e as Error).message;try{await this.syncJourney();}catch{}}
  finally{this.busy=false;this.renderRun();this.focusHuntBoard();}
 }
 private async cancelVoyage(){
  if(this.busy||!this.journey||this.playback||this.lens!=='now')return;
  this.busy=true;this.renderRun();
  try{this.journey.state=await fetchJourney(this.journey,'/echo-hunt',{type:'voyage_cancel',attempts:this.voyage.attempts});this.voyageNotice='本次灯号已取消。换个办法，从第一拍重新开始。';this.onProgress?.(this.journey);}
  catch(e){this.voyageNotice=(e as Error).message;try{await this.syncJourney();}catch{}}
  finally{this.busy=false;this.renderRun();}
 }
 private async predict(expectation:EchoExpectation){
  if(this.busy||!this.run||!this.journey||!this.target||this.playback||this.lens!=='now'||this.run.status!=='RUNNING'||['WIN','GAME_OVER'].includes(this.run.observation.state)||this.voyage.status==='sailing')return;
  this.busy=true;this.huntNotice=`${this.journey.state.echo_hunt.name}正在看着你选中的地方…`;this.renderRun();
  try{
   this.journey.state=await fetchJourney(this.journey,'/echo-hunt',{type:'predict',run_id:this.run.run_id,observation_seq:this.run.seq,...this.target,expectation});
   this.aiming=false;this.huntNotice='预判锁好了。试一个动作，让这小块告诉你答案。';this.revealUntil=0;this.onProgress?.(this.journey);
  }catch(e){this.huntNotice=(e as Error).message;try{await this.syncJourney();}catch{}}
  finally{this.busy=false;this.renderRun();this.focusHuntBoard();}
 }
 private async cancelPrediction(){
  if(this.busy||!this.journey||this.playback||this.lens!=='now')return;
  this.busy=true;this.renderRun();
  try{this.journey.state=await fetchJourney(this.journey,'/echo-hunt',{type:'cancel'});this.huntNotice='预判已撤回。换个地方，我们再试一次。';this.onProgress?.(this.journey);}
  catch(e){this.huntNotice=(e as Error).message;}
  finally{this.busy=false;this.renderRun();}
 }
 private async pinNote(){
  if(this.busy||this.playback||!this.comparison||!this.journey)return;
  const comparison=this.comparison;
  this.busy=true;this.noteStatus='正在把这一步夹进手账…';this.renderRun();
  try{
   this.journey.state=await fetchJourney(this.journey,'/field-notes',{run_id:comparison.after.run_id,seq:comparison.after.seq,note:this.note.trim()});
   this.onProgress?.(this.journey);this.noteStatus='已收进营地手账。回到湖边，可以和艾琳一起重看。';this.notice='已收进营地手账，前后的画面与这一步行动都会留下。';
  }catch(e){this.noteStatus=(e as Error).message;}
  finally{this.busy=false;this.renderRun();}
 }
 private actionLabel(a:ReplayFrame['action']){
  if(!a)return '初始画面 / 运行状态';
  if(this.embedded){const labels:Record<string,string>={ACTION1:'按下 ↑',ACTION2:'按下 ↓',ACTION3:'按下 ←',ACTION4:'按下 →',ACTION5:'按下空格',ACTION7:'按下 Z',RESET:'重置装置'};return a.name==='ACTION6'?`点击 (${a.x}, ${a.y})`:labels[a.name]??a.name;}
  return `${a.name}${a.name==='ACTION6'?` · (${a.x}, ${a.y})`:''}`;
 }
 private async animate(frames:number[][][]){
  const generation=++this.animation;
  for(const frame of frames){if(generation!==this.animation||!this.root)return;const canvas=this.root.querySelector<HTMLCanvasElement>('#arc-board');if(!canvas)return;paint(canvas,frame);if(frames.length>1)await new Promise<void>(resolve=>{this.frameTimer=window.setTimeout(resolve,Math.min(45,450/frames.length));});}
 }
 private clearBufferedAction(){
  this.queuedAction=null;this.canQueue=false;
  if(this.nativePending)this.updatePendingControls();
 }
 private requestAction(action:Action){
  if(this.peekOwner)return;
  if(action.name==='RESET'){this.clearBufferedAction();this.checkpoint=false;}
  if(!this.root||!this.run||document.hidden||this.aiming||this.playback||this.lens!=='now'||this.run.status!=='RUNNING')return;
  if(action.name!=='RESET'&&(['WIN','GAME_OVER'].includes(this.run.observation.state)||!this.run.observation.available_actions.includes(Number(action.name.slice(6)))))return;
  if(this.busy){
   if(this.nativePending&&this.canQueue&&!this.queuedAction&&action.name!=='RESET'){this.queuedAction={...action};this.updatePendingControls();}
   return;
  }
  if(this.checkpoint){this.checkpoint=false;this.renderRun(true);}
  void this.act(action);
 }
 private updatePendingControls(){
  if(!this.root)return;
  const stage=this.root.querySelector<HTMLElement>('.arcade-stage');
  stage?.setAttribute('aria-busy',String(this.busy));
  if(stage)stage.dataset.buffered=String(!!this.queuedAction);
  const blocked=!this.canQueue||!!this.queuedAction;
  for(const button of this.root.querySelectorAll<HTMLButtonElement>('button')){
   if(button.dataset.arcAction){
    button.setAttribute('aria-disabled',String(blocked));
    button.dataset.active=String(button.dataset.arcAction===this.activeAction?.name);
    button.dataset.queued=String(button.dataset.arcAction===this.queuedAction?.name);
   }else button.disabled=true;
  }
  const feedback=this.root.querySelector<HTMLElement>('#arc-feedback');
  if(feedback)feedback.textContent=translateText(this.queuedAction?`${this.actionLabel(this.activeAction)} · 下一步：${this.actionLabel(this.queuedAction)}`:`${this.actionLabel(this.activeAction)} · 正在响应`);
 }
 private isNewCheckpoint(before:Run,after:Run,action:Action){
  return action.name!=='RESET'&&!!this.journey&&!!after.signal_recovered&&!before.signal_recovered&&!this.journey.state.nodes.find(n=>n.game_id===after.game_id)?.recovered;
 }
 private async act(action:Action){
  if(this.busy||this.aiming||!this.run||this.playback||this.lens!=='now'||this.run.status!=='RUNNING')return;
  const pendingBefore=this.journey?.state.echo_hunt?.pending?.run_id===this.run.run_id;
  const voyageBefore=this.voyage.status==='sailing'&&this.voyage.run_id===this.run.run_id;
  const voyageStep=this.voyage.step;
  this.busy=true;this.nativePending=true;this.activeAction=action;this.canQueue=action.name!=='RESET';this.queuedAction=null;
  this.showClickMark(action);
  this.huntNotice='';this.voyageNotice='';this.voyageRevealUntil=0;this.revealUntil=0;this.notice='环境正在响应…';this.updatePendingControls();const before=this.run;
  try{
   const r:Run=await this.api(`/runs/${before.run_id}/actions`,'POST',{observation_seq:before.seq,action},crypto.randomUUID());
   const recovered=this.isNewCheckpoint(before,r,action);
   const changedLevel=r.observation.levels_completed!==before.observation.levels_completed||r.observation.full_reset||r.status!=='RUNNING'||['WIN','GAME_OVER'].includes(r.observation.state);
   if(recovered||changedLevel)this.clearBufferedAction();
   // The previous public frame stays visible until the server's first frame;
   // never paint the final observation before playing its earlier frames.
   await this.animate(r.observation.frame);
   this.run=r;this.save();this.compare(before,r,action);
   this.checkpoint=recovered;
   const changed=this.comparison?.changed??0;
   this.notice=action.name==='RESET'?'环境已重置，已恢复的信标仍保留。':recovered?'信标已恢复，新的航路已接通。':r.observation.levels_completed>before.observation.levels_completed?'通过一关 · 新关卡已开始。':r.observation.state==='GAME_OVER'?'本轮结束 · 可以重置再试。':`${this.actionLabel(action)} · ${changed?'画面已变化':'画面未变化'}`;
   if(this.journey&&(pendingBefore||voyageBefore||r.signal_recovered&&!before.signal_recovered)){
    try{
     await this.syncJourney();
     const result=this.journey.state.echo_hunt?.last_result;
     if(pendingBefore&&result?.run_id===r.run_id&&result.seq===r.seq){this.huntNotice=resultText(result);this.target={x:result.x,y:result.y};this.revealUntil=result.cancelled?0:Date.now()+1600;}
     if(voyageBefore){
      this.notice=this.voyage.last_message||(this.voyage.status==='sailing'?nextVoyageBeat(this.voyage):'纸船传回了这一拍的回应。');
      if(this.voyage.step>voyageStep)this.voyageRevealUntil=Date.now()+1600;
     }
    }catch{this.clearBufferedAction();this.notice+=' 湖边的回讯暂未抵达，退回回廊后会重新读取。';}
   }
  }catch(e){
   this.clearBufferedAction();this.checkpoint=false;
   this.notice=(e as Error).message;
   try{
    const recoveredRun:Run=await this.api(`/runs/${before.run_id}`);this.run=recoveredRun;this.save();await this.restoreComparison();
    this.checkpoint=this.isNewCheckpoint(before,recoveredRun,action);
    if(this.checkpoint)this.notice='已找回服务器进度 · 信标已恢复，新的航路已接通。';
    if(this.checkpoint||pendingBefore||voyageBefore)await this.syncJourney();
   }catch{}
  }finally{
   const next=this.canQueue&&!document.hidden?this.queuedAction:null;
   this.queuedAction=null;this.canQueue=false;this.activeAction=null;this.nativePending=false;this.busy=false;
   this.renderRun(true);
   if(next)this.requestAction(next);
  }
 }
 private async replay(){if(this.busy||!this.run)return;this.clearBufferedAction();this.checkpoint=false;this.aiming=false;if(this.playback){this.playback=null;this.lens='now';this.notice='已返回当前进度。';this.renderRun();return;}this.busy=true;this.renderRun();try{const v=await this.api(`/runs/${this.run.run_id}/replay`);this.playback=v.frames;this.replayIndex=0;this.lens='now';this.notice='只读回放不会执行新动作，也不会消耗预算。';}catch(e){this.notice=(e as Error).message;}finally{this.busy=false;this.renderRun();}}
 private async export(){if(!this.run||this.busy)return;try{const v=await this.api(`/runs/${this.run.run_id}/replay`);const url=URL.createObjectURL(new Blob([JSON.stringify(v,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=`${this.run.run_id}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){this.error(e);}}
 private async finish(){if(!this.run||this.busy)return;this.busy=true;this.renderRun();try{this.run=await this.api(`/runs/${this.run.run_id}/finish`,'POST',{});this.save();if(this.journey)await this.syncJourney();this.huntNotice='';this.voyageNotice='';this.aiming=false;this.notice='探索记录已保存，可以回看或开启新的环境。';}catch(e){this.notice=(e as Error).message;}finally{this.busy=false;this.renderRun();}}
 private error(e:unknown){this.notice=(e as Error).message;this.run?this.renderRun():this.renderCatalog();}
}
