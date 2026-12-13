import { localizeHTML, translateText, formatLocale, initializeLanguage, verbatim } from './i18n';
import './style.css';
import { icon } from './icons';
import { homeMenu } from './home';
import { guildLayout } from './guild';
import { Garden } from './garden';
import { GuildMusic } from './guild-music';
import { blockedReason, directions, guidance, interactionLabel, nextTrial } from './guidance';
import { ArcadeView } from './arcade';
import { JourneyLog, type JourneyContext } from './journey';
import { CorridorView } from './corridor';
import { arcMarkup, mountArc, arcAnswer, resetArcDrafts, restoreArcSubmission } from './arc';
import { nearbyEntity, walkable, WorldRenderer } from './world';
import { drawCharacter } from './characters';
import { replayTimes } from './replay-time';
import { pages, saveKey } from './runtime';
import { PagesJourney } from './pages-journey';
import { discardDraft, loadDraft, saveDraft } from './browser-drafts';
import { TaskCatalog } from './catalog';
import type { Action, Challenge, Entity, Frame, Observation, Pack, Position, ImportedTask } from './types';

initializeLanguage();

const esc=(s:unknown)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const $=<T extends HTMLElement=HTMLElement>(s:string)=>document.querySelector<T>(s)!;
$('#app').innerHTML = localizeHTML(guildLayout);

let observation:Observation|null=null, packs:Pack[]=[], ready=false, modelConfigured=false, modelId='', busy=false, auto=false, generation=0, walkGeneration=0;
let entering = false;
let replayElapsed: number[] = [];
let liveSessionId=localStorage.getItem(saveKey('lastRun'))??'', currentToken='', selectedWorld='guild', startedAt=0, elapsedFinal:number|null=null, sound=false;
let frames:Frame[]=[], seenSeq=new Set<number>(), replayFrames:Frame[]=[], replayIndex=0, isReplay=false;
let grid:number[][]=[], gridId='', panelType='', resultsShown=false, audioContext:AudioContext|null=null;
const credentials: Record<string, string> = {};
function mergeCredentials() {
  try { Object.assign(credentials, JSON.parse(localStorage.getItem(saveKey('credentials')) ?? '{}')); }
  catch { /* A damaged index must not discard sessions already loaded. */ }
}
mergeCredentials();
if (pages) window.addEventListener('storage', event => {
  if (event.key === saveKey('credentials')) mergeCredentials();
});
const renderer=new WorldRenderer($('#world'));
const promptButton = $<HTMLButtonElement>('#interaction-prompt');
const garden = new Garden();
const music = new GuildMusic();
let musicEnabled = localStorage.getItem(saveKey('music')) !== 'false';
// Start from a play gesture, never from a menu redraw or a save lookup.
function playMusic() {
  if (musicEnabled) music.setEnabled(true);
}
let manualAdventure = false;
let pausedAt = 0;
let gardenPausedRun = '';
let openingGarden = false;
let tuckedChallenge: { run: string; id: string; answer?: string } | null = null;
try { document.documentElement.classList.toggle('quiet', localStorage.getItem(saveKey('quiet')) === 'true'); }
catch { /* The toggle also works for this visit without storage. */ }
const dialog=$<HTMLDialogElement>('#panel');let dialogFocus:HTMLElement|null=null;
const runDetails = $<HTMLDialogElement>('#run-details');
$('#open-details').onclick = () => {
  stopWalking();
  $('#details-quest').textContent = $('#quest-title').textContent;
  $('#details-description').textContent = $('#quest-description').textContent;
  runDetails.showModal();
};
$('#close-details').onclick = () => runDetails.close();
runDetails.onclick = event => {
  if (event.target !== runDetails) return;
  const bounds = runDetails.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom) runDetails.close();
};
const journalHooks = {
  credentials: () => credentials,
  show: (html:string) => showPanel('journey',html,true),
  start: (world:string) => { selectedWorld=world; return start('human'); },
  resume: (id:string) => void restoreLast(id),
};
const journey = pages ? new PagesJourney(journalHooks)
  : new JourneyLog({...journalHooks, enter:context=>void openCorridor(context),error:toast});
const corridor=new CorridorView({chamber:(context,game,host)=>arcade.open(context,game,host,context=>corridor.updateFieldwork(context)),close:story=>{if(story)void journey.open();else home();}});
const arcade=new ArcadeView(story=>{if(corridor.isOpen)void corridor.resume();else if(story)void journey.open();else worlds();});
async function openCorridor(context?:JourneyContext){auto=false;generation++;stopWalking();if(observation?.status==='RUNNING'&&!isReplay)await control('pause');closePanel();await corridor.open(context);}
async function openArcade(context:JourneyContext|null=null){auto=false;generation++;stopWalking();if(observation?.status==='RUNNING'&&!isReplay)await control('pause');closePanel();await arcade.open(context);}
document.addEventListener('click',e=>{if((e.target as HTMLElement).closest('[data-open-arc]'))void openArcade();if((e.target as HTMLElement).closest('[data-open-journey]'))void journey.open();if((e.target as HTMLElement).closest('[data-open-corridor]'))void openCorridor();});
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
let toastTimer: number | undefined;
function toast(message: string) {
  const notice = $('#toast');
  // A modal is in the browser's top layer, above even fixed page notifications.
  const host = dialog.open ? dialog : runDetails.open ? runDetails : $('#app');
  if (notice.parentElement !== host) host.append(notice);
  notice.textContent = translateText(message);
  notice.classList.add('visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => notice.classList.remove('visible'), 4500);
}
function beep(success=true){if(!sound)return;audioContext??=new AudioContext();void audioContext.resume();const o=audioContext.createOscillator(),g=audioContext.createGain();o.type='sine';o.frequency.setValueAtTime(success?523:220,audioContext.currentTime);o.frequency.setValueAtTime(success?784:180,audioContext.currentTime+.10);g.gain.setValueAtTime(.045,audioContext.currentTime);g.gain.exponentialRampToValueAtTime(.001,audioContext.currentTime+.32);o.connect(g);g.connect(audioContext.destination);o.start();o.stop(audioContext.currentTime+.33);}
async function api(path:string,method='GET',body?:unknown,extra:Record<string,string>={}){
 if (pages) {
   const { browserRequest } = await import('./browser-api');
   return browserRequest(path,method,body,{Authorization:`Bearer ${currentToken}`,...extra});
 }
 const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),60000);
 try{const r=await fetch(`/api/v1${path}`,{method,signal:controller.signal,headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(currentToken?{Authorization:`Bearer ${currentToken}`} :{}),...extra},body:body===undefined?undefined:JSON.stringify(body)});const data=await r.json();if(!r.ok){const error=new Error(data.error?.message??`请求失败 (${r.status})`);Object.assign(error,{status:r.status});throw error;}return data;}finally{clearTimeout(timeout);}
}
let resizeLibrary: (() => void) | undefined;
window.addEventListener('resize', () => resizeLibrary?.());
function showPanel(type: string, html: string, wide = false) {
  resizeLibrary = undefined;
  if (runDetails.open) runDetails.close();
  if (['setup', 'worlds', 'library', 'inventory', 'home', 'journey', 'garden'].includes(type)) {
    auto = false;
    generation++;
    stopWalking();
  }
  if (type !== panelType) dialog.scrollTop = 0;
  if (panelType === 'home' && type !== 'home') dialog.dataset.fromHome = 'true';
  if (type === 'home' || !dialog.open) delete dialog.dataset.fromHome;
  renderer.suspended = type === 'home' || type === 'garden' || !!dialog.dataset.fromHome;
  panelType = type;
  dialog.dataset.panel = type;
  dialog.classList.toggle('wide', wide);
  $('#panel-content').innerHTML = localizeHTML(html);
  const heading = dialog.querySelector('h2');
  if (heading) {
    heading.id ||= 'panel-title';
    dialog.setAttribute('aria-labelledby', heading.id);
  } else dialog.removeAttribute('aria-labelledby');
  if (!dialog.open) {
    dialogFocus = document.activeElement as HTMLElement;
    dialog.showModal();
  }
  if (type === 'dialogue') {
    const portrait = document.createElement('canvas');
    portrait.width = portrait.height = 32;
    portrait.className = 'mentor-portrait';
    portrait.setAttribute('aria-hidden', 'true');
    drawCharacter(portrait.getContext('2d')!, 16, 22, 'mentor', 'down', 0, false, true);
    dialog.querySelector('.modal-heading')!.prepend(portrait);
  }
  dialog.querySelector<HTMLElement>('[autofocus]')?.focus({ preventScroll: true });
}
function closePanel() {
  resizeLibrary = undefined;
  dialog.close();
  // The main navigation takes over when leaving the full-screen menu.
  // Detach the old shortcuts along with their focus and click handlers.
  if (panelType === 'home') $('#panel-content').replaceChildren();
  panelType = '';
  renderer.suspended = false;
  if (dialogFocus?.isConnected) dialogFocus.focus();
  else $('#world').focus();
}
const panelHeader=(eyebrow:string,title:string)=>`<div class="modal-heading"><div><div class="eyebrow">${eyebrow}</div><h2>${title}</h2></div><button class="icon-button" data-close aria-label="关闭">${icon('close')}</button></div>`;
function dismissPanel() {
  if (panelType === 'home' && !observation) return;
  if (panelType === 'garden') {
    refreshGarden();
    const resume = gardenPausedRun && gardenPausedRun === observation?.run_id && !dialog.dataset.fromHome;
    gardenPausedRun = '';
    if (resume && observation?.status === 'PAUSED') void control('resume');
  }
  if (panelType === 'challenge' && observation?.challenge && observation.actor === 'human' && !isReplay) {
    const value = new FormData($<HTMLFormElement>('#challenge-form')).get('answer');
    tuckedChallenge = { run: observation.run_id, id: observation.challenge.id, answer: value?.toString() };
  }
  if (dialog.dataset.fromHome) home();
  else closePanel();
}

