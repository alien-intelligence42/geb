import { test, expect } from '@playwright/test';
import { expectLiveWorld } from './world-helpers.js';
import { farmArt, navigation } from '../helpers/farm-geometry.mjs';

const { FARM_LOCATIONS, isFarmPath } = farmArt;
const { canStandOnFarm } = navigation;
const pose = canvas => canvas.evaluate(element => ({
  x: Number(element.dataset.playerX), y: Number(element.dataset.playerY),
}));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

async function openFarm(page, position) {
  if (position) await page.addInitScript(saved => {
    // Seed only once, so reload checks the application's migrated save.
    if (!localStorage.getItem('geb.collision.test-seeded')) {
      localStorage.setItem('geb.farm.v1', JSON.stringify(saved));
      localStorage.setItem('geb.collision.test-seeded', 'true');
    }
  }, { visited: [], ...position });
  await page.goto('/');
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  const canvas = page.locator('#farm-map');
  await expectLiveWorld(canvas);
  await expect(canvas).toHaveAttribute('data-player-x', /\d/);
  await canvas.focus();
  return canvas;
}

async function sample(canvas, duration) {
  return canvas.evaluate((element, duration) => new Promise(resolve => {
    const samples = [], start = performance.now();
    const tick = now => {
      samples.push({ x: Number(element.dataset.playerX), y: Number(element.dataset.playerY) });
      if (now - start >= duration) resolve(samples); else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }), duration);
}

function assertSafeTrail(samples) {
  expect(samples.length).toBeGreaterThan(5);
  for (const point of samples) {
    expect(isFarmPath(point.x, point.y), `Feet left the road at ${JSON.stringify(point)}`).toBe(true);
    // The public pose rounds to 0.1 native pixel; allow only that quantization
    // when checking the collision box against an exact geometric boundary.
    const safe = [-.051, 0, .051].some(dx => [-.051, 0, .051].some(dy => canStandOnFarm(point.x + dx, point.y + dy)));
    expect(safe, `Feet overlap an object at ${JSON.stringify(point)}`).toBe(true);
  }
}

test('Holding a movement key cannot leave the road for the lawn', async ({ page }) => {
  const canvas = await openFarm(page, { x: 690, y: 450 });
  await page.keyboard.down('ArrowUp');
  let samples;
  try { samples = await sample(canvas, 750); }
  finally { await page.keyboard.up('ArrowUp'); }
  const end = await pose(canvas);
  expect(end.y).toBeGreaterThanOrEqual(436.9);
  expect(end.y).toBeLessThan(440);
  expect(Math.abs(end.x - 690)).toBeLessThan(.1);
  assertSafeTrail(samples);
  await expect(canvas).toHaveAttribute('data-moving', 'false');
  await page.keyboard.down('ArrowRight');
  try { await expect.poll(async () => (await pose(canvas)).x).toBeGreaterThan(end.x + 12); }
  finally { await page.keyboard.up('ArrowRight'); }
});

test('The mobile direction pad cannot walk through the planted bed at the branch road', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const canvas = await openFarm(page, { x: 620, y: 414 });
  const start = await pose(canvas);
  expect(distance(start, { x: 620, y: 414 })).toBeLessThan(.2);
  const up = page.locator('[data-farm-move="0,-1"]'), box = await up.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  let samples;
  try { samples = await sample(canvas, 750); }
  finally { await page.mouse.up(); }
  const end = await pose(canvas);
  // The carrot bed ends at y=388; the planted feet must stay below it.
  expect(end.y).toBeGreaterThanOrEqual(389.9);
  expect(end.y).toBeLessThan(start.y - 4);
  assertSafeTrail(samples);
  await expect(canvas).toHaveAttribute('data-moving', 'false');
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true);
});

