import { test, expect } from '@playwright/test';
import { clickWorld, expectLiveWorld, interactAtEntity, interactWithQuest, openFarmConversation } from './world-helpers.js';

const benchmarkIds = ['arc12', 'arc3', 'bfcl', 'gaia', 'gsm8k', 'livecodebench', 'math', 'osworld', 'swebench', 'webarena'];
const position = canvas => canvas.evaluate(element => ({
  x: Number(element.dataset.playerX), y: Number(element.dataset.playerY),
}));

async function openFarm(page) {
  await page.goto('/');
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  await expect(page.locator('#farm-screen')).toBeVisible();
  await expectLiveWorld(page.locator('#farm-map'));
}

async function observation(page) {
  return page.evaluate(async () => {
    const id = localStorage.getItem('geb.lastRun');
    const token = JSON.parse(localStorage.getItem('geb.credentials'))[id];
    const response = await fetch(`/api/v1/sessions/${id}/observation`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error(`Observation failed: ${response.status}`);
    return response.json();
  });
}

test('The farm opens directly with ten explorable benchmark destinations', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await openFarm(page);
  await expect(page.locator('#panel')).toBeHidden();
  const locations = page.locator('#farm-screen [data-farm-location]');
  await expect(locations).toHaveCount(10);
  expect((await locations.evaluateAll(elements => elements.map(element => element.dataset.farmLocation))).sort()).toEqual(benchmarkIds);
  await expect(page.getByRole('button', { name: '进入第一人称', exact: true })).toBeHidden();
  expect(await page.evaluate(() => document.pointerLockElement)).toBeNull();
  expect(await page.locator('#farm-map').evaluate(canvas => {
    const ctx = canvas.getContext('2d');
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const colors = new Set();
    for (let i = 0; i < pixels.length; i += 256) colors.add(`${pixels[i]},${pixels[i + 1]},${pixels[i + 2]}`);
    return colors.size;
  })).toBeGreaterThan(20);
  await page.screenshot({ path: 'test-results/farm-desktop.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('Held farm movement follows map axes and stops when focus is lost', async ({ page }) => {
  await openFarm(page);
  const canvas = page.locator('#farm-map');
  await canvas.focus();
  const start = await position(canvas);
  await page.keyboard.down('ArrowRight');
  await expect.poll(async () => (await position(canvas)).x).toBeGreaterThan(start.x + 12);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.waitForTimeout(100);
  const stopped = await position(canvas);
  await page.waitForTimeout(350);
  expect(await position(canvas)).toEqual(stopped);
  await page.keyboard.up('ArrowRight');
  expect(Math.abs(stopped.y - start.y)).toBeLessThan(1);
});

test('Every benchmark sign has a traversable route from the other farm destinations', async ({ page }) => {
  test.setTimeout(120000);
  await openFarm(page);
  const canvas = page.locator('#farm-map');
  for (const id of benchmarkIds) {
    const sign = page.locator(`[data-farm-location="${id}"]`);
    const name = await sign.locator('strong').textContent();
    const before = await position(canvas);
    await page.getByRole('button', { name: '查看整幅农场地图', exact: true }).click();
    await sign.click();
    await openFarmConversation(page);
    await expect(page.locator('.farm-door-head')).toContainText(name);
    await expect(page.locator('.farm-door-head img')).toBeVisible();
    await expect(page.locator('[data-farm-enter]')).toBeEnabled();
    const after = await position(canvas);
    expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeGreaterThan(20);
    await expect(sign).toHaveClass(/is-visited/);
    await page.getByRole('button', { name: '关闭地点介绍', exact: true }).click();
  }
  await expect(page.locator('[data-farm-count]')).toHaveText('10 / 10');
});

test('A farm destination preserves evaluated progress, return position, resume and replay', async ({ page }) => {
  await openFarm(page);
  const canvas = page.locator('#farm-map');
  const origin = await position(canvas);
  await page.getByRole('button', { name: '查看整幅农场地图', exact: true }).click();
  await page.locator('[data-farm-location="gsm8k"]').click();
  await openFarmConversation(page);
  await expect(page.locator('[data-farm-enter]')).toBeEnabled({ timeout: 20000 });
  const arrival = await position(canvas);
  expect(Math.hypot(arrival.x - origin.x, arrival.y - origin.y)).toBeGreaterThan(40);
  await page.locator('[data-farm-enter]').click();
  await expect(page.locator('#farm-screen')).toBeHidden();
  await expectLiveWorld(page.locator('#world'));
  const initial = await observation(page);
  expect(initial.world_view.id).toBe('gsm8k');
  const mentor = initial.world_view.entities.find(entity => entity.kind === 'mentor');
  await clickWorld(page.locator('#world'), mentor.position.x, mentor.position.y);
  await interactAtEntity(page, 'mentor');
  await page.getByRole('button', { name: '接受委托', exact: true }).click();
  await interactWithQuest(page, 'gsm8k-s1');
  await expect(page.locator('.bench[data-kind="ledger"]')).toBeVisible();
  await expect(page.locator('.bench-prompt')).toContainText('Janet');
  await page.locator('#answer-input').fill('18');
  await page.getByRole('button', { name: '提交数字', exact: true }).click();
  await expect(page.locator('.bench-result')).toBeVisible();
  await page.getByRole('button', { name: '回到地图', exact: true }).click();
  await expect(page.locator('#rune-count')).toHaveText('1 / 3');
  await page.screenshot({ path: 'test-results/farm-benchmark-region.png', fullPage: true });
  expect((await observation(page)).progress.completed).toContain('gsm8k-s1');
  await page.locator('[data-farm-home]').click();
  await expect(page.locator('#farm-screen')).toBeVisible();
  await expect(page.locator('#farm-detail')).toBeHidden();
  expect(await position(canvas)).toEqual(arrival);
  const saved = await page.evaluate(() => localStorage.getItem('geb.farm.v1'));
  expect(saved).toBeTruthy();
  expect(saved).toContain('gsm8k');
  await page.reload();
  await expect(page.locator('#farm-screen')).toBeVisible();
  await expect.poll(() => position(canvas)).toEqual(arrival);
  await page.locator('[data-farm-resume]').click();
  await expect(page.locator('#farm-screen')).toBeHidden();
  await expectLiveWorld(page.locator('#world'));
  await expect.poll(async () => (await observation(page)).status).toBe('RUNNING');
  const resumed = await observation(page);
  expect(resumed.run_id).toBe(initial.run_id);
  expect(resumed.progress.completed).toContain('gsm8k-s1');
  await expect(page.locator('#rune-count')).toHaveText('1 / 3');
  await page.locator('[data-farm-home]').click();
  await expect(page.locator('#farm-screen')).toBeVisible();
  await page.locator('[data-farm-history]').click();
  await page.locator(`[data-replay="${initial.run_id}"]`).click();
  await expect(page.locator('#farm-screen')).toBeHidden();
  await expectLiveWorld(page.locator('#world'));
  await expect(page.locator('#mode-tag')).toHaveText('REPLAY');
});

test('A 390px farm keeps touch movement and destination navigation inside the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openFarm(page);
  const canvas = page.locator('#farm-map');
  await page.screenshot({ path: 'test-results/farm-mobile-initial.png', fullPage: true });
  const origin = await position(canvas);
  const right = page.locator('[data-farm-move="1,0"]');
  await expect(right).toBeVisible();
  const box = await right.boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(40);
  expect(box.height).toBeGreaterThanOrEqual(40);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect.poll(async () => (await position(canvas)).x).toBeGreaterThan(origin.x + 12);
  await page.mouse.up();
  await page.getByRole('button', { name: '查看整幅农场地图', exact: true }).click();
  await page.locator('[data-farm-location="gsm8k"]').click();
  await expect(page.getByRole('button', { name: '查看整幅农场地图', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await openFarmConversation(page);
  await expect(page.locator('[data-farm-enter]')).toBeEnabled({ timeout: 20000 });
  const enter = await page.locator('[data-farm-enter]').boundingBox();
  expect(enter.y + enter.height).toBeLessThanOrEqual(844);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/farm-mobile.png', fullPage: true });
});