dialog.addEventListener('click', e => {
  if ((e.target as Element).closest('[data-close]')) dismissPanel();
  else if (e.target === dialog) {
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dismissPanel();
  }
});
dialog.addEventListener('cancel', e => {
  e.preventDefault();
  dismissPanel();
});

function home() {
  showPanel('home', homeMenu({
    connected: ready,
    offline: $('#connection').classList.contains('offline'),
    canResume: Boolean(liveSessionId && credentials[liveSessionId] && (!pages || ready)),
    tasks: packs.reduce((sum, pack) => sum + pack.imported_tasks, 0).toLocaleString(formatLocale),
    environments: packs.find(pack => pack.id === 'arc3')?.interactive_tasks ?? 0,
  }));
  syncSoundControls();
  syncQuietControls();
  if (pages) {
    $('[data-open-maze]').onclick = () => confirmZone('arc3');
    $('#open-handbook').onclick = () => showPanel('handbook', `
      ${panelHeader('THE GUILD','冒险手册')}
      <p class="challenge-prompt">点地图上的导师艾琳接受委托。跟随金色标记收集三枚符文，最后点亮传送门。</p>
      <p class="challenge-prompt">点击目标可以自动走近。也可以用方向键或 WASD 移动，按 E 交互。</p>
      <p class="challenge-prompt">按住 Shift 再按方向键或 WASD 可以原地转身。触屏上长按方向按钮即可。</p>
      <p class="challenge-prompt">打开地图探索十个区域，或到溪畔花园转动水渠。月亮按钮可以减少动态。</p>
      <div class="setup-note">进度自动保存在当前浏览器。清除网站数据会删除存档。</div>`);
  } else $('#open-benchmarks').onclick = () => taskCatalog();
  $('#open-worlds').onclick = worlds;
  $('#start-human').onclick = () => { selectedWorld = 'guild'; void start('human'); };
  $('#start-agent').onclick = () => { selectedWorld = 'guild'; setup(); };
  $('#open-history').onclick = () => void library();
  $('.welcome [data-open-garden]').onclick = openGarden;
  dialog.querySelector('#resume-last')?.addEventListener('click', () => void restoreLast());
}

function refreshGarden() {
  $('.garden-link').innerHTML = garden.card();
  renderer.garden = { blooms: garden.blooms, favorite: garden.favorite };
}

async function openGarden() {
  playMusic();
  if (busy || openingGarden || panelType === 'garden') return;
  const origin = panelType;
  gardenPausedRun = '';
  if (manualAdventure && !isReplay && observation?.status === 'RUNNING') {
    const run = observation.run_id;
    openingGarden = true;
    const paused = await control('pause');
    openingGarden = false;
    if (!paused || panelType !== origin || observation.run_id !== run) return;
    gardenPausedRun = run;
  }
  showPanel('garden', '<div id="garden"></div>', true);
  garden.mount($('#garden'), () => beep());
  dialog.setAttribute('aria-labelledby', 'garden-title');
  dialog.querySelector<HTMLElement>('[data-size][aria-pressed="true"]')?.focus({ preventScroll: true });
}

function syncQuietControls() {
  const quiet = document.documentElement.classList.contains('quiet');
  document.querySelectorAll<HTMLButtonElement>('[data-quiet]').forEach(button => {
    button.setAttribute('aria-pressed', String(quiet));
    button.title = translateText(quiet ? '关闭静谧模式' : '静谧模式 · 柔和色彩，减少动态');
    button.onclick = () => {
      document.documentElement.classList.toggle('quiet', !quiet);
      try { localStorage.setItem(saveKey('quiet'), String(!quiet)); } catch { /* Session only. */ }
      syncQuietControls();
      toast(quiet ? '已恢复标准画面' : '静谧模式已开启 · 柔和色彩，减少动态');
    };
  });
}

function syncAdventureControls(o: Observation | null) {
  const personal = manualAdventure && !isReplay;
  const playing = o?.actor === 'human' && !isReplay;
  $('.agent-panel').hidden = !isReplay && o?.actor !== 'agent';
  $('#clock-pause').hidden = !playing || !['RUNNING', 'PAUSED'].includes(o.status);
  const paused = o?.status === 'PAUSED';
  const button = $<HTMLButtonElement>('#clock-pause');
  button.title = translateText(paused ? '继续远征' : '暂停远征');
  button.setAttribute('aria-label', button.title);
  button.innerHTML = icon(paused ? 'play' : 'pause');
  button.disabled = busy;
  $('.garden-link').hidden = !personal;
  renderer.onGarden = personal ? openGarden : null;
}

const resumable = (status: string) => status === 'RUNNING' || status === 'PAUSED';

// The hosted game keeps independent human adventures. Switching regions
// pauses the previous clock; server runs and automated demos retain their limits.
async function leaveCurrentRun() {
  const id = liveSessionId;
  if (!id || !credentials[id]) return;
  const auth = {Authorization: `Bearer ${credentials[id]}`};
  try {
    const current: Observation = await api(`/sessions/${id}/observation`, 'GET', undefined, auth);
    if (!resumable(current.status)) return;
    const keep = pages && current.actor === 'human' && current.mode === 'adventure';
    if (keep && current.status === 'PAUSED') return;
    const result = await api(`/sessions/${id}/${keep ? 'pause' : 'cancel'}`, 'POST', {}, auth);
    if (pages) journey.observe(result.observation);
  } catch (error) {
    if ((error as {status?:number}).status !== 404) throw error;
  }
}

