// Surfaces for the two simulated environments observed as accessibility
// trees: WebArena (a website) and OSWorld (a desktop). The page a person sees
// is rendered from exactly the node tree an agent receives, and every click or
// keystroke is sent as the same id-based action an agent would send.
import type { Challenge } from '../types';
import { $in, draft, esc, setDraft, type Bench, type BenchCtx } from './shared';

interface UiNode {
  id: number; role: string; name: string; value?: string; checked?: boolean; options?: string[]; level?: number;
  href?: string; disabled?: boolean; selected?: boolean; multiline?: boolean; children?: UiNode[];
}
interface Options { ids: boolean; readOnly: boolean; desktop: boolean }

// Element ids are reassigned on every render, and a desktop action can reorder
// windows. A signature (scope, role, name, occurrence) finds the same element again.
interface Lookup { byId: Map<number, string>; bySignature: Map<string, number>; values: Map<string, string> }
function lookup(c: Challenge): Lookup {
  const byId = new Map<number, string>(), bySignature = new Map<string, number>(), values = new Map<string, string>(), seen = new Map<string, number>();
  const walk = (scope: string, nodes: UiNode[]) => nodes.forEach(n => {
    const base = `${scope}/${n.role}/${n.name}`, count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    byId.set(n.id, `${base}#${count}`); bySignature.set(`${base}#${count}`, n.id); values.set(`${base}#${count}`, n.value ?? '');
    walk(scope, n.children ?? []);
  });
  walk('page', c.state.nodes ?? []);
  (c.state.dock ?? []).forEach((d: { app: string; id: number }) => { byId.set(d.id, `dock/${d.app}`); bySignature.set(`dock/${d.app}`, d.id); });
  (c.state.windows ?? []).forEach((w: { id: string; nodes: UiNode[] }) => walk(w.id, w.nodes));
  return { byId, bySignature, values };
}
// Text typed but not yet sent, by element signature. It is flushed, in order, before the next action.
const pending = new Map<string, Map<string, string>>();
const typed = (c: Challenge, ctx: BenchCtx) => {
  const scope=`${ctx.readOnly?'view':'live'}:${ctx.observation.run_id}:${c.id}`;
  let map=pending.get(scope);
  if(!map){
    map=new Map();
    try{const entries=JSON.parse(draft(c,'sim-inputs','[]'));if(Array.isArray(entries))for(const entry of entries)if(Array.isArray(entry)&&entry.length===2&&entry.every(v=>typeof v==='string'))map.set(entry[0],entry[1]);}catch{/* A malformed local draft must not block the environment. */}
    pending.set(scope,map);
  }
  return map;
};
const saveTyped=(c:Challenge,map:Map<string,string>)=>setDraft(c,'sim-inputs',JSON.stringify([...map]));

