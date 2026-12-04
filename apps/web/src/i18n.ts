import ui from './locales/ui.json';
import browserUI from './locales/browser-ui.json';
import browserExtra from './locales/browser-ui-extra.json';
import browserStory from './locales/browser-story.json';
import adventure from './locales/adventure.json';
import story from './locales/story.json';

export type Locale = 'en' | 'zh-CN';
export const localeKey = 'geb.locale';
export const locale: Locale = (() => {
  try { return localStorage.getItem(localeKey) === 'zh-CN' ? 'zh-CN' : 'en'; }
  catch { return 'en'; }
})();
export const formatLocale = locale === 'en' ? 'en-US' : 'zh-CN';
const decodeEntities = (text: string) => text.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name) => ({amp:'&',lt:'<',gt:'>',quot:'\"','#39':"'",nbsp:' '}[name as string] ?? name));
const entries = Object.entries({...story, ...adventure, ...ui, ...browserStory, ...browserUI, ...browserExtra}).filter(([, value]) => value).map(([source, target]): [string, string] => [decodeEntities(source), decodeEntities(target)]);
const dictionary = new Map(entries);
const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();
const escapePattern = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s*');
const patterns = entries.filter(([source]) => /\{\d+\}/.test(source)).map(([source, target]) => {
  const ids: string[] = [];
  const parts = source.split(/(\{\d+\})/g);
  const expression = parts.map(part => /^\{\d+\}$/.test(part) ? (ids.push(part), '(.*?)') : escapePattern(part)).join('');
  return {regex: new RegExp(`^${expression}$`, 'u'), ids, target, weight: source.replace(/\{\d+\}/g, '').length};
}).sort((a, b) => b.weight - a.weight);
const words = entries.filter(([source]) => !/\{\d+\}/.test(source) && source.length > 1).sort((a, b) => b[0].length - a[0].length);
const wordPattern = new RegExp(words.map(([source]) => escapePattern(source)).join('|'), 'gu');
const cache = new Map<string, string>();
const restoreVerbatim = (text: string) => text.replace(/\uE000([^\uE001]*)\uE001/g, (_, encoded) => decodeURIComponent(encoded));
export const verbatim = (value: string) => `\uE000${encodeURIComponent(value)}\uE001`;
export const companionName = (value: string) => verbatim(locale === 'en' && value === '小满' ? 'Xiaoman' : value);

/** Translate presentation only. Protocol values, replay evidence and saved state stay unchanged. */
export function translateText(value: unknown, depth = 0): string {
  const original = String(value ?? '');
  if (locale === 'zh-CN' || !/\p{Script=Han}/u.test(original) || depth > 4) return depth === 0 ? restoreVerbatim(original) : original;
  const source = normalize(original);
  let translated = dictionary.get(source) || cache.get(source);
  if (!translated) {
    for (const pattern of patterns) {
      const match = source.match(pattern.regex);
      if (!match) continue;
      const args = new Map(pattern.ids.map((id, i) => [id, translateText(match[i + 1], depth + 1)]));
      translated = pattern.target.replace(/\{\d+\}/g, id => args.get(id) ?? id).trim();
      break;
    }
    translated ??= source.replace(wordPattern, match => dictionary.get(normalize(match)) ?? match);
    if (cache.size > 5000) cache.clear();
    cache.set(source, translated);
  }
  const result = original.replace(original.trim(), () => translated!);
  return depth === 0 ? restoreVerbatim(result) : result;
}

/** Localize text and accessible labels; never translate attributes used by game actions. */
export function localizeHTML(markup: string): string {
  // Also resolve protected player text in Chinese mode.
  if (locale === 'zh-CN' && !markup.includes('\uE000')) return markup;
  const template = document.createElement('template');
  template.innerHTML = markup;
  const visit = (node: Node) => {
    if (node instanceof Element) {
      if (node.matches('[translate="no"], script, style')) return;
      for (const attr of ['aria-label', 'title', 'placeholder', 'alt']) {
        if (node.hasAttribute(attr)) node.setAttribute(attr, translateText(node.getAttribute(attr)));
      }
      if (node.matches('code, textarea, pre:not([translate="yes"])')) return;
    }
    if (node.nodeType === Node.TEXT_NODE) node.textContent = translateText(node.textContent);
    else node.childNodes.forEach(visit);
  };
  template.content.childNodes.forEach(visit);
  return template.innerHTML;
}

export function languageMenu(buttons = false): string {
  if (buttons) return `<div class="language-menu language-buttons" translate="no" role="group" aria-label="Language / 语言"><span class="language-label">语言 / Language</span><div class="language-options"><button type="button" data-set-locale="zh-CN" aria-pressed="${locale === 'zh-CN'}">中文</button><button type="button" data-set-locale="en" aria-pressed="${locale === 'en'}">English</button></div></div>`;
  return `<label class="language-menu" translate="no"><span class="language-label">语言 / Language</span><select data-locale aria-label="Language / 语言"><option value="en" ${locale === 'en' ? 'selected' : ''}>English</option><option value="zh-CN" ${locale === 'zh-CN' ? 'selected' : ''}>简体中文</option></select></label>`;
}

function changeLanguage(next: string) {
  if ((next !== 'en' && next !== 'zh-CN') || next === locale) return;
  try { localStorage.setItem(localeKey, next); }
  catch { return; }
  location.reload();
}

export function initializeLanguage() {
  document.documentElement.lang = locale;
  const description = document.querySelector('meta[name="description"]');
  description?.setAttribute('content', locale === 'en'
    ? 'GEB — A shared world for humans and agents to explore, solve puzzles, and grow.'
    : 'GEB — 在同一个世界里，让人类和 Agent 一起探索、解谜与成长。');
  document.title = locale === 'en' ? 'GEB · Among the Fields' : 'GEB · 田野之间';
  document.addEventListener('change', event => {
    const select = event.target;
    if (select instanceof HTMLSelectElement && select.matches('[data-locale]')) changeLanguage(select.value);
  });
  document.addEventListener('click', event => {
    const button = (event.target as Element)?.closest<HTMLButtonElement>('[data-set-locale]');
    if (button) changeLanguage(button.dataset.setLocale!);
  });
}