async function start(actor:string,options:Record<string,unknown>={}){
 if (entering) return;
 if(!ready){toast(pages ? '正在加载游戏…' : '游戏服务尚未连接，请先启动 Rust 后端。');return;}
 playMusic();
 entering = true;
 dialog.setAttribute('aria-busy', 'true');
 generation++;stopWalking();auto=false;
 try{
  await leaveCurrentRun();
  const v=await api('/sessions','POST',{actor,world:selectedWorld,mode:'adventure',model:'builtin',seed:42,max_actions:200,max_seconds:1800,max_cost_usd:1,...options});
  isReplay = false;
  if (pages) mergeCredentials();
  liveSessionId=v.run_id;currentToken=v.token;credentials[v.run_id]=v.token;localStorage.setItem(saveKey('credentials'),JSON.stringify(credentials));localStorage.setItem(saveKey('lastRun'),v.run_id);
  manualAdventure = actor === 'human' && !v.observation.task && v.observation.mode === 'adventure';
  pausedAt = 0;
  frames=[];seenSeq.clear();startedAt=Date.now();elapsedFinal=null;resultsShown=false;gridId='';resetArcDrafts();closePanel();accept(v.observation,[]);if(actor==='agent')void runAgent();
 }catch(e){toast((e as Error).message);}
 finally { entering = false; dialog.removeAttribute('aria-busy'); }
}
function accept(o:Observation,events:Frame['events'],action:Action|null=null){
 if (!isReplay && manualAdventure) {
   if (o.status === 'PAUSED') pausedAt ||= Date.now();
   else if (pausedAt) { startedAt += Date.now() - pausedAt; pausedAt = 0; }
 }
 if (!isReplay && pages && !resumable(o.status) && o.run_id === liveSessionId) liveSessionId = '';
 if (!isReplay && !entering && observation?.run_id === o.run_id && observation.challenge &&
     (observation.challenge.id !== o.challenge?.id || !resumable(o.status))) {
   gridId = '';
   if (pages) discardDraft(o.run_id);
 }
 if (isReplay || tuckedChallenge?.run !== o.run_id || tuckedChallenge.id !== o.challenge?.id) tuckedChallenge = null;
 observation=o;if(!isReplay)journey.observe(o);renderer.set(o);
 if (isReplay && o.actor === 'human' && action?.type === 'interact') {
   const target = o.world_view.entities.find(e => e.id === action.params.entity_id);
   if (target) renderer.face(target.position);
 }
 if(!seenSeq.has(o.seq)){seenSeq.add(o.seq);frames.push({seq:o.seq,timestamp_ms:Date.now(),observation:o,events,action});if(events.some(e=>e.kind==='challenge.finished'||e.kind==='run.finished'))beep();}
 render();
 if(!isReplay&&o.actor==='human'&&events.some(e=>e.kind==='quest.started')){showPanel('dialogue',`${panelHeader('THE GUILD · QUEST','公会导师 · 艾琳')}<p class="challenge-prompt">${esc(o.message)}</p><button id="accept-quest" class="button primary full" autofocus>接受委托</button>`);$('#accept-quest').onclick=()=>{closePanel();$('#world').focus();};}
}
function interactionTarget(o: Observation) {
  return nearbyEntity(o.world_view, e => !blockedReason(o, e));
}
function syncGuidance() {
  const o = observation;
  const target = o?.actor === 'human' && o.status === 'RUNNING' && !isReplay && renderer.route.length <= 1
    ? interactionTarget(o) : undefined;
  const label = o && target ? interactionLabel(o, target) : '';
  renderer.destination = guidance(o, isReplay, target);
  const text = translateText(label);
  const caption = promptButton.querySelector('span')!;
  if (caption.textContent !== text) caption.textContent = text;
  renderer.positionPrompt(promptButton, label ? target : undefined);
}
function render(){
 const o=observation;$('.provenance-note p').innerHTML=localizeHTML(o?.task?'<strong>源任务 · 本地验证</strong><br>保留来源版本与 Worker 证据。UNVERIFIED 不代表官方兼容成绩。':'<strong>探索，不止于分数。</strong><br>当前为 GEB 原创冒险。官方 Benchmark 与游戏奖励独立记录。');const required=o?o.world_view.entities.filter(e=>e.challenge_id).length:3;const chain=o?.world_view.quest_order??[];const done=o?.progress.completed.length??0;
 $('#world-title').textContent=translateText(o?.world_view.name??'The Guild');
 const inGuild = !o || o.world_view.id === 'guild';
 const area = inGuild ? '暮星庭院' : o.world_view.area || '远征营地';
 $('.game-toolbar').classList.toggle('in-guild', inGuild);
 $('#map-area').textContent=translateText(area);
 $('.quest-kicker').textContent=translateText(chain.length?'REGIONAL EXPEDITION':o?.task?'SOURCE TASK':'CHAPTER 01');
 $('.location-label .small-muted').hidden = !chain.length;
 $('.location-label .small-muted').textContent = translateText('/ EXPEDITION');
 $('#world-subtitle').hidden = !o?.task;
 $('#world-subtitle').textContent = o?.task ? translateText(`源任务 · ${o.task.provenance.split} · UNVERIFIED`) : '';
 $('#world').setAttribute('aria-label',translateText(`16 × 12 ${area}地图。使用方向键移动，E 键交互；也可点击目标或任务列表自动走近。`));
 $('#mode-tag').textContent=translateText(isReplay?'REPLAY':o?`${o.actor.toUpperCase()} · ${o.mode.toUpperCase()}`:'ADVENTURE');$('#rune-count').textContent=translateText(`${done} / ${required}`);
 $('#coordinates').textContent=translateText(`${String(o?.world_view.player.x??7).padStart(2,'0')} : ${String(o?.world_view.player.y??9).padStart(2,'0')}`);
 const portal=o?.progress.portal_open;$('#quest-title').textContent=translateText(o?.task?verbatim(o.task.title):chain.length?(o?.world_view.id==='arc12'?'复原失联航路的拓印':`${o?.world_view.area} · 三阶段试炼`):o?.world_view.id==='guild'||!o?'重启公会传送门':packs.find(p=>p.id===o?.world_view.id)?.challenge_title??'区域试炼');
 $('#quest-description').textContent=translateText(o?.task?'完成源任务，获取独立 Worker 的验证记录，再激活传送门。':chain.length?(o?.world_view.id==='arc12'?'从示例中复原三段拓印，激活传送门后回主线日志交给艾琳。拓印将标出未知迷宫的入口。':'依次完成三处试炼，收集符文，点亮本区域的传送门。'):o?.world_view.id==='guild'||!o?'收集散落的三枚能量符文，让沉睡的传送门再次苏醒。':'与导师交谈，完成本区域的原创练习，然后激活传送门。');
 $('#quest-progress-label').textContent=translateText(`${done+(portal?1:0)} / ${required+1}`);$('#quest-progress-bar').style.width=`${(done+(portal?1:0))/(required+1)*100}%`;
 syncGuidance();
 syncAdventureControls(o);
 $('#agent-name').textContent=translateText(isReplay?'运行回放':o?.actor==='agent'?$('#agent-name').dataset.model??'本地规则 Agent':o?.actor==='human'?'人类冒险者':'你的冒险者');
 $('#agent-detail').textContent=translateText(isReplay?`第 ${replayIndex+1} / ${replayFrames.length} 帧`:o?.actor==='agent'?'仅使用公开 Observation / Action 接口':o?.actor==='human'?'键盘、鼠标或触控操作':'人类与 Agent，共享同一个世界');
 $('#agent-status').textContent=translateText(isReplay?`正在回看 · 序号 ${o?.seq}`:o?.status==='FINISHED'?'远征完成 · 传送门已点亮':o?.status==='PAUSED'?'已暂停，世界等待你的下一步':o?.status==='FAILED'?'预算已耗尽 · 本次运行结束':o?.status==='CANCELLED'?'本次运行已结束':busy?'正在执行动作…':auto?'正在探索 · 实时记录每一步':o?.actor==='agent'?'Agent 待命 · 点击继续或单步':o?'等待你的下一步行动':'选择一种方式，开启远征');
 $('#metric-actions').innerHTML=localizeHTML(`${o?.remaining_budget.actions??0} <small>/ ${o?.remaining_budget.max_actions??200}</small>`);
 const canControl = !!o && resumable(o.status);
 const atEnd = isReplay && replayIndex >= replayFrames.length - 1;
 const playing = auto || (!isReplay && o?.status === 'RUNNING' && o.actor === 'human');
 const pause = $<HTMLButtonElement>('#pause');
 pause.disabled = isReplay ? replayFrames.length < 2 : !canControl;
 $<HTMLButtonElement>('#step').disabled = busy || (isReplay ? atEnd : !canControl || o?.actor !== 'agent');
 const playbackLabel = atEnd ? '重新播放' : playing ? '暂停' : '继续';
 pause.innerHTML = icon(playing && !atEnd ? 'pause' : 'play') + translateText(playbackLabel);
 $('#takeover').hidden=!o||o.actor!=='agent'||isReplay||!canControl;$('#end-run').hidden=!canControl||isReplay;
 renderLog();
 if(o?.challenge){if(!tuckedChallenge && (panelType===''||panelType==='challenge'))challengePanel(o.challenge);}
 else if(panelType==='challenge')closePanel();
 if(o&&!['RUNNING','PAUSED'].includes(o.status)&&!isReplay){auto=false;elapsedFinal??=Date.now()-startedAt;if(!resultsShown){resultsShown=true;void showResults();}}
}
function renderLog(){const filter=$<HTMLSelectElement>('#log-filter').value;const entries=frames.flatMap(f=>f.events.map(e=>({...e,seq:f.seq,action:f.action}))).filter(e=>filter==='all'||e.kind.startsWith(filter));$('#event-count').textContent=translateText(String(entries.length));$('#event-log').innerHTML=localizeHTML(entries.length?entries.slice(-30).reverse().map(e=>`<div class="log-row"><span class="log-seq">${String(e.seq).padStart(3,'0')}</span><span class="log-symbol ${e.kind.includes('finished')?'success':''}">${icon(e.kind.includes('challenge')?'gem':e.kind.includes('quest')?'flag':'compass')}</span><div><span class="log-type">${esc(e.kind)}</span><p>${esc(e.message)}</p>${e.action?.type==='submit_answer'&&['challenge.finished','challenge.failed'].includes(e.kind)?`<details class="submission-details"><summary>提交内容</summary><pre>${esc(JSON.stringify(e.action.params.answer,null,2))}</pre></details>`:''}</div></div>`).join(''):'<div class="log-empty">冒险尚未开始。每一步行动都会在这里留下记录。</div>');}
async function act(action:Action){
 if(busy||entering||!observation||isReplay||observation.status!=='RUNNING')return false;
 if (action.type === 'move' && observation.challenge) { resumeChallenge(); return false; }
 if(observation.actor!=='human'){toast('当前由 Agent 操作，可在检查点接管。');return false;}
 const {run_id: id, seq} = observation;
 const current = () => !isReplay && !entering && observation?.run_id === id;
 busy = true;
 try {
   const r = await api(`/sessions/${id}/actions`, 'POST', {observation_seq: seq, action}, {'Idempotency-Key': crypto.randomUUID()});
   if (!current() || observation.seq > r.observation.seq) return false;
   $('#toast').classList.remove('visible');
   accept(r.observation, r.events, action);
   return true;
 } catch (e) {
   if (!current() || observation.seq !== seq) return false;
   toast((e as Error).message);
   beep(false);
   try {
     const updated = await api(`/sessions/${id}/observation`);
     if (current() && updated.seq > observation.seq) accept(updated, []);
   } catch { /* Keep the last confirmed frame until the next refresh. */ }
   return false;
 } finally {
   busy = false;
   render();
 }
}
async function agentStep(){if(busy||!observation||isReplay)return;busy=true;render();const id=observation.run_id;try{const r=await api(`/sessions/${id}/agent-step`,'POST',{});if(observation?.run_id===id)accept(r.observation,r.events);}catch(e){auto=false;toast((e as Error).message);}finally{busy=false;render();}}
async function runAgent(){auto=true;const g=++generation;render();while(auto&&g===generation&&observation?.status==='RUNNING'&&!isReplay){await agentStep();await sleep(Number($<HTMLSelectElement>('#speed').value));}if(g===generation){auto=false;render();}}
async function control(op: string) {
  if (!observation || isReplay) return false;
  const id = observation.run_id;
  try {
    if (op === 'pause' || op === 'cancel') {
      auto = false;
      generation++;
      stopWalking();
    }
    const r = await api(`/sessions/${id}/${op}`, 'POST', {});
    if (isReplay || observation.run_id !== id || r.observation.seq < observation.seq) return false;
    accept(r.observation, r.events);
    if (op === 'resume' && observation.actor === 'agent') void runAgent();
    return true;
  } catch (e) {
    toast((e as Error).message);
    return false;
  }
}
function pathTo(target:Position,adjacent=false):Position[]{
 if(!observation)return [];const w=observation.world_view;const queue:{p:Position;path:Position[]}[]=[{p:w.player,path:[]}];const seen=new Set<string>();
 while(queue.length){const {p,path}=queue.shift()!;if(Math.abs(p.x-target.x)+Math.abs(p.y-target.y)<=(adjacent?1:0))return path;
  for (const [dx,dy] of [[0,-1],[-1,0],[1,0],[0,1]]) {
    const n = {x:p.x+dx, y:p.y+dy}, key = `${n.x},${n.y}`;
    if (seen.has(key) || !walkable(w, n.x, n.y)) continue;
    seen.add(key);
    queue.push({p:n, path:[...path,n]});
  }
 }return [];
}
function stopWalking() {
  walkGeneration++;
  renderer.route = [];
}
function askMentor(o: Observation) {
  const next = nextTrial(o);
  showPanel('dialogue', `${panelHeader('THE GUILD · QUEST','公会导师 · 艾琳')}
    <p class="challenge-prompt">${esc(directions(o, next))}</p>
    <button class="button primary full" id="mentor-guide" autofocus>带我去</button>`);
  $('#mentor-guide').onclick = () => {
    closePanel();
    renderer.onEntity(next?.id ?? 'guild_portal');
  };
}
async function walk(target: Position, entity?: Entity) {
  const o = observation;
  if (!o || o.actor !== 'human' || isReplay || busy || o.status !== 'RUNNING') return;
  if (o.challenge) { resumeChallenge(); return; }
  stopWalking();
  const reason = entity && blockedReason(o, entity);
  if (reason) { toast(reason); return; }
  const ticket = walkGeneration;
  const path = pathTo(target, !!entity);
  const player = o.world_view.player;
  if (!path.length && Math.abs(player.x - target.x) + Math.abs(player.y - target.y) > (entity ? 1 : 0)) {
    toast('这块地形无法到达。');
    return;
  }
  try {
    renderer.route = [...path];
    for (const p of path) {
      if (ticket !== walkGeneration || observation?.status !== 'RUNNING') return;
      const before = observation.world_view.player;
      if (!await act({ type:'move', params:{ dx:p.x-before.x, dy:p.y-before.y } })) return;
      if (ticket !== walkGeneration) return;
      renderer.route.shift();
      await sleep(110);
    }
    if (entity && ticket === walkGeneration && observation?.run_id === o.run_id && observation.status === 'RUNNING') {
      renderer.face(entity.position);
      if (entity.kind === 'mentor' && observation.progress.quest_started) askMentor(observation);
      else await act({ type:'interact', params:{ entity_id:entity.id } });
    }
  } finally {
    if (ticket === walkGeneration) renderer.route = [];
    // A cancelled walk can also leave us beside an objective.
    syncGuidance();
  }
}

