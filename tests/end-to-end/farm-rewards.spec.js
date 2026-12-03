import { test, expect } from '@playwright/test';
import { interactAtEntity, interactWithQuest } from './world-helpers.js';

async function observation(page) {
  return page.evaluate(async () => {
    const id = localStorage.getItem('geb.lastRun');
    const token = JSON.parse(localStorage.getItem('geb.credentials') ?? '{}')[id];
    const response = await fetch(`/api/v1/sessions/${id}/observation`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error(`Observation failed: ${response.status}`);
    return response.json();
  });
}

async function openFarm(page) {
  await page.goto('/');
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  await expect(page.locator('#farm-screen')).toBeVisible();
}

async function enterLedger(page) {
  await page.locator('[data-farm-objective]').click();
  const enter = page.locator('.farm-nearby [data-farm-interact]');
  await expect(enter).toBeVisible({ timeout: 20000 });
  await enter.click();
  await expect(page.locator('#farm-screen')).toBeHidden();
  await beginLedger(page);
}

async function beginLedger(page) {
  await page.locator('[data-farm-resident]').click();
  await interactAtEntity(page, 'mentor');
  await page.getByRole('button', { name: '接受委托', exact: true }).click();
  await interactWithQuest(page, 'gsm8k-s1');
  await expect(page.locator('.bench[data-kind="ledger"]')).toBeVisible();
  if (await page.locator('[data-bench-start]').isVisible()) await page.locator('[data-bench-start]').click();
}

async function submit(page, answer = '18') {
  await page.locator('#answer-input').fill(answer);
  await page.getByRole('button', { name: '提交数字', exact: true }).click();
}

async function expectBag(page, coins, gifts = 1) {
  const bag = page.locator('.farm-bag');
  await expect(bag).toBeVisible();
  await expect(bag).toHaveAttribute('data-coins', String(coins));
  await expect(bag).toHaveAttribute('data-gifts', String(gifts));
  return bag;
}

async function openBag(page, coins, gifts = 1) {
  await page.locator('[data-farm-inventory]').click();
  return expectBag(page, coins, gifts);
}

async function expectInViewport(locator) {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox(), viewport = locator.page().viewportSize();
  expect(box.x).toBeGreaterThanOrEqual(-1);
  expect(box.y).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
}

async function expectOneScreen(page) {
  const bounds = await page.evaluate(() => ({
    width: innerWidth, height: innerHeight,
    scrollWidth: document.documentElement.scrollWidth,
    scrollHeight: document.documentElement.scrollHeight,
    scrollX, scrollY,
  }));
  expect(bounds.scrollWidth).toBeLessThanOrEqual(bounds.width + 1);
  expect(bounds.scrollHeight).toBeLessThanOrEqual(bounds.height + 1);
  expect(bounds.scrollX).toBe(0);
  expect(bounds.scrollY).toBe(0);
}

test('A first clear grants a real gift and coins; buying a decoration survives refresh', async ({ page }) => {
  test.setTimeout(90000);
  await openFarm(page);
  await openBag(page, 0, 0);
  await page.locator('#panel [data-close]').click();
  await enterLedger(page);
  await submit(page, '17');
  await expect(page.locator('.challenge-feedback')).toContainText('数目不符');
  await expect(page.locator('.farm-reward-card')).toHaveCount(0);
  expect((await observation(page)).progress.completed).toEqual([]);
  await expect(page.locator('[data-farm-inventory]')).toContainText('0');

  await submit(page);
  const reward = page.locator('.farm-reward-card[data-first-clear="true"]');
  await expect(reward).toBeVisible();
  await expect(reward).toContainText('杂货铺木招牌');
  await expect(reward).toContainText('25');
  await expect(reward).toContainText('金币');
  await expect(reward).toContainText('100');
  await expect(reward).toContainText('XP');
  expect((await observation(page)).progress.completed).toEqual(['gsm8k-s1']);
  await expectInViewport(page.locator('[data-farm-result-home]'));
  const primary = await page.locator('[data-farm-result-home]').boundingBox();
  const secondary = await page.locator('[data-farm-result-bag]').boundingBox();
  expect(secondary.y).toBeGreaterThanOrEqual(primary.y + primary.height);
  await page.screenshot({ path: 'test-results/farm-reward-first-clear.png', animations: 'disabled' });

  await page.locator('[data-farm-result-bag]').click();
  await expectBag(page, 25);
  await expect(page.locator('[data-reward-item="gsm8k-s1"]')).toContainText('杂货铺木招牌');
  await page.locator('[data-reward-tab="decorations"]').click();
  await expect(page.locator('[data-buy-decoration="flowerbox"]')).toBeEnabled();
  await page.locator('[data-buy-decoration="flowerbox"]').click();
  await expectBag(page, 0);
  await expect(page.locator('[data-toggle-decoration="flowerbox"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#panel [data-close]').click();
  await page.locator('[data-farm-home]').click();
  await expect(page.locator('#farm-screen')).toBeVisible();
  await expect(page.locator('#farm-screen')).toHaveAttribute('data-decorations', /flowerbox/);

  await page.reload();
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  await expect(page.locator('#farm-screen')).toHaveAttribute('data-completed-stages', '1');
  await expect(page.locator('#farm-screen')).toHaveAttribute('data-decorations', /flowerbox/);
  await expect(page.locator('.farm-reward-card')).toHaveCount(0);
  await openBag(page, 0);
  await page.locator('[data-reward-tab="gifts"]').click();
  await expect(page.locator('[data-reward-item="gsm8k-s1"]')).toHaveCount(1);
  await page.locator('[data-reward-tab="decorations"]').click();
  await expect(page.locator('[data-toggle-decoration="flowerbox"]')).toHaveAttribute('aria-pressed', 'true');
});

test('Clearing the same stage in a new run and replaying it do not award a second gift or payment', async ({ page }) => {
  test.setTimeout(90000);
  await openFarm(page);
  await enterLedger(page);
  await submit(page);
  await expect(page.locator('.farm-reward-card[data-first-clear="true"]')).toBeVisible();
  const firstRun = (await observation(page)).run_id;
  await page.locator('[data-farm-result-bag]').click();
  await expectBag(page, 25);
  await page.locator('#panel [data-close]').click();

  // The visible expedition picker creates a genuinely independent run.
  await page.getByRole('button', { name: /远征地图/ }).click();
  await page.locator('[data-zone="gsm8k"]').click();
  await page.getByRole('button', { name: '亲自探索', exact: true }).click();
  await expect(page.locator('#panel')).toBeHidden();
  await expect.poll(async () => (await observation(page)).run_id).not.toBe(firstRun);
  await beginLedger(page);
  await submit(page);
  const repeat = page.locator('.farm-reward-card[data-first-clear="false"]');
  await expect(repeat).toBeVisible();
  await expect(repeat).toContainText(/已领取|已经领|已经收|已领过/);
  await page.locator('[data-farm-result-bag]').click();
  await expectBag(page, 25);
  await expect(page.locator('[data-reward-item="gsm8k-s1"]')).toHaveCount(1);
  await page.locator('#panel [data-close]').click();
  await page.locator('[data-farm-home]').click();
  await expect(page.locator('#farm-screen')).toBeVisible();

  await page.locator('[data-farm-history]').click();
  await page.locator(`[data-replay="${firstRun}"]`).click();
  await expect(page.locator('#mode-tag')).toHaveText('REPLAY');
  await page.locator('[data-hud-tab="agent"]').click();
  await page.locator('#speed').selectOption('350');
  await page.locator('#pause').click();
  await expect(page.locator('#rune-count')).toHaveText('1 / 3', { timeout: 30000 });
  await expect(page.locator('.farm-reward-card')).toHaveCount(0);
  await page.locator('[data-farm-home]').click();
  await expect(page.locator('#farm-screen')).toBeVisible();
  await openBag(page, 25);
  await expect(page.locator('[data-reward-item="gsm8k-s1"]')).toHaveCount(1);
});

test('Mobile rewards fit one screen, unaffordable furniture stays locked, and owned decorations can be moved freely', async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 390, height: 844 });
  await openFarm(page);
  await enterLedger(page);
  await submit(page);
  await expectInViewport(page.locator('.farm-reward-card[data-first-clear="true"]'));
  await expectInViewport(page.locator('[data-farm-result-home]'));
  await expectInViewport(page.locator('[data-farm-result-bag]'));
  await expectOneScreen(page);
  await page.screenshot({ path: 'test-results/farm-reward-mobile.png', animations: 'disabled' });
  await page.setViewportSize({ width: 844, height: 390 });
  await expectInViewport(page.locator('.farm-reward-card'));
  await expectInViewport(page.locator('[data-farm-result-home]'));
  await expectInViewport(page.locator('[data-farm-result-bag]'));
  await expectOneScreen(page);
  await page.screenshot({ path: 'test-results/farm-reward-landscape.png', animations: 'disabled' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('[data-farm-result-home]').click();
  await expect(page.locator('#farm-screen')).toBeVisible();
  await expect(page.locator('[data-farm-inventory]')).toContainText('25');
  await expectInViewport(page.locator('[data-farm-inventory]'));
  const bag = await openBag(page, 25);
  await expectInViewport(bag);
  await expectInViewport(page.locator('#panel [data-close]'));
  await page.locator('[data-reward-tab="decorations"]').click();
  await expect(page.locator('[data-buy-decoration="bench"]')).toBeDisabled();
  await expectInViewport(page.locator('[data-buy-decoration="flowerbox"]'));
  await expectOneScreen(page);
  await page.screenshot({ path: 'test-results/farm-reward-shop-mobile.png' });
  await page.locator('[data-buy-decoration="flowerbox"]').click();
  await expectBag(page, 0);
  const toggle = page.locator('[data-toggle-decoration="flowerbox"]');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expectBag(page, 0);
  await expect(page.locator('#farm-screen')).not.toHaveAttribute('data-decorations', /flowerbox/);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expectBag(page, 0);
  await expect(page.locator('#farm-screen')).toHaveAttribute('data-decorations', /flowerbox/);
  await expect(page.locator('[data-buy-decoration="bench"]')).toBeDisabled();
  await expectOneScreen(page);
  await page.locator('#panel [data-close]').click();
  await expectInViewport(page.locator('#farm-map'));
  await expectOneScreen(page);
});
