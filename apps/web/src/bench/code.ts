import { translateText } from '../i18n';
// Surfaces for the two levels that run code: LiveCodeBench (a program judged
// on public and hidden tests) and SWE-bench (a patch to a repository judged by
// FAIL_TO_PASS / PASS_TO_PASS). Code runs in the server's local sandbox.
import type { Challenge } from '../types';
import { $in, clearDraft, draft, esc, hasDraft, setDraft, status, type Bench, type BenchCtx } from './shared';

function indent(area: HTMLTextAreaElement) {
  area.addEventListener('keydown', e => {
    if (e.key !== 'Tab' || e.shiftKey) return;
    e.preventDefault();
    const start = area.selectionStart;
    area.setRangeText('    ', start, area.selectionEnd, 'end');
    area.dispatchEvent(new Event('input'));
  });
}
const isolation = (name?: string) => name === 'browser-worker' ? '<p class="bench-fine">代码在你的浏览器里运行，超时会自动停止。结果用于本次游戏。</p>' : name ? `<p class="bench-fine">在本机沙箱中运行（${name === 'sandbox-exec' ? '禁用网络，只能写入临时目录' : '限时与资源上限'}）。这是进程级隔离，不是官方评测用的容器。</p>` : '';

// ------------------------------------------------------------ LiveCodeBench
function cases(run: any): string {
  if (!run) return '<p class="empty">还没有运行。公开样例可以反复运行；隐藏用例只在提交时运行。</p>';
  return `<p class="run-summary">公开样例 <b>${run.passed}</b> / ${run.total} 通过</p>${run.tests.map((t: any) => `<details class="case" ${t.status === 'pass' ? '' : 'open'}><summary>${status(t.status)} ${esc(t.name)}</summary><div class="case-grid"><div><small>输入</small><pre>${esc(t.input)}</pre></div><div><small>期望</small><pre>${esc(t.expected)}</pre></div><div><small>实际</small><pre>${esc(t.actual)}</pre></div></div>${t.message ? `<pre class="trace-back">${esc(t.message)}</pre>` : ''}</details>`).join('')}${isolation(run.isolation)}`;
}
export const code: Bench = {
  body(c, ctx) {
    if (c.data.scenario === 'execution') return `<div class="surface"><h3>程序 <small>不运行，只读代码</small></h3><pre class="code-block">${esc(c.data.code)}</pre><pre class="code-block assertion">${esc(c.data.assertion)}</pre>
      <label class="field-label" for="answer-input">${esc(c.data.submit ?? '输出')}</label><div class="answer-wrap"><input id="answer-input" name="answer" data-draft="answer" data-keep="answer" autocomplete="off" spellcheck="false" placeholder="写出 ?? 处的字面量" ${ctx.readOnly ? 'disabled' : ''}></div></div>`;
    const hidden = c.state.verdict?.detail?.hidden;
    return `<div class="surface code">${c.data.feedback ? `<h3>评测机退回的结果</h3><pre class="code-block feedback">${esc(c.data.feedback)}</pre>` : ''}
     <h3>${esc(c.data.language ?? 'Python 3')} <small>${c.data.io === 'functional' ? `评测机调用 Solution().${esc(c.data.entry)}` : '从标准输入读，向标准输出写'} · 每个用例限时 ${(c.data.time_limit_ms ?? 2000) / 1000} 秒</small></h3>
     <textarea id="code-editor" class="editor" data-draft="code" data-keep="code" spellcheck="false" autocapitalize="off" rows="16" ${ctx.readOnly ? 'disabled' : ''}>${esc(c.state.code ?? '')}</textarea>
     <div class="editor-bar"><button type="button" class="button compact" id="code-run" ${ctx.readOnly || ctx.busy ? 'disabled' : ''}>运行公开样例</button><span class="bench-fine">${ctx.busy ? '正在沙箱中运行…' : '提交时会连同隐藏用例一起运行'}</span></div>
     <div class="run" data-scroll="run">${cases(c.state.run)}${hidden ? `<p class="run-summary">隐藏用例 <b>${hidden.passed}</b> / ${hidden.total} 通过</p><div class="dots">${hidden.tests.map((t: any) => `<span class="dot status-${esc(t.status)}" title="${esc(t.name)} · ${esc(t.status)}"></span>`).join('')}</div>` : ''}</div></div>`;
  },
  mount(root, c, ctx) {
    const editor = $in<HTMLTextAreaElement>(root, '#code-editor');
    if (!editor) return;
    indent(editor);
    $in(root, '#code-run')!.onclick = () => { const code=editor.value;void ctx.sequence(async raw => { if(await raw.act('write',{code}))await raw.act('run',{}); }); };
  },
  answer(root, c) {
    if (c.data.scenario === 'execution') {
      const value = $in<HTMLInputElement>(root, '#answer-input')!.value.trim();
      if (!value) throw new Error('先填写程序的输出');
      return value;
    }
    const source = $in<HTMLTextAreaElement>(root, '#code-editor')!.value;
    if (!source.trim()) throw new Error('编辑器里还没有代码');
    return source;
  },
  submitLabel: c => c.data.scenario === 'execution' ? '提交输出' : '提交评测',
};