function resumeChallenge() {
  const o = observation;
  if (!o?.challenge || isReplay || o.actor !== 'human') return;
  const draft = tuckedChallenge?.answer;
  tuckedChallenge = null;
  challengePanel(o.challenge);
  if (draft !== undefined) restoreAnswer(draft);
}

function restoreAnswer(value: string) {
  dialog.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[name=answer]').forEach(input => {
    if (input instanceof HTMLInputElement && input.type === 'radio') input.checked = input.value === value;
    else input.value = value;
  });
}

function interact() {
  if (!observation) { home(); return; }
  if (observation.status === 'PAUSED' && observation.actor === 'human' && !isReplay) { void control('resume'); return; }
  if (observation.challenge) { resumeChallenge(); return; }
  const target = interactionTarget(observation) ?? nearbyEntity(observation.world_view);
  if (target) void walk(target.position, target);
  else toast('先走近 NPC 或机关，再按 E 交互。');
}
renderer.onEntity = id => {
  const entity = observation?.world_view.entities.find(e => e.id === id);
  if (entity) void walk(entity.position, entity);
  else if (!observation) home();
};
renderer.onTile = p => { if (!observation) home(); else void walk(p); };
function gridHtml(matrix:number[][],editable=false){return `<div class="pixel-grid" style="--cols:${matrix[0].length}">${matrix.flatMap((row,y)=>row.map((v,x)=>editable?`<button type="button" class="grid-cell color-${v}" data-cell="${x},${y}" aria-label="第 ${y+1} 行第 ${x+1} 列" aria-pressed="${v===1}"></button>`:`<span class="grid-cell color-${v}"></span>`)).join('')}</div>`;}
function mazeMarkup(c: Challenge, readOnly: boolean) {
 const [playerX, playerY] = c.state.position;
 const [exitX, exitY] = c.data.goal;
 const visited = new Set(c.state.visited.map(([x, y]: number[]) => `${x},${y}`));
 const cells = c.data.map.flatMap((row: number[], y: number) => row.map((wall, x) => {
   const player = playerX === x && playerY === y;
   const goal = exitX === x && exitY === y;
   const classes = [wall && 'wall', player && 'player', goal && 'goal', visited.has(`${x},${y}`) && 'visited'];
   return `<span class="maze-cell ${classes.filter(Boolean).join(' ')}">${goal ? icon(player ? 'check' : 'gem') : ''}</span>`;
 })).join('');
 const directions = [['up','上'], ['left','左'], ['down','下'], ['right','右']];
 return `<div class="maze-board">
    <div class="maze">${cells}</div>
    <div class="maze-controls">${directions.map(([direction, label]) =>
      `<button type="button" class="button compact" data-navigate="${direction}" aria-label="${label}" ${readOnly ? 'disabled' : ''}>${icon('chevron')}</button>`
    ).join('')}</div>
  </div>`;
}
function challengePanel(c:Challenge){
 const readOnly=isReplay||observation?.actor!=='human'||observation.status!=='RUNNING';
 // A restored run may render once while paused, before its controls are enabled.
 const draftRun = pages && !isReplay && observation?.actor === 'human' && c.evaluation_label === 'GEB_NATIVE' ? observation.run_id : '';
 const draft = draftRun ? loadDraft(draftRun, c) : undefined;
 if (c.kind === 'grid' && gridId !== c.id) {
   gridId = c.id;
   grid = Array.isArray(draft) ? draft : Array.from({length:c.data.height}, () => Array(c.data.width).fill(0));
 }
 // Preserve user edits when a failed request updates the same challenge.
 const form = panelType === 'challenge' ? dialog.querySelector<HTMLFormElement>('#challenge-form') : null;
 const previous = form ? new FormData(form).get('answer') : null;
 const initial = observation?.message === `开始挑战：${c.title}`;
 let body='';
 if(c.kind==='arc'){body=arcMarkup(c,readOnly);}
 else if(c.kind==='number'||c.kind==='text'){body=`${c.data.expression?`<div class="math-expression" translate="no">${esc(c.data.expression)}</div>`:''}${c.data.code?`<pre class="code-block">${esc(c.data.code)}</pre>`:''}${c.data.documents?`<div class="documents" ${c.evaluation_label==='GEB_NATIVE'?'':'translate="no"'}>${c.data.documents.map((d:any)=>`<article><h3>${esc(d.title)}</h3><p>${esc(d.text)}</p></article>`).join('')}</div>`:''}<label class="field-label" for="answer-input">${c.pack==='math'&&c.evaluation_label!=='GEB_NATIVE'?'最终答案（可填写 LaTeX）':c.kind==='number'?'你的答案':'依据记录填写答案'}</label><div class="answer-wrap"><input id="answer-input" name="answer" autocomplete="off" ${c.kind==='number'?'inputmode="decimal"':''} placeholder="在这里填写答案" ${readOnly?'disabled':''} autofocus>${c.data.unit?`<span>${esc(c.data.unit)}</span>`:''}</div>`;}
 else if(c.kind==='grid'){body=`<div class="grid-example"><span>观察示例</span><div><div><small>输入</small>${gridHtml(c.data.examples[0].input)}</div><span class="grid-equals">⟷</span><div><small>输出</small>${gridHtml(c.data.examples[0].output)}</div></div></div><div class="grid-workspace"><div><h3>输入图案</h3>${gridHtml(c.data.input)}</div><div><h3>你的输出 <small>点击格子填色</small></h3>${gridHtml(grid,!readOnly)}</div></div>`;}
 else if(c.kind==='switches'){body=`<div class="device-screen"><div class="device-header"><span>GUILD SYSTEM CONTROL</span><span class="tiny-tag">原创设备</span></div>${c.data.switches.map((s:any)=>`<div class="device-row"><span class="device-number">${icon('settings')}</span><div><strong>${esc(s.name)}</strong><small>${esc(s.description)}</small></div><button type="button" class="switch ${c.state[s.id]?'on':''}" data-switch="${s.id}" role="switch" aria-checked="${!!c.state[s.id]}" aria-label="${s.name}" ${readOnly?'disabled':''}><span></span></button></div>`).join('')}</div>`;}
 else if(c.kind==='choice'){body=`<pre class="code-block">${esc(c.data.code)}</pre><div class="choices">${c.data.options.map((v:any)=>`<label><input type="radio" name="answer" value="${esc(v.id)}" ${readOnly?'disabled':''} required><code>${esc(v.text)}</code></label>`).join('')}</div>`;}
 else if(c.kind==='tool'){body=`<pre class="code-block">${esc(JSON.stringify(c.data.schema,null,2))}</pre><label class="field-label" for="tool-json">工具调用 JSON</label><textarea id="tool-json" name="answer" rows="7" spellcheck="false" ${readOnly?'disabled':''}>${esc(JSON.stringify(c.data.template,null,2))}</textarea>`;}
 else if(c.kind==='browser'){body=`<div class="shop-header">THE WEB BAZAAR <span>远征补给商店</span></div><div class="product-grid">${c.data.products.map((p:any)=>`<article class="product">${icon('bag')}<h3>${esc(p.name)}</h3><p>${p.capacity} L <span>◈ ${p.price}</span></p><button type="button" class="button compact ${c.state.cart.includes(p.id)?'selected':''}" data-product="${p.id}" ${readOnly||c.state.cart.includes(p.id)?'disabled':''}>${c.state.cart.includes(p.id)?'已加入':'加入清单'}</button></article>`).join('')}</div><button type="button" class="text-button" id="clear-cart" ${readOnly?'disabled':''}>清空清单 (${c.state.cart.length})</button>`;}
 else if(c.kind==='exploration') body = mazeMarkup(c, readOnly);
 let feedback = initial ? '' : observation?.message;
 if (c.kind === 'exploration' && !readOnly && (initial || feedback === '机关位置已更新')) {
   const [x, y] = c.state.position;
   feedback = x === c.data.goal[0] && y === c.data.goal[1]
     ? '已抵达出口，点击验证答案。' : '用方向键、WASD 或屏幕上的箭头移动。';
 }
 showPanel('challenge',`${panelHeader(`${esc(c.pack.toUpperCase())} · ${c.evaluation_label==='GEB_NATIVE'?'ORIGINAL QUEST':'IMPORTED TASK'}`,(c.evaluation_label==='GEB_NATIVE'?esc(c.title):`<span translate="no">${esc(c.title)}</span>`))}<div class="challenge-meta"><span class="native-badge">${esc(c.evaluation_label)}</span><span>尝试 ${c.attempts} 次</span>${readOnly?'<span class="tiny-tag">只读观察</span>':''}</div><p class="challenge-prompt" ${c.evaluation_label==='GEB_NATIVE'?'':'translate="no"'}>${esc(c.prompt)}</p><form id="challenge-form">${typeof c.data.evaluator_note==='string'?`<p class="setup-note">${esc(c.data.evaluator_note)}</p>`:''}${body}<div class="challenge-feedback" role="status" ${feedback ? '' : 'hidden'}>${esc(feedback)}</div><div class="challenge-footer">${!isReplay&&observation?.actor==='agent'?'<button type="button" class="text-button" id="challenge-pause">'+(observation.status==='PAUSED'?'继续 Agent':'暂停 Agent')+'</button>':''}<button type="button" class="text-button" id="hint" ${readOnly||observation?.mode!=='adventure'?'disabled':''}>${icon('book')} 提示 (${observation?.remaining_budget.tool_calls??0}/3)</button><button class="button primary" type="submit" ${readOnly||busy?'disabled':''}>${icon('check')} 验证${c.kind==='switches'?'设备':'答案'}</button></div></form>${!readOnly&&observation?.mode==='adventure'?'<button class="text-button leave-challenge" id="leave-challenge">离开挑战，返回地图</button>':''}`,c.kind==='arc');
 if(c.kind==='arc')mountArc(c,dialog,()=>challengePanel(c),toast);
 if (typeof previous === 'string') restoreAnswer(previous);
 else if (typeof draft === 'string') restoreAnswer(draft);
 if (draftRun && !readOnly) {
   $('#challenge-form').oninput = event => {
     const input = event.target as HTMLInputElement | HTMLTextAreaElement;
     if (input.name === 'answer') saveDraft(draftRun, c.id, input.value);
   };
 }
 if (c.evaluation_label === 'GEB_NATIVE' && ['supply','runes','control'].includes(c.id)) {
   dialog.querySelector<HTMLElement>('.modal-heading')!.dataset.trial = c.id;
 }
 dialog.querySelectorAll<HTMLButtonElement>('[data-cell]').forEach(b=>b.onclick=()=>{const [x,y]=b.dataset.cell!.split(',').map(Number);grid[y][x]=grid[y][x]?0:1;b.className=`grid-cell color-${grid[y][x]}`;b.setAttribute('aria-pressed',String(!!grid[y][x]));if(draftRun)saveDraft(draftRun,c.id,grid);});
 dialog.querySelectorAll<HTMLButtonElement>('[data-switch]').forEach(b=>b.onclick=()=>void act({type:'task_action',params:{name:'toggle',args:{switch:b.dataset.switch}}}));
 dialog.querySelectorAll<HTMLButtonElement>('[data-product]').forEach(b=>b.onclick=()=>void act({type:'task_action',params:{name:'add_to_cart',args:{id:b.dataset.product}}}));
 dialog.querySelectorAll<HTMLButtonElement>('[data-navigate]').forEach(b=>b.onclick=()=>void act({type:'task_action',params:{name:'navigate',args:{direction:b.dataset.navigate}}}));
 dialog.querySelector<HTMLButtonElement>('#clear-cart')?.addEventListener('click',()=>void act({type:'task_action',params:{name:'clear_cart',args:{}}}));
 dialog.querySelector('#challenge-pause')?.addEventListener('click',()=>void control(observation?.status==='PAUSED'?'resume':'pause'));
 const hints = observation!.remaining_budget;
 const hintButton = $<HTMLButtonElement>('#hint');
 if (hints.tool_calls >= hints.max_tools) {
   hintButton.disabled = true;
   hintButton.textContent = translateText('提示已用完');
 }
 hintButton.onclick=()=>void act({type:'use_tool',params:{tool_id:'hint',args:{}}});dialog.querySelector('#leave-challenge')?.addEventListener('click',()=>void act({type:'task_action',params:{name:'leave',args:{}}}));
 $('#challenge-form').onsubmit=e=>{e.preventDefault();if(readOnly)return;let answer:unknown=null;try{if(c.kind==='arc')answer=arcAnswer(c);else if(c.kind==='grid')answer=grid;else if(c.kind==='tool')answer=JSON.parse($<HTMLTextAreaElement>('#tool-json').value);else if(c.kind==='choice')answer=(new FormData($('#challenge-form') as HTMLFormElement)).get('answer');else if(c.kind==='number'||c.kind==='text')answer=$<HTMLInputElement>('#answer-input').value;if(c.evaluation_label==='GEB_NATIVE'&&c.kind==='text'&&typeof answer==='string'){const names:Record<string,Record<string,string>>={research:{'silver sail':'银帆号'},'research-2':{'egret':'白鹭号'},'research-3':{'far horizon':'远望号'}};answer=names[c.id]?.[answer.trim().toLowerCase()]??answer;}void act({type:'submit_answer',params:{answer}});}catch{toast('请填写有效的 JSON 工具调用。');}};
}
function setup() {
  showPanel('setup', `
    ${panelHeader('AGENT SETUP', '选择你的冒险伙伴')}
    <p class="modal-intro">你和 Agent 使用相同的地图和规则。远征时，你可以暂停、单步观看或接管操作。</p>
    <form id="setup-form">
      <label class="field-label" for="model">操作者</label>
      <select id="model">
        <option value="builtin">本地规则 Agent · 无模型调用 / $0</option>
        ${pages ? '' : `<option value="configured" ${modelConfigured ? '' : 'disabled'}>${modelConfigured ? esc(modelId) : '外部模型 · 服务端尚未配置'}</option>`}
      </select>
      <div class="setup-note" id="local-note">本地 Agent 根据公开信息和预设策略行动，仅用于演示。</div>
      <div class="setup-note" id="model-note" hidden>外部模型调用可能产生费用。开始前请确认费用上限。</div>
      <div class="form-grid">
        <label>区域
          <select id="setup-world">
            <option value="guild">The Guild · 首章</option>
            ${packs.map(p => `<option value="${p.id}" ${selectedWorld === p.id ? 'selected' : ''}>${esc(p.zone)}</option>`).join('')}
          </select>
        </label>
        <label>运行模式
          <select id="run-mode">
            <option value="adventure">Adventure · 可重试与提示</option>
            <option value="challenge">Challenge · 仅 3 次提交</option>
          </select>
        </label>
      </div>
      <details class="run-options">
        <summary>行动预算与随机种子</summary>
        <div class="form-grid">
          <label>最大行动数<input id="max-actions" type="number" min="10" max="5000" value="200" required></label>
          <label>时间预算（秒）<input id="max-seconds" type="number" min="30" max="7200" value="1800" required></label>
          <label>费用上限（USD）<input id="max-cost" type="number" min="0.01" max="100" step="0.01" value="1.00" required></label>
          <label>随机种子<input id="seed" type="number" min="0" max="4294967295" value="42" required></label>
        </div>
        <div class="setup-note">允许工具：Adventure 模式下最多 3 次提示。模型密钥只从服务端环境变量读取。</div>
      </details>
      <button type="submit" class="button primary full">${icon('play')} 启动 Agent 远征</button>
    </form>`);

  const model = $<HTMLSelectElement>('#model');
  const options = $<HTMLDetailsElement>('.run-options');
  model.onchange = () => {
    const configured = model.value === 'configured';
    $('#local-note').hidden = configured;
    $('#model-note').hidden = !configured;
    if (configured) options.open = true;
  };
  options.addEventListener('invalid', () => { options.open = true; }, true);
  $('#setup-form').onsubmit = event => {
    event.preventDefault();
    selectedWorld = $<HTMLSelectElement>('#setup-world').value;
    $('#agent-name').dataset.model = model.value === 'builtin' ? '本地规则 Agent' : modelId;
    void start('agent', {
      model: model.value,
      mode: $<HTMLSelectElement>('#run-mode').value,
      max_actions: $<HTMLInputElement>('#max-actions').valueAsNumber,
      max_seconds: $<HTMLInputElement>('#max-seconds').valueAsNumber,
      max_cost_usd: $<HTMLInputElement>('#max-cost').valueAsNumber,
      seed: $<HTMLInputElement>('#seed').valueAsNumber,
    });
  };
}
function worlds() {
 const intro = pages ? '十个区域，每个区域都有三道原创试炼。选择一条路线，收集符文，点亮传送门。' : '十种地形，三十处原创试炼。每个区域按顺序解锁三个阶段。源任务目录收录各 Benchmark 原题，可搜索、阅读或开启已支持的本地挑战。';
 const catalog = pages ? '' : `<button class="hub-card" data-tasks="">${icon('book')}<div><strong>全部 Benchmark 原题</strong><span>已收录 ${packs.reduce((n,p)=>n+p.imported_tasks,0).toLocaleString(formatLocale)} 题 · 搜索、筛选与分页浏览</span></div></button>`;
 const cards = packs.map(p => {
   const tools = pages ? '' : `<div class="runner-state">${p.interactive_ready?`${p.interactive_tasks??0} 个真实交互环境 · 本地就绪`:p.imported_tasks?`已收录 ${p.imported_tasks.toLocaleString(formatLocale)} 题 · ${(p.playable_tasks??p.imported_tasks).toLocaleString(formatLocale)} 题支持本地挑战`:'正式评测：未配置'}</div><p class="runner-requirement">需要：${esc(p.requirement)}</p>${p.id==='arc3'?`<button class="button compact imported-entry" data-open-arc>真实环境 · 自由探索 (${p.interactive_tasks??0})</button>`:''}<button class="button compact imported-entry" data-tasks="${p.id}">源任务目录 (${p.imported_tasks.toLocaleString(formatLocale)})</button>`;
   return `<article class="world-card" style="--zone:${p.color}"><div class="world-card-top"><span class="world-symbol">${icon(['arc12','math'].includes(p.id)?'gem':p.id==='bfcl'?'settings':p.id==='gaia'?'book':'map')}</span><span class="native-badge">三阶段原创试炼</span></div><h3>${esc(p.zone)}</h3><p>${esc(p.subtitle)}</p><strong class="benchmark-name">${esc(p.name)}</strong>${tools}<button class="button compact" data-zone="${p.id}">进入原创区域</button></article>`;
 }).join('');
 showPanel('worlds',`${panelHeader('THE WORLD OF GEB','十条远征路线')}<p class="modal-intro">${intro}</p>
   <button class="arcade-feature" data-open-journey>${icon('gem')}<div><strong>主线 · 失联的航路</strong><span>艾琳的委托：复原遗迹拓印，寻找迷宫信标，把远征队的航路接回公会。</span></div></button>
   ${catalog}<button class="hub-card" id="return-guild">${icon('compass')}<div><strong>The Guild</strong><span>公会大厅 · 三枚符文，一段新的旅程</span></div><span class="native-badge">首章</span></button>
   <div class="world-grid">${cards}</div>`,true);
 dialog.querySelectorAll<HTMLButtonElement>('[data-tasks]').forEach(b=>b.onclick=()=>taskCatalog(b.dataset.tasks!));
 $('#return-guild').onclick=()=>{selectedWorld='guild';void start('human');};
 dialog.querySelectorAll<HTMLButtonElement>('[data-zone]').forEach(b => b.onclick = () => confirmZone(b.dataset.zone!));
}
function confirmZone(world:string) {
 selectedWorld=world;
 const intro = pages ? '与导师交谈后前往区域试炼。未完成的个人冒险会暂停，可从「记录」继续。' :
   '开启一场独立远征，与导师交谈后前往区域试炼。当前运行会结束并保留记录。';
 showPanel('zone',`${panelHeader('NEW EXPEDITION',esc(packs.find(p=>p.id===selectedWorld)!.zone))}<p class="modal-intro">${intro}</p><div class="welcome-actions"><button class="button primary" id="zone-human">${icon('user')} 亲自探索</button><button class="button" id="zone-agent">${icon('robot')} Agent 远征</button></div>`);$('#zone-human').onclick=()=>void start('human');$('#zone-agent').onclick=setup;
}
function taskCatalog(pack=''){
 showPanel('worlds',`${panelHeader('BENCHMARK LIBRARY','源任务目录')}<div id="task-catalog"></div>`,true);
 new TaskCatalog($('#task-catalog'),{packs,modelConfigured,request:path=>api(path),back:worlds,start:(task,actor)=>{
  selectedWorld=task.pack;
  if(actor==='human')void start('human',{task_id:task.id,mode:'challenge'});else setupImported(task);
 }}).open(pack);
}
function setupImported(task:ImportedTask){
  showPanel('setup',`${panelHeader('MODEL TASK',`<span translate="no">${esc(task.title)}</span>`)}<p class="modal-intro">使用 ${esc(modelId)} 挑战源任务。预设规则基线不可用于此类任务。</p><form id="import-model-form"><div class="form-grid"><label>行动上限<input id="import-actions" type="number" min="10" max="5000" value="200" required></label><label>费用预算（USD）<input id="import-cost" type="number" min="0.01" max="100" step="0.01" value="1" required></label></div><div class="setup-note">最多 3 次答案提交；无提示或重置。继续将开始可能产生费用的模型调用。</div><button class="button primary full">启动模型挑战</button></form>`);
  $('#import-model-form').onsubmit=e=>{e.preventDefault();selectedWorld=task.pack;$('#agent-name').dataset.model=modelId;void start('agent',{task_id:task.id,mode:'challenge',model:'configured',max_actions:Number($<HTMLInputElement>('#import-actions').value),max_cost_usd:Number($<HTMLInputElement>('#import-cost').value)});};
}
function inventory(){const p=observation?.progress;showPanel('inventory',`${panelHeader('ADVENTURER INVENTORY','远征背包')}<div class="inventory-stats"><div><span>等级</span><strong>${1+Math.floor((p?.xp??0)/300)}</strong></div><div><span>经验</span><strong>${p?.xp??0} <small>XP</small></strong></div><div><span>金币</span><strong>${p?.coins??0}</strong></div></div><button class="text-button" data-open-journey>${pages?'失联的航路':'查看航路信标与归航者徽记'}</button><h3>收集的符文</h3><div class="inventory-list">${p?.inventory.length?p.inventory.map(s=>`<div>${icon('gem')}<strong>${esc(s)}</strong><span>已获得</span></div>`).join(''):'<p class="empty-state">完成挑战后，你的第一枚符文就会出现在这里。</p>'}</div><div class="setup-note">符文与经验用于冒险进度，不影响任何 Benchmark 判定。</div>`);}
async function showResults(){if(!observation||isReplay)return;const id=observation.run_id;try{const r=await api(`/sessions/${id}/results`);if(isReplay||observation.run_id!==id)return;$('#metric-cost').textContent=translateText(`$${r.metrics.cost_usd.toFixed(3)}`);const win=r.status==='FINISHED';showPanel('results',`${panelHeader('EXPEDITION COMPLETE',win?'传送门，再次点亮。':'每一步探索，都有价值。')}<div class="result-emblem ${win?'':'muted'}">${icon(win?'gem':'flag')}</div><p class="result-message">${win?(observation.world_view.id==='guild'?'传送门恢复了能量，远征队的回声却没有回来。艾琳正在等待你，一起查明失联航路的去向。':pages && observation.world_view.id==='arc3'?'艾琳：回讯到了！他们已经看见公会的灯光，正沿着你接通的航路回家。':observation.world_view.id==='arc12'?'三段拓印已经复原。把它们交给艾琳，找出失联信标的位置；门后的规则，需要你亲自探索。':'你完成了这次远征。新的世界正在传送门另一端等待。'):r.status==='FAILED'?'本次运行已达到预算限制。调整策略，开启下一场远征。':'本次运行已结束，完整行动记录已保存。'}</p><div class="challenge-meta"><span class="native-badge">${esc(r.evaluation_label)}</span><span>${r.provenance.assisted?'有人工接管或提示辅助':'无额外辅助'}</span></div><div class="result-grid"><div><span>获得经验</span><strong>${r.game_score.xp} <small>XP</small></strong></div><div><span>行动数</span><strong>${r.metrics.game_actions}</strong></div><div><span>耗时</span><strong>${formatTime(r.metrics.latency_ms)}</strong></div><div><span>模型费用</span><strong>$${r.metrics.cost_usd.toFixed(4)}</strong></div></div><p class="result-provenance">验证器 ${esc(r.provenance.evaluator_version)} · ${esc(r.provenance.model)}<br>${r.evaluation_label==='UNVERIFIED'?'源任务的本地协议结果，未认证为官方兼容成绩。':'原创冒险结果，不计入官方 Benchmark 排名。'}</p><div class="welcome-actions">${win&&(pages?['guild','arc12','arc3']:['guild','arc12']).includes(observation.world_view.id)&&!observation.task?'<button class="button primary" data-open-journey>回公会推进主线</button>':''}<button class="button" id="results-worlds">${icon('map')} 继续探索</button><button class="button" id="results-replay">${icon('history')} 回看远征</button><button class="icon-button" id="result-export" title="导出结果 JSON">${icon('download')}</button></div>`);$('#results-worlds').onclick=worlds;$('#results-replay').onclick=()=>void loadReplay(observation!.run_id);$('#result-export').onclick=()=>download(r,`${r.run_id}-result.json`);}catch(e){toast((e as Error).message);}}
interface RunSummary {
  run_id: string;
  world: string;
  actor: string;
  status: string;
  started_at: string | number;
  actions: number;
  evaluation_label: string;
}
async function library() {
  try {
    const runs: RunSummary[] = await api('/runs');
    if (pages) mergeCredentials();
    showPanel('library', `${panelHeader('THE GUILD','运行记录')}
      <label class="sr-only" for="run-search">搜索运行记录</label>
      <div class="run-tools">
        <input id="run-search" type="search" title="搜索区域、操作者或运行 ID" placeholder="搜索区域、操作者或运行 ID">
        <div id="run-pager" hidden>
          <button class="icon-button" id="run-prev" aria-label="上一页">${icon('chevron')}</button>
          <span role="status"></span>
          <button class="icon-button" id="run-next" aria-label="下一页">${icon('chevron')}</button>
        </div>
      </div>
      <div id="run-list" class="run-list"></div>`, true);
    const list = $('#run-list');
    const names: Record<string,string> = {
      RUNNING:'进行中', PAUSED:'已暂停', FINISHED:'已通关', CANCELLED:'已结束', FAILED:'未通过',
    };
    const search = $<HTMLInputElement>('#run-search');
    const entries = runs.map(run => {
      const pack = packs.find(p => p.id === run.world);
      const zone = run.world === 'guild' ? 'The Guild' : pack?.zone ?? run.world;
      const region = run.world === 'guild' ? '公会大厅' : pack?.subtitle.split(' · ')[0] ?? zone;
      const name = formatLocale === 'zh-CN' ? region : zone;
      const actor = run.actor === 'human' ? '冒险者' : 'Agent';
      const status = names[run.status] ?? run.status;
      const chapter = run.world === 'arc3' ? '折返迷廊' : run.world === 'arc12' ? '镜像遗迹' : '';
      const terms = [run.world, region, zone, chapter, run.actor, actor, status, run.status, run.run_id];
      const keywords = terms.flatMap(term => [term, translateText(term)]).join(' ').toLowerCase();
      return {run, name, status, keywords};
    });
    const pager = $('#run-pager');
    const prev = $<HTMLButtonElement>('#run-prev');
    const next = $<HTMLButtonElement>('#run-next');
    let offset = 0;
    const draw = () => {
      const query = search.value.trim().toLowerCase();
      const matches = entries.filter(entry => entry.keywords.includes(query));
      const compact = innerWidth <= 620;
      // Reserve room for the header and search tools. On phones each run
      // places its actions on a second line.
      const rows = compact ? (innerHeight - 154) / 136 : (innerHeight - 238) / 119;
      const size = Math.max(1, pages ? Math.floor(rows) : matches.length);
      const count = Math.ceil(matches.length / size);
      offset = Math.max(0, Math.min(Math.floor(offset / size), count - 1)) * size;
      pager.hidden = count < 2;
      search.placeholder = compact ? translateText('搜索记录') : search.title;
      prev.disabled = offset === 0;
      next.disabled = offset + size >= matches.length;
      pager.querySelector('span')!.textContent = `${1 + offset / size} / ${count}`;
      prev.onclick = () => { offset -= size; draw(); };
      next.onclick = () => { offset += size; draw(); };
      list.innerHTML = localizeHTML(matches.slice(offset, offset + size).map(({run, name, status}) => {
        const id = esc(run.run_id);
        const available = !!credentials[run.run_id];
        const resume = pages && available && resumable(run.status);
        return `<article class="run-row">
          <span class="run-icon">${icon(run.actor === 'agent' ? 'robot' : 'user')}</span>
          <div><strong>${esc(name)}</strong>
            <small>${new Date(run.started_at).toLocaleString(formatLocale)} · ${run.actions} 步 · ${esc(status)}</small>
            <small>${id.slice(0,20)}…</small>
          </div>
          <span class="native-badge">${esc(run.evaluation_label)}</span>
          <span class="run-actions">
            ${resume ? `<button class="button primary compact" data-resume="${id}">继续</button>` : ''}
            <button class="button compact" data-replay="${id}" ${available ? '' : 'disabled'}>${icon('history')} 回放</button>
            <button class="icon-button" data-export="${id}" title="导出回放" ${available ? '' : 'disabled'}>${icon('download')}</button>
          </span>
        </article>`;
      }).join('') || '<div class="empty-state">还没有匹配的运行记录。</div>');
    };
    list.onclick = async event => {
      const button = (event.target as Element).closest<HTMLButtonElement>('button');
      if (!button || button.disabled) return;
      const {resume, replay, export: id} = button.dataset;
      if (resume) return restoreLast(resume);
      if (replay) { playMusic(); return loadReplay(replay); }
      if (id) {
        try {
          const data = await api(`/sessions/${id}/replay`, 'GET', undefined, {Authorization:`Bearer ${credentials[id]}`});
          download(data, `${id}-replay.json`);
        } catch (error) { toast((error as Error).message); }
      }
    };
    draw();
    search.oninput = () => { offset = 0; draw(); };
    if (pages) resizeLibrary = draw;
  } catch (error) { toast((error as Error).message); }
}
async function loadReplay(id:string){try{auto=false;generation++;stopWalking();const data=await api(`/sessions/${id}/replay`,'GET',undefined,{Authorization:`Bearer ${credentials[id]}`});replayFrames=data.frames;replayElapsed=replayTimes(data);if(!replayFrames.length){toast('该运行还没有可回放事件。');return;}if(observation&&!isReplay&&['RUNNING'].includes(observation.status))await control('pause');isReplay=true;currentToken=credentials[id];resetArcDrafts();gridId='';replayIndex=0;frames=[];seenSeq.clear();elapsedFinal=0;closePanel();replayFrame();toast(replayFrames.length === 1 ? '这份记录只有起始画面。' : '回放已加载，通过继续 / 单步按钮控制播放。');}catch(e){toast((e as Error).message);}}
async function restoreLast(requestedId?:string){
 if (entering) return;
 const id=requestedId ?? liveSessionId;if(!id||!credentials[id]){toast('此浏览器没有可恢复的会话凭据。');return;}
 playMusic();
 entering = true;
 dialog.setAttribute('aria-busy', 'true');
 auto=false;generation++;stopWalking();
 try {
  const auth = {Authorization: `Bearer ${credentials[id]}`};
  const fetchRun = (path:string) => api(`/sessions/${id}/${path}`, 'GET', undefined, auth);
  const [o,r,replay] = await Promise.all([fetchRun('observation'),fetchRun('results'),fetchRun('replay')]);
  if (pages && liveSessionId !== id) await leaveCurrentRun();
  currentToken = credentials[id];
  selectedWorld = o.world_view.id;
  if (isReplay || observation?.run_id !== id) {
    gridId = '';
    resetArcDrafts();
  }
  tuckedChallenge = null;
  manualAdventure = r.provenance.initial_actor === 'human' && !o.task && o.mode === 'adventure';
  pausedAt = manualAdventure && o.status === 'PAUSED' ? Date.now() : 0;
  isReplay=false;liveSessionId=id;localStorage.setItem(saveKey('lastRun'),id);frames=replay.frames;seenSeq=new Set(frames.map(f=>f.seq));startedAt=Date.now()-r.metrics.latency_ms;elapsedFinal=['RUNNING','PAUSED'].includes(o.status)?null:r.metrics.latency_ms;resultsShown=false;
  $('#agent-name').dataset.model=r.provenance.model==='builtin-rule-agent-v1'?'本地规则 Agent':r.provenance.model;
  closePanel();
  accept(o,[]);
  if (o.actor === 'human' && o.status === 'PAUSED') await control('resume');
  else if (o.status === 'RUNNING' && o.actor === 'agent') toast('已恢复上次远征。Agent 需点击继续才会执行。');
  else if (!o.challenge) toast('已载入上次运行。');
 }catch(e){toast((e as Error).message);}
 finally { entering = false; dialog.removeAttribute('aria-busy'); }
}
function replayFrame(){const f=replayFrames[replayIndex];if(!f)return;
 const challenge=f.observation.challenge;
 if(challenge&&f.action?.type==='submit_answer'){
  if(challenge.kind==='arc')restoreArcSubmission(challenge,f.action.params.answer);
  if(challenge.kind==='grid'&&Array.isArray(f.action.params.answer)){const answer=f.action.params.answer as unknown[];if(answer.length===challenge.data.height&&answer.every(row=>Array.isArray(row)&&row.length===challenge.data.width&&row.every(v=>v===0||v===1))){gridId=challenge.id;grid=structuredClone(answer as number[][]);}}
 }
elapsedFinal=replayElapsed[replayIndex];accept(f.observation,f.events,f.action);}
async function playReplay() {
  if (replayFrames.length < 2) return;
  const ticket = ++generation;
  auto = true;
  if (replayIndex === replayFrames.length - 1) {
    replayIndex = 0;
    frames = [];
    seenSeq.clear();
    gridId = '';
    resetArcDrafts();
    replayFrame();
  } else render();
  while (auto && ticket === generation && isReplay && replayIndex < replayFrames.length - 1) {
    await sleep(Number($<HTMLSelectElement>('#speed').value));
    if (!auto || ticket !== generation) return;
    replayIndex++;
    if (replayIndex === replayFrames.length - 1) auto = false;
    replayFrame();
  }
}
function download(data:unknown,name:string){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function formatTime(ms:number){const sec=Math.floor(ms/1000);return `${String(Math.floor(sec/60)).padStart(2,'0')}:${String(sec%60).padStart(2,'0')}`;}
document.querySelectorAll<HTMLButtonElement>('[data-open]').forEach(b=>b.onclick=()=>{switch(b.dataset.open){case'home':home();break;case'game':if(dialog.open)closePanel();if(!observation)home();else $('#world').focus();break;case'worlds':worlds();break;case'inventory':inventory();break;case'library':void library();break;case'settings':setup();break;}});
refreshGarden();
$('.garden-link').onclick = openGarden;
$('#clock-pause').onclick = () => void control(observation?.status === 'PAUSED' ? 'resume' : 'pause');
$('#quest-list').onclick = e => {
  const button = (e.target as Element).closest<HTMLButtonElement>('[data-quest-entity]');
  if (button && !button.disabled) renderer.onEntity(button.dataset.questEntity!);
};
$('#next-stop').onclick = () => {
  if (observation?.status === 'PAUSED') void control('resume');
  else if (observation?.challenge) resumeChallenge();
  else renderer.onEntity($('#next-stop').dataset.target!);
};
$('#meet-mentor').onclick = () => renderer.onEntity('mentor');
for (const button of [$('#interact'), $('#touch-interact'), promptButton]) button.onclick = interact;
function move(dx: number, dy: number, turnOnly = false) {
  stopWalking();
  // Turning is local. It never walks into an NPC or spends an action.
  const o = observation;
  if (o?.actor === 'human' && o.status === 'RUNNING' && !isReplay && !o.challenge) {
    const { player } = o.world_view;
    const x = player.x + dx, y = player.y + dy;
    if (turnOnly || !walkable(o.world_view, x, y)) {
      renderer.face({x, y});
      syncGuidance();
      return;
    }
  }
  if (!turnOnly) void act({type:'move',params:{dx,dy}});
}
document.querySelectorAll<HTMLButtonElement>('[data-move]').forEach(b => {
  const [dx,dy]=b.dataset.move!.split(',').map(Number);
  let hold: number | undefined;
  let turned = false;
  const cancelHold = () => window.clearTimeout(hold);
  b.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return;
    cancelHold();
    turned = false;
    hold = window.setTimeout(() => {
      turned = true;
      if (!dialog.open && !runDetails.open) move(dx, dy, true);
    }, 350);
  };
  b.onpointerup = b.onpointercancel = b.onpointerleave = cancelHold;
  b.oncontextmenu = e => e.preventDefault();
  b.onclick = e => {
    if (!turned || e.detail === 0) move(dx, dy, e.shiftKey);
    turned = false;
  };
});
$('#pause').onclick=()=>{if(isReplay){if(auto){auto=false;generation++;render();}else void playReplay();return;}if(observation?.status==='PAUSED')void control('resume');else if(auto||observation?.actor==='human')void control('pause');else void runAgent();};
$('#step').onclick=()=>{auto=false;generation++;if(isReplay){replayIndex=Math.min(replayIndex+1,replayFrames.length-1);replayFrame();}else if(observation?.status==='PAUSED'){void api(`/sessions/${observation.run_id}/resume`,'POST',{}).then(r=>{accept(r.observation,r.events);return agentStep();}).catch(e=>toast(e.message));}else void agentStep();};
$('#takeover').onclick=()=>{auto=false;generation++;void control('takeover');};$('#end-run').onclick=()=>void control('cancel');$('#log-filter').onchange=renderLog;
function syncSoundControls() {
  const musicLabel = translateText(musicEnabled ? '关闭背景音乐' : '开启背景音乐');
  document.querySelectorAll<HTMLButtonElement>('[data-music]').forEach(button => {
    button.setAttribute('aria-pressed', String(musicEnabled));
    button.setAttribute('aria-label', musicLabel);
    button.title = musicLabel;
    button.innerHTML = icon(musicEnabled ? 'music' : 'musicOff');
    button.onclick = () => {
      musicEnabled = !musicEnabled;
      music.setEnabled(musicEnabled);
      try { localStorage.setItem(saveKey('music'), String(musicEnabled)); } catch { /* This visit only. */ }
      syncSoundControls();
    };
  });
  const label = translateText(sound ? '关闭游戏音效' : '开启游戏音效');
  document.querySelectorAll<HTMLButtonElement>('[data-sound]').forEach(button => {
    button.setAttribute('aria-pressed', String(sound));
    button.setAttribute('aria-label', label);
    button.title = label;
    button.innerHTML = icon(sound ? 'volume' : 'muted');
    button.onclick = () => {
      sound = !sound;
      syncSoundControls();
      if (!dialog.open) toast(sound ? '游戏音效已开启' : '游戏音效已关闭');
      beep();
    };
  });
}
const moves: Record<string, [number,number]> = {
  w:[0,-1], ArrowUp:[0,-1], s:[0,1], ArrowDown:[0,1],
  a:[-1,0], ArrowLeft:[-1,0], d:[1,0], ArrowRight:[1,0],
};
window.addEventListener('keydown', e => {
  if (arcade.isOpen || corridor.isOpen || runDetails.open || e.defaultPrevented ||
      e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
  const target = e.target as HTMLElement;
  if (target.isContentEditable || target.closest('input,textarea,select')) return;
  // Movement stays available after clicking a map control. Keep Space on
  // buttons and disclosure widgets so keyboard activation remains native.
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (dialog.open) {
    if (panelType === 'challenge' && observation?.challenge?.kind === 'exploration' &&
        !isReplay && observation.actor === 'human' && observation.status === 'RUNNING' && Object.hasOwn(moves, key)) {
      e.preventDefault();
      const [dx, dy] = moves[key];
      const direction = dx ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
      dialog.querySelector<HTMLButtonElement>(`[data-navigate="${direction}"]`)?.click();
    }
    return;
  }
  if (key === ' ' && target.closest('button,summary,a')) return;
  if (Object.hasOwn(moves, key)) {
    e.preventDefault();
    const [dx,dy] = moves[key];
    move(dx, dy, e.shiftKey);
  } else if (key === 'e' || key === ' ') {
    e.preventDefault();
    if (!e.repeat) interact();
  } else if (key === 'Escape') setup();
});
setInterval(()=>{$('#metric-time').textContent=translateText(formatTime(elapsedFinal??(startedAt?(pausedAt || Date.now())-startedAt:0)));},500);
// Refresh expiry/status and cost without replacing fields while the player is editing.
setInterval(async()=>{if(arcade.isOpen||corridor.isOpen||!observation||isReplay||busy||!currentToken)return;const id=observation.run_id;try{const r=await api(`/sessions/${id}/results`);if(isReplay||observation?.run_id!==id)return;if(pages&&observation.status==='RUNNING')startedAt=Date.now()-r.metrics.latency_ms;$('#metric-cost').textContent=translateText(`$${r.metrics.cost_usd.toFixed(3)}`);if(r.evidence.last_seq>observation.seq){const o=await api(`/sessions/${id}/observation`);if(!isReplay&&observation?.run_id===id&&o.seq>observation.seq)accept(o,[]);}}catch{}},4000);
render();home();
void(async()=>{try{const [health,registry]=await Promise.all([api('/health'),api('/benchmarks')]);
  if (pages && liveSessionId) {
    const { getSession } = await import('./browser-store');
    const saved = await getSession(liveSessionId);
    if (!saved || !resumable(saved.game.status)) liveSessionId = '';
  }
  ready=true;modelConfigured=health.model_configured;modelId=health.model_id??'';packs=registry;$('#connection').textContent=translateText(pages ? '本机存档' : '本地核心已连接');$('#connection').classList.add('online');if(panelType==='home')home();}catch{$('#connection').textContent=translateText('核心未连接');$('#connection').classList.add('offline');if(panelType==='home')home();}})();

if (pages && 'serviceWorker' in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register('./sw.js', {updateViaCache:'none'}).catch(() => { /* Play online if offline caching is unavailable. */ });
}
