import { test, expect } from '@playwright/test';
import { clickWorld, closeLakeJourney, expectLiveWorld, lookAtWorld, projectWorld } from './world-helpers.js';

const mirror = { x: 4, y: 4 };
async function read(request, run) {
 const response = await request.get(`/api/v1/arc3/journeys/${run.id}`, { headers: { Authorization: `Bearer ${run.token}` } });
 expect(response.status()).toBe(200);
 return response.json();
}
async function act(request, run, action) {
 const response = await request.post(`/api/v1/arc3/journeys/${run.id}/corridor/actions`, {
  headers: { Authorization: `Bearer ${run.token}` }, data: { observation_seq: run.state.corridor.seq, action },
 });
 const body = await response.json();
 expect(response.status(), body.error?.message ?? action.type).toBe(200);
 run.state = body.state;
}
async function openAtLight(page, request) {
 const response = await request.post('/api/v1/arc3/trials');
 expect(response.status()).toBe(200);
 const run = await response.json(), c = run.state.corridor;
 const queue = [{ ...c.player, route: [] }], seen = new Set();
 let route;
 while (queue.length) {
  const p = queue.shift();
  if (Math.abs(p.x - 1) + Math.abs(p.y - 4) <= 1) { route = p.route; break; }
  for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) {
   const x = p.x + dx, y = p.y + dy, key = `${x},${y}`;
   if (seen.has(key) || c.tiles[y]?.[x] !== 3 || c.entities.some(e => e.kind !== 'find' && e.position.x === x && e.position.y === y)) continue;
   seen.add(key); queue.push({ x, y, route: [...p.route, { type: 'move', dx, dy }] });
  }
 }
 expect(route, 'The source must be reachable through ordinary movement').toBeDefined();
 for (const action of route) await act(request, run, action);
 await act(request, run, { type: 'interact', entity_id: 'lamp-source' });
 expect(Math.hypot(run.state.corridor.player.x - mirror.x, run.state.corridor.player.y - mirror.y)).toBeGreaterThan(1.05);
 await page.goto('/');
 await expect(page.locator('#connection')).toHaveText('本地核心已连接');
 await page.evaluate(value => localStorage.setItem('geb.corridor.trial', JSON.stringify(value)), { id: run.id, token: run.token });
 await page.locator('#start-lake').click();
 await expectLiveWorld(page.locator('#corridor-map'));
 return run;
}
async function pose(canvas) {
 return canvas.evaluate(element => {
  const detail = {};
  element.dispatchEvent(new CustomEvent('geb:pose', { detail }));
  return detail.result;
 });
}
async function mirrorPoint(canvas) {
 await lookAtWorld(canvas, mirror.x, mirror.y, .66);
 const point = await projectWorld(canvas, mirror.x, mirror.y, .66), box = await canvas.boundingBox();
 return { x: box.x + point.x, y: box.y + point.y };
}
function watchActions(page) {
 const actions = [];
 page.on('request', req => { if (req.url().endsWith('/corridor/actions')) actions.push(req.postDataJSON().action); });
 return actions;
}
async function expectApproached(page, request, run) {
 await expect.poll(async () => {
  const p = (await read(request, run)).corridor.player;
  return Math.hypot(p.x - mirror.x, p.y - mirror.y);
 }, { timeout: 15000 }).toBeLessThan(1.06);
 await expect(page.locator('#optics-controls strong')).toHaveText('1号反光镜');
 expect((await read(request, run)).corridor.optics).toMatchObject({ mirrors: [0, 0, 2], turns: 0 });
}

