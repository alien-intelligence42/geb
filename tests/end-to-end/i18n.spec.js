import { test, expect } from '@playwright/test';

// Exercise the actual first-visit default instead of the Chinese regression fixture.
test.use({ storageState: { cookies: [], origins: [] } });
const visibleLanguageControls = page => page.locator('[data-set-locale]:visible, [data-locale]:visible');
const tile = async (page, x, y) => {
  const box = await page.locator('#world').boundingBox();
  await page.locator('#world').click({ position: { x: (x + .5) * box.width / 16, y: (y + .5) * box.height / 12 } });
};
const untranslated = async (locator) => locator.evaluate(root => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const found = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.parentElement?.closest('[translate="no"], code, pre, textarea') && /\p{Script=Han}/u.test(node.textContent)) found.push(node.textContent.trim());
  }
  return found.filter(Boolean);
});

test('English is the default and the full guild chapter remains playable', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('#start-human')).toHaveText('Start an adventure');
  await expect(page.locator('#connection')).toContainText('connected');
  expect(await untranslated(page.locator('#app'))).toEqual([]);
  await page.locator('#start-human').click();
  await tile(page, 7, 5);
  await expect(page.locator('#accept-quest')).toBeVisible();
  await expect(visibleLanguageControls(page)).toHaveCount(0);
  expect(await untranslated(page.locator('#panel'))).toEqual([]);
  await page.locator('#accept-quest').click();
  await tile(page, 3, 4);
  await expect(page.locator('#answer-input')).toBeVisible();
  await expect(visibleLanguageControls(page)).toHaveCount(0);
  expect(await untranslated(page.locator('#panel'))).toEqual([]);
  await page.locator('#answer-input').fill('48');
  await page.locator('#challenge-form button[type="submit"]').click();
  await expect(page.locator('.challenge-feedback')).toContainText('failed');
  await page.locator('#answer-input').fill('49');
  await page.locator('#challenge-form button[type="submit"]').click();
  await expect(page.locator('#rune-count')).toHaveText('1 / 3');
  await tile(page, 12, 4);
  for (const cell of ['2,0', '1,1', '1,2', '2,2']) await page.locator(`[data-cell="${cell}"]`).click();
  await page.locator('#challenge-form button[type="submit"]').click();
  await expect(page.locator('#rune-count')).toHaveText('2 / 3');
  await tile(page, 12, 8);
  for (const device of ['power', 'cooling', 'link']) {
    const button = page.locator(`[data-switch="${device}"]`);
    await button.click();
    await expect(button).toHaveAttribute('aria-checked', 'true');
  }
  expect(await untranslated(page.locator('#panel'))).toEqual([]);
  await page.locator('#challenge-form button[type="submit"]').click();
  await expect(page.locator('#rune-count')).toHaveText('3 / 3');
  await tile(page, 7, 2);
  await expect(page.locator('.result-emblem')).toBeVisible();
  expect(await untranslated(page.locator('#panel'))).toEqual([]);
  expect(errors).toEqual([]);
});

test('Language preference persists and switching preserves saved progress and credentials', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#connection')).toContainText('connected');
  await page.locator('#start-human').click();
  await expect(page.locator('#panel')).not.toBeVisible();
  await page.locator('#world').focus();
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('#coordinates')).toHaveText('07 : 08');
  const before = await page.evaluate(() => ({ id: localStorage.getItem('geb.lastRun'), credentials: localStorage.getItem('geb.credentials') }));
  await expect(visibleLanguageControls(page)).toHaveCount(0);
  await page.locator('.rail [data-open="home"]').click();
  await page.locator('.welcome-header [data-set-locale="zh-CN"]').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await expect(page.locator('#start-human')).toHaveText('开始冒险');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await page.locator('#resume-last').click();
  await expect(page.locator('#coordinates')).toHaveText('07 : 08');
  const after = await page.evaluate(() => ({ id: localStorage.getItem('geb.lastRun'), credentials: localStorage.getItem('geb.credentials') }));
  expect(after).toEqual(before);
  await expect(visibleLanguageControls(page)).toHaveCount(0);
  await page.locator('.rail [data-open="home"]').click();
  await page.locator('.welcome-header [data-set-locale="en"]').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.locator('#resume-last').click();
  await expect(page.locator('#coordinates')).toHaveText('07 : 08');
});

