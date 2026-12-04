import { localizeHTML } from '../i18n';
// Surfaces for the three benchmarks answered with one final artefact:
// GSM8K (a number), MATH (a LaTeX expression), ARC-AGI-1/2 (output grids).
import { arcAnswer, arcDraft, arcMarkup, mountArc, restoreArcDraft } from '../arc';
import type { Challenge } from '../types';
import { $in, clearDraft, draft, esc, latex, setDraft, type Bench, type BenchCtx } from './shared';

function answerField(label: string, placeholder: string, readOnly: boolean, attributes = ''): string {
  return `<label class="field-label" for="answer-input">${label}</label><div class="answer-wrap"><input id="answer-input" name="answer" data-draft="answer" data-keep="answer" autocomplete="off" placeholder="${placeholder}" ${attributes} ${readOnly ? 'disabled' : ''}></div>`;
}
function typed(root: HTMLElement): string {
  const value = $in<HTMLInputElement>(root, '#answer-input')!.value.trim();
  if (!value) throw new Error('先填写最终答案');
  return value;
}
export const ledger: Bench = {
  body(c, ctx) {
    const tape: { expr: string; value: string }[] = c.state.tape ?? [];
    return `<div class="surface"><h3>账页 <small>每一步对应数据集解答里的 &lt;&lt;算式=结果&gt;&gt;</small></h3>
     <ol class="tape" data-scroll="tape">${tape.map(t => `<li><code>${esc(t.expr)}</code><span>=</span><button type="button" class="tape-value" data-value="${esc(t.value)}" title="填入算式" ${ctx.readOnly ? 'disabled' : ''}>${esc(t.value)}</button></li>`).join('') || '<li class="empty">还没有记账。把题目里的数量一步步算出来。</li>'}</ol>
     <div class="tape-entry"><input id="tape-expr" data-draft="expr" data-keep="expr" autocomplete="off" spellcheck="false" placeholder="算式，例如 (16 - 3 - 4) * 2" ${ctx.readOnly ? 'disabled' : ''}><button type="button" class="button compact" id="tape-calc" ${ctx.readOnly ? 'disabled' : ''}>记一步</button><button type="button" class="text-button" id="tape-clear" ${ctx.readOnly || !tape.length ? 'disabled' : ''}>清空</button></div>
     ${answerField(c.data.submit ?? '最终数字', '只填数字', ctx.readOnly, 'inputmode="decimal"')}</div>`;
  },
  mount(root, c, ctx) {
    const expression = $in<HTMLInputElement>(root, '#tape-expr')!;
    const record = async () => {
      const text = expression.value;
      if (!text.trim()) return;
      // Clear first: the surface re-renders from drafts as soon as the action lands.
      clearDraft(c, 'expr');
      if (!await ctx.act('calc', { expr: text })) { setDraft(c, 'expr', text); ctx.redraw(); }
    };
    $in(root, '#tape-calc')!.onclick = () => void record();
    expression.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); void record(); } };
    $in(root, '#tape-clear')!.onclick = () => void ctx.act('clear', {});
    root.querySelectorAll<HTMLButtonElement>('.tape-value').forEach(b => b.onclick = () => {
      expression.value += b.dataset.value; expression.dispatchEvent(new Event('input')); expression.focus();
    });
  },
  answer: typed,
  submitLabel: () => '提交数字',
};
export const math: Bench = {
  body(c, ctx) {
    return `<div class="surface"><h3>作答 <small>写出最终答案；可以直接写 LaTeX，或放进 \\boxed{…}</small></h3>
     ${answerField(c.data.submit ?? '最终答案（LaTeX）', '例如 \\frac{3}{4} 或 12', ctx.readOnly, 'spellcheck="false"')}
     <div class="tex-preview" aria-live="polite"><small>预览</small><div id="tex-preview">${latex(draft(c, 'answer'))}</div></div>
     <p class="bench-fine">判定是归一化后的字符串比较：<code>\\dfrac</code> 与 <code>\\frac</code>、<code>1/2</code> 与 <code>\\frac{1}{2}</code> 视为相同，但没有约分的分数不算对。</p></div>`;
  },
  mount(root) {
    const input = $in<HTMLInputElement>(root, '#answer-input')!;
    input.addEventListener('input', () => { $in(root, '#tex-preview')!.innerHTML = localizeHTML(latex(input.value)); });
  },
  answer: typed,
  submitLabel: () => '提交答案',
};
// Live boards have a run-specific memory key; replay keeps the original key
// populated by restoreArcSubmission, so it can never display a live draft.
const arcBoard=(c:Challenge,ctx:BenchCtx):Challenge=>ctx.readOnly?c:{...c,id:`bench:${ctx.observation.run_id}:${c.id}`};
export const arc: Bench = {
  body(c, ctx) {
    const board=arcBoard(c,ctx);
    if(!ctx.readOnly){let saved:unknown=null;try{saved=JSON.parse(draft(c,'arc-board','null'));}catch{/* Discard a malformed local draft. */}restoreArcDraft(board,saved);}
    const tests: { attempts: number; solved: boolean }[] = c.state.tests ?? [];
    const limit = c.state.max_attempts ?? 2;
    return `<div class="surface arc-surface">${tests.length ? `<div class="arc-attempts">${tests.map((t, i) => `<span class="${t.solved ? 'solved' : t.attempts >= limit ? 'spent' : ''}">测试 ${i + 1} · ${t.solved ? '已吻合' : `尝试 ${t.attempts} / ${limit}`}</span>`).join('')}</div>` : ''}${arcMarkup(board, ctx.readOnly)}</div>`;
  },
  mount(root, c, ctx) {
    const board=arcBoard(c,ctx);root.dataset.arcBoardId=board.id;
    mountArc(board,root,ctx.redraw,ctx.toast,ctx.readOnly?undefined:()=>setDraft(c,'arc-board',JSON.stringify(arcDraft(board))));
  },
  answer: (root, c) => arcAnswer({...c,id:root.dataset.arcBoardId??c.id}),
  submitLabel: c => `提交 ${c.data.inputs.length} 个输出`,
};