function render(n: UiNode, o: Options): string {
  const kids = () => (n.children ?? []).map(child => render(child, o)).join('');
  const tag = o.ids ? `<sup class="node-id">${n.id}</sup>` : '';
  const off = o.readOnly || n.disabled ? 'disabled' : '';
  const label = esc(n.name);
  switch (n.role) {
    case 'RootWebArea': return `<div class="ax-root">${kids()}</div>`;
    case 'banner': return `<header class="ax-banner">${kids()}</header>`;
    case 'navigation': return `<nav class="ax-nav" aria-label="${label}">${kids()}</nav>`;
    case 'main': return `<div class="ax-main">${kids()}</div>`;
    case 'heading': return `<h${Math.min((n.level ?? 2) + 2, 6)} class="ax-heading">${label}${tag}${kids()}</h${Math.min((n.level ?? 2) + 2, 6)}>`;
    case 'link': return `<a href="#" class="ax-link" data-click="${n.id}">${label}${tag}</a>`;
    case 'button': case 'menuitem': case 'tab': case 'treeitem':
      return `<button type="button" class="ax-button ax-${n.role} ${n.selected ? 'selected' : ''}" data-click="${n.id}" ${n.role === 'tab' ? `role="tab" aria-selected="${!!n.selected}"` : ''} ${off}>${label}${tag}</button>`;
    case 'textbox':
      return `<label class="ax-field"><span>${label}${tag}</span>${n.multiline
        ? `<textarea data-type="${n.id}" data-keep="node-${n.id}" aria-label="${label}" rows="8" spellcheck="false" ${off}>${esc(n.value ?? '')}</textarea>`
        : `<input data-type="${n.id}" data-keep="node-${n.id}" aria-label="${label}" autocomplete="off" spellcheck="false" value="${esc(n.value ?? '')}" ${off}>`}</label>`;
    case 'combobox':
      return `<label class="ax-field"><span>${label}${tag}</span><select data-select="${n.id}" aria-label="${label}" ${off}>${(n.options ?? []).map(option => `<option ${option === n.value ? 'selected' : ''}>${esc(option)}</option>`).join('')}</select></label>`;
    case 'checkbox': case 'switch':
      return `<label class="ax-check ax-${n.role}"><input type="checkbox" data-click="${n.id}" aria-label="${label}" ${n.checked ? 'checked' : ''} ${off}><span>${label}${tag}</span></label>`;
    case 'slider':
      return `<label class="ax-field"><span>${label}${tag}</span><input data-set="${n.id}" data-keep="node-${n.id}" aria-label="${label}" inputmode="decimal" value="${esc(n.value ?? '')}" ${off}></label>`;
    case 'table': return `<div class="ax-table-wrap"><table class="ax-table" aria-label="${label}">${kids()}</table></div>`;
    case 'row': return `<tr>${kids()}</tr>`;
    case 'columnheader': return `<th>${n.children?.length ? kids() : o.desktop ? label : `<button type="button" class="ax-sort" data-click="${n.id}" ${off}>${label}${tag}</button>`}</th>`;
    case 'cell': return `<td>${n.children?.length ? kids() : label}</td>`;
    case 'list': case 'tree': return `<ul class="ax-list ax-${n.role}" aria-label="${label}">${kids()}</ul>`;
    case 'listitem':
      return o.desktop
        ? `<li class="ax-entry ${n.selected ? 'selected' : ''}" data-click="${n.id}" data-double="${n.id}" data-context="${n.id}" tabindex="0"><span>${label}${tag}</span><small>${esc(n.value ?? '')}</small></li>`
        : `<li>${n.children?.length ? kids() : label}</li>`;
    case 'StaticText': return `<span class="ax-text">${label}</span>`;
    case 'alert': return `<div class="ax-alert" role="alert">${label}${kids()}</div>`;
    case 'terminal':
      return `<div class="ax-terminal"><pre data-scroll="terminal-${n.id}">${esc(n.value ?? '')}</pre><div class="term-line"><span>$</span><input data-term="${n.id}" data-keep="term-${n.id}" aria-label="${label} 命令行" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="输入命令，回车执行" ${off}>${tag}</div></div>`;
    case 'toolbar': case 'menu': return `<div class="ax-${n.role}" aria-label="${label}">${kids()}</div>`;
    default: return `<div class="ax-group ax-${esc(n.role)}">${n.name && n.role !== 'window' ? `<span class="ax-legend">${label}</span>` : ''}${kids()}</div>`;
  }
}
type Act = BenchCtx['act'];
/** Send typed-but-unsent text. A web textbox takes its whole value; a desktop
 *  textbox has no cursor, so text is appended, or the field is selected and retyped. */
