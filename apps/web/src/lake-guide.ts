import { translateText, localizeHTML } from './i18n';
import './lake-guide.css';
import type {CorridorState} from './corridor';
import type {Entity,Position} from './types';
import { ferryGuidance } from './ferry-guidance';
import type {Journey} from './journey';

export interface LakeTask {
 id:string;step:number;title:string;detail:string;control:string;stageLabel?:string;
 target:Position|null;label:string;entity?:Entity;
 action:'approach'|'power'|'observe'|'board'|'attach'|'moor'|'chart'|'explore'|'enter'|'route'|'next-route';actionLabel:string;
}

/** Navigation exposes the next reachable experiment, never the native solution. */
export function benchmarkTask(s:Journey,selectedGate:number|null=null):LakeTask {
 const c=s.corridor!,chosen=selectedGate!==null&&!!s.nodes[selectedGate]?.unlocked;
 const index=chosen?selectedGate!:s.nodes.findIndex(node=>node.unlocked&&!node.recovered);
 if(c.ferry?.aboard){
  const f=c.ferry,berth=c.navigation.berth,brake=Math.hypot(f.boat.x-berth.x,f.boat.y-berth.y)<=3&&Math.hypot(f.boat.vx,f.boat.vy)>.45;
  return {id:`benchmark-dock${brake?'-brake':''}`,step:7,stageLabel:'ARC-AGI-3 · 回港',title:f.can_moor?'靠泊下船，前往原生回声门':'先回港靠泊，再进入原生挑战',detail:'回声门在岸上。先把船开回码头，减速后靠泊；修灯和救援的进度会保留。',control:'W / ↑ 加油 · A / D 转舵 · S / ↓ 减速 · E 靠泊',target:{x:berth.x,y:berth.y},label:'码头',action:f.can_moor?'moor':'chart',actionLabel:f.can_moor?'靠泊下船 · E':'查看返港航图'};
 }
 const finished=s.signals===3&&!chosen,entity=c.entities.find(e=>e.id===(finished?'bell':`gate-${Math.max(0,index)}`));
 const near=!!entity&&Math.hypot(c.player.x-entity.position.x,c.player.y-entity.position.y)<=1.05;
 const base={step:7+s.signals,stageLabel:`ARC-AGI-3 · ${s.signals}/3`,target:entity?.position??null,entity,label:entity?.name??'回声门'};
 if(c.restored&&!chosen)return {...base,id:'benchmark-complete',title:'三枚原生信标已接通',detail:'航路已经恢复。每个环境仍可继续挑战其余关卡；信标与原生全关卡通关分别记录。',control:'在任务菜单中选择一座已解锁的回声门，即可重访。',target:null,action:'route',actionLabel:'重访航路'};
 if(finished)return {...base,id:`benchmark-bell-${near?'ready':'approach'}`,title:'沿桥回营地，敲响归航钟',detail:'三个环境各有一关通过了原生判定。把回讯带回营地，完成这段航路。',control:near?'E 敲钟，或点击交回回讯。':'沿已经接通的桥回到营地。',action:near?'enter':'approach',actionLabel:near?'交回回讯':'走到归航钟旁'};
 const node=s.nodes[Math.max(0,index)];
 if(chosen&&node.recovered)return {...base,id:`benchmark-${index}-${near?'ready':'approach'}`,title:near?`重访 · ${node.title}`:`重返${node.title}`,detail:node.mastered?'这个环境已全部通关。可以回看原生行动记录，或开始新一轮探索。':'这座桥已经接通。继续上次的原生进度，探索这个环境余下的关卡。',control:near?'E 展开透镜。已完成的信标保持接通。':'沿已接通的航路走近设备。',action:near?'enter':'approach',actionLabel:near?'继续原生挑战':'走到回声门旁'};
 return {...base,id:`benchmark-${Math.max(0,index)}-${near?'ready':'approach'}`,title:near?`展开透镜 · ${node.title}`:`前往${node.title}`,detail:`${s.signals===0&&c.ferry?.skiff.recovered?'勘测艇已归港，接下来找回它失去的航路信号。':''}通过这个 ARC-AGI-3 原生环境的一关，接通${s.signals===2?'回家的航路':'通往下一座岛的桥'}。`,control:near?'E 展开透镜。观察画面、尝试动作，规律由你发现。':'按目标方位走近回声门，或点“走近”。',action:near?'enter':'approach',actionLabel:near?'展开原生挑战':'走到回声门旁'};
}
export function opticalTarget(c:CorridorState):Entity|undefined {
 const o=c.optics,last=o.segments.at(-1)?.from;
 const lastMirror=c.entities.find(e=>e.kind==='mirror'&&e.position.x===last?.x&&e.position.y===last?.y);
 const id=!o.powered?'lamp-source':o.lit?'dock-lamp':o.hit?.startsWith('mirror-')?o.hit:lastMirror?.id??'mirror-0';
 return c.entities.find(e=>e.id===id);
}