test('The noticeboard blocks the feet while its southern approach remains interactive', async ({ page }) => {
  const canvas = await openFarm(page, { x: 584, y: 408 });
  await page.keyboard.down('ArrowUp');
  let samples;
  try { samples = await sample(canvas, 700); }
  finally { await page.keyboard.up('ArrowUp'); }
  const end = await pose(canvas);
  expect(end.y).toBeGreaterThanOrEqual(393.9);
  expect(end.y).toBeLessThan(397);
  assertSafeTrail(samples);
  await expect(canvas).toHaveAttribute('data-moving', 'false');
  await page.keyboard.press('e');
  await expect(page.locator('#farm-detail.farm-board')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#farm-detail')).toBeHidden();
});

test('Click routes to all ten cottages and the noticeboard stay on the connected trail', async ({ page }) => {
  test.setTimeout(240000);
  const canvas = await openFarm(page);
  await canvas.evaluate(element => {
    window.farmCollisionSamples = [];
    window.farmCollisionRecording = true;
    const tick = () => {
      window.farmCollisionSamples.push({ x: Number(element.dataset.playerX), y: Number(element.dataset.playerY) });
      if (window.farmCollisionRecording) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const order = ['gsm8k', 'math', 'arc12', 'arc3', 'bfcl', 'gaia', 'osworld', 'webarena', 'swebench', 'livecodebench'];
  try {
    for (const id of order) {
      const door = FARM_LOCATIONS.find(place => place.id === id).door;
      await page.locator('.farm-overview').click();
      await expect(page.locator('.farm-overview')).toHaveAttribute('aria-pressed', 'true');
      await page.locator(`[data-farm-location="${id}"]`).click();
      await expect.poll(async () => distance(await pose(canvas), door), {
        timeout: 30000, message: `The trail must reach ${id}`,
      }).toBeLessThan(5);
      await expect(page.locator('.farm-travel')).toBeHidden();
      await expect(page.locator('.farm-nearby [data-farm-interact]')).toBeVisible();
      await expect(page.locator('#farm-screen')).toBeVisible();
    }
    await page.locator('.farm-overview').click();
    await page.locator('[data-farm-noticeboard]').click();
    await expect.poll(async () => distance(await pose(canvas), { x: 584, y: 408 }), {
      timeout: 20000, message: 'The board approach must remain reachable',
    }).toBeLessThan(5);
    await canvas.focus();
    await page.keyboard.press('e');
    await expect(page.locator('#farm-detail.farm-board')).toBeVisible();
  } finally {
    await page.evaluate(() => { window.farmCollisionRecording = false; });
  }
  assertSafeTrail(await page.evaluate(() => window.farmCollisionSamples));
  expect(await page.evaluate(() => localStorage.getItem('geb.lastRun'))).toBeNull();
});

test('A grass-era save recovers to a nearby road and keeps its visited cottages', async ({ page }) => {
  const old = { x: 700, y: 500, visited: ['gsm8k', 'math'] };
  const canvas = await openFarm(page, old), recovered = await pose(canvas);
  expect(canStandOnFarm(recovered.x, recovered.y)).toBe(true);
  expect(distance(old, recovered)).toBeLessThan(65);
  expect(distance({ x: 512, y: 390 }, recovered)).toBeGreaterThan(100);
  await expect(page.locator('[data-farm-count]')).toHaveText('2 / 10');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('geb.farm.v1')));
  expect(saved.visited).toEqual(old.visited);
  expect(distance(saved, recovered)).toBeLessThan(.2);
  await page.reload();
  await expectLiveWorld(canvas);
  await expect.poll(async () => distance(await pose(canvas), recovered)).toBeLessThan(.2);
  await canvas.focus();
  await page.keyboard.down('ArrowRight');
  try { await expect.poll(async () => (await pose(canvas)).x).toBeGreaterThan(recovered.x + 8); }
  finally { await page.keyboard.up('ArrowRight'); }
  expect(canStandOnFarm((await pose(canvas)).x, (await pose(canvas)).y)).toBe(true);
});