test('Left and right mouse drags only look around; a short click still approaches a device', async ({ page, request }) => {
 const run = await openAtLight(page, request), canvas = page.locator('#corridor-map'), actions = watchActions(page);
 const initial = (await read(request, run)).corridor;
 for (const button of ['left', 'right']) {
  const point = await mirrorPoint(canvas), before = await pose(canvas);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down({ button });
  await page.mouse.move(point.x + 36, point.y, { steps: 36 });
  const looking = await pose(canvas);
  expect(looking.yaw - before.yaw).toBeGreaterThan(.09);
  await page.mouse.up({ button });
  await page.waitForTimeout(200);
  expect((await pose(canvas)).yaw).toBeCloseTo(looking.yaw, 7);
  expect(actions).toEqual([]);
  expect((await read(request, run)).corridor).toEqual(initial);
 }
 await clickWorld(canvas, mirror.x, mirror.y, .66);
 await expectApproached(page, request, run);
 expect(actions.some(action => action.type === 'walk')).toBe(true);
 expect(actions.every(action => action.type === 'walk')).toBe(true);
 await expect.poll(async () => (await pose(canvas)).predicted).toBeNull();
 const beforeNearClick = actions.length;
 await clickWorld(canvas, mirror.x, mirror.y, .66);
 await page.waitForTimeout(200);
 expect((await read(request, run)).corridor.optics).toMatchObject({ mirrors: [0, 0, 2], turns: 0 });
 expect(actions.slice(beforeNearClick).every(action => action.type === 'walk')).toBe(true);
 await page.locator('#optics-controls [data-optics-turn="1"]').click();
 await expect.poll(async () => (await read(request, run)).corridor.optics.turns).toBe(1);
 expect((await read(request, run)).corridor.optics.mirrors).toEqual([1, 0, 2]);
 expect(actions.at(-1)).toMatchObject({ type: 'rotate', mirror: 0, delta: 1 });
 await closeLakeJourney(page);
});

test('Many one-pixel touch moves form a look gesture, never a tap or mirror operation', async ({ page, request }) => {
 await page.setViewportSize({ width: 390, height: 844 });
 const run = await openAtLight(page, request), canvas = page.locator('#corridor-map'), actions = watchActions(page);
 const initial = (await read(request, run)).corridor;
 const touch = await page.context().newCDPSession(page);
 await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true });
 const point = await mirrorPoint(canvas), before = await pose(canvas);
 const finger = (x, y) => [{ x, y, id: 0 }];
 await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: finger(point.x, point.y) });
 for (let step = 1; step <= 24; step++) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: finger(point.x + step, point.y) });
 // Chromium can dispatch the final touch sample on the following frame.
 await expect.poll(async () => (await pose(canvas)).yaw - before.yaw).toBeCloseTo(24 * .003, 6);
 const looking = await pose(canvas);
 expect(looking.yaw - before.yaw).toBeGreaterThan(.05);
 await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
 await page.waitForTimeout(250);
 expect((await pose(canvas)).yaw).toBeCloseTo(looking.yaw, 7);
 expect(actions).toEqual([]);
 expect((await read(request, run)).corridor).toEqual(initial);
 const tap = await mirrorPoint(canvas);
 await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: finger(tap.x, tap.y) });
 await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
 await expectApproached(page, request, run);
 expect(actions.every(action => action.type === 'walk')).toBe(true);
 await closeLakeJourney(page);
});

test('A cancelled touch clears capture and cannot leave camera motion or a queued click behind', async ({ page, request }) => {
 await page.setViewportSize({ width: 390, height: 844 });
 const run = await openAtLight(page, request), canvas = page.locator('#corridor-map'), actions = watchActions(page);
 const initial = (await read(request, run)).corridor;
 const touch = await page.context().newCDPSession(page);
 await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true });
 const point = await mirrorPoint(canvas);
 await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...point, id: 0 }] });
 await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: point.x + 20, y: point.y, id: 0 }] });
 await touch.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
 const cancelled = await pose(canvas);
 await page.mouse.move(point.x + 60, point.y + 20);
 await page.waitForTimeout(200);
 expect((await pose(canvas)).yaw).toBeCloseTo(cancelled.yaw, 7);
 expect(actions).toEqual([]);
 expect((await read(request, run)).corridor).toEqual(initial);
 await clickWorld(canvas, mirror.x, mirror.y, .66);
 await expectApproached(page, request, run);
 await closeLakeJourney(page);
});
