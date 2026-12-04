import { localizeHTML, translateText } from './i18n';
import './ferry.css';
import type {FerryState,FerryNavigation} from './ferry-types';
import {ferryGuidance} from './ferry-guidance';

export type FerryAction={type:'board'}|{type:'tow';attach:boolean}|{type:'moor'};

/** The chart is an instrument, never a click-to-complete or autopilot control. */
export class FerryPanel {
 private panel=document.createElement('section');
 private hud=document.createElement('div');
 private chart=document.createElement('div');
 private chartKey='';
 private bodyKey='';
 constructor(sidebar:HTMLElement,viewport:HTMLElement,private hooks:{act:(action:FerryAction)=>void;approach:()=>void;explore:()=>void;chartChanged:(open:boolean)=>void}){
  this.panel.id='ferry-mission';this.panel.hidden=true;sidebar.prepend(this.panel);
  this.hud.id='ferry-helm';this.hud.hidden=true;viewport.append(this.hud);
  this.chart.className='ferry-chart-overlay';this.chart.hidden=true;viewport.append(this.chart);
  this.chart.innerHTML=localizeHTML('<button type="button" aria-label="收起航图">航图 · 北 ↑ <small>已暂停</small><span>×</span></button><p class="ferry-chart-goal"></p><div></div>');
  this.chart.querySelector('button')!.onclick=()=>this.toggleChart(false);
  this.panel.innerHTML=localizeHTML('<div class="ferry-kicker">第二程 · 归航</div><h2></h2><p class="ferry-story"></p><div class="ferry-actions"></div><div class="ferry-pilot-help" aria-label="驾驶操作"><p><kbd>W / ↑</kbd> 加油 · <kbd>S / ↓</kbd> 减速 / 倒车</p><p><kbd>A / D</kbd> 转舵 · <kbd>E</kbd> 系缆 / 靠泊</p><small>松开油门仍会滑行。鼠标只改变视线，转向要用船舵。</small></div><div class="ferry-chart-heading"><span>航海草图</span><span>北 ↑</span></div><svg class="ferry-chart" viewBox="-25 -39 36 47" role="img" aria-label="湖湾航图，标出自己、目标勘测艇、码头、浅滩与真实航迹"><g class="chart-static"></g><g class="chart-route"></g><g class="chart-live"></g></svg><ul class="ferry-chart-legend" aria-label="航图图例"><li><i class="chart-mark-self"></i>自己</li><li><i class="chart-mark-target"></i>目标 · 勘测艇</li><li><i class="chart-mark-berth"></i>码头</li><li><i class="chart-mark-shoal"></i>浅滩 / 礁石</li></ul><p class="ferry-chart-caption"></p><details class="ferry-help"><summary>航道与拖带技巧</summary><p>航图标出浅滩、礁石和浮标。水流会让船偏离原来的航向；拖缆会拉住船尾，转弯时要给身后的小艇留出空间。</p><p>靠近小艇或码头，松 W、按 S 减速至 2.6 节以下，等 E 操作出现。缆绳挂住时可以解缆，绕回来重新连接。</p></details>');
  this.hud.innerHTML=localizeHTML('<div class="ferry-instruments"><span>艇速 <strong data-speed>0.0</strong> 节</span><span data-course></span><button type="button" data-ferry-context hidden></button><button type="button" data-ferry-action="chart" aria-expanded="false">航图</button></div>');
  for(const el of [this.panel,this.hud])el.addEventListener('click',e=>{
   const action=(e.target as HTMLElement).closest<HTMLButtonElement>('[data-ferry-action]')?.dataset.ferryAction;
   if(action==='board')this.hooks.act({type:'board'});
   else if(action==='attach'||action==='detach')this.hooks.act({type:'tow',attach:action==='attach'});
   else if(action==='moor')this.hooks.act({type:'moor'});
   else if(action==='approach')this.hooks.approach();
   else if(action==='explore')this.hooks.explore();
   else if(action==='chart')this.toggleChart(this.chart.hidden);
  });
 }
 set(f:FerryState|undefined,n:FerryNavigation|undefined,restored:boolean,lit:boolean,busy:boolean){
  this.panel.hidden=!f||!n||!restored;this.hud.hidden=!f?.aboard;
  if(!f?.aboard)this.toggleChart(false);
  if(!f||!n||!restored)return;
  const speed=Math.hypot(f.boat.vx,f.boat.vy),heading=(Math.round(f.boat.heading*180/Math.PI)%360+360)%360;
  const guide=ferryGuidance(f,n);
  const context=this.hud.querySelector<HTMLButtonElement>('[data-ferry-context]')!;
  context.hidden=!['attach','moor'].includes(guide.action);
  if(context.hidden)delete context.dataset.ferryAction;else context.dataset.ferryAction=guide.action;
  context.textContent=translateText(guide.actionLabel);context.disabled=busy;
  const completed=f.skiff.recovered&&!f.aboard;
  this.panel.querySelector<HTMLElement>('.ferry-pilot-help')!.hidden=completed;
  this.panel.querySelector<HTMLElement>('.ferry-help')!.hidden=completed;
  const key=[guide.id,f.phase,f.aboard,f.can_board,f.can_attach,f.can_detach,f.can_moor,lit,busy].join(':');
  if(key!==this.bodyKey){
   this.bodyKey=key;
   this.panel.querySelector('h2')!.textContent=translateText(guide.title);
   this.panel.querySelector('.ferry-story')!.textContent=translateText(guide.detail);
   const chartHint=guide.id.endsWith('-brake')?guide.detail:['target-close','attach','moor','tow-close'].includes(guide.id)?guide.control:'';
   this.chart.querySelector('.ferry-chart-goal')!.textContent=translateText(`当前目标：${guide.title}${chartHint?`。${chartHint}`:''}`);
   const button=(action:string,label:string,secondary=false)=>`<button class="button compact full${secondary?' ferry-secondary':''}" data-ferry-action="${action}" ${busy?'disabled':''}>${label}</button>`;
   let actions=guide.action==='chart'?'':button(guide.action,guide.actionLabel);
   if(f.aboard&&f.can_moor&&guide.action!=='moor')actions+=button('moor','靠泊下船',true);
   if(f.can_detach)actions+=button('detach','解开拖缆',true);
   if(f.skiff.recovered&&!f.aboard)actions+=button('explore','留在湖边，继续探索',true);
   this.panel.querySelector('.ferry-actions')!.innerHTML=localizeHTML(actions);
  }
  this.hud.querySelector('[data-speed]')!.textContent=translateText((speed*5.8315).toFixed(1));
  this.hud.querySelector('[data-course]')!.textContent=translateText(`航向 ${String(heading).padStart(3,'0')}°`);
  this.panel.querySelector('.chart-mark-target')!.nextSibling!.textContent=translateText(f.skiff.recovered?'勘测艇 · 已停泊':f.skiff.attached?'勘测艇 · 拖带中':'目标 · 勘测艇');
  this.panel.querySelector('.chart-mark-berth')!.nextSibling!.textContent=translateText(completed?'码头 · 已归航':f.skiff.attached||f.skiff.recovered?'目标 · 码头':'码头');
  const navigationKey=JSON.stringify(n);
  if(navigationKey!==this.chartKey){
   this.chartKey=navigationKey;
   this.panel.querySelector('.chart-static')!.innerHTML=localizeHTML(this.staticChart(n));
  }
  const route=f.route;
  this.panel.querySelector('.chart-route')!.innerHTML=localizeHTML(['outbound','towing'].map(leg=>{
   const points=route.filter(p=>p.leg===leg).map(p=>`${p.x},${p.y}`).join(' ');
   return `<polyline points="${points}" fill="none" stroke="${leg==='outbound'?'#849b9c':'#e7c583'}" stroke-width=".16" stroke-linejoin="round"/>`;
  }).join(''));
  this.panel.querySelector('.chart-live')!.innerHTML=localizeHTML(`<circle cx="${f.skiff.x}" cy="${f.skiff.y}" r=".5" fill="${f.skiff.recovered?'#e8c682':'#d58a72'}"/><path d="M 0 -.65 L .42 .48 L 0 .24 L -.42 .48 Z" transform="translate(${f.boat.x} ${f.boat.y}) rotate(${heading})" fill="#f5edd9" stroke="#142932" stroke-width=".1"/>${f.skiff.attached?`<path d="M ${f.boat.x} ${f.boat.y} L ${f.skiff.x} ${f.skiff.y}" stroke="#ddc797" stroke-width=".12"/>`:''}`);
  if(!this.chart.hidden)this.renderChartOverlay();
  this.panel.querySelector('.ferry-chart-caption')!.textContent=translateText(f.phase==='returned'?`保存的航迹 · 航程 ${Math.round(f.distance*3)} m · ${Math.floor(f.elapsed/60)} 分 ${Math.floor(f.elapsed%60)} 秒`:`${f.skiff.attached?'金线：拖带返航':'灰线：驶出的航迹'} · 横流 ${Math.round(Math.hypot(f.current.x,f.current.y)*300)} cm/s`);
 }
 private staticChart(n:FerryNavigation):string {
  // Navigation is authored by the same server that resolves hull collisions.
  const rocks=n.rocks.map(r=>`<circle cx="${r.x}" cy="${r.y}" r="${r.r}" fill="#47524b" stroke="#718075" stroke-width=".12"/>`).join('');
  const land=n.land.map(r=>`<rect x="${r.min_x}" y="${r.min_y}" width="${r.max_x-r.min_x}" height="${r.max_y-r.min_y}" fill="#596456"/>`).join('');
  const buoys=n.buoys.map(b=>`<circle cx="${b.x}" cy="${b.y}" r=".2" fill="#e6c578"/>`).join('');
  return `<path d="M -25 -30 H 11 M -25 -20 H 11 M -25 -10 H 11 M -25 0 H 11 M -20 -39 V 8 M -10 -39 V 8 M 0 -39 V 8" stroke="#adc0b7" stroke-opacity=".09" stroke-width=".1"/>${land}${rocks}${buoys}<circle cx="${n.berth.x}" cy="${n.berth.y}" r=".45" fill="#edcf91"/><text x="${n.berth.x+1}" y="${n.berth.y+.3}" fill="#ddcfac" font-size="1.2">码头</text><text x="1" y="-19" fill="#99b4b7" font-size="1">横流 →</text><text x="-11" y="-9.5" fill="#c6c8ad" font-size="1">礁间航道</text>`;
 }
 private renderChartOverlay(){this.chart.querySelector('div')!.replaceChildren(this.panel.querySelector('.ferry-chart')!.cloneNode(true),this.panel.querySelector('.ferry-chart-legend')!.cloneNode(true));}
 showChart(){this.toggleChart(true);}
 get chartOpen(){return !this.chart.hidden;}
 private toggleChart(open:boolean){if(open===this.chartOpen)return;this.chart.hidden=!open;this.hud.querySelector('[data-ferry-action="chart"]')!.setAttribute('aria-expanded',String(open));if(open)this.renderChartOverlay();this.hooks.chartChanged(open);}
 destroy(){this.panel.remove();this.hud.remove();this.chart.remove();}
}
