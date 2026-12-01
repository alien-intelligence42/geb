// Text helpers for benchmark task statements: escaping, a Markdown subset
// (fences, inline code, bold) and a small LaTeX renderer for the notation that
// appears in MATH problems. Unknown commands are shown as written.
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

const symbols: Record<string, string> = {
  cdot: '·', times: '×', div: '÷', pm: '±', mp: '∓', le: '≤', leq: '≤', ge: '≥', geq: '≥', neq: '≠', ne: '≠', approx: '≈', equiv: '≡',
  pi: 'π', theta: 'θ', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', lambda: 'λ', mu: 'μ', sigma: 'σ', omega: 'ω', phi: 'φ', Delta: 'Δ',
  infty: '∞', circ: '°', angle: '∠', triangle: '△', ldots: '…', dots: '…', cdots: '⋯', to: '→', rightarrow: '→', Rightarrow: '⇒', in: '∈',
  cup: '∪', cap: '∩', subset: '⊂', sum: '∑', prod: '∏', int: '∫', perp: '⊥', parallel: '∥', quad: ' ', qquad: '  ', '%': '%', '$': '$', '&': '&', '{': '{', '}': '}', ',': ' ', ';': ' ', ' ': ' ', '!': '', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉', mid: '∣', star: '⋆', bullet: '•', ell: 'ℓ',
};
const upright = ['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'log', 'ln', 'gcd', 'lcm', 'max', 'min', 'deg', 'det', 'lim', 'mod', 'arcsin', 'arccos', 'arctan'];

/** Render one LaTeX math expression to HTML. */
export function latex(source: string): string {
  let i = 0;
  const group = (): string => {
    while (source[i] === ' ') i++;
    if (source[i] === '{') { i++; const inner = until('}'); i++; return inner; }
    if (source[i] === '\\') return command();
    return i < source.length ? esc(source[i++]) : '';
  };
  const command = (): string => {
    i++;
    let name = '';
    while (i < source.length && /[A-Za-z]/.test(source[i])) name += source[i++];
    if (!name) name = source[i++] ?? '';
    if (name === '\\') return '<br>';
    if (['frac', 'dfrac', 'tfrac'].includes(name)) { const top = group(), bottom = group(); return `<span class="tex-frac"><span>${top}</span><span>${bottom}</span></span>`; }
    if (name === 'sqrt') {
      let index = '';
      if (source[i] === '[') { i++; index = `<sup class="tex-root">${until(']')}</sup>`; i++; }
      return `${index}<span class="tex-sqrt">√<span>${group()}</span></span>`;
    }
    if (['text', 'textbf', 'mathrm', 'textrm', 'mbox', 'texttt', 'mathbf', 'textit', 'operatorname'].includes(name)) return `<span class="tex-text ${name === 'texttt' ? 'tex-mono' : ''}">${group()}</span>`;
    if (['boxed', 'fbox'].includes(name)) return `<span class="tex-box">${group()}</span>`;
    if (['overline', 'bar'].includes(name)) return `<span class="tex-over">${group()}</span>`;
    if (['left', 'right', 'big', 'Big', 'bigg', 'displaystyle', 'limits', 'nolimits'].includes(name)) return source[i] === '.' ? (i++, '') : '';
    if (['begin', 'end'].includes(name)) { group(); if (source[i] === '{') group(); return name === 'begin' ? '<span class="tex-rows">' : '</span>'; }
    if (upright.includes(name)) return `<span class="tex-text">${name}</span>`;
    return name in symbols ? symbols[name] : `<span class="tex-raw">\\${esc(name)}</span>`;
  };
  const until = (close: string): string => {
    let out = '';
    while (i < source.length && source[i] !== close) {
      const c = source[i];
      if (c === '\\') out += command();
      else if (c === '{') { i++; out += until('}'); i++; }
      else if (c === '^' || c === '_') { i++; out += `<${c === '^' ? 'sup' : 'sub'}>${group()}</${c === '^' ? 'sup' : 'sub'}>`; }
      else if (c === '&') { i++; out += '<span class="tex-gap"></span>'; }
      else if (c === '~') { i++; out += ' '; }
      else if (c === '-') { i++; out += '−'; }
      else { out += /[A-Za-z]/.test(c) ? `<i>${c}</i>` : esc(c); i++; }
    }
    return out;
  };
  return `<span class="tex" title="${esc(source)}">${until('')}</span>`;
}

/** Statement text with fenced code, inline code, bold and (optionally) LaTeX. */
export function rich(text: string, math = false): string {
  const held: string[] = [];
  const hold = (html: string) => `\u0000${held.push(html) - 1}\u0000`;
  let source = String(text ?? '').replace(/\r\n?/g, '\n');
  source = source.replace(/```[^\n]*\n([\s\S]*?)```/g, (_, code) => hold(`<pre class="code-block">${esc(code.replace(/\n$/, ''))}</pre>`));
  if (math) {
    source = source.replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]/g, (_, a, b) => hold(`<div class="tex-display">${latex(a ?? b)}</div>`));
    source = source.replace(/\$([^$\n]+?)\$|\\\(([\s\S]+?)\\\)/g, (_, a, b) => hold(latex(a ?? b)));
  }
  source = source.replace(/`([^`\n]+)`/g, (_, code) => hold(`<code>${esc(code)}</code>`));
  const html = esc(source).replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .split(/\n{2,}/).map(block => block.trim()).filter(Boolean)
    .map(block => /^\u0000\d+\u0000$/.test(block) ? block : `<p>${block.replace(/\n/g, '<br>')}</p>`).join('');
  return html.replace(/\u0000(\d+)\u0000/g, (_, index) => held[Number(index)]);
}
