import { translateText } from './i18n';
import type { Challenge } from './types';
interface Draft { grids: number[][][]; selected: number; color: number; examplesOpen: boolean }
const drafts = new Map<string, Draft>();
const colors = ['黑','蓝','红','绿','黄','灰','紫','橙','青','棕'];
function draft(c: Challenge): Draft {
  let value = drafts.get(c.id);
  if (!value) {
    value = { grids: c.data.inputs.map((input: number[][]) => input.map(row => row.map(() => 0))), selected: 0, color: 1, examplesOpen: true };
    drafts.set(c.id, value);
  }
  return value;
}
function cells(grid: number[][], editable = false): string {
  return `<div class="arc-grid" style="--cols:${grid[0].length}">${grid.flatMap((row,y) => row.map((color,x) => editable
    ? `<button type="button" class="arc-cell arc-color-${color}" data-arc-cell="${x},${y}" aria-label="输出第 ${y+1} 行第 ${x+1} 列，颜色 ${color}"></button>`
    : `<span class="arc-cell arc-color-${color}"></span>`)).join('')}</div>`;
}
export function arcMarkup(c: Challenge, readOnly: boolean, inWorld = false): string {
  const d = draft(c), output = d.grids[d.selected], input = c.data.inputs[d.selected];
  const usedColors: number[] = inWorld ? [...new Set<number>([0,...c.data.examples.flatMap((p:any)=>[...p.input.flat(),...p.output.flat()]),...c.data.inputs.flat(2)])].sort() : colors.map((_,i)=>i);
  return `<details id="arc-examples" class="arc-example-group" ${d.examplesOpen?'open':''}><summary>观察示例 (${c.data.examples.length})</summary><div class="arc-examples">${c.data.examples.map((pair: any,i: number) => `<article><h3>示例 ${i+1}</h3><div class="arc-pair"><div><small>输入</small>${cells(pair.input)}</div><div><small>输出</small>${cells(pair.output)}</div></div></article>`).join('')}</div></details>
    <div class="arc-tools" ${inWorld?'hidden':''}><label>测试输入 <select id="arc-test">${c.data.inputs.map((_: unknown,i: number) => `<option value="${i}" ${i===d.selected?'selected':''}>${i+1} / ${c.data.inputs.length}</option>`).join('')}</select></label><span>提交全部 ${c.data.inputs.length} 个输出</span></div>
    <div class="arc-pair arc-workspace"><div><h3>${inWorld?'待回应的刻痕':'测试输入'}</h3>${cells(input)}</div><div><h3>${inWorld?'你的石板':'你的输出'}</h3>${cells(output,!readOnly)}</div></div>
    ${readOnly ? '<p class="setup-note">回放只显示公开输入与已提交动作；未提交的本地画板不属于记录。</p>' : `<div class="arc-palette">${usedColors.map(i => `<button type="button" class="arc-color-${i}" data-arc-color="${i}" aria-label="颜色 ${i} ${colors[i]}" aria-pressed="${d.color===i}">${i}</button>`).join('')}</div><div class="arc-resize">${inWorld?'':`<label>行数<input id="arc-rows" type="number" min="1" max="30" value="${output.length}"></label><label>列数<input id="arc-cols" type="number" min="1" max="30" value="${output[0].length}"></label><button type="button" class="button compact" id="arc-resize">调整尺寸</button>`}<button type="button" class="text-button" id="arc-copy">${inWorld?'从刻痕开始绘制':'复制输入'}</button><button type="button" class="text-button" id="arc-clear">${inWorld?'擦净石板':'清空'}</button></div>`}`;
}
export function mountArc(c: Challenge, root: HTMLElement, redraw: () => void, notify: (s: string) => void, onChange?: () => void): void {
  const d = draft(c);
  root.querySelector<HTMLDetailsElement>('#arc-examples')!.ontoggle = e => { d.examplesOpen = (e.target as HTMLDetailsElement).open; if(root.isConnected)onChange?.(); };
  root.querySelector<HTMLSelectElement>('#arc-test')!.onchange = e => { d.selected = Number((e.target as HTMLSelectElement).value); onChange?.(); redraw(); };
  root.querySelectorAll<HTMLButtonElement>('[data-arc-cell]').forEach(button => button.onclick = () => {
    const [x,y] = button.dataset.arcCell!.split(',').map(Number); d.grids[d.selected][y][x] = d.color;
    button.className = `arc-cell arc-color-${d.color}`;button.setAttribute('aria-label',translateText(`输出第 ${y+1} 行第 ${x+1} 列，颜色 ${d.color}`));
    onChange?.();
  });
  root.querySelectorAll<HTMLButtonElement>('[data-arc-color]').forEach(button => button.onclick = () => {
    d.color = Number(button.dataset.arcColor);
    root.querySelectorAll<HTMLButtonElement>('[data-arc-color]').forEach(b => b.setAttribute('aria-pressed',String(Number(b.dataset.arcColor)===d.color)));
    onChange?.();
  });
  root.querySelector('#arc-resize')?.addEventListener('click',() => {
    const rows = Number(root.querySelector<HTMLInputElement>('#arc-rows')!.value), cols = Number(root.querySelector<HTMLInputElement>('#arc-cols')!.value);
    if (!Number.isInteger(rows)||!Number.isInteger(cols)||rows<1||rows>30||cols<1||cols>30) { notify('网格行列数必须为 1–30 的整数。'); return; }
    const old = d.grids[d.selected]; d.grids[d.selected] = Array.from({length: rows},(_,y) => Array.from({length: cols},(_,x) => old[y]?.[x]??0)); onChange?.(); redraw();
  });
  root.querySelector('#arc-copy')?.addEventListener('click',() => { d.grids[d.selected] = structuredClone(c.data.inputs[d.selected]); onChange?.(); redraw(); });
  root.querySelector('#arc-clear')?.addEventListener('click',() => { d.grids[d.selected] = d.grids[d.selected].map(row => row.map(() => 0)); onChange?.(); redraw(); });
}
export function arcAnswer(c: Challenge): number[][][] { return structuredClone(draft(c).grids); }
export function resetArcDrafts(): void { drafts.clear(); }
export function arcDraft(c: Challenge): Draft { return structuredClone(draft(c)); }
/** Restore one board without leaking another run's unsubmitted output. */
export function restoreArcDraft(c: Challenge, saved: unknown): void {
  drafts.delete(c.id);
  if(!saved||typeof saved!=='object')return;
  const value=saved as Partial<Draft>;
  restoreArcSubmission(c,value.grids);
  const d=draft(c);
  if(Number.isInteger(value.selected)&&value.selected!>=0&&value.selected!<d.grids.length)d.selected=value.selected!;
  if(Number.isInteger(value.color)&&value.color!>=0&&value.color!<=9)d.color=value.color!;
  if(typeof value.examplesOpen==='boolean')d.examplesOpen=value.examplesOpen;
}

export function restoreArcSubmission(c: Challenge, answer: unknown): void {
  if (!Array.isArray(answer) || answer.length !== c.data.inputs.length) return;
  const valid = answer.every(grid => Array.isArray(grid) && grid.length >= 1 && grid.length <= 30 && Array.isArray(grid[0]) && grid[0].length >= 1 && grid[0].length <= 30 && grid.every(row => Array.isArray(row) && row.length === grid[0].length && row.every(v => Number.isInteger(v) && v >= 0 && v <= 9)));
  if (valid) draft(c).grids = structuredClone(answer);
}
