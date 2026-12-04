import { translateText } from '../i18n';
// Surface for BFCL: the user's turns, the function documents, and a tray of
// calls composed from those documents. The submission is the list of calls.
import type { Challenge } from '../types';
import { $in, draft, esc, setDraft, type Bench } from './shared';

interface Param { type?: string; description?: string; enum?: unknown[]; items?: { type?: string }; default?: unknown }
interface Doc { name: string; description?: string; parameters?: { properties?: Record<string, Param>; required?: string[] } }
interface Call { name: string; args: Record<string, string> }
const calls = (c: Challenge): Call[] => { try { return JSON.parse(draft(c, 'calls', '[]')); } catch { return []; } };
const save = (c: Challenge, value: Call[]) => setDraft(c, 'calls', JSON.stringify(value));
const structured = (type = 'string') => ['array', 'tuple', 'dict', 'object', 'any'].includes(type);
function convert(name: string, raw: string, param: Param): unknown {
  const type = param.type ?? 'string', text = raw.trim();
  if (type === 'integer') { if (!/^[-+]?\d+$/.test(text)) throw new Error(`${name} 需要整数`); return Number(text); }
  if (type === 'float' || type === 'number') { if (text === '' || !Number.isFinite(Number(text))) throw new Error(`${name} 需要数字`); return Number(text); }
  if (type === 'boolean') { if (!['true', 'false'].includes(text.toLowerCase())) throw new Error(`${name} 需要 true 或 false`); return text.toLowerCase() === 'true'; }
  if (structured(type) && type !== 'any') { try { return JSON.parse(text); } catch { throw new Error(`${name} 需要 JSON，例如 ${type === 'dict' || type === 'object' ? '{"key": 1}' : '["a", "b"]'}`); } }
  return raw;
}
/** The submission as BFCL decodes it; `strict` reports the first unusable field. */
function build(c: Challenge, strict: boolean): { name: string; arguments: Record<string, unknown> }[] {
  const docs: Doc[] = c.data.functions ?? [];
  return calls(c).map(call => {
    const doc = docs.find(d => d.name === call.name), args: Record<string, unknown> = {};
    for (const [name, param] of Object.entries(doc?.parameters?.properties ?? {})) {
      const raw = call.args[name] ?? '';
      if (raw.trim() === '') { if (strict && doc?.parameters?.required?.includes(name)) throw new Error(`${call.name} 的必填参数 ${name} 还没有填写`); continue; }
      try { args[name] = convert(name, raw, param); } catch (error) { if (strict) throw error; args[name] = raw; }
    }
    return { name: call.name, arguments: args };
  });
}
function field(index: number, name: string, param: Param, required: boolean, value: string, readOnly: boolean): string {
  const id = `call-${index}-${name}`, type = param.type ?? 'string', common = `id="${esc(id)}" data-call="${index}" data-param="${esc(name)}" data-keep="${esc(id)}" ${readOnly ? 'disabled' : ''}`;
  const control = param.enum?.length || type === 'boolean'
    ? `<select ${common}><option value="">${required ? '请选择' : '（不传）'}</option>${(param.enum ?? ['true', 'false']).map(option => `<option value="${esc(option)}" ${String(option) === value ? 'selected' : ''}>${esc(option)}</option>`).join('')}</select>`
    : structured(type) ? `<textarea ${common} rows="2" spellcheck="false" placeholder='JSON'>${esc(value)}</textarea>`
      : `<input ${common} autocomplete="off" spellcheck="false" value="${esc(value)}" ${['integer', 'float', 'number'].includes(type) ? 'inputmode="decimal"' : ''} placeholder="${required ? '必填' : '可省略'}">`;
  return `<div class="param"><label for="${esc(id)}"><code>${esc(name)}</code><span class="param-type">${esc(type)}${param.items?.type ? `&lt;${esc(param.items.type)}&gt;` : ''}</span>${required ? '<span class="param-required">必填</span>' : ''}</label>${control}${param.description ? `<small>${esc(param.description)}</small>` : ''}</div>`;
}
export const tools: Bench = {
  body(c, ctx) {
    const docs: Doc[] = c.data.functions ?? [], tray = calls(c), turns: { role: string; content: string }[] = (c.data.question ?? []).flat();
    let preview: string;
    try { preview = JSON.stringify(build(c, false), null, 2); } catch { preview = '[]'; }
    return `<div class="surface tools"><div class="turns">${turns.map(t => `<p class="turn turn-${esc(t.role)}"><span>${esc(t.role)}</span>${esc(t.content)}</p>`).join('')}</div>
     <h3>函数文档 <small>${docs.length} 个 · ${esc(c.data.category)}</small></h3>
     <div class="docs" data-scroll="docs">${docs.map((d, i) => `<article class="doc"><header><code>${esc(d.name)}</code><button type="button" class="button compact" data-add="${i}" ${ctx.readOnly ? 'disabled' : ''}>＋ 调用</button></header><p>${esc(d.description ?? '')}</p><ul>${Object.entries(d.parameters?.properties ?? {}).map(([name, p]) => `<li><code>${esc(name)}</code> <span class="param-type">${esc(p.type ?? 'string')}</span>${d.parameters?.required?.includes(name) ? ' <span class="param-required">必填</span>' : ''} ${esc(p.description ?? '')}</li>`).join('')}</ul></article>`).join('')}</div>
     <h3>你的调用 <small>${tray.length ? `${tray.length} 个；并行调用不分先后` : '还没有调用'}</small></h3>
     <div class="tray">${tray.map((call, i) => { const doc = docs.find(d => d.name === call.name); return `<article class="call"><header><code>${esc(call.name)}</code><button type="button" class="text-button" data-remove="${i}" ${ctx.readOnly ? 'disabled' : ''}>移除</button></header>${Object.entries(doc?.parameters?.properties ?? {}).map(([name, p]) => field(i, name, p, !!doc?.parameters?.required?.includes(name), call.args[name] ?? '', ctx.readOnly)).join('')}</article>`; }).join('') || '<p class="empty">从上面的函数文档里添加调用。如果没有任何函数能满足请求，可以直接提交空列表。</p>'}</div>
     <details class="bench-rule"><summary>将要提交的 JSON</summary><pre class="code-block" id="tools-preview">${esc(preview)}</pre></details></div>`;
  },
  mount(root, c, ctx) {
    const docs: Doc[] = c.data.functions ?? [];
    root.querySelectorAll<HTMLButtonElement>('[data-add]').forEach(b => b.onclick = () => { save(c, [...calls(c), { name: docs[Number(b.dataset.add)].name, args: {} }]); ctx.redraw(); });
    root.querySelectorAll<HTMLButtonElement>('[data-remove]').forEach(b => b.onclick = () => { save(c, calls(c).filter((_, i) => i !== Number(b.dataset.remove))); ctx.redraw(); });
    root.querySelectorAll<HTMLInputElement>('[data-call]').forEach(input => input.addEventListener('input', () => {
      const tray = calls(c); tray[Number(input.dataset.call)].args[input.dataset.param!] = input.value; save(c, tray);
      try { $in(root, '#tools-preview')!.textContent = translateText(JSON.stringify(build(c, false), null, 2)); } catch { /* shown on submit */ }
    }));
  },
  answer: (_root, c) => build(c, true),
  submitLabel: c => calls(c).length ? `提交 ${calls(c).length} 个调用` : '提交：不调用任何函数',
};
