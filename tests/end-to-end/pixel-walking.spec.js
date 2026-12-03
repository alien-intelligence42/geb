import { test, expect } from '@playwright/test';
import { expectLiveWorld, projectWorld } from './world-helpers.js';
import { navigation } from '../helpers/farm-geometry.mjs';

const pose = canvas => canvas.evaluate(element => ({
  x: Number(element.dataset.playerX), y: Number(element.dataset.playerY),
}));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

async function state(page) {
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

async function startGuild(page) {
  await page.goto('/');
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  await page.locator('#start-human').click();
  await expect(page.locator('#farm-screen')).toBeHidden();
  const canvas = page.locator('#world');
  await expectLiveWorld(canvas);
  await canvas.scrollIntoViewIfNeeded();
  await canvas.focus();
  return canvas;
}

async function settled(page, canvas) {
  await expect.poll(async () => {
    const current = await state(page);
    const saved = current.world_view.walk_position ?? current.world_view.player;
    return distance(saved, await pose(canvas));
  }).toBeLessThan(.015);
  return (await state(page)).world_view.walk_position;
}

async function sampleMotion(canvas, duration = 650) {
  return canvas.evaluate((element, duration) => new Promise(resolve => {
    const samples = [], start = performance.now();
    const tick = now => {
      samples.push({ t: now - start, x: Number(element.dataset.playerX), y: Number(element.dataset.playerY) });
      if (now - start >= duration) resolve(samples);
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }), duration);
}

function expectContinuous(samples) {
  const middle = samples.filter(s => s.t > 70 && s.t < samples.at(-1).t - 50);
  expect(middle.length).toBeGreaterThan(10);
  let stationary = 0, longest = 0, travelled = 0, movingFrames = 0;
  for (let i = 1; i < middle.length; i++) {
    const step = distance(middle[i], middle[i - 1]);
    travelled += step;
    if (step < .0005) stationary += middle[i].t - middle[i - 1].t;
    else { stationary = 0; movingFrames++; }
    longest = Math.max(longest, stationary);
  }
  // The former 150ms interpolation + 300ms input cadence stopped each tile.
  expect(longest).toBeLessThan(95);
  expect(movingFrames / (middle.length - 1)).toBeGreaterThan(.8);
  expect(travelled).toBeGreaterThan(.8);
  expect(middle.some(s => Math.abs(s.x - Math.round(s.x)) > .05 || Math.abs(s.y - Math.round(s.y)) > .05)).toBe(true);
}

test('Region walking moves continuously between cells and release, blur and menus stop it', async ({ page }) => {
  const canvas = await startGuild(page);
  const start = await pose(canvas);
  await page.keyboard.down('ArrowRight');
  const samples = await sampleMotion(canvas);
  await page.keyboard.up('ArrowRight');
  expectContinuous(samples);
  // keyup captures the final partial input interval; observe the next painted frame.
  await canvas.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const released = await pose(canvas);
  expect(released.x - start.x).toBeGreaterThan(1.5);
  expect(Math.abs(released.y - start.y)).toBeLessThan(.01);
  await settled(page, canvas);
  await page.waitForTimeout(180);
  expect(distance(released, await pose(canvas))).toBeLessThan(.02);
  await expect(canvas).toHaveAttribute('data-moving', 'false');

  await page.keyboard.down('ArrowUp');
  await expect.poll(async () => (await pose(canvas)).y).toBeLessThan(released.y - .25);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.keyboard.up('ArrowUp');
  await settled(page, canvas);
  const blurred = await pose(canvas);
  await page.waitForTimeout(180);
  expect(distance(blurred, await pose(canvas))).toBeLessThan(.02);

  await canvas.focus();
  await page.keyboard.down('ArrowRight');
  await expect.poll(async () => (await pose(canvas)).x).toBeGreaterThan(blurred.x + .2);
  await page.locator('[data-open="settings"]').first().click();
  await expect(page.locator('#panel')).toBeVisible();
  await page.keyboard.up('ArrowRight');
  await settled(page, canvas);
  const paused = await pose(canvas);
  await page.waitForTimeout(200);
  expect(distance(paused, await pose(canvas))).toBeLessThan(.02);
});

test('Diagonal region input has the same speed and feet slide along the water edge', async ({ page }) => {
  let canvas = await startGuild(page);
  let origin = await pose(canvas);
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(500);
  await page.keyboard.up('ArrowRight');
  await settled(page, canvas);
  const straight = distance(origin, await pose(canvas));

  canvas = await startGuild(page);
  origin = await pose(canvas);
  await page.keyboard.down('ArrowRight');
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(500);
  await page.keyboard.up('ArrowRight');
  await page.keyboard.up('ArrowUp');
  await settled(page, canvas);
  const diagonal = await pose(canvas), travelled = distance(origin, diagonal);
  expect(travelled / straight).toBeGreaterThan(.85);
  expect(travelled / straight).toBeLessThan(1.15);
  expect(diagonal.x - origin.x).toBeGreaterThan(.8);
  expect(origin.y - diagonal.y).toBeGreaterThan(.8);

  canvas = await startGuild(page);
  await page.keyboard.down('ArrowLeft');
  const towardsWater = await sampleMotion(canvas, 1100);
  await expect(canvas).toHaveAttribute('data-moving', 'false');
  const plantedStride = await canvas.getAttribute('data-walk-distance');
  await page.waitForTimeout(100);
  expect(await canvas.getAttribute('data-walk-distance')).toBe(plantedStride);
  await page.keyboard.up('ArrowLeft');
  await settled(page, canvas);
  const wall = await pose(canvas);
  expect(Math.min(...towardsWater.map(p => p.x))).toBeGreaterThanOrEqual(4.65);
  expect(wall.x).toBeGreaterThanOrEqual(4.65);
  expect(wall.x).toBeLessThan(4.76);
  await page.keyboard.down('ArrowLeft');
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(400);
  await page.keyboard.up('ArrowLeft');
  await page.keyboard.up('ArrowUp');
  const authoritative = await settled(page, canvas);
  expect(authoritative.x).toBeGreaterThanOrEqual(4.65);
  expect(authoritative.y).toBeLessThan(wall.y - .5);
  expect(distance(authoritative, await pose(canvas))).toBeLessThan(.015);
});

test('Fractional walking position survives farm return, refresh and resume', async ({ page }) => {
  const canvas = await startGuild(page);
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(137);
  await page.keyboard.up('ArrowRight');
  const saved = await settled(page, canvas);
  expect(saved).toBeTruthy();
  expect(Math.abs(saved.x - Math.round(saved.x))).toBeGreaterThan(.08);
  const id = (await state(page)).run_id;
  await page.locator('[data-farm-home]').click();
  await expect(page.locator('#farm-screen')).toBeVisible();
  await expect.poll(async () => (await state(page)).status).toBe('PAUSED');
  expect(distance((await state(page)).world_view.walk_position, saved)).toBeLessThan(.005);
  await page.reload();
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  await page.locator('[data-farm-resume]').click();
  await expect(page.locator('#farm-screen')).toBeHidden();
  await expect.poll(async () => (await state(page)).status).toBe('RUNNING');
  expect((await state(page)).run_id).toBe(id);
  await expect.poll(async () => distance(await pose(canvas), saved)).toBeLessThan(.005);
});

test('Only one short contextual name appears above a character and nearby E interacts', async ({ page }) => {
  const canvas = await startGuild(page);
  const targets = page.locator('.pixel-world-labels .pixel-place');
  await expect(targets).toHaveCount(5);
  expect(await targets.evaluateAll(elements => elements.every(element => element.textContent.trim() === ''))).toBe(true);
  await expect(page.locator('.pixel-world-hint')).toBeHidden();
  await expect(page.locator('#map-hint')).toBeHidden();
  const mentor = (await state(page)).world_view.entities.find(entity => entity.kind === 'mentor');
  const point = await projectWorld(canvas, mentor.position.x, mentor.position.y), box = await canvas.boundingBox();
  await page.mouse.move(box.x + point.x, box.y + point.y);
  const hint = page.locator('.pixel-world-hint');
  await expect(hint).toBeVisible();
  await expect(hint).toContainText('艾琳');
  await expect(hint).not.toContainText('公会导师');
  await expect(hint).not.toContainText('点击走近');
  const tooltip = await hint.boundingBox();
  expect(tooltip.y + tooltip.height).toBeLessThan(box.y + point.y - 12);
  expect(tooltip.width).toBeLessThan(140);
  await page.mouse.move(20, 20);
  await expect(hint).toBeHidden();

  // Walk to the mentor's actual interaction radius; E is a deliberate action.
  await canvas.focus();
  await page.keyboard.down('ArrowUp');
  await expect.poll(async () => (await pose(canvas)).y, { intervals: [20] }).toBeLessThan(6.06);
  await page.keyboard.up('ArrowUp');
  await settled(page, canvas);
  await expect(hint).toBeVisible();
  await expect(hint).toContainText('E');
  await page.keyboard.press('e');
  await expect(page.getByRole('button', { name: '接受委托', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '接受委托', exact: true }).click();
  expect((await state(page)).progress.quest_started).toBe(true);
  await page.screenshot({ path: 'test-results/pixel-contextual-hints.png', fullPage: true });
});

test('Farm diagonal movement is normalized and labels stay quiet until full-map overview', async ({ page }) => {
  // Compare both directions inside the broad village junction, before either
  // reaches a lawn edge. The rest of the farm now only allows road travel.
  await page.addInitScript(() => localStorage.setItem('geb.farm.v1', JSON.stringify({ x: 510, y: 398, visited: [] })));
  await page.goto('/');
  const canvas = page.locator('#farm-map');
  await expectLiveWorld(canvas);
  await canvas.focus();
  await page.waitForTimeout(180); // Warm the cached farm paint before comparing timed inputs.
  const start = await pose(canvas);
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(300);
  await page.keyboard.up('ArrowRight');
  const straight = distance(start, await pose(canvas));
  await page.reload();
  await expectLiveWorld(canvas);
  await canvas.focus();
  await page.waitForTimeout(180);
  const next = await pose(canvas);
  await page.keyboard.down('ArrowRight');
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(300);
  await page.keyboard.up('ArrowRight');
  await page.keyboard.up('ArrowUp');
  const diagonal = await pose(canvas);
  expect(distance(next, diagonal) / straight).toBeGreaterThan(.85);
  expect(distance(next, diagonal) / straight).toBeLessThan(1.15);
  expect(diagonal.x - next.x).toBeGreaterThan(15);
  expect(next.y - diagonal.y).toBeGreaterThan(15);
  const signs = page.locator('[data-farm-location]');
  const visibleNames = () => signs.evaluateAll(elements => elements.filter(element => {
    const name = element.querySelector('strong');
    return name.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  }).length);
  expect(await visibleNames()).toBeLessThanOrEqual(1);
  await page.getByRole('button', { name: '查看整幅农场地图', exact: true }).click();
  await expect.poll(visibleNames).toBe(10);
});

test('An older grass-side farm save is relocated to a nearby road without losing visits', async ({ page }) => {
  // This former free-roaming point beside the shop is now an unwalkable lawn.
  const old = { x: 107, y: 180, visited: ['gsm8k'] };
  await page.addInitScript(saved => localStorage.setItem('geb.farm.v1', JSON.stringify(saved)), old);
  await page.goto('/');
  const canvas = page.locator('#farm-map');
  await expectLiveWorld(canvas);
  await expect(canvas).toHaveAttribute('data-player-x', /\d/);
  const safe = await pose(canvas);
  expect(navigation.canStandOnFarm(safe.x, safe.y)).toBe(true);
  expect(distance(old, safe)).toBeGreaterThan(30);
  expect(distance(old, safe)).toBeLessThan(75);
  await expect(page.locator('[data-farm-count]')).toHaveText('1 / 10');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('geb.farm.v1')));
  expect(saved.visited).toEqual(['gsm8k']);
  expect(distance(saved, safe)).toBeLessThan(.1);
  await canvas.focus();
  await page.keyboard.down('ArrowRight');
  await expect.poll(async () => (await pose(canvas)).x).toBeGreaterThan(safe.x + 12);
  await page.keyboard.up('ArrowRight');
});

test('Keyboard activation of a touch direction animates a short walk instead of jumping', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const canvas = page.locator('#farm-map'), right = page.locator('[data-farm-move="1,0"]');
  await expectLiveWorld(canvas);
  await right.focus();
  await page.waitForTimeout(180);
  const start = await pose(canvas), stride = Number(await canvas.getAttribute('data-walk-distance'));
  const recording = sampleMotion(canvas, 300);
  await right.press('Enter');
  const frames = await recording, finish = await pose(canvas);
  const travelled = finish.x - start.x;
  expect(travelled).toBeGreaterThan(6);
  expect(travelled).toBeLessThan(16);
  expect(Math.abs(finish.y - start.y)).toBeLessThan(.1);
  const intermediate = frames.filter(p => p.x > start.x + .2 && p.x < finish.x - .2);
  expect(new Set(intermediate.map(p => p.x)).size).toBeGreaterThanOrEqual(3);
  const largestFrameStep = Math.max(...frames.slice(1).map((p, i) => distance(p, frames[i])));
  expect(largestFrameStep).toBeLessThan(7);
  expect(Number(await canvas.getAttribute('data-walk-distance')) - stride).toBeGreaterThan(6);
  await expect(canvas).toHaveAttribute('data-moving', 'false');
  await page.waitForTimeout(100);
  expect(distance(finish, await pose(canvas))).toBeLessThan(.1);
});

