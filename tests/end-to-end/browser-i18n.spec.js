import { test, expect } from '@playwright/test';
import { farmArt } from '../helpers/farm-geometry.mjs';

// Existing browser regressions use Chinese; these start as a first-time visitor.
test.use({ storageState: { cookies: [], origins: [] } });

const languageButton = (page, locale) => page.locator(`.farm-header [data-set-locale="${locale}"]`);
const ready = page => expect(page.locator('#connection')).toHaveText('Local saves enabled');

async function untranslated(locator) {
  return locator.evaluate(root => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const found = [];
    while (walker.nextNode()) {
      const node = walker.currentNode, parent = node.parentElement;
      if (!parent || parent.closest('[translate="no"],code,textarea')) continue;
      const pre = parent.closest('pre');
      if (pre && pre.getAttribute('translate') !== 'yes') continue;
      if (!parent.getClientRects().length || getComputedStyle(parent).visibility === 'hidden') continue;
      if (/\p{Script=Han}/u.test(node.textContent)) found.push(node.textContent.trim());
    }
    return found.filter(Boolean);
  });
}

async function observation(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const id = localStorage.getItem('geb.lastRun'), request = indexedDB.open('geb.browser.v1', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result, query = db.transaction('frames').objectStore('frames').index('run_id').getAll(id);
      query.onsuccess = () => { db.close(); resolve(query.result.at(-1).observation); };
      query.onerror = () => { db.close(); reject(query.error); };
    };
  }));
}

async function interact(page, id) {
  await expect.poll(async () => {
    const current = await observation(page), target = current.world_view.entities.find(entity => entity.id === id);
    const position = current.world_view.walk_position ?? current.world_view.player;
    return Math.hypot(position.x - target.position.x, position.y - target.position.y);
  }, { timeout: 20000 }).toBeLessThanOrEqual(1.1);
  await page.locator('#world').focus();
  await page.keyboard.press('e');
}

async function enter(page, world) {
  const door = farmArt.FARM_LOCATIONS.find(location => location.id === world).door;
  await page.addInitScript(door => {
    if (!localStorage.getItem('geb.farm.v1')) localStorage.setItem('geb.farm.v1', JSON.stringify({ ...door, visited: [] }));
  }, door);
  await page.goto('/');
  await ready(page);
  expect(await untranslated(page.locator('#farm-screen'))).toEqual([]);
  await expect(page.locator('.farm-nearby [data-farm-interact]')).toBeVisible();
  await page.keyboard.press('e');
  await expect(page.locator('#farm-screen')).toBeHidden();
  await expect(page.locator('[data-set-locale]:visible, [data-locale]:visible')).toHaveCount(0);
  await page.locator('[data-farm-resident]').click();
  await interact(page, 'mentor');
  await page.locator('#accept-quest').click();
}

async function bench(page, id) {
  await page.locator(`[data-quest-entity="${id}"]`).click();
  await interact(page, id);
  await expect(page.locator('.bench')).toBeVisible();
  await expect(page.locator('[data-set-locale]:visible, [data-locale]:visible')).toHaveCount(0);
  expect(await untranslated(page.locator('#panel'))).toEqual([]);
  if (await page.locator('[data-bench-start]').isVisible()) await page.locator('[data-bench-start]').click();
}

