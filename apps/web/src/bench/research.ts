import { locale } from '../i18n';
// Surface for GAIA: tools over a frozen archive, the trail of what they
// returned, and one short final answer.
import type { Challenge } from '../types';
import { $in, clearDraft, draft, esc, setDraft, type Bench, type BenchCtx } from './shared';

// The original archive and evaluator stay unchanged; English native input
// resolves to the same search terms and names used by the Chinese version.
const archiveTerms: [RegExp, string][] = [
  [/\b(?:seventh|7th) expedition\b/gi, '第七次远征'],
  [/\b(?:sixth|6th) expedition\b/gi, '第六次远征'],
  [/\b(?:fifth|5th) expedition\b/gi, '第五次远征'],
  [/\bsilver sail\b/gi, '银帆号'], [/\bmorning star\b/gi, '晨星号'], [/\bdawn\b/gi, '曙光号'],
  [/\bmoon bay(?: shipyard)?\b/gi, '月湾船坞'], [/\bstar harbor(?: shipyard)?\b/gi, '星港船坞'],
  [/\bgu heng\b/gi, '顾衡'], [/\bluo zheng\b/gi, '罗筝'], [/\bshen yan\b/gi, '沈砚'], [/\bbai zhou\b/gi, '柏舟'],
  [/\btidewatch beacon\b/gi, '听潮信标'], [/\becho beacon\b/gi, '回声信标'], [/\brefraction beacon\b/gi, '折光信标'],
  [/\bbeacons?\b/gi, '信标'], [/\becho lake\b/gi, '回声湖'], [/\bsuppl(?:y|ies)\b/gi, '补给'],
];
const archiveInput = (c: Challenge, value: string) => locale === 'en' && c.data.source?.origin === 'geb'
  ? archiveTerms.reduce((text, [pattern, source]) => text.replace(pattern, source), value)
  : value;

interface Entry { tool: string; input: string; output: any }
function output(entry: Entry, readOnly: boolean): string {
  const out = entry.output ?? {};
  if (entry.tool === 'search') return out.results?.length
    ? `<ol class="hits">${out.results.map((r: any) => `<li><button type="button" class="hit" data-open="${esc(r.url)}" ${readOnly ? 'disabled' : ''}>${esc(r.title)}</button><code>${esc(r.url)}</code><p>${locale==='en'?'Open this entry to read the archive.':esc(r.snippet)}</p></li>`).join('')}</ol>` : '<p class="empty">没有结果。换一个检索词。</p>';
  if (entry.tool === 'calc') return `<p class="calc-result">= ${esc(out.value)}</p>`;
  const pager = out.pages > 1 ? `<div class="pager">第 ${out.page} / ${out.pages} 页 ${out.page > 1 ? `<button type="button" class="text-button" data-page="${out.page - 1}" data-tool="${esc(entry.tool)}" data-target="${esc(entry.input)}" ${readOnly ? 'disabled' : ''}>上一页</button>` : ''}${out.page < out.pages ? `<button type="button" class="text-button" data-page="${out.page + 1}" data-tool="${esc(entry.tool)}" data-target="${esc(entry.input)}" ${readOnly ? 'disabled' : ''}>下一页</button>` : ''}</div>` : '';
  return `${out.title ? `<h4>${esc(out.title)}</h4>` : ''}<pre class="document" translate="yes">${esc(out.text)}</pre>${pager}`;
}
/** Run a tool; a consumed input field is cleared before the re-render and restored on rejection. */
async function call(ctx: BenchCtx, c: Challenge, name: string, args: Record<string, unknown>, used?: string) {
  const text = used ? draft(c, used) : '';
  if (used) clearDraft(c, used);
  if (!await ctx.act(name, args) && used) { setDraft(c, used, text); ctx.redraw(); }
}
export const research: Bench = {
  body(c, ctx) {
    const trace: Entry[] = c.state.trace ?? [], files: { name: string; description?: string }[] = c.data.files ?? [], off = ctx.readOnly ? 'disabled' : '';
    return `<div class="surface research"><div class="toolbar">
      <div class="tool"><label for="tool-query">search</label><input id="tool-query" data-draft="query" data-keep="query" autocomplete="off" placeholder="检索存档" ${off}><button type="button" class="button compact" id="tool-search" ${off}>检索</button></div>
      <div class="tool"><label for="tool-expr">calc</label><input id="tool-expr" data-draft="expr" data-keep="expr" autocomplete="off" spellcheck="false" placeholder="算式" ${off}><button type="button" class="button compact" id="tool-calc" ${off}>计算</button></div>
      ${files.length ? `<div class="tool files"><label>read_file</label>${files.map(f => `<button type="button" class="file-chip" data-file="${esc(f.name)}" title="${esc(f.description ?? '')}" ${off}>${esc(f.name)}</button>`).join('')}</div>` : ''}</div>
     <h3>工具记录 <small>已调用 ${c.state.steps ?? 0} 次；保留最近 ${trace.length} 条</small></h3>
     <div class="trace" data-scroll="trace">${[...trace].reverse().map((e, i) => `<details class="trace-entry" ${i === 0 ? 'open' : ''}><summary><code>${esc(e.tool)}</code> ${esc(e.input)}</summary>${output(e, ctx.readOnly)}</details>`).join('') || '<p class="empty">还没有使用工具。这个问题凭记忆答不出来，需要到存档里查。</p>'}</div>
     <label class="field-label" for="research-notes">草稿 <small>只保存在本地，不提交</small></label><textarea id="research-notes" data-draft="notes" data-keep="notes" rows="2" placeholder="把查到的事实记在这里" ${off}></textarea>
     <label class="field-label" for="answer-input">${esc(c.data.submit ?? '最终答案')}</label><div class="answer-wrap"><input id="answer-input" name="answer" data-draft="answer" data-keep="answer" autocomplete="off" placeholder="只写答案本身，不要解释" ${off}></div></div>`;
  },
  mount(root, c, ctx) {
    const query = $in<HTMLInputElement>(root, '#tool-query')!, expression = $in<HTMLInputElement>(root, '#tool-expr')!;
    const search = () => { if (query.value.trim()) void call(ctx, c, 'search', { query: archiveInput(c, query.value) }); };
    const calc = () => { if (expression.value.trim()) void call(ctx, c, 'calc', { expr: expression.value }, 'expr'); };
    $in(root, '#tool-search')!.onclick = search; $in(root, '#tool-calc')!.onclick = calc;
    query.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); search(); } };
    expression.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); calc(); } };
    root.querySelectorAll<HTMLButtonElement>('[data-file]').forEach(b => b.onclick = () => void ctx.act('read_file', { name: b.dataset.file }));
    root.querySelectorAll<HTMLButtonElement>('[data-open]').forEach(b => b.onclick = () => void ctx.act('open', { url: b.dataset.open }));
    root.querySelectorAll<HTMLButtonElement>('[data-page]').forEach(b => b.onclick = () => void ctx.act(b.dataset.tool!, { [b.dataset.tool === 'open' ? 'url' : 'name']: b.dataset.target, page: Number(b.dataset.page) }));
  },
  answer(root, c) {
    const value = $in<HTMLInputElement>(root, '#answer-input')!.value.trim();
    if (!value) throw new Error('先填写最终答案');
    return archiveInput(c, value);
  },
  submitLabel: () => '提交最终答案',
};