test('Facing stays stable while walking diagonally and follows real feet along a road edge', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('geb.farm.v1', JSON.stringify({ x: 690, y: 450, visited: [] })));
  const recordFacing = (canvas, duration) => canvas.evaluate((element, duration) => new Promise(resolve => {
    const samples = [], start = performance.now();
    const frame = now => {
      samples.push({
        x: Number(element.dataset.playerX), y: Number(element.dataset.playerY),
        facing: element.dataset.facing, moving: element.dataset.moving === 'true',
      });
      if (now - start >= duration) resolve(samples); else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }), duration);

  const region = await startGuild(page), origin = await pose(region);
  try {
    await page.keyboard.down('ArrowRight');
    await expect.poll(async () => (await pose(region)).x, { intervals: [20] }).toBeGreaterThan(origin.x + .25);
    await expect(region).toHaveAttribute('data-facing', 'right');
    await page.keyboard.down('ArrowUp');
    const diagonal = await recordFacing(region, 400);
    const first = diagonal[0], last = diagonal.at(-1);
    expect(last.x - first.x).toBeGreaterThan(.55);
    expect(first.y - last.y).toBeGreaterThan(.55);
    expect(diagonal.filter(frame => frame.moving).length).toBeGreaterThan(8);
    expect([...new Set(diagonal.filter(frame => frame.moving).map(frame => frame.facing))]).toEqual(['right']);

    // Releasing the horizontal input is an intentional turn, not axis jitter.
    await page.keyboard.up('ArrowRight');
    await expect.poll(async () => (await pose(region)).y, { intervals: [20] }).toBeLessThan(last.y - .3);
    await expect(region).toHaveAttribute('data-facing', 'up');
  } finally {
    await page.keyboard.up('ArrowRight');
    await page.keyboard.up('ArrowUp');
  }
  await settled(page, region);

  await page.locator('[data-farm-home]').click();
  const farm = page.locator('#farm-map');
  await expectLiveWorld(farm);
  await farm.focus();
  try {
    // Use the straight east road, away from the diagonal village junction.
    // The lawn blocks upward travel while the same road stays open to the east.
    await page.keyboard.down('ArrowUp');
    await expect.poll(async () => (await pose(farm)).y, { intervals: [20] }).toBeLessThan(440);
    await expect(farm).toHaveAttribute('data-moving', 'false');
    const wall = await pose(farm);
    expect(wall.y).toBeGreaterThanOrEqual(436.9);
    await page.keyboard.down('ArrowRight');
    const slide = await recordFacing(farm, 300), end = slide.at(-1);
    expect(end.x - wall.x).toBeGreaterThan(12);
    // Diagonal input can close the remaining sub-2px collision sweep gap.
    expect(Math.abs(end.y - wall.y)).toBeLessThan(2);
    const moving = slide.slice(1).filter(frame => frame.moving);
    expect(moving.length).toBeGreaterThan(8);
    expect([...new Set(moving.map(frame => frame.facing))]).toEqual(['right']);
  } finally {
    await page.keyboard.up('ArrowRight');
    await page.keyboard.up('ArrowUp');
  }
});