export function currentLakeTask(c:CorridorState,focusedDevice?:string):LakeTask {
 if(c.optics.restored&&c.ferry&&c.navigation)return ferryGuidance(c.ferry,c.navigation);
 const o=c.optics,entity=opticalTarget(c),target=entity?.position??null;
 const near=!!target&&Math.hypot(c.player.x-target.x,c.player.y-target.y)<=1.05;
 if(!o.powered)return {
  id:near?'power-ready':'find-source',step:1,target,entity,label:'旧探照灯',
  title:near?'打开旧探照灯':'走到旧探照灯旁',
  detail:near?'电源就在面前。开灯后，观察光束在哪里停下。':'先让光源工作，才能检查通向渡口灯的光路。',
  control:near?'按 E 开电源，或点下面的按钮。':'按住 W / ↑ 行走，拖动画面观察方向。',
  action:near?'power':'approach',actionLabel:near?'E · 打开电源':'走到探照灯旁',
 };
 const name=entity?.name??'反光镜',offCourse=!o.hit?.startsWith('mirror-');
 const selected=focusedDevice===entity?.id;
 return {
  id:`mirror-${entity?.id??'unknown'}-${near?selected?'ready':'look':'approach'}-${offCourse?'off':'hit'}`,
  step:2,target,entity,label:name,
  title:near?`检查${name}`:`走到${name}旁`,
  detail:offCourse?`光从${name}偏向了别处。留在这面镜旁，观察转动后的光路。`:`光束停在${name}。亮面反光，黑色背板会挡住光。`,
  control:near&&selected?'用下方 ↶ / ↷ 按钮（Q / E）选择方向，再观察光路。':near?'先看向镜面，再选 ↶ / ↷（Q / E）转动。':'按目标方位走近，再用 ↶ / ↷（Q / E）调整镜面。',
  action:near?'observe':'approach',actionLabel:near?'对准镜面与转动按钮':`走到${name}旁`,
 };
}