// ---------------------------------------------------------------- SWE-bench
const fileKey = (path: string) => `file:${path}`;
const content = (c: Challenge, path: string) => draft(c, fileKey(path), c.state.files[path] ?? '');
const dirty = (c: Challenge) => Object.keys(c.state.files).filter(path => hasDraft(c, fileKey(path)) && draft(c, fileKey(path)) !== c.state.files[path]);
/** Write every unsaved buffer to the working tree, one `edit` action each. */
async function saveAll(c: Challenge, ctx: BenchCtx): Promise<boolean> {
  for (const path of dirty(c)) {
    const source=draft(c,fileKey(path));
    if (!await ctx.act('edit', { path, content: source })) return false;
    // Typing can continue while a save is in flight; keep any newer buffer.
    if(draft(c,fileKey(path))===source)clearDraft(c,fileKey(path));
  }
  return true;
}
function patchView(patch: string): string {
  if (!patch) return '<p class="empty">工作区与基线一致，还没有补丁。</p>';
  return `<pre class="diff">${patch.split('\n').map(line => `<span class="${line.startsWith('+++') || line.startsWith('---') || line.startsWith('diff ') ? 'meta' : line.startsWith('@@') ? 'hunk' : line.startsWith('+') ? 'add' : line.startsWith('-') ? 'del' : ''}">${esc(line)}</span>`).join('\n')}</pre>`;
}
function runView(run: any): string {
  if (!run) return '<p class="empty">还没有运行。先复现 issue：运行可见测试，或者新建一个脚本把 issue 里的例子跑一遍。</p>';
  if (run.kind === 'script') return `<p class="run-summary"><code>${esc(run.path)}</code> 退出码 <b>${esc(run.exit)}</b>${run.status === 'timeout' ? ' · 超时' : ''}</p>${run.stdout ? `<small>stdout</small><pre>${esc(run.stdout)}</pre>` : ''}${run.stderr ? `<small>stderr</small><pre class="trace-back">${esc(run.stderr)}</pre>` : ''}${isolation(run.isolation)}`;
  return `<p class="run-summary">可见测试 <b>${run.passed}</b> / ${run.total} 通过</p>${run.tests.map((t: any) => `<details class="case" ${t.status === 'pass' ? '' : 'open'}><summary>${status(t.status)} <code>${esc(t.name)}</code></summary>${t.message ? `<pre class="trace-back">${esc(t.message)}</pre>` : ''}</details>`).join('')}${isolation(run.isolation)}`;
}
function verdictView(detail: any): string {
  if (!detail) return '<p class="empty">提交补丁后，这里显示 FAIL_TO_PASS 与 PASS_TO_PASS 两组隐藏测试的结果。</p>';
  const group = (name: string, note: string, g: any) => `<section><h4>${name} <b>${g.passed}</b> / ${g.total}</h4><p class="bench-fine">${note}</p><ul class="tests">${g.tests.map((t: any) => `<li>${status(t.status)} <code>${esc(t.name)}</code></li>`).join('')}</ul></section>`;
  return `<p class="run-summary ${detail.resolved ? 'good' : 'bad'}">${detail.resolved ? 'RESOLVED' : 'UNRESOLVED'}</p>${group('FAIL_TO_PASS', '修复前失败、修复后必须通过的测试', detail.FAIL_TO_PASS)}${group('PASS_TO_PASS', '修复前就通过、修复后不能被破坏的测试', detail.PASS_TO_PASS)}`;
}
export const repo: Bench = {
  body(c, ctx) {
    const paths = Object.keys(c.state.files).sort(), open = paths.includes(draft(c, 'open')) ? draft(c, 'open') : paths.find(p => !p.endsWith('__init__.py') && !p.startsWith('tests/')) ?? paths[0];
    const changed = new Set([...(c.state.patch ?? '').matchAll(/^diff --git a\/(\S+)/gm)].map(m => m[1])), unsaved = new Set(dirty(c));
    const tab = draft(c, 'tab', c.state.verdict ? 'verdict' : 'run'), off = ctx.readOnly ? 'disabled' : '';
    return `<div class="surface repo"><div class="repo-head"><span><code>${esc(c.data.repo)}</code> @ ${esc(c.data.base)}</span><span class="bench-fine">${unsaved.size ? `${unsaved.size} 个文件未保存` : '工作区已保存'}</span></div>
     <div class="repo-body"><nav class="tree" data-scroll="tree" aria-label="仓库文件">${paths.map(p => `<button type="button" class="${p === open ? 'open' : ''}" data-path="${esc(p)}">${esc(p)}${unsaved.has(p) ? ' <i title="未保存">●</i>' : changed.has(p) ? ' <i class="saved" title="已修改">M</i>' : ''}</button>`).join('')}
       <div class="new-file"><input id="repo-new" data-draft="new" data-keep="new" placeholder="repro.py" autocomplete="off" spellcheck="false" ${off}><button type="button" class="text-button" id="repo-create" ${off}>新建</button></div></nav>
      <div class="pane"><textarea id="repo-editor" class="editor" data-keep="editor" data-path="${esc(open)}" spellcheck="false" autocapitalize="off" rows="18" ${off}>${esc(content(c, open))}</textarea>
       <div class="editor-bar"><button type="button" class="button compact" id="repo-save" ${off}>保存</button><button type="button" class="button compact" id="repo-tests" ${ctx.readOnly || ctx.busy ? 'disabled' : ''}>运行可见测试</button><button type="button" class="button compact" id="repo-run" ${ctx.readOnly || ctx.busy ? 'disabled' : ''}>运行 ${esc(open.split('/').pop())}</button>${ctx.busy ? '<span class="bench-fine">正在沙箱中运行…</span>' : ''}</div></div></div>
     <div class="tabs" role="tablist">${[['run', '运行输出'], ['patch', `补丁${changed.size ? ` (${changed.size})` : ''}`], ['verdict', '评测结果']].map(([id, label]) => `<button type="button" role="tab" aria-selected="${tab === id}" data-tab="${id}">${label}</button>`).join('')}</div>
     <div class="run" data-scroll="run">${tab === 'patch' ? patchView(c.state.patch ?? '') : tab === 'verdict' ? verdictView(c.state.verdict?.detail) : runView(c.state.run)}</div></div>`;
  },
  mount(root, c, ctx) {
    const editor = $in<HTMLTextAreaElement>(root, '#repo-editor')!, path = editor.dataset.path!;
    indent(editor);
    editor.addEventListener('input', () => {
      setDraft(c, fileKey(path), editor.value);
      const unsaved = dirty(c).length;
      $in(root, '.repo-head .bench-fine')!.textContent = translateText(unsaved ? `${unsaved} 个文件未保存` : '工作区已保存');
    });
    root.querySelectorAll<HTMLButtonElement>('[data-path]').forEach(b => b.onclick = () => { setDraft(c, 'open', b.dataset.path!); ctx.redraw(); });
    root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(b => b.onclick = () => { setDraft(c, 'tab', b.dataset.tab!); ctx.redraw(); });
    const show = (tab: string) => setDraft(c, 'tab', tab);
    $in(root, '#repo-save')!.onclick = () => { if (dirty(c).length) { show('patch');void ctx.sequence(raw => saveAll(c,{...ctx,...raw})); } else ctx.toast('没有未保存的修改'); };
    $in(root, '#repo-tests')!.onclick = () => { show('run');void ctx.sequence(async raw => { if(await saveAll(c,{...ctx,...raw}))await raw.act('run_tests',{}); }); };
    $in(root, '#repo-run')!.onclick = () => { show('run');void ctx.sequence(async raw => { if(await saveAll(c,{...ctx,...raw}))await raw.act('run',{path}); }); };
    $in(root, '#repo-create')!.onclick = async () => {
      const name = $in<HTMLInputElement>(root, '#repo-new')!.value.trim();
      if (!/^[\w./-]+\.py$/.test(name)) { ctx.toast('文件名需要以 .py 结尾，例如 repro.py'); return; }
      if (name in c.state.files) { setDraft(c, 'open', name); ctx.redraw(); return; }
      setDraft(c, 'open', name); clearDraft(c, 'new');
      await ctx.act('edit', { path: name, content: '' });
    };
  },
  async before(_root, c, ctx) { setDraft(c, 'tab', 'verdict'); return saveAll(c, ctx); },
  answer: () => null,
  submitLabel: () => '提交补丁',
};
