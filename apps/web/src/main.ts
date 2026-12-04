import { currentSaveId, gameStorage, listSaveSlots, createSaveSlot, selectSaveSlot, type SaveSlot } from './browser-save-slots';
import { initializeLanguage } from './i18n';
import './i18n.css';
import { localizeHTML, translateText, formatLocale } from './i18n';
import './style.css';
import { ArcadeView } from './arcade';
import { JourneyLog, type JourneyContext } from './journey';
import { CorridorView } from './corridor';
import { arcMarkup, mountArc, arcAnswer, resetArcDrafts, restoreArcSubmission } from './arc';
import { WorldRenderer } from './pixel-world';
import { FarmView } from './farm';
import { GameAudio } from './game-audio';
import { mountAudioControls } from './audio-controls';
import { FARM_LOCATIONS } from './farm-art';
import { FARM_QUESTS } from './farm-quests';
import { residentPortrait } from './resident-sprite';
import { FarmProgress } from './farm-progress';
import { FarmRewards, FARM_DECORATIONS, farmStageReward } from './farm-rewards';
import { farmBagMarkup, type RewardTab } from './farm-rewards-ui';
import { isWalkInputTarget } from './walk-input';
import { ContinuousWalk, type WalkWorld } from './continuous-walk';
import { advancePixelWalk, pixelWalkRoute, PIXEL_WALK_SPEED } from './pixel-walk';
import { TaskCatalog } from './catalog';
import { benchPanel, flushBenchActions, isBench, levelResult, mountLevelResult, resetBenchDrafts } from './bench';
import type { Action, Challenge, Entity, Frame, Observation, Pack, Position, ImportedTask } from './types';
import './game-screen.css';
import './browser-mode.css';
import './browser-save.css';

initializeLanguage();

const BROWSER_LOCAL=__GEB_BROWSER__;
const gameAudio=new GameAudio();
const browserApi=BROWSER_LOCAL?import('./browser-api'):null;
if(BROWSER_LOCAL)document.documentElement.classList.add('browser-local');