test('English expedition, journal, and world catalog fit a mobile screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('#connection')).toContainText('connected');
  await page.locator('[data-open-corridor]').click();
  await expect(page.locator('#corridor-map')).toBeVisible();
  await expect(visibleLanguageControls(page)).toHaveCount(0);
  expect(await untranslated(page.locator('.corridor-shell'))).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator('#camp-book-open').click();
  await expect(page.locator('#camp-book')).toBeVisible();
  expect(await untranslated(page.locator('#camp-book'))).toEqual([]);
  await page.screenshot({ path: 'test-results/english-camp-mobile.png', fullPage: true });
  await page.keyboard.press('Escape');
  await page.locator('#corridor-close').click();
  await page.locator('#open-benchmarks').click();
  await expect(page.locator('#catalog-list article').first()).toBeVisible();
  await expect(visibleLanguageControls(page)).toHaveCount(0);
  expect(await untranslated(page.locator('#panel'))).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('Benchmark source text stays verbatim in the English catalog and challenge', async ({ page }) => {
  const original = '原题保留：公会传送门，主电源与冷却系统。';
  await page.route('**/api/v1/tasks/qa-gsm', async route => {
    const response = await route.fetch();
    const body = await response.json();
    body.prompt = original;
    await route.fulfill({ response, json: body });
  });
  await page.route(/\/api\/v1\/sessions(?:\/.*)?$/, async route => {
    const response = await route.fetch();
    const body = await response.json();
    const observation = body.observation ?? body;
    if (observation.task?.id === 'qa-gsm') {
      observation.task.title = original;
      for (const entity of observation.world_view.entities) if (entity.challenge_id) entity.name = original;
      if (observation.challenge) {
        observation.challenge.prompt = original;
        observation.challenge.title = original;
      }
    }
    await route.fulfill({ response, json: body });
  });
  await page.goto('/');
  await expect(page.locator('#connection')).toContainText('connected');
  await page.locator('#open-benchmarks').click();
  await page.locator('#catalog-query').fill('QA arithmetic fixture');
  await page.locator('[data-task-detail="qa-gsm"]').click();
  await expect(page.locator('.catalog-prompt')).toHaveText(original);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.locator('[data-import-human="qa-gsm"]').click();
  await expect(page.locator('#quest-title')).toHaveText(original);
  await expect(page.locator('#quest-list [data-quest-entity]').first()).toHaveText(original);
  await tile(page, 7, 5);
  await page.locator('#accept-quest').click();
  await tile(page, 12, 6);
  await expect(page.locator('.challenge-prompt')).toHaveText(original);
  await expect(page.locator('#panel h2')).toHaveText(original);
  await page.locator('#answer-input').fill('12');
  await page.locator('#challenge-form button[type="submit"]').click();
  await expect(page.locator('#rune-count')).toHaveText('1 / 1');
});


test('English ship names solve all three native evidence puzzles', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#connection')).toContainText('connected');
  await page.locator('#start-human').click();
  await page.locator('.rail [data-open="worlds"]').click();
  await page.locator('[data-zone="gaia"]').click();
  await page.locator('#zone-human').click();
  await tile(page, 7, 8);
  await page.locator('#accept-quest').click();
  for (const [i, id, answer] of [[0, 'research', 'Silver Sail'], [1, 'research-2', 'Egret'], [2, 'research-3', 'Far Horizon']]) {
    await page.locator(`[data-quest-entity="${id}"]`).click();
    await expect(page.locator('.challenge-prompt')).toContainText('English or Chinese');
    await page.locator('#answer-input').fill(answer);
    await page.locator('#challenge-form button[type="submit"]').click();
    await expect(page.locator('#rune-count')).toHaveText(`${i + 1} / 3`);
  }
});

test('English lake fieldwork localizes controls and keeps player notes verbatim', async ({ page, request }) => {
  const health = await (await request.get('/api/v1/health')).json();
  test.skip(!health.arc3_ready, 'Install the official offline ARC environments to test fieldwork.');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('#connection')).toContainText('connected');
  await page.locator('[data-open-corridor]').click();
  await page.locator('[data-corridor-target="gate-0"]').click();
  await expect(page.locator('#arc-board')).toBeVisible();
  await expect(visibleLanguageControls(page)).toHaveCount(0);
  expect(await untranslated(page.locator('.arcade-embedded'))).toEqual([]);
  await page.locator('#arc-field-tools > summary').click();
  const thought = '公会传送门 $& 不是我的猜想；保留原文。';
  await expect(page.locator('#arc-note-input')).not.toHaveAttribute('placeholder', /\p{Script=Han}/u);
  await page.locator('#arc-note-input').fill(thought);
  await page.locator('[data-arc-action="ACTION4"]').click();
  await expect(page.locator('#arc-action-count')).toHaveText('1 / 500');
  expect(await untranslated(page.locator('.arcade-embedded'))).toEqual([]);
  await expect(page.locator('#arc-note-input')).toHaveValue(thought);
  await page.locator('#arc-pin-note').click();
  await expect(page.locator('#arc-note-status')).toContainText('journal');
  expect(await page.locator('.arcade-embedded').evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/english-fieldwork-mobile.png', fullPage: true });
  await page.locator('#arc-close').click();
  await page.locator('#camp-book-open').click();
  await expect(page.locator('#camp-field-notes [data-field-note]')).toHaveCount(1);
  await expect(page.locator('#camp-field-notes q')).toHaveText(thought);
  await page.locator('#camp-field-notes [data-field-note]').click();
  await expect(page.locator('#camp-film blockquote p')).toHaveText(thought);
  expect(await untranslated(page.locator('#camp-film'))).toEqual([]);
});

test('Home language buttons are visible without scrolling on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const chinese = page.locator('.welcome-header [data-set-locale="zh-CN"]');
  await expect(chinese).toBeInViewport({ ratio: 1 });
  await expect(visibleLanguageControls(page)).toHaveCount(2);
  await chinese.click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await expect(page.locator('.welcome-header [data-set-locale="en"]')).toBeInViewport({ ratio: 1 });
});