for (const width of [1440, 390]) test(`Language buttons are visible immediately at ${width}px and persist after reload`, async ({ page }) => {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await page.goto('/');
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page).toHaveTitle('GEB · Among the Fields');
  for (const locale of ['en', 'zh-CN']) await expect(languageButton(page, locale)).toBeInViewport({ ratio: 1 });
  await expect(languageButton(page, 'en')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  expect(await untranslated(page.locator('#farm-screen'))).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await languageButton(page, 'zh-CN').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await expect(page.locator('#connection')).toHaveText('本机存档已开启');
  await expect(page).toHaveTitle('GEB · 田野之间');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await expect(languageButton(page, 'zh-CN')).toBeInViewport({ ratio: 1 });
  await expect(languageButton(page, 'zh-CN')).toHaveAttribute('aria-pressed', 'true');
  await languageButton(page, 'en').click();
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  expect(await page.evaluate(() => localStorage.getItem('geb.locale'))).toBe('en');
  await page.screenshot({ path: `test-results/browser-language-${width}.png`, fullPage: true });
  await page.locator('[data-farm-inventory]').click();
  await expect(page.locator('.farm-bag')).toBeVisible();
  await expect(page.locator('[data-set-locale]:visible, [data-locale]:visible')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(languageButton(page, 'en')).toBeVisible();
  await page.locator('[data-farm-board]').click();
  await expect(page.locator('#farm-detail')).toBeVisible();
  await expect(page.locator('[data-set-locale]:visible, [data-locale]:visible')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(languageButton(page, 'en')).toBeVisible();
  await page.locator('#start-human').click();
  await expect(page.locator('#farm-screen')).toBeHidden();
  await expect(page.locator('[data-set-locale]:visible, [data-locale]:visible')).toHaveCount(0);
  await page.locator('[data-farm-home]').click();
  await expect(languageButton(page, 'en')).toBeVisible();
});

test('An English commission awards real rewards and language switching preserves its save', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await enter(page, 'gsm8k');
  await bench(page, 'gsm8k-s1');
  await page.locator('#answer-input').fill('18');
  await page.getByRole('button', { name: 'Submit number', exact: true }).click();
  await expect(page.locator('.farm-reward-card[data-first-clear="true"]')).toBeVisible();
  expect(await untranslated(page.locator('#panel'))).toEqual([]);
  expect((await observation(page)).progress.completed).toEqual(['gsm8k-s1']);
  await page.locator('[data-farm-result-home]').click();
  await expect(page.locator('#farm-screen')).toBeVisible();
  await expect(page.locator('#farm-screen')).toHaveAttribute('data-reward-coins', '25');
  const saved = await page.evaluate(() => ({
    run: localStorage.getItem('geb.lastRun'),
    credentials: localStorage.getItem('geb.credentials'),
    farm: localStorage.getItem('geb.farm.v1'),
  }));

  await languageButton(page, 'zh-CN').click();
  await expect(page.locator('#connection')).toHaveText('本机存档已开启');
  await expect(page.locator('#farm-screen')).toHaveAttribute('data-reward-coins', '25');
  expect(await page.evaluate(() => ({
    run: localStorage.getItem('geb.lastRun'),
    credentials: localStorage.getItem('geb.credentials'),
    farm: localStorage.getItem('geb.farm.v1'),
  }))).toEqual(saved);
  expect((await observation(page)).progress.completed).toEqual(['gsm8k-s1']);
  await languageButton(page, 'en').click();
  await ready(page);
  await page.locator('[data-farm-inventory]').click();
  await expect(page.locator('.farm-bag')).toHaveAttribute('data-coins', '25');
  expect(await untranslated(page.locator('#panel'))).toEqual([]);
  expect(errors).toEqual([]);
});

test('English archive search and English answers solve the GAIA commission', async ({ page }) => {
  await enter(page, 'gaia');
  await bench(page, 'gaia-s1');
  await page.locator('#tool-query').fill('Seventh Expedition');
  await page.locator('#tool-search').click();
  const expedition = page.locator('.hit[data-open="archive://expeditions/seventh"]');
  await expect(expedition).toBeVisible();
  expect(await untranslated(page.locator('.research'))).toEqual([]);
  await expedition.click();
  await expect(page.locator('.document').first()).toContainText('Silver Sail');
  await page.locator('#tool-query').fill('Silver Sail');
  await page.locator('#tool-search').click();
  await page.locator('.hit[data-open="archive://ships/silver-sail"]').first().click();
  await expect(page.locator('.document').first()).toContainText('Gu Heng');
  expect(await untranslated(page.locator('.research'))).toEqual([]);
  await page.locator('#answer-input').fill('Gu Heng');
  await page.getByRole('button', { name: 'Submit final answer', exact: true }).click();
  await expect(page.locator('.farm-reward-card[data-first-clear="true"]')).toBeVisible();
  expect((await observation(page)).progress.completed).toEqual(['gaia-s1']);
});
