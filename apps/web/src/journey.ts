import type { Observation } from './types';
import type { CorridorState } from './corridor';
import type { EchoHunt } from './echo-hunt';

export interface StoryNode { game_id:string; title:string; speaker:string; briefing:string; unlocked:boolean; recovered:boolean; mastered:boolean; evidence_run_id:string|null }
export interface FieldNote { id:string; run_id:string; seq:number; game_id:string; action:{name:string;x?:number;y?:number}; changed_pixels:number; levels_gained:number; palette:number[]; note:string }
export interface FieldFilm extends FieldNote { before:number[][]; after:number[][] }
export interface Journey { id:string; title:string; mode:'story'|'trial'; field_notes:FieldNote[]; echo_hunt:EchoHunt; corridor:CorridorState|null; phase:'GUILD'|'RUNES'|'SIGNALS'|'RETURN'|'RESTORED'; portal_open:boolean; rune_run_id:string|null; signals:number; nodes:StoryNode[]; arc_ready:boolean; reward:string|null; objective:string }
export interface JourneyContext { id:string; token:string; state:Journey }
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));

export async function fetchJourney(context:Pick<JourneyContext,'id'|'token'>,suffix='',body?:unknown):Promise<Journey>{
 const r=await fetch(`/api/v1/arc3/journeys/${encodeURIComponent(context.id)}${suffix}`,{method:body===undefined?'GET':'POST',headers:{Authorization:`Bearer ${context.token}`,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(40000)});
 const value=await r.json();if(!r.ok)throw Object.assign(new Error(value.error?.message??'航路日志暂时无法读取'),{status:r.status});return value;
}

export class JourneyLog {
 private guild=localStorage.getItem('geb.journey')??'';
 private completedGuild=localStorage.getItem('geb.journey.completed')??'';
 private latestGuild=localStorage.getItem('geb.journey.latest')??'';
 private proof=localStorage.getItem('geb.journey.runes')??'';
 private loading=false;
 constructor(private hooks:{credentials:()=>Record<string,string>;show:(html:string)=>void;start:(world:string)=>void;resume:(id:string)=>void;enter:(context:JourneyContext)=>void;error:(message:string)=>void}){}
 observe(o:Observation){
  if(o.world_view.id==='guild' && o.mode==='adventure' && !o.task){
   if(this.latestGuild!==o.run_id){
    this.latestGuild=o.run_id;
    localStorage.setItem('geb.journey.latest',this.latestGuild);
    if(!this.guild)this.rememberGuild(o.run_id);
   }
   // A new run may start before the player visits the journal after a win.
   if(o.progress.portal_open && this.completedGuild!==o.run_id){
    this.completedGuild=o.run_id;
    localStorage.setItem('geb.journey.completed',this.completedGuild);
   }
  }
  if(o.world_view.id==='arc12'&&!o.task&&o.mode==='adventure'&&['RUNNING','PAUSED'].includes(o.status))localStorage.setItem('geb.journey.rune-expedition',o.run_id);
  if(o.world_view.id==='arc12'&&!o.task&&o.mode==='adventure'&&!['RUNNING','PAUSED'].includes(o.status))localStorage.removeItem('geb.journey.rune-expedition');
  if(o.world_view.id==='arc12'&&!o.task&&o.mode==='adventure'&&o.status==='FINISHED'){this.proof=o.run_id;localStorage.setItem('geb.journey.runes',this.proof);}
 }
 private rememberGuild(id:string){
  this.guild=id;
  localStorage.setItem('geb.journey',id);
 }
 async open(){
  if(this.loading)return;this.loading=true;
  try{
   // Keep the islands, camp and discoveries attached to the first restored portal.
   // A new game or watching an Agent can still replace an unfinished prologue.
   const credentials=this.hooks.credentials();
   const ids=[...new Set([this.guild,this.completedGuild,this.latestGuild])].filter(id=>credentials[id]);
   let context:JourneyContext|null=null;
   for(const id of ids){
    const token=credentials[id];
    try{
     const state=await fetchJourney({id,token});
     if(!context || state.portal_open || id===this.latestGuild)context={id,token,state};
     if(state.portal_open)break;
    }catch(e){
     if((e as {status?:number}).status!==404 || (!context && id===ids.at(-1)))throw e;
    }
   }
   if(context && context.id!==this.guild)this.rememberGuild(context.id);
   this.render(context);
  }catch(e){this.hooks.error((e as Error).message);}finally{this.loading=false;}
 }
 private render(context:JourneyContext|null){
  const s=context?.state,phase=s?.phase??'GUILD';
  const chapter={GUILD:'序章 · 重启公会传送门',RUNES:'第一幕 · 石上留下的航路',SIGNALS:'第二幕 · 门后仍在变化的世界',RETURN:'终幕 · 把回声带回公会',RESTORED:'航路已恢复 · 归航者'}[phase];
  const dialogue={
   GUILD:'艾琳：远征队失去了音讯，传送门也熄灭了。米洛的补给、研究台的符文和诺瓦的设备，是我们重新出发的第一步。',
   RUNES:'艾琳：门亮了，却没有传回远征队的声音。诺瓦发现航路坐标已经散失。去符文遗迹，把三段残缺的拓印复原；它们记着信标最后出现的位置。',
   SIGNALS:'艾琳：拓印指向水面上的三座岛。走近回声门，展开透镜，试着改变远方的世界。把值得回看的那一步收进手账；找到信标，桥就会重新浮出水面。石碑上的旧刻痕，也可以慢慢研究。',
   RETURN:'诺瓦：三段回声都回来了。沿着你接通的石桥回营地，敲响归航钟，让远征队听见回家的方向。',
   RESTORED:'艾琳：收到远征队的回讯了——他们正在归航。你带回的不只是三枚信标，还有在陌生世界里发现规则的方法。公会为你留下了归航者徽记。',
  }[phase];
  this.hooks.show(`<div class="modal-heading"><div><div class="eyebrow">THE GUILD · MAIN STORY</div><h2>失联的航路</h2></div><button class="icon-button" data-close aria-label="关闭">×</button></div><div class="story-chapter">${chapter}</div><p class="story-dialogue">${dialogue}</p><ol class="story-route" aria-label="主线航路"><li class="${s?.portal_open?'complete':'current'}"><b>公会</b><span>${s?.portal_open?'传送门已重启':'恢复出发的能量'}</span></li><li class="${s?.rune_run_id?'complete':phase==='RUNES'?'current':''}"><b>符文遗迹</b><span>${s?.rune_run_id?'航路拓印已归档':'从示例中复原规律'}</span></li><li class="${(s?.signals??0)===3?'complete':phase==='SIGNALS'?'current':''}"><b>未知迷宫</b><span>信标 ${s?.signals??0} / 3 · 在行动中检验规律</span></li><li class="${phase==='RESTORED'?'complete':phase==='RETURN'?'current':''}"><b>归航</b><span>${phase==='RESTORED'?'航路已校准':'带回证据，连接航路'}</span></li></ol><div class="welcome-actions">${phase==='GUILD'?`<button class="button primary" id="story-guild">${context?'继续公会委托':'从公会出发'}</button>${context?'<button class="text-button" id="story-restart">重新开始公会委托</button>':''}`:''}${phase==='RUNES'?`<button class="button primary" id="story-runes">前往符文遗迹</button>${localStorage.getItem('geb.journey.rune-expedition')?'<button class="button" id="story-resume-runes">继续遗迹远征</button>':''}${this.proof&&this.hooks.credentials()[this.proof]?'<button class="button" id="story-proof">将拓印交给艾琳</button>':''}`:''}${['SIGNALS','RETURN','RESTORED'].includes(phase)?`<button class="button ${phase==='SIGNALS'?'primary':''}" id="story-enter" >${phase==='SIGNALS'?'走进异律回廊':'重返回廊与归航钟'}</button>`:''}${phase==='RESTORED'?'<span class="story-reward">已获得：归航者徽记</span>':''}</div>${s?.nodes&&['SIGNALS','RETURN','RESTORED'].includes(phase)?`<div class="story-nodes">${s.nodes.map(n=>`<article class="${n.recovered?'complete':''}"><span>${n.recovered?'信标已恢复':n.unlocked?'可以进入':'等待前一枚信标'}</span><h3>${esc(n.title)}</h3><p>${esc(n.unlocked?n.briefing:'这段坐标仍在噪声中。恢复前一处节点的信标后，公会才能读取下一段委托。')}</p><small>${n.mastered?'原生环境已全部通关':n.recovered?'主线目标完成 · 可继续深入':'主线目标：完成一个原生关卡'}</small></article>`).join('')}</div>`:''}${s&&!s.arc_ready?'<p class="setup-note">未知迷宫环境尚未就绪，公会和遗迹仍可探索。安装本地环境：npm run setup:arc3，然后重启服务。</p>':''}<p class="story-footnote">拓印试炼为 GEB 原创；迷宫使用 ARC-AGI-3 原生画面、动作与反馈。主线信标与完整通关分开记录，均不代表官方评测成绩。</p>`);
  document.querySelector('#story-guild')?.addEventListener('click',()=>context?this.hooks.resume(context.id):this.hooks.start('guild'));
  document.querySelector('#story-restart')?.addEventListener('click',()=>this.hooks.start('guild'));
  document.querySelector('#story-runes')?.addEventListener('click',()=>this.hooks.start('arc12'));
  document.querySelector('#story-resume-runes')?.addEventListener('click',()=>this.hooks.resume(localStorage.getItem('geb.journey.rune-expedition')!));
  document.querySelector('#story-enter')?.addEventListener('click',()=>{if(context)this.hooks.enter(context);});
  const submit=async(suffix:string,body:unknown)=>{
   if(this.loading||!context)return;this.loading=true;
   try{context.state=await fetchJourney(context,suffix,body);this.render(context);}catch(e){this.hooks.error((e as Error).message);}finally{this.loading=false;}
  };
  document.querySelector('#story-proof')?.addEventListener('click',()=>void submit('/runes',{run_id:this.proof,token:this.hooks.credentials()[this.proof]}));
  document.querySelector('#story-debrief')?.addEventListener('click',()=>void submit('/debrief',{}));
 }
}
