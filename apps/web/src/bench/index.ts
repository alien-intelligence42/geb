// The level workbench. Every benchmark level opens here: the client's request
// (the benchmark's real task input) on the left, the benchmark's working
// surface in the middle, and the evaluator's rule and verdict always in view.
// Each action taken on the surface is a game action sent to the Rust core.
import '../bench.css';
import type { Challenge, GameEvent, Observation } from '../types';
import { draft, esc, resetBenchDrafts, rich, setDraft, type Bench, type BenchCtx } from './shared';
import { arc, ledger, math } from './answers';
import { probe } from './probe';
import { tools } from './tools';
import { research } from './research';
import { code, repo } from './code';
import { desktop, web } from './sim';

const benches: Record<string, Bench> = { ledger, math, arc, probe, tools, research, code, repo, web, desktop };
export const isBench = (c: Challenge) => c.kind in benches && (c.kind !== 'arc' || Array.isArray(c.data.inputs));

// One action at a time: a click made while the previous action is still on its
// way to the core is queued, not dropped.
let tail: Promise<unknown> = Promise.resolve();
function queued<T>(job: () => Promise<T>): Promise<T> {
  const run = tail.then(job, job);
  tail = run.catch(() => undefined);
  return run;
}
export interface ShellHooks {
  show(html: string): HTMLElement;
  icon(name: string): string;
  hint(): void;
  leave(): void;
  pause(): void;
  /** Unqueued senders and the facts of the current render. */
  ctx: Omit<BenchCtx, 'sequence'>;
}
function origin(c: Challenge): string {
  const s = c.data.source ?? {};
  if (s.origin === 'upstream' || s.origin === 'authorized') return `<span class="bench-origin real">真实原题 · ${esc(s.benchmark)} ${esc(s.split ?? '')} ${esc(s.task_id ?? '')}</span>`;
  if (s.origin === 'synthetic_fixture') return '<span class="bench-origin">测试样例</span>';
  return `<span class="bench-origin">GEB 原创 · ${esc(s.benchmark ?? c.pack.toUpperCase())} 同协议</span>`;
}
function sourceDetail(c: Challenge): string {
  const s = c.data.source ?? {};
  const rows = [
    s.note ? `<p>${esc(s.note)}</p>` : '',
    s.task_id ? `<p>题号 <code>${esc(s.task_id)}</code>${s.split ? ` · ${esc(s.split)}` : ''}</p>` : '',
    s.url ? `<p><a href="${esc(s.url)}" target="_blank" rel="noreferrer">${esc(String(s.url).replace(/^https?:\/\//, '').slice(0, 64))}…</a></p>` : '',
    s.license ? `<p>许可 ${esc(s.license)}${s.version ? ` · 版本 <code>${esc(String(s.version).slice(0, 12))}</code>` : ''}</p>` : '',
  ].join('');
  return rows ? `<details class="bench-rule"><summary>来源</summary>${rows}</details>` : '';
}
function actionSpace(c: Challenge): string {
  const actions: { name: string; args?: Record<string, unknown>; description?: string }[] = c.data.actions ?? [];
  if (!actions.length) return '';
  return `<details class="bench-rule"><summary>动作空间 (${actions.length})</summary><ul class="bench-actions-doc">${actions.map(a => `<li><code>${esc(a.name)}${Object.keys(a.args ?? {}).length ? ` ${esc(JSON.stringify(a.args))}` : ''}</code><span>${esc(a.description ?? '')}</span></li>`).join('')}</ul><p class="bench-fine">真人与 Agent 使用同一组动作；每个动作都计入行动预算并写入回放。</p></details>`;
}
/** Remember focus, caret and scroll so a re-render does not interrupt typing. */
function remember(root: HTMLElement | null) {
  const active = document.activeElement as HTMLInputElement | null;
  const key = active?.closest?.('.bench') ? active.dataset.keep : undefined;
  const caret = key && 'selectionStart' in active! ? [active!.selectionStart, active!.selectionEnd] : null;
  const scroll = new Map<string, number>();
  root?.querySelectorAll<HTMLElement>('[data-scroll]').forEach(e => scroll.set(e.dataset.scroll!, e.scrollTop));
  return (next: HTMLElement) => {
    next.querySelectorAll<HTMLElement>('[data-scroll]').forEach(e => { const top = scroll.get(e.dataset.scroll!); if (top !== undefined) e.scrollTop = top; });
    if (!key) return;
    const target = next.querySelector<HTMLInputElement>(`[data-keep="${CSS.escape(key)}"]`);
    if (!target) return;
    target.focus({ preventScroll: true });
    try { if (caret && caret[0] !== null) target.setSelectionRange(caret[0], caret[1]); } catch { /* not a text field */ }
  };
}
export function benchPanel(c: Challenge, hooks: ShellHooks) {
  const bench = benches[c.kind], { icon } = hooks, raw = { act: hooks.ctx.act, submit: hooks.ctx.submit };
  const ctx: BenchCtx = { ...hooks.ctx, act: (name, args) => queued(() => raw.act(name, args)), submit: answer => queued(() => raw.submit(answer)), sequence: job => queued(() => job(raw)) };
  const o = ctx.observation;
  const restore = remember(document.querySelector<HTMLElement>('.bench'));
  const brief = c.data.brief;
  const verdict = c.state?.verdict;
  const budget = o.remaining_budget;
  const adventure = o.mode === 'adventure' && !o.task;
  const html = `<form id="challenge-form" class="bench" data-kind="${esc(c.kind)}" novalidate>
   <header class="bench-head"><div><div class="eyebrow">${esc(c.data.source?.benchmark ?? c.pack.toUpperCase())}${c.data.tier ? ` · ${esc(c.data.tier)}` : ''}</div><h2>${esc(c.title)}</h2></div>
    <div class="bench-badges">${origin(c)}<span class="native-badge">${esc(c.evaluation_label)}</span>${ctx.readOnly ? '<span class="tiny-tag">只读观察</span>' : ''}</div>
    <button type="button" class="icon-button" data-close aria-label="收起工作台">${icon('close')}</button></header>
   <div class="bench-grid"><aside class="bench-brief" data-scroll="brief">
     ${brief ? `<section class="bench-npc"><span class="npc-mark" aria-hidden="true">${esc(String(brief.from).slice(0, 1))}</span><div><strong>${esc(brief.from)}</strong><small>${esc(brief.role)}</small></div><p>${esc(brief.text)}</p></section>` : ''}
     <section class="bench-task"><h3>${c.kind === 'repo' ? `Issue #${esc(c.data.issue?.number ?? '')}` : c.kind === 'probe' ? '环境' : '任务原文'}</h3><div class="bench-prompt">${rich(c.prompt, c.kind === 'math' || c.pack === 'math')}</div></section>
     ${c.data.scoring ? `<details class="bench-rule" open><summary>评测规则</summary><p>${esc(c.data.scoring)}</p></details>` : ''}${actionSpace(c)}${sourceDetail(c)}
    </aside>
    <section class="bench-env">${bench.body(c, ctx)}</section></div>
   <footer class="bench-foot"><div class="challenge-feedback ${verdict && o.message.includes(verdict.message) ? (verdict.success ? 'good' : 'bad') : ''}" role="status">${esc(o.message)}</div>
    <div class="bench-budget"><span title="每个任务动作消耗一次行动">行动 <b>${budget.actions}</b> / ${budget.max_actions}</span><span>提交 <b>${budget.submissions}</b> / ${budget.max_submissions}</span>${c.attempts ? `<span>已评测 ${c.attempts} 次</span>` : ''}</div>
    <div class="bench-buttons">${o.actor === 'agent' && ['RUNNING', 'PAUSED'].includes(o.status) ? `<button type="button" class="text-button" id="challenge-pause">${o.status === 'PAUSED' ? '继续 Agent' : '暂停 Agent'}</button>` : ''}
     <button type="button" class="text-button" id="hint" ${ctx.readOnly || !adventure ? 'disabled' : ''}>${icon('book')} 提示 (${budget.tool_calls}/${budget.max_tools})</button>
     ${!ctx.readOnly && adventure ? '<button type="button" class="text-button" id="leave-challenge">离开，稍后重来</button>' : ''}
     ${bench.noSubmit ? '' : `<button class="button primary" type="submit" ${ctx.readOnly || ctx.busy ? 'disabled' : ''}>${icon('check')} ${esc(bench.submitLabel?.(c) ?? '提交评测')}</button>`}</div></footer></form>`;
  const root = hooks.show(html);
  const form = root.querySelector<HTMLFormElement>('#challenge-form')!;
  // Draft fields save themselves; modules only read them back.
  form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-draft]').forEach(field => {
    const saved = draft(c, field.dataset.draft!, '\u0001');
    if (saved !== '\u0001') field.value = saved;
    field.addEventListener('input', () => setDraft(c, field.dataset.draft!, field.value));
  });
  bench.mount(form, c, ctx);
  form.querySelector('#hint')?.addEventListener('click', hooks.hint);
  form.querySelector('#leave-challenge')?.addEventListener('click', hooks.leave);
  form.querySelector('#challenge-pause')?.addEventListener('click', hooks.pause);
  form.onsubmit = async event => {
    event.preventDefault();
    if (ctx.readOnly || ctx.busy || bench.noSubmit) return;
    try {
      // Saving, flushing and submitting form one turn; nothing can slip in between.
      await ctx.sequence(async senders => {
        if (bench.before && !await bench.before(form, c, { ...ctx, ...senders, sequence: job => job(senders) })) return;
        await senders.submit(bench.answer ? bench.answer(form, c) : null);
      });
    } catch (error) { ctx.toast((error as Error).message); }
  };
  restore(form);
}
/** What the evaluator said, in the benchmark's own terms, once a level is solved. */
export function levelResult(event: GameEvent, icon: (name: string) => string): string | null {
  const metric: string | undefined = event.data?.verdict?.summary || event.data?.metric;
  if (!event.data?.success || !metric) return null;
  return `<div class="bench-result"><div class="result-emblem">${icon('gem')}</div><div class="eyebrow">EVALUATOR VERDICT</div><h2>通过</h2><p class="bench-metric">${esc(metric)}</p><p class="result-message">${esc(event.message)}</p><p class="bench-fine">${event.data.evaluation_label === 'UNVERIFIED' ? '真实原题，按官方规则的本地移植判定；不是官方排行榜成绩。' : 'GEB 原创任务，按该 Benchmark 的协议与判定规则运行；不是官方成绩。'}</p><button class="button primary full" data-close autofocus>回到地图</button></div>`;
}
export { resetBenchDrafts };
export type { Bench, BenchCtx };
