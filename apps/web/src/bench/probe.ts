// Surface for ARC-AGI-3 style environments: a colour frame and opaque actions.
// Nothing here explains the rules; the frame is the only source of truth.
import { $in, esc, type Bench } from './shared';

const colors = ['#ffffff', '#cccccc', '#999999', '#666666', '#333333', '#000000', '#e53aa3', '#ff7bcc', '#f93c31', '#1e93ff', '#88d8f1', '#ffdc00', '#ff851b', '#921231', '#4fcc30', '#a356d6'];
const keys: Record<string, string> = { ArrowUp: 'ACTION1', ArrowDown: 'ACTION2', ArrowLeft: 'ACTION3', ArrowRight: 'ACTION4', w: 'ACTION1', s: 'ACTION2', a: 'ACTION3', d: 'ACTION4', r: 'RESET' };
const keycap: Record<string, string> = { ACTION1: '↑', ACTION2: '↓', ACTION3: '←', ACTION4: '→', RESET: 'R' };
const queue: string[] = [];
let draining = false;
export const probe: Bench = {
  noSubmit: true,
  body(c, ctx) {
    const s = c.state, available: string[] = s.available_actions ?? [];
    return `<div class="surface probe"><div class="probe-status"><span class="probe-state state-${esc(s.state)}">${esc(s.state)}</span><span>levels_completed <b>${s.levels_completed}</b> / ${s.win_levels}</span><span>actions <b>${s.action_count}</b></span></div>
     <div class="probe-screen" id="probe-screen" tabindex="0" data-keep="probe" aria-label="环境画面。方向键发送 ACTION1 至 ACTION4，R 键发送 RESET。"><canvas id="probe-frame"></canvas></div>
     <div class="probe-actions">${(c.data.actions ?? []).map((a: { name: string }) => `<button type="button" class="button compact" data-probe="${esc(a.name)}" ${ctx.readOnly || ctx.busy || !available.includes(a.name) ? 'disabled' : ''}><kbd>${keycap[a.name] ?? ''}</kbd> ${esc(a.name)}</button>`).join('')}</div>
     <p class="bench-fine">环境只返回画面、状态和关卡数。点一下画面后可以用键盘操作。${ctx.observation.task ? '' : '<button type="button" class="text-button" data-open-arc>去玩官方公开的 ARC-AGI-3 环境 →</button>'}</p></div>`;
  },
  mount(root, c, ctx) {
    const frame: number[][] = c.state.frame ?? [], canvas = $in<HTMLCanvasElement>(root, '#probe-frame')!;
    canvas.width = frame[0]?.length ?? 1; canvas.height = frame.length || 1;
    const context = canvas.getContext('2d')!;
    frame.forEach((row, y) => row.forEach((color, x) => { context.fillStyle = colors[color] ?? '#000'; context.fillRect(x, y, 1, 1); }));
    // Keys pressed while an action is in flight wait their turn instead of being dropped.
    const send = async (name: string) => {
      if (ctx.readOnly || !(c.state.available_actions ?? []).includes(name) || queue.push(name) > 8 || draining) return;
      draining = true;
      while (queue.length) if (!await ctx.act(queue.shift()!, {})) queue.length = 0;
      draining = false;
    };
    root.querySelectorAll<HTMLButtonElement>('[data-probe]').forEach(b => b.onclick = () => void send(b.dataset.probe!));
    $in(root, '#probe-screen')!.onkeydown = e => { const name = keys[e.key]; if (name) { e.preventDefault(); void send(name); } };
  },
};
