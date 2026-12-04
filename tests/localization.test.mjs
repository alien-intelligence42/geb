import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const sourceURL = new URL('../apps/web/src/i18n.ts', import.meta.url);
const catalogs = Object.fromEntries(['ui', 'adventure', 'story'].map(name => [
  name,
  JSON.parse(readFileSync(new URL(`../apps/web/src/locales/${name}.json`, import.meta.url), 'utf8')),
]));
const compiled = ts.transpileModule(readFileSync(sourceURL, 'utf8'), {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    esModuleInterop: true,
  },
}).outputText;

// A fresh module instance models a page load with its own stored preference.
function loadTranslator(preference = null, storageThrows = false) {
  const module = { exports: {} };
  const requireCatalog = request => {
    const name = /^\.\/locales\/(ui|adventure|story)\.json$/.exec(request)?.[1];
    assert.ok(name, `Unexpected dependency: ${request}`);
    return catalogs[name];
  };
  const storage = {
    getItem(key) {
      assert.equal(key, 'geb.locale');
      if (storageThrows) throw new Error('Storage unavailable');
      return preference;
    },
  };
  new Function('exports', 'require', 'module', 'localStorage', compiled)(
    module.exports, requireCatalog, module, storage,
  );
  return module.exports;
}

test('English is the default, including invalid or unavailable preferences', () => {
  for (const preference of [null, 'en', '', 'fr', 'zh']) {
    const i18n = loadTranslator(preference);
    assert.equal(i18n.locale, 'en');
    assert.equal(i18n.formatLocale, 'en-US');
    assert.equal(i18n.translateText('公会导师 · 艾琳'), 'Guild Mentor · Eileen');
  }
  assert.equal(loadTranslator(null, true).locale, 'en');
});

test('a Chinese preference preserves original text and formatting', () => {
  const i18n = loadTranslator('zh-CN');
  assert.equal(i18n.locale, 'zh-CN');
  assert.equal(i18n.formatLocale, 'zh-CN');
  assert.equal(i18n.translateText('  公会导师 · 艾琳\n'), '  公会导师 · 艾琳\n');
  assert.equal(i18n.translateText('春日，第 7 天。营火熄成暖炭，新的一天开始了。'),
    '春日，第 7 天。营火熄成暖炭，新的一天开始了。');
});

test('native dialogue, dynamic counts, and nested names translate together', () => {
  const { translateText } = loadTranslator();
  assert.equal(translateText('  当前任务\n'), '  Current Quest\n');
  assert.equal(translateText('已收录 1,234 题 · 567 题支持本地挑战'),
    '1,234 imported tasks · 567 playable locally');
  assert.equal(translateText('开始挑战：镜面石碑'), 'Starting challenge: Mirror Stele');
  assert.equal(translateText('春日，第 7 天。营火熄成暖炭，新的一天开始了。'),
    'Spring, day 7. The campfire has faded to warm embers. A new day begins.');
});

test('dollar sequences in dynamic values are literal, including cached translations', () => {
  const { translateText } = loadTranslator();
  const literal = "$& $1 $$ $` $'";
  const input = `读取文件失败：${literal}`;
  const expected = `Failed to read file: ${literal}`;
  assert.equal(translateText(input), expected);
  assert.equal(translateText(input), expected);
});

test('custom companion names remain verbatim while surrounding text is translated', () => {
  const { translateText, companionName } = loadTranslator();
  // Both words are in the catalog: accidental localization would rename the pet.
  const customName = '营火艾琳';
  const source = `{0}睁开了眼睛！收起透镜，它想跟你去湖边散散步。`;
  const expected = catalogs.adventure[source].replace('{0}', customName);
  assert.ok(expected, 'The companion greeting must have a translation');
  const input = source.replace('{0}', companionName(customName));
  assert.equal(translateText(input), expected);
  assert.equal(translateText(input), expected);
  assert.equal(translateText(companionName('小满')), 'Xiaoman');
  const chinese = loadTranslator('zh-CN');
  assert.equal(chinese.translateText(chinese.companionName(customName)), customName);
  assert.equal(chinese.translateText(chinese.companionName('小满')), '小满');
});

test('every catalog entry has an English value and preserves its placeholders', () => {
  const placeholders = value => (value.match(/\{\d+\}/g) ?? []).sort();
  for (const [name, catalog] of Object.entries(catalogs)) {
    assert.ok(Object.keys(catalog).length > 0, `${name} is empty`);
    for (const [source, target] of Object.entries(catalog)) {
      assert.equal(typeof target, 'string', `${name}: ${source}`);
      assert.ok(target.trim(), `${name}: missing translation for ${source}`);
      assert.deepEqual(placeholders(target), placeholders(source), `${name}: ${source}`);
    }
  }
});

test('all catalog templates interpolate representative values without losing placeholders', () => {
  const { translateText } = loadTranslator();
  // Use the same precedence as the public UI when a phrase appears in several catalogs.
  const catalog = { ...catalogs.story, ...catalogs.adventure, ...catalogs.ui };
  const substitute = value => value.replace(/\{(\d+)\}/g, (_, id) => `sample${id}`);
  const normalize = value => value.replace(/\s+/g, ' ').trim();
  const failures = [];
  for (const [source, target] of Object.entries(catalog)) {
    if (!/\{\d+\}/.test(source)) continue;
    const actual = normalize(translateText(substitute(source)));
    const expected = normalize(substitute(target));
    if (actual !== expected) failures.push({ source, expected, actual });
  }
  assert.deepEqual(failures, []);
});