const icons: Record<string,string> = {
 compass:'<circle cx="12" cy="12" r="9"/><path d="m16 8-3 5-5 3 3-5z"/>',
 map:'<path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16"/>',
 book:'<path d="M12 5C8 2 3 3 3 3v16s5-1 9 2c4-3 9-2 9-2V3s-5-1-9 2zm0 0v16"/>',
 bag:'<path d="M5 8h14l2 13H3zM8 8V5a4 4 0 0 1 8 0v3"/>',
 history:'<path d="M3 10a9 9 0 1 1 1 7M3 4v6h6m3-4v6l4 2"/>',
 settings:'<path d="M4 7h16M4 17h16M8 4v6m8 4v6"/>',
 robot:'<rect x="4" y="6" width="16" height="14" rx="3"/><path d="M12 2v4M8 11v3m8-3v3m-7 3h6M1 10v6m22-6v6"/>',
 play:'<path d="m8 4 12 8-12 8z"/>',pause:'<path d="M8 5v14m8-14v14"/>',step:'<path d="m5 5 10 7-10 7zM19 5v14"/>',
 gem:'<path d="m12 2 9 10-9 10L3 12zm0 0v20M3 12h18"/>',
 check:'<path d="m5 12 4 4L19 6"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',
 user:'<circle cx="12" cy="7" r="4"/><path d="M4 22v-3a8 8 0 0 1 16 0v3"/>',
 flag:'<path d="M5 22V3h15l-4 5 4 5H5"/>',download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
 volume:'<path d="M3 9h4l5-5v16l-5-5H3zm13-2a7 7 0 0 1 0 10m3-13a11 11 0 0 1 0 16"/>',
};
const icon=(name:string)=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]??icons.gem}</svg>`;
const esc=(s:unknown)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const $=<T extends HTMLElement=HTMLElement>(s:string)=>document.querySelector<T>(s)!;
const app=$('#app');
app.innerHTML=localizeHTML(`
 <aside class="rail"><button class="brand" data-open="home" aria-label="GEB 首页">G<span>◆</span></button><div class="rail-nav"><button class="rail-button active" data-open="game" title="公会大厅">${icon('compass')}<span>探索</span></button><button class="rail-button" data-open="worlds" title="远征地图">${icon('map')}<span>世界</span></button><button class="rail-button" data-open="inventory" title="背包">${icon('bag')}<span>背包</span></button><button class="rail-button" data-open="library" title="运行记录">${icon('history')}<span>记录</span></button></div><button class="rail-button rail-bottom" data-open="settings" title="Agent 配置">${icon('settings')}<span>设置</span></button><span class="rail-version">v0.4</span></aside>
 <div class="workspace"><header class="topbar"><div class="wordmark">GEB<span class="wordmark-dot">.</span><span class="wordmark-caption">GAME FOR EVERY BENCHMARK</span></div><div class="topbar-right"><button class="text-button farm-return" data-farm-home>回到农场</button><span id="connection" class="connection">正在连接</span><button class="spec-link" data-open="worlds">Benchmark 图鉴</button><button class="avatar" data-open="settings" aria-label="配置冒险者">${icon('robot')}</button></div></header>
 <main><div class="page-heading"><div><div class="eyebrow">YOUR NEXT ADVENTURE STARTS HERE</div><h1 id="world-title">The Guild <span>公会大厅</span></h1><p id="world-subtitle">每一次探索，都让未知变得清晰。</p></div><button class="button subtle" data-open="worlds">${icon('map')} 远征地图 <span class="count-badge">10</span></button></div>
 <div class="play-layout"><section class="game-column"><div class="game-window"><div class="game-toolbar"><div class="location-label"><span class="live-dot"></span><span id="map-label">THE GUILD</span><span class="small-muted">/ CHAPTER 01</span></div><div class="tag" id="mode-tag">ADVENTURE</div></div>
 <div class="canvas-wrap"><canvas id="world" tabindex="0" aria-label="2D 像素场景。WASD 或方向键移动，点击地点自动寻路，E 交互。"></canvas><div class="map-top"><span class="map-chip">${icon('compass')} <span id="map-area">晨光庭院</span></span><span class="map-chip runes-chip">${icon('gem')} <span id="rune-count">0 / 3</span></span></div><div class="map-bottom"><span class="map-coordinates" id="coordinates">07 : 09</span><span class="map-chip map-hint" id="map-hint">前往公会终端，接收你的第一项委托</span><button class="map-icon" id="sound-toggle" title="开启游戏音效" aria-label="开启游戏音效" aria-pressed="false">${icon('volume')}</button></div><div class="scene-label"><span>THE GUILD</span><small>一切冒险的起点</small></div></div>
 <div class="game-controlbar"><div class="key-hints"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd><span>移动</span><kbd>E</kbd><span>交互</span><span class="mouse-hint">点击建筑 · 自动寻路</span></div><button class="text-button" id="interact">${icon('compass')} 交互</button></div></div>
 <div class="mobile-controls"><div class="dpad"><button data-move="0,-1" aria-label="向上移动">▲</button><button data-move="-1,0" aria-label="向左移动">◀</button><button data-move="0,1" aria-label="向下移动">▼</button><button data-move="1,0" aria-label="向右移动">▶</button></div><button class="button" id="touch-interact">交互 E</button></div>
 <section class="activity-panel"><div class="section-heading"><h2>${icon('history')} 行动轨迹 <span id="event-count">0</span></h2><div class="log-controls"><select id="log-filter" aria-label="日志过滤"><option value="all">全部事件</option><option value="challenge">挑战事件</option><option value="quest">任务事件</option></select><span class="caption">OBSERVE · ACT · LEARN</span></div></div><div id="event-log" class="event-log" role="log" aria-label="行动事件"><div class="log-empty">冒险尚未开始。每一步行动都会在这里留下记录。</div></div></section>
 </section><aside class="hud"><section class="quest-panel"><div class="section-heading"><h2>${icon('flag')} 当前任务</h2><span class="chapter-tag">主线</span></div><div class="quest-kicker">CHAPTER 01</div><h3 id="quest-title">重启公会传送门</h3><p class="quest-description" id="quest-description">收集散落的三枚能量符文，让沉睡的传送门再次苏醒。</p><div class="quest-progress"><div><span>任务进度</span><strong id="quest-progress-label">0 / 4</strong></div><div class="progress-track"><div id="quest-progress-bar"></div></div></div><ol id="quest-list" class="quest-list"></ol><button class="text-button" data-open-journey>主线日志 · 失联的航路</button><div class="quest-reward"><span>完成奖励</span><span>${icon('gem')} <b>150</b> XP</span><span class="gold">◈ <b>50</b> 金币</span></div></section>
 <section class="agent-panel"><div class="section-heading"><h2>${icon('robot')} 操作者</h2><span id="actor-label" class="tiny-tag">待选择</span></div><div class="agent-identity"><div class="agent-icon">${icon('robot')}</div><div><strong id="agent-name">你的冒险者</strong><small id="agent-detail">人类与 Agent，共享同一个世界</small></div></div><div id="agent-status" class="agent-status">选择一种方式，开启远征</div><div class="agent-controls"><button id="pause" class="button compact" disabled>${icon('play')} 继续</button><button id="step" class="button compact" disabled>${icon('step')} 单步</button><select id="speed" aria-label="播放速度"><option value="700">1×</option><option value="350">2×</option><option value="1400">0.5×</option></select></div><button id="takeover" class="text-button takeover" hidden>由我接管</button><div class="run-metrics"><div><span>行动</span><strong id="metric-actions">0 <small>/ 200</small></strong></div><div><span>耗时</span><strong id="metric-time">00:00</strong></div><div><span>费用</span><strong id="metric-cost">$0.000</strong></div></div></section>
 <div class="provenance-note">${icon('book')}<p><strong>探索，不止于分数。</strong><br>当前为 GEB 原创冒险。官方 Benchmark 与游戏奖励独立记录。</p></div></aside></div>
 <footer><span><span class="footer-dot"></span> RUST CORE <i>/</i> DETERMINISTIC WORLD</span><span>一个世界，无限可能。</span><button class="text-button" id="end-run" hidden>结束本次运行</button></footer></main></div>
 <dialog id="panel"><div id="panel-content"></div></dialog><div id="toast" role="status" aria-live="polite"></div>`);

const hud=$('.hud');hud.dataset.hudView='quest';
hud.prepend(Object.assign(document.createElement('nav'),{className:'game-hud-tabs',innerHTML:localizeHTML('<button data-hud-tab="quest" role="tab" aria-selected="true">委托</button><button data-hud-tab="log" role="tab" aria-selected="false">记录</button><button data-hud-tab="agent" role="tab" aria-selected="false">操作者</button>')}));
hud.querySelector('nav')!.setAttribute('role','tablist');hud.querySelector('nav')!.setAttribute('aria-label',translateText('探索信息'));
hud.append($('.activity-panel'));$('.agent-panel').append($('#end-run'));
document.querySelectorAll<HTMLButtonElement>('[data-hud-tab]').forEach(button=>button.onclick=()=>{hud.dataset.hudView=button.dataset.hudTab!;hud.querySelectorAll('[data-hud-tab]').forEach(tab=>tab.setAttribute('aria-selected',String(tab===button)));});

let observation:Observation|null=null, packs:Pack[]=[], ready=false, arcReady=false, modelConfigured=false, modelId='', busy=false, auto=false, generation=0, walkGeneration=0;
let liveSessionId=gameStorage.getItem('geb.lastRun')??'', currentToken='', selectedWorld='guild', startedAt=0, elapsedFinal:number|null=null;
let frames:Frame[]=[], seenSeq=new Set<number>(), replayFrames:Frame[]=[], replayIndex=0, isReplay=false;
let grid:number[][]=[], gridId='', panelType='', resultsShown=false;
let farmPause:Promise<void>=Promise.resolve();
let activeAction:Promise<void>=Promise.resolve();
let farmRecovery:Promise<void>=Promise.resolve();
let navigation=0;
let changingSave=false;
let taskExit:{run:string;target:'region'|'farm'}|null=null,exitingTask=false,dismissedChallenge='';
let interacting=false;
let guidedRun='';
const REGION_EXIT:Position={x:7,y:10.25};
let credentials:Record<string,string>={};try{credentials=JSON.parse(gameStorage.getItem('geb.credentials')??'{}');}catch{ /* Empty local credential store. */ }
const renderer=new WorldRenderer($('#world'));
const dialog=$<HTMLDialogElement>('#panel');let dialogFocus:HTMLElement|null=null;
const journey=new JourneyLog({credentials:()=>credentials,show:html=>showPanel('journey',html,true),start:world=>{selectedWorld=world;void start('human');},resume:id=>void restoreLast(id),enter:context=>void openCorridor(context),error:toast});
const corridor=new CorridorView({chamber:(context,game,host)=>arcade.open(context,game,host,context=>corridor.updateFieldwork(context)),close:story=>{if(story)void journey.open();else home();}});
const arcade=new ArcadeView(story=>{if(corridor.isOpen)void corridor.resume();else if(story)void journey.open();else home();});
let farm:FarmView;
let rewardTab:RewardTab='gifts';
const farmProgress=new FarmProgress(()=>{farm?.syncProgress();if(panelType==='farm-bag'&&dialog.open)renderFarmBag();});
const farmRewards=new FarmRewards(farmProgress,()=>packs,()=>{farm?.syncRewards();if(panelType==='farm-bag'&&dialog.open)renderFarmBag();});
farm=new FarmView({
 browser:BROWSER_LOCAL,newGame:()=>void openSaveMenu(true),saves:()=>void openSaveMenu(),
 enter:async(id,help=false)=>{const ticket=++navigation;await farmPause;await farmRecovery;if(ticket!==navigation)return;selectedWorld=id;if(observation?.world_view.id===id&&observation.mode==='adventure'&&!observation.task&&!isReplay&&observation.actor==='human'&&['RUNNING','PAUSED'].includes(observation.status)){farm.hide();closePanel();if(observation.status==='PAUSED')await control('resume');if(ticket!==navigation)return;render();}else{const saved=farmProgress.resumeId(id),entryTicket=navigation+1;if(saved)await restoreLast(saved);else await start('human');if(navigation!==entryTicket)return;}if(help&&!farm.isOpen&&observation?.world_view.id===id)await helpAtCurrentStation();},
 catalog:id=>taskCatalog(id??''),history:()=>void library(),guild:()=>{selectedWorld='guild';void start('human');},
 native:()=>{farm.hide();void openArcade();},resume:()=>void restoreLast(),hasResume:()=>!!gameStorage.getItem('geb.lastRun'),inventory:()=>openFarmBag(),
},farmProgress,farmRewards);
document.querySelector<HTMLButtonElement>('[data-farm-home]')!.onclick=()=>{if(observation?.challenge&&!isReplay)void leaveTask('farm');else home();};
async function openCorridor(context?:JourneyContext,route?:'harbor'|'benchmark'){if(BROWSER_LOCAL){toast('这段航路需要扩展环境。农场里的十处委托都可以游玩。');return;}const ticket=++navigation;farm.hide();auto=false;generation++;walkGeneration++;if(observation?.status==='RUNNING'&&!isReplay)await control('pause');if(ticket!==navigation)return;closePanel();await corridor.open(context,route);}
async function openArcade(context:JourneyContext|null=null){if(BROWSER_LOCAL){toast('农场的异律装置可以直接游玩；独立 ARC 环境尚未打包。');return;}const ticket=++navigation;farm.hide();auto=false;generation++;walkGeneration++;if(observation?.status==='RUNNING'&&!isReplay)await control('pause');if(ticket!==navigation)return;closePanel();await arcade.open(context);}
document.addEventListener('click',e=>{if((e.target as HTMLElement).closest('[data-open-arc]'))void openArcade();if(!BROWSER_LOCAL&&(e.target as HTMLElement).closest('[data-open-journey]'))void journey.open();if((e.target as HTMLElement).closest('[data-open-corridor]'))void openCorridor();});
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
function toast(message:string){$('#toast').textContent=translateText(message);$('#toast').classList.add('visible');window.clearTimeout((toast as any).timer);(toast as any).timer=window.setTimeout(()=>$('#toast').classList.remove('visible'),4500);}
function beep(success=true){gameAudio.cue(success);}
async function api(path:string,method='GET',body?:unknown,extra:Record<string,string>={}){
 if(BROWSER_LOCAL)return (await browserApi!).browserRequest(path,method,body,{...(currentToken?{Authorization:`Bearer ${currentToken}`} :{}),...extra});
 const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),60000);
 try{const r=await fetch(`/api/v1${path}`,{method,signal:controller.signal,headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(currentToken?{Authorization:`Bearer ${currentToken}`} :{}),...extra},body:body===undefined?undefined:JSON.stringify(body)});const data=await r.json();if(!r.ok){const error=new Error(data.error?.message??`请求失败 (${r.status})`);Object.assign(error,{status:r.status});throw error;}return data;}finally{clearTimeout(timeout);}
}
function showPanel(type:string,html:string,wide=false){
 walking.cancel();
 if(['setup','worlds','library','inventory','farm-bag','home','journey'].includes(type)){auto=false;generation++;walkGeneration++;}
 panelType=type;dialog.className=wide?'wide':'';$('#panel-content').innerHTML=localizeHTML(html);
 if(!dialog.open){dialogFocus=document.activeElement as HTMLElement;dialog.showModal();}
 dialog.querySelector<HTMLElement>('[autofocus]')?.focus();
}
function closePanel(){if(changingSave)return;dialog.close();panelType='';if(dialogFocus?.isConnected)dialogFocus.focus();else $('#world').focus();}
const panelHeader=(eyebrow:string,title:string)=>`<div class="modal-heading"><div><div class="eyebrow">${eyebrow}</div><h2>${title}</h2></div><button class="icon-button" data-close aria-label="关闭">${icon('close')}</button></div>`;
dialog.addEventListener('click',e=>{if((e.target as HTMLElement).closest('[data-close]')){if(panelType==='challenge')void leaveTask();else closePanel();}if(e.target===dialog){const r=dialog.getBoundingClientRect();const m=e as MouseEvent;if(m.clientX<r.left||m.clientX>r.right||m.clientY<r.top||m.clientY>r.bottom){if(panelType==='challenge')void leaveTask();else closePanel();}}});
dialog.addEventListener('cancel',e=>{if(changingSave){e.preventDefault();return;}if(panelType==='challenge'){e.preventDefault();void leaveTask();}else panelType='';});
function home(){
 navigation++;taskExit=null;auto=false;generation++;walkGeneration++;walking.cancel();closePanel();farm.show();
 gameAudio.setScene('farm');
 farmPause=(async()=>{await walking.flush();await activeAction;if(observation?.status==='RUNNING'&&!isReplay)await control('pause');})();
}

async function start(actor:string,options:Record<string,unknown>={}){
 const ticket=++navigation,world=selectedWorld;
 await farmPause;await walking.flush();
 if(ticket!==navigation)return;
 if(!ready){toast('游戏服务尚未连接，请先启动 Rust 后端。');return;}
 generation++;walkGeneration++;auto=false;
 try{
  const previousId=liveSessionId;
  if(previousId&&credentials[previousId]){try{const headers={Authorization:`Bearer ${credentials[previousId]}`},old=await api(`/sessions/${previousId}/observation`,'GET',undefined,headers);if(ticket!==navigation)return;if(old.status==='RUNNING'){const paused=await api(`/sessions/${previousId}/pause`,'POST',{},headers);if(ticket!==navigation)return;farmProgress.ingest(paused.observation);}else farmProgress.ingest(old);}catch(e){if((e as {status?:number}).status!==404)throw e;}}
  if(ticket!==navigation)return;
  const v=await api('/sessions','POST',{actor,world,mode:'adventure',model:'builtin',seed:42,...budgetFor(world),max_cost_usd:1,...options});
  // A cancelled navigation can still have created a server-side run. Keep its
  // credentials and park it, without replacing the session the user chose next.
  credentials[v.run_id]=v.token;gameStorage.setItem('geb.credentials',JSON.stringify(credentials));
  if(ticket!==navigation){if(v.observation.status==='RUNNING')await api(`/sessions/${v.run_id}/pause`,'POST',{}, {Authorization:`Bearer ${v.token}`});return;}
  isReplay=false;liveSessionId=v.run_id;currentToken=v.token;selectedWorld=world;gameStorage.setItem('geb.lastRun',v.run_id);
  frames=[];seenSeq.clear();startedAt=Date.now();elapsedFinal=null;resultsShown=false;gridId='';resetArcDrafts();resetBenchDrafts();farm.hide();closePanel();accept(v.observation,[]);if(actor==='agent')void runAgent();
 }catch(e){if(ticket===navigation)toast((e as Error).message);}
}
function accept(o:Observation,events:Frame['events'],action:Action|null=null){
 observation=o;const newStages=farmProgress.ingest(o,isReplay);if(!isReplay)journey.observe(o);renderer.set(o);walking.sync();
 if(!seenSeq.has(o.seq)){seenSeq.add(o.seq);frames.push({seq:o.seq,timestamp_ms:Date.now(),observation:o,events,action});if(events.some(e=>e.kind==='challenge.finished'||e.kind==='run.finished'))beep();}
 render();
 const solved=events.find(e=>e.kind==='challenge.finished');
 if(solved&&!farm.isOpen&&!isReplay&&o.actor==='human'&&o.status==='RUNNING'&&panelType===''){
  const commission=o.mode==='adventure'&&!o.task?FARM_QUESTS[o.world_view.id]:undefined,stage=o.world_view.quest_order?.indexOf(solved.data.challenge_id)??-1;
  const next=o.world_view.entities.find(e=>e.challenge_id&&!o.progress.completed.includes(e.challenge_id));
  const reward=commission?farmStageReward(packs.find(pack=>pack.id===o.world_view.id),solved.data.challenge_id):undefined;
  const hooks=commission&&stage>=0?{outcome:commission.outcomes[stage],reward,firstClear:newStages.includes(solved.data.challenge_id),balance:farmRewards.snapshot().coins,bag:()=>openFarmBag(),home, next:next?()=>{closePanel();renderer.onEntity(next.id);}:undefined}:{};
  const card=levelResult(solved,icon,hooks);if(card){showPanel('level',card);if(reward)dialog.classList.add('reward-dialog');mountLevelResult(dialog,hooks);}
 }
 if(!farm.isOpen&&!isReplay&&o.actor==='human'&&guidedRun!==o.run_id&&events.some(e=>e.kind==='quest.started')){const commission=o.mode==='adventure'&&!o.task?FARM_QUESTS[o.world_view.id]:undefined;showPanel('dialogue',`${panelHeader(commission?'田野之间 · 村民委托':'THE GUILD · QUEST',commission?`${commission.role} · ${commission.resident}`:'公会导师 · 艾琳')}${commission?`<img class="resident-dialogue-portrait" src="${residentPortrait(o.world_view.id)}" alt="${esc(commission.resident)}">`:''}<p class="challenge-prompt">${esc(o.message)}</p><button id="accept-quest" class="button primary full">接受委托</button>`);$('#accept-quest').onclick=()=>{closePanel();$('#world').focus();};}
}
function render(){
 gameAudio.setScene(farm.isOpen?'farm':observation?.challenge?'task':'room');
 const farmQuest=observation?.mode==='adventure'&&!observation.task?FARM_QUESTS[observation.world_view.id]:undefined;
 const farmLocation=farmQuest?FARM_LOCATIONS.find(l=>l.id===observation!.world_view.id):undefined;
 document.body.dataset.region=observation?.world_view.id??'guild';
 document.body.dataset.farmAdventure=String(!!farmQuest&&observation?.actor==='human'&&!isReplay);
 syncRegionExit();
 const o=observation;$('.provenance-note p').innerHTML=localizeHTML(o?.task?'<strong>源任务 · 本地验证</strong><br>保留来源版本与 Worker 证据。UNVERIFIED 不代表官方兼容成绩。':o?.evaluation_label==='UNVERIFIED'?'<strong>真实原题 · 本地判定</strong><br>题目来自公开数据集，按官方规则的本地移植判定；不是官方成绩。':chain0(o)?'<strong>同协议 · GEB 原创任务</strong><br>交互方式与判定规则同该 Benchmark，任务内容为原创；不是官方成绩。':'<strong>探索，不止于分数。</strong><br>当前为 GEB 原创冒险。官方 Benchmark 与游戏奖励独立记录。');const required=o?o.world_view.entities.filter(e=>e.challenge_id).length:3;const chain=o?.world_view.quest_order??[];const done=o?.progress.completed.length??0;
 $('#world-title').innerHTML=localizeHTML(`${esc(farmLocation?.name??o?.world_view.name??'The Guild')} <span>${o?.world_view.id==='guild'||!o?'公会大厅':esc(packs.find(p=>p.id===o.world_view.id)?.name??'区域试炼')}</span>`);
 $('#world-subtitle').textContent=translateText(o?.task?`源任务 · ${o.task.provenance.split} · UNVERIFIED`:isReplay?'重看每个选择，理解每次前进。':farmQuest?`${farmQuest.resident}在等你。每完成一份委托，都能把成果带回农场。`:'每一次探索，都让未知变得清晰。');
 $('#map-label').textContent=translateText((o?.world_view.name??'THE GUILD').toUpperCase());$('#map-area').textContent=translateText(o?.world_view.area||(o?.world_view.id==='guild'||!o?'晨光庭院':'远征营地'));$('.quest-kicker').textContent=translateText(chain.length?'REGIONAL EXPEDITION':o?.task?'SOURCE TASK':'CHAPTER 01');
 $('.location-label .small-muted').textContent=translateText(chain.length?'/ EXPEDITION':o?.task?'/ SOURCE TASK':'/ CHAPTER 01');
 $('.scene-label').style.display=chain.length?'none':'';
 $('.scene-label span').textContent=translateText(o?.task?'GEB CAMP':'THE GUILD');$('.scene-label small').textContent=translateText(o?.task?'源任务挑战营地':'一切冒险的起点');
 $('#world').setAttribute('aria-label',translateText(`${o?.world_view.area||'公会'} 2D 像素场景。WASD 或方向键移动，点击地点自动寻路，E 交互。`));
 $('#mode-tag').textContent=translateText(isReplay?'REPLAY':o?`${o.actor.toUpperCase()} · ${o.mode.toUpperCase()}`:'ADVENTURE');$('#rune-count').textContent=translateText(`${done} / ${required}`);
 $('#coordinates').textContent=translateText(`${String(o?.world_view.player.x??7).padStart(2,'0')} : ${String(o?.world_view.player.y??9).padStart(2,'0')}`);
 const portal=o?.progress.portal_open;$('#quest-title').textContent=translateText(o?.task?o.task.title:chain.length?(o?.world_view.id==='arc12'?'复原失联航路的拓印':`${o?.world_view.area} · ${packs.find(p=>p.id===o?.world_view.id)?.name??''} 三项委托`):o?.world_view.id==='guild'||!o?'重启公会传送门':packs.find(p=>p.id===o?.world_view.id)?.challenge_title??'区域试炼');
 $('#quest-description').textContent=translateText(o?.task?'完成源任务，获取独立 Worker 的验证记录，再激活传送门。':chain.length?(o?.world_view.id==='arc12'?'从示例中复原三段拓印，激活传送门后回主线日志交给艾琳。拓印将标出未知迷宫的入口。':'三项委托按这个 Benchmark 的真实方式进行：读委托人的原话，在工作台上操作，由评测规则判定。'):o?.world_view.id==='guild'||!o?'收集散落的三枚能量符文，让沉睡的传送门再次苏醒。':'与导师交谈，完成本区域的委托，然后激活传送门。');
 if(farmQuest){$('#quest-title').textContent=translateText(`${farmQuest.resident}的委托`);$('#quest-description').textContent=translateText(done>=required?farmQuest.thanks:farmLocation?.description??farmQuest.request);$('.quest-kicker').textContent=translateText(farmQuest.role);$('#map-label').textContent=translateText(farmLocation?.name??farmQuest.role);$('#map-area').textContent=translateText(`${farmQuest.resident}的工作间`);$('#world-subtitle').textContent=translateText(done>=required?farmQuest.thanks:`随时进来帮忙，也可以沿南侧小路回农场。`);}
 $('.quest-reward').hidden=!!farmQuest;$('.quest-panel>[data-open-journey]').hidden=!!farmQuest;
 let resident=$<HTMLButtonElement>('[data-farm-resident]');
 if(!resident){resident=document.createElement('button');resident.className='button compact full';resident.dataset.farmResident='';$('#quest-description').after(resident);}
 resident.hidden=!farmQuest||!!o?.progress.quest_started;
 resident.textContent=translateText(farmQuest?`找${farmQuest.resident}接委托`:'');
 resident.disabled=!o||o.actor!=='human'||o.status!=='RUNNING'||isReplay||!!o.challenge||busy;
 resident.onclick=()=>renderer.onEntity('mentor');
 $('#quest-progress-label').textContent=translateText(`${done+(portal?1:0)} / ${required+1}`);$('#quest-progress-bar').style.width=`${(done+(portal?1:0))/(required+1)*100}%`;
 const tasks=o?o.world_view.entities.filter(e=>e.challenge_id).map(e=>[e.challenge_id!,e.name,e.id]):[['supply','为远征队筹集补给','supply'],['runes','解读镜中的符文','runes'],['control','唤醒传送网络','control']];
 const navigable=!!o&&o.actor==='human'&&o.status==='RUNNING'&&!isReplay&&!o.challenge&&(!farmQuest||o.progress.quest_started);
 $('#quest-list').innerHTML=localizeHTML(tasks.map(([id,title,entity],i)=>{const complete=o?.progress.completed.includes(id),locked=chain.slice(0,chain.indexOf(id)).some(key=>!o?.progress.completed.includes(key));return `<li class="${complete?'done':locked?'locked':i===done?'current':''}"><span class="quest-check">${complete?icon('check'):icon('gem')}</span><div><button class="quest-link" data-quest-entity="${esc(entity)}" ${!navigable||locked||complete?'disabled':''}>${esc(title)}</button><small>${complete?'已通过评测':locked?'完成前一项委托后解锁':chain.length?`${esc(stageTier(o,i))} · 点击前往`:'点击前往'}</small></div></li>`;}).join('')+`<li class="${portal?'done':done===required?'current':''}"><span class="quest-check">${portal?icon('check'):icon('compass')}</span><div><button class="quest-link" data-quest-entity="guild_portal" ${!navigable||done<required||portal?'disabled':''}>激活公会传送门</button><small>${done<required?'收集全部符文后解锁':'点击前往传送门'}</small></div></li>`);
 document.querySelectorAll<HTMLButtonElement>('[data-quest-entity]').forEach(b=>b.onclick=()=>renderer.onEntity(b.dataset.questEntity!));
 if(farmQuest){
  $('#quest-progress-label').textContent=translateText(`${done} / ${required}`);$('#quest-progress-bar').style.width=`${done/required*100}%`;
  $('#quest-list').querySelectorAll<HTMLButtonElement>('[data-quest-entity]').forEach((button,index)=>{const caption=button.nextElementSibling;if(index<required&&caption)caption.textContent=translateText(`${farmQuest.outcomes[index]} · ${stageTier(o,index)} · ${index<done?'已带回':index===done?'完成后获得':'后续委托'}`);});
  const finish=$('[data-quest-entity="guild_portal"]');finish.textContent=translateText('完成这里的委托');if(finish.nextElementSibling)finish.nextElementSibling.textContent=translateText(done<required?'三份委托完成后可结算':'和居民告别，收好这次的记录');
 }
 $('#actor-label').textContent=translateText(isReplay?'只读观战':o?.actor==='agent'?'AGENT':o?.actor==='human'?'HUMAN':'待选择');
 $('#agent-name').textContent=translateText(isReplay?'运行回放':o?.actor==='agent'?$('#agent-name').dataset.model??'演示基线':o?.actor==='human'?'人类冒险者':'你的冒险者');
 $('#agent-detail').textContent=translateText(isReplay?`第 ${replayIndex+1} / ${replayFrames.length} 帧`:o?.actor==='agent'?'仅使用公开 Observation / Action 接口':o?.actor==='human'?'键盘、鼠标或触控操作':'人类与 Agent，共享同一个世界');
 $('#agent-status').textContent=translateText(isReplay?`正在回看 · 序号 ${o?.seq}`:o?.status==='FINISHED'?'远征完成 · 传送门已点亮':o?.status==='PAUSED'?'已暂停，世界等待你的下一步':o?.status==='FAILED'?'预算已耗尽 · 本次运行结束':o?.status==='CANCELLED'?'本次运行已结束':busy?'正在执行动作…':auto?'正在探索 · 实时记录每一步':o?.actor==='agent'?'Agent 待命 · 点击继续或单步':o?'等待你的下一步行动':'选择一种方式，开启远征');
 $('#metric-actions').innerHTML=localizeHTML(`${o?.remaining_budget.actions??0} <small>/ ${o?.remaining_budget.max_actions??200}</small>`);
 $('#map-hint').textContent=translateText(!o?.progress.quest_started?'走近公会导师，按 E 领取任务':done===required?'所有符文已就绪，前往北侧传送门':o.message);
 const canControl=!!o&&['RUNNING','PAUSED'].includes(o.status);$<HTMLButtonElement>('#pause').disabled=!canControl&&!isReplay;$<HTMLButtonElement>('#step').disabled=busy||(!isReplay&&(!canControl||o?.actor!=='agent'));
 $('#pause').innerHTML=localizeHTML(icon(auto||!isReplay&&o?.status==='RUNNING'&&o.actor==='human'?'pause':'play')+(auto||!isReplay&&o?.status==='RUNNING'&&o.actor==='human'?' 暂停':' 继续'));
 $('#takeover').hidden=!o||o.actor!=='agent'||isReplay||!canControl;$('#end-run').hidden=!canControl||isReplay;
 renderLog();
 if(o?.challenge&&!farm.isOpen&&dismissedChallenge!==`${o.run_id}:${o.challenge.id}`){if(panelType===''||panelType==='challenge')challengePanel(o.challenge);}
 else if(panelType==='challenge')closePanel();
 if(o&&!farm.isOpen&&!['RUNNING','PAUSED'].includes(o.status)&&!isReplay){auto=false;elapsedFinal??=Date.now()-startedAt;if(!resultsShown){resultsShown=true;void showResults();}}
}
function chain0(o:Observation|null){return !!o?.world_view.quest_order?.length;}
// Benchmark levels are worked step by step, so regions get a larger action and time budget than the tutorial.
function budgetFor(world:string){return world==='guild'?{max_actions:200,max_seconds:1800}:{max_actions:1000,max_seconds:7200};}
function stageTier(o:Observation|null,index:number){return packs.find(p=>p.id===o?.world_view.id)?.stages?.[index]?.tier??`第 ${index+1} 阶段`;}
function renderLog(){const filter=$<HTMLSelectElement>('#log-filter').value;const entries=frames.flatMap(f=>f.events.map(e=>({...e,seq:f.seq,action:f.action}))).filter(e=>filter==='all'||e.kind.startsWith(filter));$('#event-count').textContent=translateText(String(entries.length));$('#event-log').innerHTML=localizeHTML(entries.length?entries.slice(-30).reverse().map(e=>`<div class="log-row"><span class="log-seq">${String(e.seq).padStart(3,'0')}</span><span class="log-symbol ${e.kind.includes('finished')?'success':''}">${icon(e.kind.includes('challenge')?'gem':e.kind.includes('quest')?'flag':'compass')}</span><div><span class="log-type">${esc(e.kind)}</span><p>${esc(e.message)}</p>${e.action?.type==='submit_answer'&&['challenge.finished','challenge.failed'].includes(e.kind)?`<details class="submission-details"><summary>提交内容</summary><pre>${esc(JSON.stringify(e.action.params.answer,null,2))}</pre></details>`:''}</div></div>`).join(''):'<div class="log-empty">冒险尚未开始。每一步行动都会在这里留下记录。</div>');}
async function act(action:Action){
 if(action.type!=='walk'&&!await walking.flush())return false;
 if(busy||!observation||isReplay)return false;if(observation.actor!=='human'){toast('当前由 Agent 操作，可在检查点接管。');return false;}
 busy=true;let settled!:()=>void;activeAction=new Promise<void>(resolve=>{settled=resolve;});if(observation.challenge&&['code','repo'].includes(observation.challenge.kind)&&panelType==='challenge')render();const id=observation.run_id;try{const r=await api(`/sessions/${id}/actions`,'POST',{observation_seq:observation.seq,action},{'Idempotency-Key':crypto.randomUUID()});if(!isReplay&&observation?.run_id===id&&r.observation.seq>=observation.seq)accept(r.observation,r.events,action);return !isReplay&&observation?.run_id===id;}catch(e){
 if(!isReplay&&observation?.run_id===id){toast((e as Error).message);beep(false);try{const fresh=await api(`/sessions/${id}/observation`);if(!isReplay&&observation?.run_id===id&&fresh.seq>=observation.seq)accept(fresh,[]);}catch{}}return false;
 }finally{busy=false;settled();render();drainTaskExit();}
}
async function agentStep(){if(busy||!observation||isReplay)return;busy=true;let settled!:()=>void;activeAction=new Promise<void>(resolve=>{settled=resolve;});render();const id=observation.run_id;try{const r=await api(`/sessions/${id}/agent-step`,'POST',{});if(observation?.run_id===id)accept(r.observation,r.events);}catch(e){auto=false;toast((e as Error).message);}finally{busy=false;settled();render();drainTaskExit();}}
async function runAgent(){auto=true;const g=++generation;render();while(auto&&g===generation&&observation?.status==='RUNNING'&&!isReplay){await agentStep();await sleep(Number($<HTMLSelectElement>('#speed').value));}if(g===generation){auto=false;render();}}
async function control(op:string){if(!observation||isReplay)return;await walking.flush();try{if(op==='pause'||op==='cancel'){auto=false;generation++;walkGeneration++;}const id=observation.run_id,r=await api(`/sessions/${id}/${op}`,'POST',{});if(isReplay||observation?.run_id!==id||r.observation.seq<observation.seq)return;accept(r.observation,r.events);if(op==='resume'&&observation.actor==='agent')void runAgent();}catch(e){toast((e as Error).message);}}
function walkingWorld():WalkWorld|null {
 if(!observation)return null;
 const w=observation.world_view;return {player:{...(w.walk_position??w.player)},tiles:w.tiles,entities:w.entities};
}
/** The doorstep invitation is consent to take the commission, using the same walk/interact actions as manual play. */
async function helpAtCurrentStation(){
 const o=observation;if(!o||o.actor!=='human'||o.status!=='RUNNING'||o.task||isReplay)return;
 if(o.challenge)return;
 const id=o.run_id,ticket=navigation;
 const current=()=>observation?.run_id===id&&navigation===ticket&&!farm.isOpen&&!isReplay&&observation.status==='RUNNING';
 guidedRun=id;
 try{
  if(!o.progress.quest_started){const mentor=o.world_view.entities.find(e=>e.id==='mentor');if(!mentor||!await walk(mentor.position,mentor,true)||!current())return;}
  if(!current()||!observation?.progress.quest_started||observation.challenge)return;
  const next=observation.world_view.entities.find(e=>e.challenge_id&&!observation!.progress.completed.includes(e.challenge_id));
  if(next){toast(`${FARM_QUESTS[o.world_view.id]?.resident??'居民'}：工作台在这边。方向键可以停下。`);if(await walk(next.position,next)&&current())toast('到了，按 E 打开工作台。南侧门口按 E 可回农场。');}
 }finally{if(guidedRun===id)guidedRun='';}
}
async function walk(target:Position,entity?:Entity,activate=false){
 if(!observation||observation.actor!=='human'||isReplay||observation.challenge)return false;
 const ticket=++walkGeneration;
 if(!await walking.flush()||ticket!==walkGeneration)return false;
 const world=walkingWorld();if(!world)return false;
 const path=pixelWalkRoute(world,target,!!entity);
 if(!path){toast('这里暂时无法到达。');return false;}
 const active=()=>ticket===walkGeneration&&observation?.status==='RUNNING'&&!farm.isOpen&&!renderer.isPaused&&!dialog.open&&!app.inert&&!document.hidden&&!arcade.isOpen&&!corridor.isOpen;
 if(!await walking.follow(path,active)||!active())return false;
 if(!entity||!activate)return true;
 const interacted=await act({type:'interact',params:{entity_id:entity.id}});
 return interacted&&ticket===walkGeneration;
}
async function interact(){
 if(interacting||!observation||farm.isOpen||dialog.open)return;
 const id=observation.run_id,ticket=navigation;
 interacting=true;$('#world').focus({preventScroll:true});
 try{
  if(!await walking.flush()||ticket!==navigation||observation?.run_id!==id||farm.isOpen||dialog.open||isReplay||observation.actor!=='human'||observation.status!=='RUNNING'||observation.challenge)return;
  const p=observation.world_view.walk_position??observation.world_view.player;
  if(Math.hypot(p.x-REGION_EXIT.x,p.y-REGION_EXIT.y)<.8){home();return;}
  const nearby=observation.world_view.entities.filter(e=>Math.hypot(p.x-e.position.x,p.y-e.position.y)<=1.1).sort((a,b)=>Math.hypot(p.x-a.position.x,p.y-a.position.y)-Math.hypot(p.x-b.position.x,p.y-b.position.y));
  const target=nearby.find(e=>e.id===renderer.focusedEntity)??nearby[0];
  if(target)await act({type:'interact',params:{entity_id:target.id}});else toast('走近居民、工作台或出口，再按 E。');
 }finally{interacting=false;}
}
const walking=new ContinuousWalk({
 world:walkingWorld,
 canMove:()=>!!observation&&observation.actor==='human'&&observation.status==='RUNNING'&&!observation.challenge&&!isReplay&&!arcade.isOpen&&!corridor.isOpen&&!farm.isOpen&&!renderer.isPaused&&!dialog.open&&!app.inert,
 busy:()=>busy,toWorld:(dx,dy)=>({dx,dy}),predict:p=>renderer.setLocalPosition(p),
 advance:advancePixelWalk,speed:PIXEL_WALK_SPEED,batchMs:160,
 send:async action=>await act({type:'walk',params:{dx:action.dx,dy:action.dy,dt_ms:action.dt_ms}})?walkingWorld():null,
 onStart:()=>{walkGeneration++;},onAck:()=>{},
});
renderer.onMove=(dx,dy)=>walking.tap(dx,dy);renderer.onInteract=()=>void interact();
renderer.onEntity=id=>{const e=observation?.world_view.entities.find(e=>e.id===id);if(e&&observation?.challenge?.id===e.challenge_id&&dismissedChallenge){dismissedChallenge='';challengePanel(observation.challenge);return;}$('#world').focus({preventScroll:true});if(e)void walk(e.position,e);else if(!observation)home();};renderer.onTile=p=>{if(!observation)home();else void walk(p);};
renderer.onExit=()=>{$('#world').focus({preventScroll:true});void walk({x:REGION_EXIT.x,y:Math.floor(REGION_EXIT.y)});};
renderer.onContextChange=hint=>{for(const id of ['#interact','#touch-interact']){$(id).innerHTML=localizeHTML(`<kbd>E</kbd> ${esc(hint)}`);$(id).setAttribute('aria-label',translateText(hint));}};
renderer.onContextChange(renderer.interactionHint);

function syncRegionExit(){
 const o=observation,enabled=!!o&&!farm.isOpen&&!isReplay&&o.actor==='human'&&o.status==='RUNNING'&&!o.challenge&&!arcade.isOpen&&!corridor.isOpen;
 renderer.setExit(enabled?REGION_EXIT:null);
}
function drainTaskExit(){
 if(busy||exitingTask||!taskExit)return;const pending=taskExit;taskExit=null;
 if(observation?.run_id===pending.run)void leaveTask(pending.target);
}
async function leaveTask(target:'region'|'farm'='region'){
 if(exitingTask)return;
 const o=observation;
 if(!o?.challenge){closePanel();if(target==='farm')home();else $('#world').focus({preventScroll:true});return;}
 if(busy){taskExit={run:o.run_id,target};toast('正在保存当前操作，完成后离开。');return;}
 if(isReplay||o.actor!=='human'||!['RUNNING','PAUSED'].includes(o.status)){dismissedChallenge=`${o.run_id}:${o.challenge.id}`;closePanel();if(target==='farm'||!['RUNNING','PAUSED'].includes(o.status))home();else $('#world').focus({preventScroll:true});return;}
 exitingTask=true;dialog.dataset.leaving='true';walking.cancel();
 try{
  await flushBenchActions();
  if(observation?.run_id!==o.run_id||isReplay)return;
  if(observation.status==='PAUSED')await control('resume');
  if(observation?.run_id!==o.run_id||isReplay)return;
  if(observation?.challenge&&!await act({type:'task_action',params:{name:'leave',args:{}}})&&busy)taskExit={run:o.run_id,target};
  if(observation?.run_id===o.run_id&&!observation.challenge){dismissedChallenge='';closePanel();if(target==='farm')home();else{$('#world').focus({preventScroll:true});toast('进度已保留。走到南侧门口按 E 回农场。');}}
 }finally{delete dialog.dataset.leaving;exitingTask=false;drainTaskExit();}
}

function gridHtml(matrix:number[][],editable=false){return `<div class="pixel-grid" style="--cols:${matrix[0].length}">${matrix.flatMap((row,y)=>row.map((v,x)=>editable?`<button type="button" class="grid-cell color-${v}" data-cell="${x},${y}" aria-label="第 ${y+1} 行第 ${x+1} 列" aria-pressed="${v===1}"></button>`:`<span class="grid-cell color-${v}"></span>`)).join('')}</div>`;}
function challengePanel(c:Challenge){
 const readOnly=isReplay||observation?.actor!=='human'||observation.status!=='RUNNING';
 if(isBench(c)&&observation){benchPanel(c,{icon,show:html=>{showPanel('challenge',html,true);dialog.classList.add('bench-dialog');return $('#panel-content');},hint:()=>void act({type:'use_tool',params:{tool_id:'hint',args:{}}}),leave:()=>void leaveTask(),home:()=>void leaveTask('farm'),pause:()=>void control(observation?.status==='PAUSED'?'resume':'pause'),ctx:{readOnly,busy,observation,toast,latest:()=>observation?.challenge??null,redraw:()=>challengePanel(c),act:(name,args={})=>act({type:'task_action',params:{name,args}}),submit:answer=>act({type:'submit_answer',params:{answer}})}});return;}
 if(gridId!==c.id){gridId=c.id;grid=Array.from({length:c.data.height??3},()=>Array(c.data.width??3).fill(0));}
 // Preserve user edits when a failed request updates the same challenge.
 const previous=panelType==='challenge'?dialog.querySelector<HTMLTextAreaElement|HTMLInputElement>('[name=answer]')?.value:undefined;
 let body='';
 if(c.kind==='arc'){body=arcMarkup(c,readOnly);}
 else if(c.kind==='number'||c.kind==='text'){body=`${c.data.expression?`<div class="math-expression">${esc(c.data.expression)}</div>`:''}${c.data.code?`<pre class="code-block">${esc(c.data.code)}</pre>`:''}${c.data.documents?`<div class="documents">${c.data.documents.map((d:any)=>`<article><h3>${esc(d.title)}</h3><p>${esc(d.text)}</p></article>`).join('')}</div>`:''}<label class="field-label" for="answer-input">${c.pack==='math'&&c.evaluation_label!=='GEB_NATIVE'?'最终答案（可填写 LaTeX）':c.kind==='number'?'你的答案':'依据记录填写答案'}</label><div class="answer-wrap"><input id="answer-input" name="answer" autocomplete="off" ${c.kind==='number'?'inputmode="decimal"':''} placeholder="在这里填写答案" ${readOnly?'disabled':''} autofocus>${c.data.unit?`<span>${esc(c.data.unit)}</span>`:''}</div>`;}
 else if(c.kind==='grid'){body=`<div class="grid-example"><span>观察示例</span><div><div><small>输入</small>${gridHtml(c.data.examples[0].input)}</div><span class="grid-equals">⟷</span><div><small>输出</small>${gridHtml(c.data.examples[0].output)}</div></div></div><div class="grid-workspace"><div><h3>输入图案</h3>${gridHtml(c.data.input)}</div><div><h3>你的输出 <small>点击格子填色</small></h3>${gridHtml(grid,!readOnly)}</div></div>`;}
 else if(c.kind==='switches'){body=`<div class="device-screen"><div class="device-header"><span>GUILD SYSTEM CONTROL</span><span class="tiny-tag">原创设备</span></div>${c.data.switches.map((s:any)=>`<div class="device-row"><span class="device-number">${icon('settings')}</span><div><strong>${esc(s.name)}</strong><small>${esc(s.description)}</small></div><button type="button" class="switch ${c.state[s.id]?'on':''}" data-switch="${s.id}" role="switch" aria-checked="${!!c.state[s.id]}" aria-label="${s.name}" ${readOnly?'disabled':''}><span></span></button></div>`).join('')}</div>`;}
 else if(c.kind==='choice'){body=`<pre class="code-block">${esc(c.data.code)}</pre><div class="choices">${c.data.options.map((v:any)=>`<label><input type="radio" name="answer" value="${esc(v.id)}" ${readOnly?'disabled':''} required><code>${esc(v.text)}</code></label>`).join('')}</div>`;}
 else if(c.kind==='tool'){body=`<pre class="code-block">${esc(JSON.stringify(c.data.schema,null,2))}</pre><label class="field-label" for="tool-json">工具调用 JSON</label><textarea id="tool-json" name="answer" rows="7" spellcheck="false" ${readOnly?'disabled':''}>${esc(JSON.stringify(c.data.template,null,2))}</textarea>`;}
 else if(c.kind==='browser'){body=`<div class="shop-header">THE WEB BAZAAR <span>远征补给商店</span></div><div class="product-grid">${c.data.products.map((p:any)=>`<article class="product">${icon('bag')}<h3>${esc(p.name)}</h3><p>${p.capacity} L <span>◈ ${p.price}</span></p><button type="button" class="button compact ${c.state.cart.includes(p.id)?'selected':''}" data-product="${p.id}" ${readOnly||c.state.cart.includes(p.id)?'disabled':''}>${c.state.cart.includes(p.id)?'已加入':'加入清单'}</button></article>`).join('')}</div><button type="button" class="text-button" id="clear-cart" ${readOnly?'disabled':''}>清空清单 (${c.state.cart.length})</button>`;}
 else if(c.kind==='exploration'){body=`<div class="maze">${c.data.map.flatMap((row:number[],y:number)=>row.map((v:number,x:number)=>`<span class="maze-cell ${v?'wall':''} ${c.state.position[0]===x&&c.state.position[1]===y?'player':''} ${x===c.data.goal[0]&&y===c.data.goal[1]?'goal':''}">${c.state.position[0]===x&&c.state.position[1]===y?icon('robot'):x===c.data.goal[0]&&y===c.data.goal[1]?icon('gem'):''}</span>`)).join('')}</div><div class="maze-controls">${['up','left','down','right'].map((d,i)=>`<button type="button" class="button compact" data-navigate="${d}" aria-label="${['上','左','下','右'][i]}" ${readOnly?'disabled':''}>${['▲','◀','▼','▶'][i]}</button>`).join('')}</div>`;}
 showPanel('challenge',`${panelHeader(`${esc(c.pack.toUpperCase())} · ${c.evaluation_label==='GEB_NATIVE'?'ORIGINAL QUEST':'IMPORTED TASK'}`,esc(c.title))}<div class="challenge-meta"><span class="native-badge">${esc(c.evaluation_label)}</span><span>尝试 ${c.attempts} 次</span>${readOnly?'<span class="tiny-tag">只读观察</span>':''}</div><p class="challenge-prompt">${esc(c.prompt)}</p><form id="challenge-form">${typeof c.data.evaluator_note==='string'?`<p class="setup-note">${esc(c.data.evaluator_note)}</p>`:''}${body}<div class="challenge-feedback" role="status">${esc(observation?.message)}</div><div class="challenge-footer">${!isReplay&&observation?.actor==='agent'?'<button type="button" class="text-button" id="challenge-pause">'+(observation.status==='PAUSED'?'继续 Agent':'暂停 Agent')+'</button>':''}<button type="button" class="text-button" id="hint" ${readOnly||observation?.mode!=='adventure'?'disabled':''}>${icon('book')} 提示 (${observation?.remaining_budget.tool_calls??0}/3)</button><button class="button primary" type="submit" ${readOnly||busy?'disabled':''}>${icon('check')} 验证${c.kind==='switches'?'设备':'答案'}</button></div></form>${!readOnly&&observation?.mode==='adventure'?'<button class="text-button leave-challenge" id="leave-challenge">离开挑战，返回地图</button>':''}`,c.kind==='arc');
 if(c.kind==='arc')mountArc(c,dialog,()=>challengePanel(c),toast);
 const input=dialog.querySelector<HTMLInputElement|HTMLTextAreaElement>('[name=answer]');if(previous!==undefined&&input&&input.type!=='radio')input.value=previous;
 dialog.querySelectorAll<HTMLButtonElement>('[data-cell]').forEach(b=>b.onclick=()=>{const [x,y]=b.dataset.cell!.split(',').map(Number);grid[y][x]=grid[y][x]?0:1;b.className=`grid-cell color-${grid[y][x]}`;b.setAttribute('aria-pressed',String(!!grid[y][x]));});
 dialog.querySelectorAll<HTMLButtonElement>('[data-switch]').forEach(b=>b.onclick=()=>void act({type:'task_action',params:{name:'toggle',args:{switch:b.dataset.switch}}}));
 dialog.querySelectorAll<HTMLButtonElement>('[data-product]').forEach(b=>b.onclick=()=>void act({type:'task_action',params:{name:'add_to_cart',args:{id:b.dataset.product}}}));
 dialog.querySelectorAll<HTMLButtonElement>('[data-navigate]').forEach(b=>b.onclick=()=>void act({type:'task_action',params:{name:'navigate',args:{direction:b.dataset.navigate}}}));
 dialog.querySelector<HTMLButtonElement>('#clear-cart')?.addEventListener('click',()=>void act({type:'task_action',params:{name:'clear_cart',args:{}}}));
 dialog.querySelector('#challenge-pause')?.addEventListener('click',()=>void control(observation?.status==='PAUSED'?'resume':'pause'));
 $('#hint').onclick=()=>void act({type:'use_tool',params:{tool_id:'hint',args:{}}});dialog.querySelector('#leave-challenge')?.addEventListener('click',()=>void leaveTask());
 $('#challenge-form').onsubmit=e=>{e.preventDefault();if(readOnly)return;let answer:unknown=null;try{if(c.kind==='arc')answer=arcAnswer(c);else if(c.kind==='grid')answer=grid;else if(c.kind==='tool')answer=JSON.parse($<HTMLTextAreaElement>('#tool-json').value);else if(c.kind==='choice')answer=(new FormData($('#challenge-form') as HTMLFormElement)).get('answer');else if(c.kind==='number'||c.kind==='text')answer=$<HTMLInputElement>('#answer-input').value;void act({type:'submit_answer',params:{answer}});}catch{toast('请填写有效的 JSON 工具调用。');}};
}
function setup(){if(BROWSER_LOCAL){browserSettings();return;}showPanel('setup',`${panelHeader('AGENT SETUP','选择你的冒险伙伴')}<p class="modal-intro">Agent 与真人使用相同的地图、动作和验证器。这里展示的是公开行动，不展示内部思维链。</p><form id="setup-form"><label class="field-label" for="model">操作者</label><select id="model"><option value="builtin">演示基线 · 规则行走与参考解回放 / $0</option><option value="configured" ${modelConfigured?'':'disabled'}>${modelConfigured?esc(modelId):'外部模型 · 服务端尚未配置'}</option></select><div class="setup-note">演示基线按规则在地图上行走，并在每一关回放预置的参考操作序列。它走的是和你完全相同的动作接口，用来展示这一关怎么做，不是模型，也不代表任何模型的能力。</div><div class="form-grid"><label>运行模式<select id="run-mode"><option value="adventure">Adventure · 可重试与提示</option><option value="challenge">Challenge · 仅 3 次提交</option></select></label><label>最大行动数<input id="max-actions" type="number" min="10" max="5000" value="${budgetFor(selectedWorld).max_actions}" required></label><label>时间预算（秒）<input id="max-seconds" type="number" min="30" max="7200" value="${budgetFor(selectedWorld).max_seconds}" required></label><label>费用上限（USD）<input id="max-cost" type="number" min="0.01" max="100" step="0.01" value="1.00" required></label><label>随机种子<input id="seed" type="number" min="0" max="4294967295" value="42" required></label><label>区域<select id="setup-world"><option value="guild">The Guild · 首章</option>${packs.map(p=>`<option value="${p.id}" ${selectedWorld===p.id?'selected':''}>${esc(p.zone)}</option>`).join('')}</select></label></div><div class="setup-note">允许工具：Adventure 模式下最多 3 次提示。模型密钥只从服务端环境变量读取。</div><button type="submit" class="button primary full">${icon('play')} 启动 Agent 远征</button></form>`);
 $<HTMLSelectElement>('#setup-world').onchange=e=>{const b=budgetFor((e.target as HTMLSelectElement).value);$<HTMLInputElement>('#max-actions').value=String(b.max_actions);$<HTMLInputElement>('#max-seconds').value=String(b.max_seconds);};
 $('#setup-form').onsubmit=e=>{e.preventDefault();selectedWorld=$<HTMLSelectElement>('#setup-world').value;const model=$<HTMLSelectElement>('#model').value;$('#agent-name').dataset.model=model==='builtin'?'演示基线':modelId;void start('agent',{model,mode:$<HTMLSelectElement>('#run-mode').value,max_actions:Number($<HTMLInputElement>('#max-actions').value),max_seconds:Number($<HTMLInputElement>('#max-seconds').value),max_cost_usd:Number($<HTMLInputElement>('#max-cost').value),seed:Number($<HTMLInputElement>('#seed').value)});};}
function worlds(){showPanel('worlds',`${panelHeader('THE WORLD OF GEB','十条远征路线')}<p class="modal-intro">十个区域，每个区域就是一个 Benchmark：三项委托按它真实的交互方式与判定规则进行，难度沿它自己的分级递进。能在本地忠实复现的用公开原题，其余用同协议的原创任务。</p><button class="arcade-feature" data-open-journey>${icon('gem')}<div><strong>主线 · 失联的航路</strong><span>艾琳的委托：复原遗迹拓印，寻找迷宫信标，把远征队的航路接回公会。</span></div></button><button class="hub-card" data-tasks="">${icon('book')}<div><strong>全部 Benchmark 原题</strong><span>已收录 ${packs.reduce((n,p)=>n+p.imported_tasks,0).toLocaleString(formatLocale)} 题 · 搜索、筛选与分页浏览</span></div></button><button class="hub-card" id="return-guild">${icon('compass')}<div><strong>The Guild</strong><span>公会大厅 · 三枚符文，一段新的旅程</span></div><span class="native-badge">首章</span></button><div class="world-grid">${packs.map(p=>`<article class="world-card" style="--zone:${p.color}"><div class="world-card-top"><span class="world-symbol">${icon(['arc12','math'].includes(p.id)?'gem':p.id==='bfcl'?'settings':p.id==='gaia'?'book':'map')}</span><span class="native-badge">${p.stages?.some(s=>s.origin==='upstream')?'真实原题':'同协议原创'}</span></div><h3>${esc(p.zone)}</h3><p>${esc(p.subtitle)}</p><strong class="benchmark-name">${esc(p.name)}</strong><div class="runner-state">${p.interactive_ready?`${p.interactive_tasks??0} 个真实交互环境 · 本地就绪`:p.imported_tasks?`已收录 ${p.imported_tasks.toLocaleString(formatLocale)} 题 · ${(p.playable_tasks??p.imported_tasks).toLocaleString(formatLocale)} 题支持本地挑战`:BROWSER_LOCAL?'三项委托 · 在浏览器里探索':'正式评测：未配置'}</div><ol class="stage-list">${(p.stages??[]).map(s=>`<li><b>${esc(s.title)}</b> · <span class="${s.origin==='upstream'?'real':''}">${esc(s.tier)}</span></li>`).join('')}</ol><p class="protocol-note"><b>还原了什么</b> ${esc(p.protocol?.real??'')}</p><p class="protocol-note"><b>与官方的差别</b> ${esc(p.protocol?.differs??'')}</p>${p.native_ready?'':`<p class="runner-requirement">需要：${esc(p.requirement)}</p>`}${p.id==='arc3'?`<button class="button compact imported-entry" data-open-arc>真实环境 · 自由探索 (${p.interactive_tasks??0})</button>`:''}<button class="button compact" data-zone="${p.id}">进入区域</button><button class="button compact imported-entry" data-tasks="${p.id}">源任务目录 (${p.imported_tasks.toLocaleString(formatLocale)})</button></article>`).join('')}</div>`,true);
 dialog.querySelectorAll<HTMLButtonElement>('[data-tasks]').forEach(b=>b.onclick=()=>taskCatalog(b.dataset.tasks!));
 $('#return-guild').onclick=()=>{selectedWorld='guild';void start('human');};dialog.querySelectorAll<HTMLButtonElement>('[data-zone]').forEach(b=>b.onclick=()=>{selectedWorld=b.dataset.zone!;showPanel('zone',`${panelHeader('NEW EXPEDITION',esc(packs.find(p=>p.id===selectedWorld)!.zone))}<p class="modal-intro">开启一场独立远征，与导师交谈后接下三项委托。当前运行会结束并保留记录。</p><div class="welcome-actions"><button class="button primary" id="zone-human">${icon('user')} 亲自探索</button><button class="button" id="zone-agent">${icon('robot')} 演示基线 / 模型</button></div>`);$('#zone-human').onclick=()=>void start('human');$('#zone-agent').onclick=setup;});}
function taskCatalog(pack=''){
 if(BROWSER_LOCAL){worlds();return;}
 showPanel('worlds',`${panelHeader('BENCHMARK LIBRARY','源任务目录')}<div id="task-catalog"></div>`,true);
 new TaskCatalog($('#task-catalog'),{packs,modelConfigured,request:path=>api(path),back:worlds,start:(task,actor)=>{
  selectedWorld=task.pack;
  if(actor==='human')void start('human',{task_id:task.id,mode:'challenge'});else setupImported(task);
 }}).open(pack);
}
function setupImported(task:ImportedTask){
  showPanel('setup',`${panelHeader('MODEL TASK',esc(task.title))}<p class="modal-intro">使用 ${esc(modelId)} 挑战源任务。预设规则基线不可用于此类任务。</p><form id="import-model-form"><div class="form-grid"><label>行动上限<input id="import-actions" type="number" min="10" max="5000" value="200" required></label><label>费用预算（USD）<input id="import-cost" type="number" min="0.01" max="100" step="0.01" value="1" required></label></div><div class="setup-note">最多 3 次答案提交；无提示或重置。继续将开始可能产生费用的模型调用。</div><button class="button primary full">启动模型挑战</button></form>`);
  $('#import-model-form').onsubmit=e=>{e.preventDefault();selectedWorld=task.pack;$('#agent-name').dataset.model=modelId;void start('agent',{task_id:task.id,mode:'challenge',model:'configured',max_actions:Number($<HTMLInputElement>('#import-actions').value),max_cost_usd:Number($<HTMLInputElement>('#import-cost').value)});};
}
function openFarmBag(){
 rewardTab='gifts';showPanel('farm-bag',farmBagMarkup(farmRewards,rewardTab));dialog.classList.add('bag-dialog');mountFarmBag();dialog.querySelector<HTMLElement>('.bag-close')!.focus({preventScroll:true});
}
function renderFarmBag(){
 const content=$('#panel-content'),scroll=content.querySelector('.bag-content')?.scrollTop??0;
 const active=document.activeElement as HTMLElement|null,hadFocus=!!active&&content.contains(active);
 const focusKey=active?.dataset.rewardTab?`[data-reward-tab="${active.dataset.rewardTab}"]`:active?.dataset.toggleDecoration?`[data-toggle-decoration="${active.dataset.toggleDecoration}"]`:active?.dataset.buyDecoration?`[data-toggle-decoration="${active.dataset.buyDecoration}"]`:null;
 content.innerHTML=localizeHTML(farmBagMarkup(farmRewards,rewardTab));mountFarmBag();content.querySelector('.bag-content')!.scrollTop=scroll;
 if(hadFocus)(focusKey?content.querySelector<HTMLElement>(focusKey):null)?.focus({preventScroll:true});
 if(hadFocus&&!content.contains(document.activeElement))content.querySelector<HTMLElement>('.bag-close')?.focus({preventScroll:true});
}
function mountFarmBag(){
 dialog.querySelectorAll<HTMLButtonElement>('[data-reward-tab]').forEach(button=>button.onclick=()=>{rewardTab=button.dataset.rewardTab as RewardTab;renderFarmBag();dialog.querySelector(`[data-reward-tab="${rewardTab}"]`)?.scrollIntoView({block:'nearest'});});
 dialog.querySelectorAll<HTMLButtonElement>('[data-buy-decoration]').forEach(button=>button.onclick=()=>{if(farmRewards.buy(button.dataset.buyDecoration!))toast('买下了，已经布置在水井旁。点「去看看」就能找到它。');});
 dialog.querySelectorAll<HTMLButtonElement>('[data-toggle-decoration]').forEach(button=>button.onclick=()=>{farmRewards.toggle(button.dataset.toggleDecoration!);});
 dialog.querySelectorAll<HTMLButtonElement>('[data-view-decoration]').forEach(button=>button.onclick=()=>{const item=FARM_DECORATIONS.find(item=>item.id===button.dataset.viewDecoration);if(item){home();$('#toast').classList.remove('visible');farm.reveal(item.position,`${item.name} · 已经布置好了`);}});
 dialog.querySelectorAll<HTMLButtonElement>('[data-reward-project]').forEach(button=>button.onclick=()=>{farmProgress.select(button.dataset.rewardProject!);home();farm.showBoard();});
 dialog.querySelector<HTMLButtonElement>('[data-reward-home]')!.onclick=()=>home();
}
function inventory(){if(farm.isOpen||observation?.mode==='adventure'&&!observation.task&&FARM_QUESTS[observation.world_view.id]){openFarmBag();return;}const p=observation?.progress;showPanel('inventory',`${panelHeader('ADVENTURER INVENTORY','远征背包')}<div class="inventory-stats"><div><span>等级</span><strong>${1+Math.floor((p?.xp??0)/300)}</strong></div><div><span>经验</span><strong>${p?.xp??0} <small>XP</small></strong></div><div><span>金币</span><strong>${p?.coins??0}</strong></div></div><button class="text-button" data-open-journey>查看航路信标与归航者徽记</button><h3>收集的符文</h3><div class="inventory-list">${p?.inventory.length?p.inventory.map(s=>`<div>${icon('gem')}<strong>${esc(s)}</strong><span>已获得</span></div>`).join(''):'<p class="empty-state">完成挑战后，你的第一枚符文就会出现在这里。</p>'}</div><div class="setup-note">符文与经验用于冒险进度，不影响任何 Benchmark 判定。</div>`);}
async function showResults(){if(!observation||isReplay)return;try{const r=await api(`/sessions/${observation.run_id}/results`);$('#metric-cost').textContent=translateText(`$${r.metrics.cost_usd.toFixed(3)}`);const win=r.status==='FINISHED',commission=observation.mode==='adventure'&&!observation.task?FARM_QUESTS[observation.world_view.id]:undefined;showPanel('results',`${panelHeader('EXPEDITION COMPLETE',win?(commission?'今天，帮上大忙了。':'传送门，再次点亮。'):'每一步探索，都有价值。')}<div class="result-emblem ${win?'':'muted'}">${icon(win?'gem':'flag')}</div><p class="result-message">${win?(commission?esc(commission.thanks):BROWSER_LOCAL?'公会传送门已点亮。回到农场，去看看居民们还有哪些新委托。':observation.world_view.id==='guild'?'传送门恢复了能量，远征队的回声却没有回来。艾琳正在等待你，一起查明失联航路的去向。':observation.world_view.id==='arc12'?'三段拓印已经复原。把它们交给艾琳，找出失联信标的位置；门后的规则，需要你亲自探索。':'你完成了这次远征。新的世界正在传送门另一端等待。'):r.status==='FAILED'?'本次运行已达到预算限制。调整策略，开启下一场远征。':'本次运行已结束，完整行动记录已保存。'}</p><div class="challenge-meta"><span class="native-badge">${esc(r.evaluation_label)}</span><span>${r.provenance.assisted?'有人工接管或提示辅助':'无额外辅助'}</span></div><div class="result-grid"><div><span>获得经验</span><strong>${r.game_score.xp} <small>XP</small></strong></div><div><span>行动数</span><strong>${r.metrics.game_actions}</strong></div><div><span>耗时</span><strong>${formatTime(r.metrics.latency_ms)}</strong></div><div><span>模型费用</span><strong>$${r.metrics.cost_usd.toFixed(4)}</strong></div></div><p class="result-provenance">验证器 ${esc(r.provenance.evaluator_version)} · ${esc(r.provenance.model)}<br>${r.evaluation_label==='UNVERIFIED'?'源任务的本地协议结果，未认证为官方兼容成绩。':'原创冒险结果，不计入官方 Benchmark 排名。'}</p><div class="welcome-actions">${win&&!commission&&['guild','arc12'].includes(observation.world_view.id)&&!observation.task?'<button class="button primary" data-open-journey>回公会推进主线</button>':''}<button class="button" id="results-worlds">${icon('map')} ${commission?'带着谢礼回农场':'继续探索'}</button><button class="button" id="results-replay">${icon('history')} 回看远征</button><button class="icon-button" id="result-export" title="导出结果 JSON">${icon('download')}</button></div>`);$('#results-worlds').onclick=home;$('#results-replay').onclick=()=>void loadReplay(observation!.run_id);$('#result-export').onclick=()=>download(r,`${r.run_id}-result.json`);}catch(e){toast((e as Error).message);}}
async function library(){try{const runs=await api('/runs');showPanel('library',`${panelHeader('RUN LIBRARY','每一场远征，都有迹可循')}${BROWSER_LOCAL?browserSaveMarkup():''}<label class="sr-only" for="run-search">搜索运行记录</label><input id="run-search" placeholder="搜索区域、操作者或运行 ID"><div id="run-list" class="run-list"></div>`,true);
 const draw=()=>{const q=$<HTMLInputElement>('#run-search').value.toLowerCase();$('#run-list').innerHTML=localizeHTML(runs.filter((r:any)=>`${r.world} ${r.actor} ${r.run_id}`.toLowerCase().includes(q)).map((r:any)=>`<article class="run-row"><span class="run-icon">${icon(r.actor==='agent'?'robot':'user')}</span><div><strong>${esc(r.world==='guild'?'The Guild':packs.find(p=>p.id===r.world)?.zone??r.world)}</strong><small>${new Date(r.started_at).toLocaleString(formatLocale)} · ${r.actions} 步 · ${esc(r.status)}</small><small>${esc(r.run_id.slice(0,20))}…</small></div><span class="native-badge">${esc(r.evaluation_label)}</span><button class="button compact" data-replay="${r.run_id}" ${credentials[r.run_id]?'':'disabled'}>${icon('history')} 回放</button><button class="icon-button" data-export="${r.run_id}" title="导出回放" ${credentials[r.run_id]?'':'disabled'}>${icon('download')}</button></article>`).join('')||'<div class="empty-state">还没有匹配的运行记录。</div>');dialog.querySelectorAll<HTMLButtonElement>('[data-replay]').forEach(b=>b.onclick=()=>void loadReplay(b.dataset.replay!));dialog.querySelectorAll<HTMLButtonElement>('[data-export]').forEach(b=>b.onclick=async()=>{try{const r=await api(`/sessions/${b.dataset.export}/replay`,'GET',undefined,{Authorization:`Bearer ${credentials[b.dataset.export!]}`});download(r,`${b.dataset.export}-replay.json`);}catch(e){toast((e as Error).message);}});};draw();$('#run-search').oninput=draw;if(BROWSER_LOCAL)mountBrowserSave();}catch(e){toast((e as Error).message);}}
async function loadReplay(id:string){
 const ticket=++navigation,token=credentials[id];
 await walking.flush();if(ticket!==navigation)return;
 try{
  auto=false;generation++;walkGeneration++;
  const data=await api(`/sessions/${id}/replay`,'GET',undefined,{Authorization:`Bearer ${token}`});
  if(ticket!==navigation)return;
  if(!data.frames.length){toast('该运行还没有可回放事件。');return;}
  if(observation&&!isReplay&&observation.status==='RUNNING')await control('pause');
  if(ticket!==navigation)return;
  replayFrames=data.frames;isReplay=true;currentToken=token;resetArcDrafts();gridId='';replayIndex=0;frames=[];seenSeq.clear();elapsedFinal=0;farm.hide();closePanel();replayFrame();toast('回放已加载，通过继续 / 单步按钮控制播放。');
 }catch(e){if(ticket===navigation)toast((e as Error).message);}
}
async function restoreLast(requestedId?:string){
 const ticket=++navigation,id=requestedId??gameStorage.getItem('geb.lastRun');
 const token=id?credentials[id]:undefined;
 if(!id||!token){toast('此浏览器没有可恢复的会话凭据。');return;}
 await farmPause;await walking.flush();
 if(ticket!==navigation)return;
 auto=false;generation++;walkGeneration++;
 try{
  const headers={Authorization:`Bearer ${token}`};
  const [o,r,replay]=await Promise.all([api(`/sessions/${id}/observation`,'GET',undefined,headers),api(`/sessions/${id}/results`,'GET',undefined,headers),api(`/sessions/${id}/replay`,'GET',undefined,headers)]);
  if(ticket!==navigation)return;
  // Commit the credential and its observation together only after all recovery
  // reads succeed; failed or superseded requests leave the active session alone.
  currentToken=token;isReplay=false;liveSessionId=id;selectedWorld=o.world_view.id;gameStorage.setItem('geb.lastRun',id);frames=replay.frames;seenSeq=new Set(frames.map(f=>f.seq));startedAt=Date.now()-r.metrics.latency_ms;elapsedFinal=['RUNNING','PAUSED'].includes(o.status)?null:r.metrics.latency_ms;resultsShown=false;
  $('#agent-name').dataset.model=['builtin-rule-agent-v1','demonstration-baseline-v2'].includes(r.provenance.model)?'演示基线':r.provenance.model;
  farm.hide();closePanel();accept(o,[]);if(o.actor==='human'&&o.status==='PAUSED')await control('resume');if(ticket===navigation)toast(o.actor==='human'&&['RUNNING','PAUSED'].includes(o.status)?'已回到这份委托，之前的进度都在。':o.status==='RUNNING'?'已恢复上次远征。Agent 需点击继续才会执行。':'已载入上次运行。');
 }catch(e){if(ticket===navigation)toast((e as Error).message);}
}
function replayFrame(){const f=replayFrames[replayIndex];if(!f)return;
 const challenge=f.observation.challenge;
 if(challenge&&f.action?.type==='submit_answer'){
  if(challenge.kind==='arc')restoreArcSubmission(challenge,f.action.params.answer);
  if(challenge.kind==='grid'&&Array.isArray(f.action.params.answer)){const answer=f.action.params.answer as unknown[];if(answer.length===challenge.data.height&&answer.every(row=>Array.isArray(row)&&row.length===challenge.data.width&&row.every(v=>v===0||v===1))){gridId=challenge.id;grid=structuredClone(answer as number[][]);}}
 }
elapsedFinal=f.timestamp_ms-replayFrames[0].timestamp_ms;accept(f.observation,f.events,f.action);}
async function playReplay(){auto=true;const g=++generation;while(auto&&isReplay&&g===generation&&replayIndex<replayFrames.length-1){await sleep(Number($<HTMLSelectElement>('#speed').value));if(!auto||g!==generation)break;replayIndex++;replayFrame();}if(g===generation){auto=false;render();}}
function download(data:unknown,name:string){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function saveLabel(slot:SaveSlot){return slot.name||translateText(`存档 ${slot.number}`);}
async function refreshSaveLabel(){
 const slots=await listSaveSlots(),current=slots.find(slot=>slot.id===currentSaveId);
 const label=document.querySelector<HTMLElement>('[data-current-save-name]');
 if(label&&current){label.textContent=saveLabel(current);label.title=saveLabel(current);}
}
async function openSaveMenu(create=false){
 if(!BROWSER_LOCAL||changingSave)return;
 try{
  const slots=await listSaveSlots(),next=Math.max(...slots.map(slot=>slot.number))+1;
  const form=`<form id="new-save-form" class="new-save-form"><p class="modal-intro">从初始农场开始。旧存档会保留，可以随时切换回来。</p><label class="field-label" for="save-name">存档名称（可选）</label><input id="save-name" name="save-name" maxlength="80" autocomplete="off" placeholder="留空使用默认名称"><p class="save-name-hint">${esc(translateText(`默认名称：存档 ${next}`))}</p><p class="save-error" data-save-error role="alert" hidden></p><div class="welcome-actions"><button type="submit" class="button primary" data-create-save>创建并开始</button><button type="button" class="button" data-close>取消</button></div><button type="button" class="text-button" data-view-saves>查看已有存档</button></form>`;
  const list=`<p class="modal-intro">每份存档独立保存进度、金币、布置和未提交的答案。</p><div class="save-slot-list">${slots.map(slot=>`<article class="save-slot" data-save-id="${esc(slot.id)}"><div><h3 translate="no">${esc(saveLabel(slot))}</h3><small>${slot.createdAt?esc(new Date(slot.createdAt).toLocaleString(formatLocale)):'原有存档'}</small></div>${slot.id===currentSaveId?'<span class="native-badge">当前存档</span>':`<button type="button" class="button compact" data-select-save="${esc(slot.id)}">继续此存档</button>`}</article>`).join('')}</div><p class="save-error" data-save-error role="alert" hidden></p><div class="welcome-actions"><button type="button" class="button primary" data-show-new-save>新游戏</button><button type="button" class="button" data-close>关闭</button></div>`;
  showPanel('save-slots',`${panelHeader('YOUR SAVES',create?'新建存档':'游戏存档')}${create?form:list}`);
  dialog.querySelector('[data-show-new-save]')?.addEventListener('click',()=>void openSaveMenu(true));
  dialog.querySelector('[data-view-saves]')?.addEventListener('click',()=>void openSaveMenu());
  dialog.querySelector<HTMLFormElement>('#new-save-form')?.addEventListener('submit',event=>{
   event.preventDefault();const name=dialog.querySelector<HTMLInputElement>('#save-name')!.value.trim();
   void changeSave(()=>createSaveSlot(name));
  });
  dialog.querySelectorAll<HTMLButtonElement>('[data-select-save]').forEach(button=>button.onclick=()=>void changeSave(()=>selectSaveSlot(button.dataset.selectSave!)));
  dialog.querySelector<HTMLInputElement>('#save-name')?.focus();
 }catch(error){toast((error as Error).message);}
}
async function changeSave(change:()=>Promise<unknown>){
 if(changingSave)return;changingSave=true;
 const controls=[...dialog.querySelectorAll<HTMLButtonElement|HTMLInputElement>('button,input')];
 controls.forEach(control=>control.disabled=true);
 const errorMessage=dialog.querySelector<HTMLElement>('[data-save-error]')!;errorMessage.hidden=true;
 try{
  navigation++;auto=false;generation++;walkGeneration++;walking.cancel();
  if(!await walking.flush())throw new Error('当前行动尚未保存，请重试后再切换存档。');
  await flushBenchActions();await activeAction;await farmPause;await farmRecovery;
  if(observation?.status==='RUNNING'&&!isReplay){const paused=await api(`/sessions/${observation.run_id}/pause`,'POST',{});accept(paused.observation,paused.events);}
  // UI and database writes remain bound to the old slot until the reload.
  await change();location.reload();
 }catch(error){
  changingSave=false;controls.forEach(control=>control.disabled=false);
  errorMessage.textContent=translateText((error as Error).message);errorMessage.hidden=false;
 }
}
function browserSaveMarkup(){return `<div class="browser-save-tools"><p>当前存档会自动保存在这个浏览器。导出与导入仅针对当前存档，其他存档不受影响。换设备时，可以导出备份，再在新设备导入。</p><div class="welcome-actions"><button class="button compact" data-export-save>${icon('download')} 导出存档</button><button class="button compact" data-import-save>导入存档</button><input type="file" accept="application/json,.json" data-save-file hidden></div></div>`;}
async function exportLocalSave(){
 await walking.flush();await activeAction;await farmPause;
 download(await (await browserApi!).exportBrowserSave(),`geb-save-${new Date().toISOString().slice(0,10)}.json`);
 toast('存档已导出，可以保留备份或带到另一台设备。');
}
function mountBrowserSave(){
 dialog.querySelector<HTMLButtonElement>('[data-export-save]')!.onclick=()=>void exportLocalSave().catch(error=>toast(error.message));
 const input=dialog.querySelector<HTMLInputElement>('[data-save-file]')!;
 dialog.querySelector<HTMLButtonElement>('[data-import-save]')!.onclick=()=>input.click();
 input.onchange=async()=>{
  const file=input.files?.[0];if(!file)return;
  try{
   if(file.size>32*1024*1024)throw new Error('这份存档超过 32 MB，请选择较小的备份。');
   const save=JSON.parse(await file.text());
   showPanel('import-save',`${panelHeader('YOUR FARM SAVE','恢复一份存档')}<p class="modal-intro">准备导入 <strong>${esc(file.name)}</strong>。这会替换当前存档中的游戏进度、背包和布置，其他存档不受影响。</p><div class="welcome-actions"><button class="button" data-before-import>先备份当前进度</button><button class="button primary" data-confirm-import>替换存档并继续</button><button class="button" data-close>取消</button></div>`);
   dialog.querySelector<HTMLButtonElement>('[data-before-import]')!.onclick=()=>void exportLocalSave().catch(error=>toast(error.message));
   dialog.querySelector<HTMLButtonElement>('[data-confirm-import]')!.onclick=async()=>{
    const button=dialog.querySelector<HTMLButtonElement>('[data-confirm-import]')!;button.disabled=true;button.textContent=translateText('正在恢复…');
    try{await walking.flush();await activeAction;await farmPause;await farmRecovery;farm.setSavingEnabled(false);await (await browserApi!).importBrowserSave(save);location.reload();}
    catch(error){farm.setSavingEnabled(true);button.disabled=false;button.textContent=translateText('替换存档并继续');toast((error as Error).message);}
   };
  }catch(error){toast((error as Error).message);}
 };
}
function browserSettings(){
 showPanel('setup',`${panelHeader('YOUR ADVENTURE','冒险与存档')}${browserSaveMarkup()}<p class="modal-intro">十个地点都在这台设备上运行。也可以看一遍参考操作，熟悉这里的委托。</p><label class="field-label" for="local-demo-world">演示地点</label><select id="local-demo-world"><option value="guild">公会小屋</option>${packs.map(pack=>`<option value="${pack.id}" ${pack.id===selectedWorld?'selected':''}>${esc(pack.zone)}</option>`).join('')}</select><button class="button" id="local-demo-start">观看参考操作</button>`);
 mountBrowserSave();$('#local-demo-start').onclick=()=>{selectedWorld=$<HTMLSelectElement>('#local-demo-world').value;$('#agent-name').dataset.model='参考操作';void start('agent');};
}
if(BROWSER_LOCAL)window.addEventListener('geb:python-status',event=>toast((event as CustomEvent<string>).detail));
function formatTime(ms:number){const sec=Math.floor(ms/1000);return `${String(Math.floor(sec/60)).padStart(2,'0')}:${String(sec%60).padStart(2,'0')}`;}
document.querySelectorAll<HTMLButtonElement>('[data-open]').forEach(b=>b.onclick=()=>{switch(b.dataset.open){case'home':home();break;case'game':if(dialog.open)closePanel();break;case'worlds':worlds();break;case'inventory':inventory();break;case'library':void library();break;case'settings':setup();break;}});
$('#interact').onclick=interact;$('#touch-interact').onclick=interact;
document.querySelectorAll<HTMLButtonElement>('[data-move]').forEach(b=>{const [dx,dy]=b.dataset.move!.split(',').map(Number);walking.bindButton(b,dx,dy);});
$('#pause').onclick=()=>{if(isReplay){if(auto){auto=false;generation++;render();}else void playReplay();return;}if(observation?.status==='PAUSED')void control('resume');else if(auto||observation?.actor==='human')void control('pause');else void runAgent();};
$('#step').onclick=()=>{auto=false;generation++;if(isReplay){replayIndex=Math.min(replayIndex+1,replayFrames.length-1);replayFrame();}else if(observation?.status==='PAUSED'){void api(`/sessions/${observation.run_id}/resume`,'POST',{}).then(r=>{accept(r.observation,r.events);return agentStep();}).catch(e=>toast(e.message));}else void agentStep();};
$('#takeover').onclick=()=>{auto=false;generation++;void control('takeover');};$('#end-run').onclick=()=>void control('cancel');$('#log-filter').onchange=renderLog;
mountAudioControls(gameAudio);
window.addEventListener('keydown',e=>{if(farm.isOpen||e.defaultPrevented||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||arcade.isOpen||corridor.isOpen||renderer.isPaused||dialog.open||isWalkInputTarget(e.target))return;if(['e','E',' '].includes(e.key)){e.preventDefault();if(!e.repeat)void interact();}else if(e.key==='Escape'){walking.cancel();setup();}});
setInterval(()=>{$('#metric-time').textContent=translateText(formatTime(elapsedFinal??(startedAt?Date.now()-startedAt:0)));},500);
// Refresh expiry/status and cost without replacing fields while the player is editing.
setInterval(async()=>{if(arcade.isOpen||corridor.isOpen||!observation||isReplay||busy||!currentToken)return;const id=observation.run_id;try{const r=await api(`/sessions/${id}/results`);if(isReplay||observation?.run_id!==id)return;$('#metric-cost').textContent=translateText(`$${r.metrics.cost_usd.toFixed(3)}`);if(r.evidence.last_seq>observation.seq){const o=await api(`/sessions/${id}/observation`);if(!isReplay&&observation?.run_id===id)accept(o,[]);}}catch{}},4000);
render();home();
if(BROWSER_LOCAL){document.body.dataset.saveId=currentSaveId;void refreshSaveLabel().catch(error=>toast(error.message));}
void(async()=>{
 try{
  if(BROWSER_LOCAL){await (await browserApi!).browserReady();credentials=JSON.parse(gameStorage.getItem('geb.credentials')??'{}');liveSessionId=gameStorage.getItem('geb.lastRun')??'';}
  const [health,registry]=await Promise.all([api('/health'),api('/benchmarks')]);
  ready=true;arcReady=health.arc3_ready;modelConfigured=health.model_configured;modelId=health.model_id??'';packs=registry;
  farmProgress.setPacks(packs);farm.setPacks(packs,true);
  farmRecovery=farmProgress.hydrate(credentials,(id,token)=>api(`/sessions/${id}/observation`,'GET',undefined,{Authorization:`Bearer ${token}`}));
  $('#connection').textContent=translateText(BROWSER_LOCAL?'本机存档已开启':'本地核心已连接');$('#connection').classList.add('online');
  if(BROWSER_LOCAL&&'serviceWorker' in navigator&&location.port!=='5173')void navigator.serviceWorker.register(new URL('./sw.js',document.baseURI)).catch(()=>{});
 }catch(error){farm.setPacks([],false);$('#connection').textContent=translateText(BROWSER_LOCAL?'游戏加载失败':'核心未连接');$('#connection').classList.add('offline');const status=document.querySelector('#welcome-status');if(status)status.textContent=translateText(BROWSER_LOCAL?'请刷新重试，并允许此网站使用本机存储。':'未连接后端 · 请运行 cargo run -p geb-server');if(BROWSER_LOCAL)toast((error as Error).message);}
})();
