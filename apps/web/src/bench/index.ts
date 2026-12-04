import { languageMenu, translateText } from '../i18n';
// The level workbench. Every benchmark level opens here: the client's request
// (the benchmark's real task input) on the left, the benchmark's working
// surface in the middle, and the evaluator's rule and verdict always in view.
// Each action taken on the surface is a game action sent to the Rust core.
import '../bench.css';
import type { Challenge, GameEvent, Observation } from '../types';
import { draft, esc, resetBenchDrafts, rich, setDraft, setBenchRun, type Bench, type BenchCtx } from './shared';
import { arc, ledger, math } from './answers';
import { probe } from './probe';
import { tools } from './tools';
import { research } from './research';
import { code, repo } from './code';
import { desktop, web } from './sim';
import { FARM_QUESTS } from '../farm-quests';
import { farmRewardResult } from '../farm-rewards-ui';
import type { FarmReward } from '../farm-rewards';

const benches: Record<string, Bench> = { ledger, math, arc, probe, tools, research, code, repo, web, desktop };
const views = new Map<string, 'brief' | 'work'>();
export const isBench = (c: Challenge) => c.kind in benches && (c.kind !== 'arc' || Array.isArray(c.data.inputs));

// One action at a time: a click made while the previous action is still on its
// way to the core is queued, not dropped.
let tail: Promise<unknown> = Promise.resolve();
/** Finish in-flight saves and tool sequences before changing the active task. */
export async function flushBenchActions(): Promise<void> {
  for (;;) {
    const observed = tail;
    await observed;
    if (observed === tail) return;
  }
}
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
  home?(): void;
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
  setBenchRun(o.run_id,ctx.readOnly);
  const restore = remember(document.querySelector<HTMLElement>('.bench'));
  const brief = c.data.brief;
  const verdict = c.state?.verdict;
  const budget = o.remaining_budget;
  const adventure = o.mode === 'adventure' && !o.task;
  const quest = adventure ? FARM_QUESTS[c.pack] : undefined;
  const stage = Number(c.id.match(/-s(\d+)$/)?.[1] ?? 0);
  const outcome = quest?.outcomes[stage - 1];
  const viewKey = `${ctx.readOnly ? 'view' : 'live'}:${o.run_id}:${c.id}`;
  const view = views.get(viewKey) ?? (matchMedia('(max-width:900px)').matches ? 'brief' : 'work');
  views.set(viewKey, view);
  const workspace = ['code', 'repo', 'web', 'desktop'].includes(c.kind) ? 'machine' : 'paper';
  const turns = c.kind === 'tools' && Array.isArray(c.data.question) ? c.data.question.flat() as { role: string; content: string }[] : [];
  const originalBrief = brief ? `<section class="bench-npc"><span class="npc-mark" aria-hidden="true">${esc(translateText(String(brief.from)).slice(0, 1))}</span><div><strong>${esc(brief.from)}</strong><small>${esc(brief.role)}</small></div><p>${esc(brief.text)}</p></section>` : '';
  const html = `<form id="challenge-form" class="bench" data-kind="${esc(c.kind)}" data-workspace="${workspace}" data-challenge="${esc(`${o.run_id}:${c.id}`)}" data-bench-view="${view}" novalidate>
   <header class="bench-head"><div><div class="eyebrow">${esc(c.data.source?.benchmark ?? c.pack.toUpperCase())}${c.data.tier ? ` · ${esc(c.data.tier)}` : ''}</div><h2>${esc(c.title)}</h2></div>
    <div class="bench-badges">${origin(c)}<span class="native-badge">${esc(c.evaluation_label)}</span>${ctx.readOnly ? '<span class="tiny-tag">只读观察</span>' : ''}</div>
    <div class="bench-exits">${languageMenu()}${hooks.home ? '<button type="button" data-task-home>回到农场</button>' : ''}<button type="button" id="leave-challenge" data-leave-task aria-label="离开任务">${icon('close')}<span>离开任务</span><kbd>Esc</kbd></button></div></header>
   <nav class="bench-view-tabs" aria-label="工作台视图"><button type="button" data-bench-tab="brief" aria-pressed="${view === 'brief'}">题目与线索</button><button type="button" data-bench-tab="work" aria-pressed="${view === 'work'}">操作工作台</button></nav>
   <div class="bench-grid"><aside class="bench-brief" data-scroll="brief">
     <section class="bench-task"><h3>${c.kind === 'repo' ? `Issue #${esc(c.data.issue?.number ?? '')}` : c.kind === 'probe' ? '环境' : '任务原文'}</h3>${turns.length ? `<div class="bench-request-turns" translate="no">${turns.map(turn => `<blockquote><small>${esc(turn.role)}</small><p>${esc(turn.content)}</p></blockquote>`).join('')}</div>` : ''}<div class="bench-prompt" ${c.data.source?.origin==='upstream'?'translate="no"':''}>${rich(c.data.source?.origin==='geb'?translateText(c.prompt):c.prompt, c.kind === 'math' || c.pack === 'math')}</div></section>
     ${quest ? `<section class="farm-commission bench-thanks"><span class="bench-thanks-mark" aria-hidden="true">✿</span><p><strong>${esc(quest.resident)}</strong>${outcome ? `为你备好了 <b>${esc(outcome)}</b>` : '等你来帮忙'}</p></section><details class="bench-rule bench-story"><summary>和${esc(quest.resident)}聊聊</summary><p>${esc(quest.request)}</p></details>` : ''}
     ${originalBrief ? `<details class="bench-rule"><summary>任务原有背景</summary>${originalBrief}</details>` : ''}
     ${c.data.scoring ? `<details class="bench-rule" open><summary>评测规则</summary><p>${esc(c.data.scoring)}</p></details>` : ''}${actionSpace(c)}${sourceDetail(c)}
    </aside>
    <section class="bench-env">${bench.body(c, ctx)}</section></div>
   <footer class="bench-foot"><div class="challenge-feedback ${verdict && o.message.includes(verdict.message) ? (verdict.success ? 'good' : 'bad') : ''}" role="status">${esc(o.message)}</div>
    <div class="bench-budget"><span title="每个任务动作消耗一次行动">行动 <b>${budget.actions}</b> / ${budget.max_actions}</span><span>提交 <b>${budget.submissions}</b> / ${budget.max_submissions}</span>${c.attempts ? `<span>已评测 ${c.attempts} 次</span>` : ''}</div>
    <div class="bench-buttons">${o.actor === 'agent' && ['RUNNING', 'PAUSED'].includes(o.status) ? `<button type="button" class="text-button" id="challenge-pause">${o.status === 'PAUSED' ? '继续 Agent' : '暂停 Agent'}</button>` : ''}
     <button type="button" class="button primary bench-start" data-bench-start>${ctx.readOnly ? '查看工作台' : '开始动手'}</button>
     <button type="button" class="text-button" id="hint" ${ctx.readOnly || !adventure ? 'disabled' : ''}>${icon('book')} 提示 (${budget.tool_calls}/${budget.max_tools})</button>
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
  if(hooks.home)form.querySelector('[data-task-home]')?.addEventListener('click', hooks.home);
  const selectView = (next: 'brief' | 'work') => {
    views.set(viewKey, next); form.dataset.benchView = next;
    form.querySelectorAll<HTMLButtonElement>('[data-bench-tab]').forEach(tab => tab.setAttribute('aria-pressed', String(tab.dataset.benchTab === next)));
  };
  form.querySelectorAll<HTMLButtonElement>('[data-bench-tab]').forEach(button => button.onclick = () => selectView(button.dataset.benchTab as 'brief' | 'work'));
  form.querySelector<HTMLButtonElement>('[data-bench-start]')!.onclick = () => {
    selectView('work');
    form.querySelector<HTMLElement>('.bench-env input:not(:disabled), .bench-env textarea:not(:disabled), .bench-env button:not(:disabled)')?.focus({ preventScroll: true });
  };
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
export interface LevelResultHooks {
 home?: () => void;
 next?: () => void;
 outcome?: string;
 bag?: () => void;
 reward?: FarmReward;
 firstClear?: boolean;
 balance?: number;
}
export function levelResult(event: GameEvent, icon: (name: string) => string, hooks: LevelResultHooks = {}): string | null {
  const metric: string | undefined = event.data?.verdict?.summary || event.data?.metric;
  if (!event.data?.success || !metric) return null;
  if(hooks.reward)return farmRewardResult(hooks.reward,!!hooks.firstClear,hooks.balance??0,metric,!!hooks.next);
  return `<div class="bench-result"><div class="result-emblem">${icon('gem')}</div><div class="eyebrow">EVALUATOR VERDICT</div><h2>通过</h2><p class="bench-metric">${esc(metric)}</p><p class="result-message">${esc(event.message)}</p>${hooks.outcome ? `<div class="farm-result-outcome"><small>居民为你准备的谢礼</small><p><strong>${esc(hooks.outcome)}</strong></p><span>带回农场，可用于公告板上的共建计划。</span></div>` : ''}<p class="bench-fine">${event.data.evaluation_label === 'UNVERIFIED' ? '真实原题，按官方规则的本地移植判定；不是官方排行榜成绩。' : 'GEB 原创任务，按该 Benchmark 的协议与判定规则运行；不是官方成绩。'}</p>${hooks.home ? '<button type="button" class="button primary full" data-farm-result-home autofocus>带回农场</button>' : ''}${hooks.next ? '<button type="button" class="button full" data-farm-result-next>继续委托</button>' : ''}<button type="button" class="${hooks.home ? 'text-button' : 'button primary full'}" data-close ${hooks.home ? '' : 'autofocus'}>回到地图</button></div>`;
}
/** Bind after the result markup is mounted; rendering never performs navigation. */
export function mountLevelResult(root: ParentNode, hooks: LevelResultHooks): void {
  if (hooks.home) root.querySelector('[data-farm-result-home]')?.addEventListener('click', hooks.home);
  if (hooks.next) root.querySelector('[data-farm-result-next]')?.addEventListener('click', hooks.next);
  if (hooks.bag) root.querySelector('[data-farm-result-bag]')?.addEventListener('click', hooks.bag);
}
export { resetBenchDrafts };
export type { Bench, BenchCtx };