async function flush(c: Challenge, ctx: BenchCtx, act: Act, desktop: boolean): Promise<boolean> {
  const map = typed(c,ctx);
  for (const [signature, text] of [...map]) {
    // Compare with what the environment holds now, not with what was on screen when typing began.
    const now = lookup(ctx.latest() ?? c), id = now.bySignature.get(signature), original = now.values.get(signature) ?? '';
    if (id === undefined || text === original) {map.delete(signature);saveTyped(c,map);continue;}
    if (!desktop) { if (!await act('type', { id, text })) return false; }
    else if (text.startsWith(original)) { if (!await act('type', { id, text: text.slice(original.length) })) return false; }
    else if (!(await act('click', { id }) && await act('key', { keys: 'ctrl+a' }) && await act(text ? 'type' : 'key', text ? { text } : { keys: 'backspace' }))) return false;
    if(map.get(signature)===text){map.delete(signature);saveTyped(c,map);}
  }
  return true;
}
function wire(root: HTMLElement, c: Challenge, ctx: BenchCtx, desktop: boolean) {
  if (ctx.readOnly) return;
  const map = typed(c,ctx), drawn = lookup(c);
  /** As one turn: flush pending text, then act on the element the person pointed
   *  at, located again by signature because earlier actions may have renumbered it. */
  const send = (name: string, id: number, args: Record<string, unknown> = {}) => {
    const signature = drawn.byId.get(id);
    return ctx.sequence(async raw => {
      if (!await flush(c, ctx, raw.act, desktop)) return false;
      const now = signature ? lookup(ctx.latest() ?? c).bySignature.get(signature) ?? id : id;
      return raw.act(name, { id: now, ...args });
    });
  };
  root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-type]').forEach(field => {
    const signature = drawn.byId.get(Number(field.dataset.type))!;
    // Kept until flushed: a sequence in flight can pass through states that happen to match.
    if (map.has(signature)) field.value = map.get(signature)!;
    field.addEventListener('input', () => {map.set(signature, field.value);saveTyped(c,map);});
    if (field instanceof HTMLInputElement) field.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (desktop) { void ctx.sequence(async raw => await flush(c, ctx, raw.act, true) && raw.act('key', { keys: 'enter' })); return; }
      map.delete(signature);saveTyped(c,map);
      void send('type', Number(field.dataset.type), { text: field.value, press_enter: true });
    });
  });
  root.querySelectorAll<HTMLElement>('[data-click]').forEach(element => {
    element.addEventListener('click', e => { e.preventDefault(); if (e.detail > 1 && element.dataset.double) return; void send('click', Number(element.dataset.click)); });
  });
  root.querySelectorAll<HTMLElement>('[data-double]').forEach(element => element.addEventListener('dblclick', e => { e.preventDefault(); void send('double_click', Number(element.dataset.double)); }));
  root.querySelectorAll<HTMLElement>('[data-context]').forEach(element => element.addEventListener('contextmenu', e => { e.preventDefault(); void send('right_click', Number(element.dataset.context)); }));
  root.querySelectorAll<HTMLSelectElement>('[data-select]').forEach(select => select.onchange = () => void send('select', Number(select.dataset.select), { option: select.value }));
  root.querySelectorAll<HTMLInputElement>('[data-set]').forEach(input => input.onchange = () => void send('set', Number(input.dataset.set), { value: input.value }));
  root.querySelectorAll<HTMLInputElement>('[data-term]').forEach(input => input.onkeydown = e => {
    if (e.key !== 'Enter' || !input.value.trim()) return;
    e.preventDefault();
    const command = input.value;
    input.value = '';
    void send('type', Number(input.dataset.term), { text: command + String.fromCharCode(10) });
  });
}
function viewTabs(c: Challenge, steps: string): string {
  const view = draft(c, 'view', 'page'), ids = draft(c, 'ids') === '1';
  return `<div class="sim-tabs"><div role="tablist">${[['page', '所见画面'], ['tree', 'Agent 所见（可访问性树）']].map(([id, label]) => `<button type="button" role="tab" aria-selected="${view === id}" data-view="${id}">${label}</button>`).join('')}</div>
   <label class="ax-check"><input type="checkbox" id="sim-ids" ${ids ? 'checked' : ''}><span>显示元素编号</span></label><span class="sim-steps">${steps}</span></div>`;
}
function wireTabs(root: HTMLElement, c: Challenge, ctx: BenchCtx) {
  root.querySelectorAll<HTMLButtonElement>('[data-view]').forEach(b => b.onclick = () => { setDraft(c, 'view', b.dataset.view!); ctx.redraw(); });
  $in<HTMLInputElement>(root, '#sim-ids')!.onchange = e => { setDraft(c, 'ids', (e.target as HTMLInputElement).checked ? '1' : ''); ctx.redraw(); };
}
const options = (c: Challenge, ctx: BenchCtx, desktop: boolean): Options => ({ ids: draft(c, 'ids') === '1', readOnly: ctx.readOnly, desktop });
const stepsLeft = (s: any) => `步数 <b>${s.steps ?? 0}</b> / ${s.max_steps ?? 30}${s.last_action ? ` · 上一步 <code>${esc(s.last_action)}</code>` : ''}`;

export const web: Bench = {
  body(c, ctx) {
    const s = c.state, off = ctx.readOnly ? 'disabled' : '';
    return `<div class="surface sim"><div class="browser"><div class="browser-bar"><button type="button" id="web-back" aria-label="后退" ${ctx.readOnly || !s.back ? 'disabled' : ''}>◀</button><button type="button" id="web-forward" aria-label="前进" ${ctx.readOnly || !s.forward ? 'disabled' : ''}>▶</button>
       <input id="web-url" data-keep="url" aria-label="地址" autocomplete="off" spellcheck="false" value="${esc(s.url)}" ${off}><button type="button" id="web-go" ${off}>前往</button></div>
      ${viewTabs(c, stepsLeft(s))}
      <div class="browser-page" data-scroll="page">${draft(c, 'view', 'page') === 'tree' ? `<pre class="axtree">${esc(s.axtree)}</pre>` : (s.nodes ?? []).map((n: UiNode) => render(n, options(c, ctx, false))).join('')}</div>
      ${s.notice ? `<p class="sim-notice" role="status">${esc(s.notice)}</p>` : ''}</div>
     <label class="field-label" for="answer-input">最终回答 <small>stop [answer]；只需要改动网站的任务可以留空</small></label><div class="answer-wrap"><input id="answer-input" name="answer" data-draft="answer" data-keep="answer" autocomplete="off" placeholder="回答，或留空" ${off}></div></div>`;
  },
  mount(root, c, ctx) {
    wireTabs(root, c, ctx);
    wire($in(root, '.browser-page')!, c, ctx, false);
    if (ctx.readOnly) return;
    const url = $in<HTMLInputElement>(root, '#web-url')!;
    const leave = (name: string, args: Record<string, unknown>) => { const map=typed(c,ctx);map.clear();saveTyped(c,map);void ctx.act(name,args); };
    const go = () => { if (url.value.trim()) leave('goto', { url: url.value.trim() }); };
    $in(root, '#web-go')!.onclick = go;
    url.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
    $in(root, '#web-back')!.onclick = () => leave('go_back', {});
    $in(root, '#web-forward')!.onclick = () => leave('go_forward', {});
  },
  before: (_root, c, ctx) => flush(c, ctx, ctx.act, false),
  answer: root => $in<HTMLInputElement>(root, '#answer-input')!.value,
  submitLabel: () => 'stop · 提交',
};

