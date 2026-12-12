import type { Observation } from './types';

// Pages has no external ARC runtime. Its route uses three native expeditions
// and only advances from their actual portal events. No benchmark claims.
const chapters = [
  ['guild', '序章 · 重启公会传送门', '艾琳：远征队失去了音讯，传送门也熄灭了。米洛的补给、研究台的符文和诺瓦的设备，是我们重新出发的第一步。'],
  ['arc12', '第一幕 · 石上留下的航路', '艾琳：传送门恢复了，但远征队还没回来。去镜像遗迹复原三段拓印，找出他们走过的路。'],
  ['arc3', '第二幕 · 折返迷廊', '诺瓦：三段拓印都指向折返迷廊。穿过三道试炼，点亮那边的传送门，给远征队发出归航信号。'],
];
const key = 'geb.guild.route.v1';
interface Hook {
  show: (html: string) => void;
  start: (world: string) => void;
  resume: (id: string) => void;
  credentials: () => Record<string, string>;
}
export class PagesJourney {
  private completed = new Set<string>();
  private active?: { run: string; world: string };
  constructor(private hooks: Hook) {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
      this.completed = new Set(saved.completed);
      this.active = saved.active;
    } catch { /* The run is still available in the browser's session history. */ }
  }
  observe(o: Observation) {
    if (o.mode !== 'adventure' || o.task || !chapters.some(([id]) => id === o.world_view.id)) return;
    const world = o.world_view.id;
    if (o.progress.portal_open && o.status === 'FINISHED') this.completed.add(world);
    if (o.status === 'RUNNING' || o.status === 'PAUSED') this.active = {run:o.run_id, world};
    else if (this.active?.run === o.run_id) this.active = undefined;
    try {
      localStorage.setItem(key, JSON.stringify({completed:[...this.completed], active:this.active}));
    } catch { /* Keep journal progress in memory when local storage is unavailable. */ }
  }
  open() {
    const next = chapters.find(([id]) => !this.completed.has(id));
    const resume = next && this.active?.world === next[0] && this.active.run === localStorage.getItem('geb.guild.lastRun') &&
      this.hooks.credentials()[this.active.run] ? this.active.run : undefined;
    const action = resume ? '继续上次远征' : next ? '开始冒险' : '再走一次航路';
    this.hooks.show(`<div class="modal-heading"><div><div class="eyebrow">THE GUILD · MAIN STORY</div><h2>失联的航路</h2></div>
      <button class="icon-button" data-close aria-label="关闭">×</button></div>
      <p class="story-chapter">${next?.[1] ?? '航路已恢复 · 归航者'}</p>
      <p class="story-dialogue">${next?.[2] ?? '艾琳：回讯到了！他们已经看见公会的灯光，正沿着你接通的航路回家。'}</p>
      <ol class="story-route">${chapters.map(([id,title]) => `<li>${this.completed.has(id) ? '✓ ' : ''}${title}</li>`).join('')}</ol>
      <button id="story-continue" class="button primary full">${action}</button>`);
    document.querySelector('#story-continue')!.addEventListener('click', () => {
      if (resume) this.hooks.resume(resume);
      else this.hooks.start(next?.[0] ?? 'guild');
    });
  }
}
