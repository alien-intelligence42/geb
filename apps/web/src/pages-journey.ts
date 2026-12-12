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
  start: (world: string) => Promise<void>;
  resume: (id: string) => void;
  credentials: () => Record<string, string>;
}
export class PagesJourney {
  // Keep first-clear evidence separate from the route currently being played.
  private completed = new Set<string>();
  private progress = new Set<string>();
  private active = new Map<string, string>();
  private restarting = false;
  private snapshot?: string;
  constructor(private hooks: Hook) {}
  // Another tab may have finished a chapter since this tab was opened.
  private refresh() {
    try {
      const raw = localStorage.getItem(key);
      if (!raw || raw === this.snapshot) return;
      const saved = JSON.parse(raw);
      this.completed = new Set(saved.completed);
      this.progress = new Set(saved.progress ?? this.completed);
      this.active.clear();
      // Earlier versions kept just one active run. A paused chapter survives
      // a visit to a different world even though lastRun changes.
      for (const [world] of chapters) {
        const id = saved.runs?.[world] ?? (saved.active?.world === world ? saved.active.run : undefined);
        if (typeof id === 'string') this.active.set(world, id);
      }
      this.snapshot = raw;
    } catch { /* The run is still available in the browser's session history. */ }
  }
  observe(o: Observation) {
    if (o.mode !== 'adventure' || o.task || !chapters.some(([id]) => id === o.world_view.id)) return;
    this.refresh();
    const world = o.world_view.id;
    // The launch may fail or first report the outgoing expedition's pause.
    // Begin the new route only once its first playable frame has been saved.
    if (this.restarting && world === 'guild' && o.status === 'RUNNING' && o.seq === 0) {
      this.restarting = false;
      this.progress.clear();
      this.active.clear();
    }
    if (o.progress.portal_open && o.status === 'FINISHED') {
      this.completed.add(world);
      this.progress.add(world);
    }
    if (o.status === 'RUNNING' || o.status === 'PAUSED') {
      // Watching a demonstration should not displace a paused player.
      if (o.actor !== 'agent' || !this.active.has(world)) this.active.set(world, o.run_id);
    } else if (this.active.get(world) === o.run_id) this.active.delete(world);
    try {
      const raw = JSON.stringify({
        completed: [...this.completed], progress: [...this.progress], runs: Object.fromEntries(this.active),
      });
      if (raw !== this.snapshot) localStorage.setItem(key, raw);
      this.snapshot = raw;
    } catch { /* Keep journal progress in memory when local storage is unavailable. */ }
  }
  open() {
    this.refresh();
    const next = chapters.find(([id]) => !this.progress.has(id));
    const run = next && this.active.get(next[0]);
    const resume = run && this.hooks.credentials()[run] ? run : undefined;
    const restored = chapters.every(([id]) => this.completed.has(id));
    const action = resume ? '继续上次远征' : next ? '开始冒险' : '再走一次航路';
    this.hooks.show(`<div class="modal-heading"><div><div class="eyebrow">THE GUILD · MAIN STORY</div><h2>失联的航路</h2></div>
      <button class="icon-button" data-close aria-label="关闭">×</button></div>
      <p class="story-chapter">${next?.[1] ?? '航路已恢复 · 归航者'}</p>
      <p class="story-dialogue">${next?.[2] ?? '艾琳：回讯到了！他们已经看见公会的灯光，正沿着你接通的航路回家。'}</p>
      <ol class="story-route">${chapters.map(([id,title]) => `<li>${this.progress.has(id) ? '✓ ' : ''}${title}</li>`).join('')}</ol>
      ${restored ? '<p class="story-reward">已获得：归航者徽记</p>' : ''}
      <button id="story-continue" class="button primary full">${action}</button>`);
    const button = document.querySelector<HTMLButtonElement>('#story-continue')!;
    button.addEventListener('click', async () => {
      if (resume) return this.hooks.resume(resume);
      button.disabled = true;
      this.restarting = !next;
      try { await this.hooks.start(next?.[0] ?? 'guild'); }
      finally {
        this.restarting = false;
        button.disabled = false;
      }
    });
  }
}
