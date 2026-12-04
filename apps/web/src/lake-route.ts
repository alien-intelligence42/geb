import { localizeHTML, translateText } from './i18n';
import './lake-route.css';
import type { Journey, StoryNode } from './journey';

export type LakeRouteChoice='harbor'|'benchmark';

/** Task selection changes the player's focus; only server facts show progress. */
export class LakeRoute {
 private readonly element=document.createElement('section');
 private readonly events=new AbortController();
 private readonly harbor:HTMLButtonElement;
 private readonly benchmark:HTMLButtonElement;
 private readonly locked:HTMLElement;
 private readonly nodes:HTMLOListElement;
 private nodeSignature='';
 private destroyed=false;

 constructor(host:HTMLElement,choose:(route:LakeRouteChoice)=>void,selectNode:(index:number)=>void){
  this.element.id='lake-route';this.element.tabIndex=-1;
  this.element.setAttribute('aria-labelledby','lake-route-title');
  this.element.innerHTML=localizeHTML(`<h3 id="lake-route-title">选择任务</h3><div class="lake-route-choices">
   <button type="button" class="lake-route-choice" data-lake-route="harbor" aria-pressed="false" disabled>
    <span class="lake-route-heading"><strong>雾港归航</strong><span class="lake-route-selection">选择任务</span></span>
    <span class="lake-route-kind">原创航程 · 自动保存</span>
    <span class="lake-route-description">修好航灯，把失联的勘测艇带回港。</span>
    <span class="lake-route-progress" data-harbor-progress></span>
   </button>
   <div class="lake-route-benchmark">
    <button type="button" class="lake-route-choice" data-lake-route="benchmark" aria-pressed="false" disabled>
     <span class="lake-route-heading"><strong>失联的航路</strong><span class="lake-route-selection">选择任务</span></span>
     <span class="lake-route-kind">ARC-AGI-3 原生环境</span>
     <span class="lake-route-description">探索原生环境，完成关卡恢复信标、接通木桥。</span>
     <span class="lake-route-progress"><span data-benchmark-stage></span><span data-benchmark-signals></span></span>
    </button>
    <p id="lake-route-benchmark-lock" class="lake-route-lock" hidden></p>
   </div>
  </div><details id="lake-route-nodes"><summary>航路与重访 · 三座回声站</summary><ol></ol></details>`);
  this.harbor=this.element.querySelector('[data-lake-route="harbor"]')!;
  this.benchmark=this.element.querySelector('[data-lake-route="benchmark"]')!;
  this.locked=this.element.querySelector('#lake-route-benchmark-lock')!;
  this.nodes=this.element.querySelector('ol')!;
  host.prepend(this.element);
  for(const [button,route] of [[this.harbor,'harbor'],[this.benchmark,'benchmark']] as const){
   button.addEventListener('click',()=>{
    // Also honour a disabled ancestor fieldset while the menu finishes pausing.
    if(!this.destroyed&&!button.matches(':disabled'))choose(route);
   },{signal:this.events.signal});
  }
  this.nodes.addEventListener('click',event=>{const button=(event.target as Element).closest<HTMLButtonElement>('[data-lake-node]');if(button&&!button.matches(':disabled'))selectNode(Number(button.dataset.lakeNode));},{signal:this.events.signal});
 }

 set(journey:Journey,route:LakeRouteChoice,selectedGate:number|null=null):void{
  if(this.destroyed)return;
  const corridor=journey.corridor;
  const locked=!journey.arc_ready?'本地原生环境尚未安装。':corridor?.ferry?.aboard?'先靠泊下船，再选择这条航路。':'';
  this.harbor.disabled=false;this.benchmark.disabled=!!locked;
  this.locked.hidden=!locked;this.locked.textContent=translateText(locked);
  if(locked)this.benchmark.setAttribute('aria-describedby',this.locked.id);
  else this.benchmark.removeAttribute('aria-describedby');
  for(const [button,value] of [[this.harbor,'harbor'],[this.benchmark,'benchmark']] as const){
   const current=value===route;button.setAttribute('aria-pressed',String(current));
   button.querySelector('.lake-route-selection')!.textContent=translateText(current?'当前任务':button.disabled?'暂不可选':'选择任务');
  }
  this.element.querySelector('[data-harbor-progress]')!.textContent=translateText(!corridor?'尚未出发':corridor.ferry?.skiff.recovered?'已归航 · 勘测艇已带回':corridor.optics?.restored?'航灯已修复 · 救援待完成':'航灯待修复 · 救援待完成');

  const notes=journey.field_notes??[];
  // A saved observation is a committed native action. Selection alone proves nothing.
  const hunt=journey.echo_hunt;
  const operated=notes.length>0||!!(hunt?.last_result&&!hunt.last_result.cancelled)||!!hunt?.catches.length;
  const recovered=journey.signals>0;
  const stage=recovered?'已恢复信标':operated?'已实际操作':'尚未归档观察';
  this.benchmark.dataset.progress=recovered?'recovered':operated?'operated':'unrecorded';
  this.element.querySelector('[data-benchmark-stage]')!.textContent=translateText(stage);
  this.element.querySelector('[data-benchmark-signals]')!.textContent=translateText(`信标 ${journey.signals} / 3`);
  const active=route==='benchmark'?(selectedGate??journey.nodes.findIndex(node=>node.unlocked&&!node.recovered)):-1;
  const signature=JSON.stringify([locked,active,journey.nodes.map(node=>[node.game_id,node.title,node.unlocked,node.recovered,node.mastered])]);
  if(signature!==this.nodeSignature){
   this.nodeSignature=signature;
   this.nodes.replaceChildren(...journey.nodes.slice(0,3).map((node,index)=>this.node(node,index,!!locked,active===index)));
  }
 }

 focus():void{
  if(this.destroyed)return;
  const button=this.element.querySelector<HTMLButtonElement>('[aria-pressed="true"]:not(:disabled)')??this.element.querySelector<HTMLButtonElement>('button:not(:disabled)');
  (button??this.element).focus({preventScroll:true});
  this.element.scrollIntoView({block:'nearest',inline:'nearest'});
 }

 destroy():void{
  if(this.destroyed)return;
  this.destroyed=true;this.events.abort();this.element.remove();
 }

 private node(node:StoryNode,index:number,unavailable:boolean,active:boolean):HTMLLIElement{
  const item=document.createElement('li');item.dataset.gameId=node.game_id;
  item.dataset.unlocked=String(node.unlocked);item.dataset.recovered=String(node.recovered);item.dataset.mastered=String(node.mastered);
  const number=document.createElement('span');number.className='lake-route-node-number';number.textContent=translateText(String(index+1));number.setAttribute('aria-hidden','true');
  const button=document.createElement('button');button.type='button';button.dataset.lakeNode=String(index);button.disabled=unavailable||!node.unlocked;button.setAttribute('aria-label',translateText(`${node.recovered?'重访':'前往'}${node.title}`));if(active)button.setAttribute('aria-current','step');
  const copy=document.createElement('div');
  const title=document.createElement('strong');title.textContent=translateText(node.title);
  const state=document.createElement('p');state.textContent=translateText(!node.unlocked?'恢复前一枚信标后解锁':node.mastered?'全部关卡已通关 · 可重访':node.recovered?'信标已恢复 · 可继续余下关卡':active?'当前目标 · 完成一关接通信标':'已解锁 · 设为下一目标');
  copy.append(title,state);button.append(number,copy);item.append(button);return item;
 }
}