export class LakeGuide {
 private element=document.createElement('section');
 private signature='';
 private step=0;
 private expanded=false;
 private walking=false;
 private contextAction=false;
 private actionLabel='';
 private actionDescription='';
 private restingTask:LakeTask|null=null;
 constructor(viewport:HTMLElement,act:(stop:boolean)=>void,route:()=>void){
  viewport.classList.add('lake-play-layout');
  this.element.id='lake-guide';this.element.setAttribute('aria-label',translateText('当前目标'));this.element.hidden=true;
  this.element.innerHTML=localizeHTML('<div class="lake-guide-heading"><div class="lake-guide-copy"><button type="button" id="lake-route-open" data-guide-stage aria-label="选择任务与 Benchmark 航路" aria-haspopup="dialog" aria-controls="lake-menu"></button><h2 id="lake-guide-title"></h2></div><button type="button" id="lake-guide-action"></button><button type="button" id="lake-guide-toggle" aria-label="展开当前目标说明" aria-controls="lake-guide-detail" aria-expanded="false">提示</button></div><p id="lake-guide-alert" hidden></p><div id="lake-guide-detail" hidden><p data-guide-detail></p><span data-guide-control></span></div><p id="lake-guide-error" role="alert" hidden></p><span class="guide-announcement" role="status" aria-live="polite"></span>');
  this.element.querySelector<HTMLButtonElement>('#lake-route-open')!.onclick=route;
  const action=this.element.querySelector<HTMLButtonElement>('#lake-guide-action')!;
  let stopRequested=false;
  action.onpointerdown=event=>{stopRequested=this.walking&&event.button===0;if(stopRequested)event.preventDefault();};
  action.onpointercancel=()=>{stopRequested=false;};
  action.onkeydown=event=>{if(['Enter',' '].includes(event.key))stopRequested=this.walking;};
  action.onclick=()=>{const stop=stopRequested||this.walking;stopRequested=false;act(stop);};
  this.element.querySelector<HTMLButtonElement>('#lake-guide-toggle')!.onclick=()=>{this.expanded=!this.expanded;this.renderExpansion();};
  viewport.append(this.element);
 }
 private renderExpansion(){
  if(this.element.dataset.expanded===String(this.expanded))return;
  this.element.dataset.expanded=String(this.expanded);
  this.element.querySelector<HTMLElement>('#lake-guide-detail')!.hidden=!this.expanded;
  const toggle=this.element.querySelector('#lake-guide-toggle')!;
  toggle.setAttribute('aria-expanded',String(this.expanded));toggle.textContent=translateText(this.expanded?'收起':'提示');
  toggle.setAttribute('aria-label',translateText(this.expanded?'收起当前目标说明':'展开当前目标说明'));
 }
 set(task:LakeTask|null,contextAction=false){
  // Keep the navigation instruction until the route has actually stopped.
  // Reaching an interaction radius must not advertise boarding/entering while
  // the same button still means “stop walking”.
  if(this.walking&&task&&this.restingTask)task=this.restingTask;
  else this.restingTask=task;
  this.element.hidden=!task;if(!task)return;
  if(task.step!==this.step){this.step=task.step;this.expanded=false;}
  this.renderExpansion();
  // A short braking cue stays visible; automatic panels never resize the
  // scene repeatedly as a drifting boat crosses a distance/speed threshold.
  const alert=this.element.querySelector<HTMLParagraphElement>('#lake-guide-alert')!;
  alert.hidden=!task.id.endsWith('-brake');
  if(!alert.hidden)alert.textContent=translateText('S / ↓ 减速至 2.6 节以下，再靠近。');
  this.contextAction=contextAction;
  this.element.dataset.guideState=task.id;this.element.dataset.guideStep=String(task.step);
  const touch=matchMedia('(max-width:900px),(pointer:coarse)').matches;
  const title=touch&&task.id==='depart'?'按住推进，驶离码头':task.title;
  const signature=JSON.stringify([task,touch]);
  if(signature!==this.signature){
   const changed=this.element.querySelector('h2')!.textContent!==title;
   this.signature=signature;
   this.element.querySelector('[data-guide-stage]')!.textContent=translateText(`${task.stageLabel??(task.step===6?'雾港 · 已归航':`序章 ${task.step}/5`)} ▾`);
   this.element.querySelector('h2')!.textContent=translateText(title);
   this.element.querySelector('[data-guide-detail]')!.textContent=translateText(task.detail);
   this.element.querySelector('[data-guide-control]')!.textContent=translateText(task.control);
   this.actionLabel=task.action==='approach'?'走近':task.action==='board'?'登船':task.actionLabel;
   this.actionDescription=task.actionLabel;
   if(changed)this.element.querySelector('.guide-announcement')!.textContent=translateText(title);
  }
  this.renderAction();
 }
 setWalking(walking:boolean){this.walking=walking;this.renderAction();}
 private renderAction(){
  const action=this.element.querySelector<HTMLButtonElement>('#lake-guide-action')!;
  this.element.dataset.walking=String(this.walking);action.hidden=this.contextAction&&!this.walking;
  action.textContent=translateText(this.walking?'停下':this.actionLabel);
  action.setAttribute('aria-label',translateText(this.walking?'停止自动走近':this.actionDescription));
 }
 showError(message:string){const error=this.element.querySelector<HTMLElement>('#lake-guide-error')!;error.textContent=translateText(message);error.hidden=false;this.element.hidden=false;if(!this.step)this.element.querySelector('h2')!.textContent=translateText('暂时无法继续');}
 clearError(){this.element.querySelector<HTMLElement>('#lake-guide-error')!.hidden=true;}
 destroy(){this.element.remove();}
}