const keycaps = ['enter', 'escape', 'ctrl+s', 'ctrl+a', 'ctrl+c', 'ctrl+x', 'ctrl+v', 'f2', 'delete', 'backspace'];
export const desktop: Bench = {
  noSubmit: true,
  body(c, ctx) {
    const s = c.state, off = ctx.readOnly || ctx.busy ? 'disabled' : '', o = options(c, ctx, true);
    const windows: { id: string; title: string; focused: boolean; nodes: UiNode[] }[] = s.windows ?? [];
    const dock: { app: string; name: string; open: boolean; id: number }[] = s.dock ?? [];
    return `<div class="surface sim">${viewTabs(c, stepsLeft(s))}
     <div class="desk" data-scroll="desk">${draft(c, 'view', 'page') === 'tree' ? `<pre class="axtree">${esc(s.axtree)}</pre>`
      : `<div class="desk-windows">${[...windows].reverse().map(w => `<section class="desk-window ${w.focused ? 'focused' : ''}" aria-label="${esc(w.title)}"><header>${w.nodes[0]?.name === 'Close' ? `<button type="button" class="desk-close" data-click="${w.nodes[0].id}" aria-label="关闭 ${esc(w.title)}" ${ctx.readOnly ? 'disabled' : ''}>✕</button>` : ''}<span>${esc(w.title)}</span>${w.focused ? '' : '<small>后台窗口</small>'}</header><div class="desk-body">${w.nodes.filter((n, i) => i > 0 || n.name !== 'Close').map(n => render(n, o)).join('')}</div></section>`).join('') || '<p class="empty">桌面上没有打开的窗口。从下方的 Dock 启动应用。</p>'}</div>`}</div>
     <div class="desk-dock" aria-label="Dock">${dock.map(d => `<button type="button" class="${d.open ? 'open' : ''}" data-click="${d.id}" ${ctx.readOnly ? 'disabled' : ''}>${esc(d.name)}${o.ids ? `<sup class="node-id">${d.id}</sup>` : ''}</button>`).join('')}</div>
     ${s.notice ? `<p class="sim-notice" role="status">${esc(s.notice)}</p>` : ''}
     <div class="desk-keys" aria-label="按键"><span>按键</span>${keycaps.map(k => `<button type="button" data-key="${k}" ${ctx.readOnly ? 'disabled' : ''}><kbd>${k}</kbd></button>`).join('')}</div>
     <div class="desk-finish"><button type="button" class="button primary" id="desk-done" ${off}>DONE · 已经完成</button><button type="button" class="button" id="desk-fail" ${off}>FAIL · 这台机器上做不到</button><span class="bench-fine">结束后评测器检查系统的最终状态，不看你怎么做的。</span></div></div>`;
  },
  mount(root, c, ctx) {
    wireTabs(root, c, ctx);
    wire($in(root, '.desk')!, c, ctx, true);
    wire($in(root, '.desk-dock')!, c, ctx, true);
    if (ctx.readOnly) return;
    root.querySelectorAll<HTMLButtonElement>('[data-key]').forEach(b => b.onclick = () => void ctx.sequence(async raw => await flush(c, ctx, raw.act, true) && raw.act('key', { keys: b.dataset.key })));
    const finish = (answer: string) => ctx.sequence(async raw => await flush(c, ctx, raw.act, true) && raw.submit(answer));
    $in(root, '#desk-done')!.onclick = () => void finish('DONE');
    $in(root, '#desk-fail')!.onclick = () => void finish('FAIL');
  },
};
