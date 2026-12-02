import { test, expect } from '@playwright/test';
import { expectLiveWorld } from './world-helpers.js';

const auth = run => ({ Authorization: `Bearer ${run.token}` });
const path = run => `/api/v1/arc3/journeys/${run.id}`;
const speed = boat => Math.hypot(boat.vx, boat.vy);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

async function trial(request) {
 const response = await request.post('/api/v1/arc3/trials');
 expect(response.status()).toBe(200);
 return response.json();
}
async function snapshot(request, run) {
 const response = await request.get(path(run), { headers: auth(run) });
 expect(response.status()).toBe(200);
 return response.json();
}
async function act(request, run, action) {
 const response = await request.post(`${path(run)}/corridor/actions`, {
  headers: auth(run), data: { observation_seq: run.state.corridor.seq, action },
 });
 const body = await response.json();
 expect(response.status(), body.error?.message ?? JSON.stringify(action)).toBe(200);
 run.state = body.state;
 return body;
}

// Fixture preparation walks the real first island and operates each device.
// It never edits a database, accepts a pose, or injects completed story flags.
async function walk(request, run, target, adjacent = true) {
 const c = run.state.corridor;
 const start = { x: Math.round(c.player.x), y: Math.round(c.player.y) };
 const queue = [{ ...start, route: [] }], seen = new Set([`${start.x},${start.y}`]);
 let route;
 while (queue.length) {
  const p = queue.shift();
  if (Math.abs(p.x - target.x) + Math.abs(p.y - target.y) <= (adjacent ? 1 : 0)) { route = p.route; break; }
  for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) {
   const x = p.x + dx, y = p.y + dy, key = `${x},${y}`;
   if (seen.has(key) || c.tiles[y]?.[x] !== 3 || c.entities.some(e => e.kind !== 'find' && e.position.x === x && e.position.y === y)) continue;
   seen.add(key); queue.push({ x, y, route: [...p.route, { type: 'move', dx, dy }] });
  }
 }
 expect(route, 'The prepared target must be physically reachable').toBeDefined();
 for (const action of route) await act(request, run, action);
}
async function repaired(request, atDock = true) {
 const run = await trial(request);
 await walk(request, run, { x: 1, y: 4 });
 await act(request, run, { type: 'interact', entity_id: 'lamp-source' });
 for (const [mirror, target, deltas] of [
  [0, { x: 4, y: 4 }, [-1]], [1, { x: 4, y: 1 }, [1, 1]], [2, { x: 1, y: 1 }, [-1]],
 ]) {
  await walk(request, run, target);
  for (const delta of deltas) await act(request, run, { type: 'rotate', mirror, delta });
 }
 expect(run.state.corridor.optics.lit).toBe(true);
 if (atDock) await walk(request, run, { x: 0, y: 2 }, false);
 return run;
}
async function openSaved(page, run) {
 await page.goto('/');
 await expect(page.locator('#connection')).toHaveText('本地核心已连接');
 await page.evaluate(saved => localStorage.setItem('geb.corridor.trial', JSON.stringify(saved)), { id: run.id, token: run.token });
 await page.locator('#start-lake').click();
 await expectLiveWorld(page.locator('#corridor-map'));
 await expect(page.locator('#lake-guide')).toBeVisible();
 await expect(page.locator('#lake-reference')).not.toHaveAttribute('open', '');
}
async function openMenu(page) {
 await page.locator('#lake-menu-open').click();
 await expect(page.locator('#lake-menu')).toBeVisible();
}
async function leave(page) {
 await openMenu(page);
 await page.locator('#corridor-close').click();
 await expect(page.locator('#corridor-map')).toHaveCount(0);
}
async function board(page, run) {
 await openSaved(page, run);
 await expect(page.locator('#lake-guide-action')).toHaveAttribute('aria-label', /登船/);
 await page.locator('#lake-guide-action').click();
 await expect(page.locator('#corridor-map')).toHaveAttribute('data-ferry-aboard', 'true');
 await expect(page.locator('#ferry-helm')).toBeVisible();
 await page.locator('#corridor-map').focus();
}
async function readableChart(page) {
 const reference = page.locator('#lake-reference');
 await openMenu(page);
 await reference.locator('summary').first().click();
 const sidebar = await page.locator('#ferry-mission .ferry-chart').boundingBox();
 expect(sidebar.height).toBeGreaterThan(200);
 await reference.locator('summary').first().click();
 await expect(reference).not.toHaveAttribute('open', '');
 await page.locator('#lake-menu-close').click();
 await expect(page.locator('#lake-menu')).toBeHidden();
 const toggle = page.locator('#ferry-helm [data-ferry-action="chart"]');
 await toggle.click();
 await expect(toggle).toHaveAttribute('aria-expanded', 'true');
 await expect(page.locator('.ferry-chart-overlay')).toBeVisible();
 const overlay = await page.locator('.ferry-chart-overlay .ferry-chart').boundingBox();
 expect(overlay.height).toBeGreaterThan(150);
 await page.getByRole('button', { name: '收起航图', exact: true }).click();
 await expect(toggle).toHaveAttribute('aria-expanded', 'false');
 await expect(page.locator('.ferry-chart-overlay')).toBeHidden();
 await page.locator('#corridor-map').focus();
}

test('Ferry authority rejects forged, stale, remote and out-of-mode actions', async ({ request }) => {
 const run = await trial(request);
 const send = (action, seq = run.state.corridor.seq, headers = auth(run)) => request.post(`${path(run)}/corridor/actions`, {
  headers, data: { observation_seq: seq, action },
 });
 expect((await send({ type: 'board' }, 0, {})).status()).toBe(403);
 expect((await send({ type: 'board' })).status()).toBe(422);
 expect((await send({ type: 'helm', throttle: 1, steer: 0, dt_ms: 100 })).status()).toBe(422);
 const ready = await repaired(request, false);
 expect((await request.post(`${path(ready)}/corridor/actions`, {
  headers: auth(ready), data: { observation_seq: ready.state.corridor.seq, action: { type: 'board' } },
 })).status()).toBe(422);
 await walk(request, ready, { x: 0, y: 2 }, false);
 await act(request, ready, { type: 'board' });
 const before = ready.state.corridor;
 for (const action of [
  { type: 'helm', throttle: 2, steer: 0, dt_ms: 100 },
  { type: 'helm', throttle: 0, steer: 0, dt_ms: 201 },
  { type: 'tow', attach: true },
  { type: 'move', dx: 1, dy: 0 },
  { type: 'walk', dx: 1, dy: 0, dt_ms: 100 },
  { type: 'interact', entity_id: 'gate-0' },
 ]) {
  const response = await request.post(`${path(ready)}/corridor/actions`, {
   headers: auth(ready), data: { observation_seq: before.seq, action },
  });
  expect(response.status()).toBe(422);
 }
 expect((await snapshot(request, ready)).corridor).toEqual(before);
 const forged = await request.post(`${path(ready)}/corridor/actions`, {
  headers: auth(ready), data: { observation_seq: before.seq, action: { type: 'helm', throttle: 0, steer: 0, dt_ms: 100, boat: { x: -16, y: -29 } } },
 });
 expect([400, 422]).toContain(forged.status());
 await act(request, ready, { type: 'helm', throttle: 1, steer: 0, dt_ms: 100 });
 expect((await request.post(`${path(ready)}/corridor/actions`, {
  headers: auth(ready), data: { observation_seq: before.seq, action: { type: 'moor' } },
 })).status()).toBe(409);
 expect(ready.state.signals).toBe(0);
 expect(ready.state.corridor.bridges).toEqual([false, false]);
 expect(ready.state.corridor.seals).toEqual([false, false, false]);
});

test('Benchmark entry from a saved boat first guides docking and preserves unfinished rescue progress', async ({page,request})=>{
 await page.setViewportSize({width:390,height:844});
 const run=await repaired(request);test.skip(!run.state.arc_ready,'Native ARC is not installed');
 await act(request,run,{type:'board'});
 await page.goto('/');await expect(page.locator('#connection')).toHaveText('本地核心已连接');
 await page.evaluate(saved=>localStorage.setItem('geb.corridor.trial',JSON.stringify(saved)),{id:run.id,token:run.token});
 await page.locator('#start-benchmark').click();
 await expect(page.locator('#corridor-map')).toHaveAttribute('data-ferry-aboard','true');
 await expect(page.locator('#lake-guide')).toHaveAttribute('data-guide-state','benchmark-dock');
 await expect(page.locator('#lake-guide-title')).toContainText('靠泊下船');
 expect((await snapshot(request,run)).corridor.ferry.skiff.recovered).toBe(false);
 await page.locator('#lake-guide-action').click();
 await expect(page.locator('#corridor-map')).toHaveAttribute('data-ferry-aboard','false');
 await expect(page.locator('#lake-guide')).toHaveAttribute('data-guide-state','benchmark-0-approach');
 const state=await snapshot(request,run);expect(state.signals).toBe(0);expect(state.corridor.ferry.skiff.recovered).toBe(false);
 await leave(page);
});

test('Keyboard helm coasts, steers, pauses without extra input, and resumes the saved vessel', async ({ page, request }) => {
 test.setTimeout(90000);
 const run = await repaired(request), errors = [];
 page.on('pageerror', error => errors.push(error.message));
 await board(page, run);
 await readableChart(page);
 const input = [];
 page.on('request', req => {
  if (req.url().endsWith('/corridor/actions')) {
   const body = req.postDataJSON(); if (body.action.type === 'helm') input.push(body);
  }
 });
 await page.keyboard.down('w');
 await expect.poll(async () => (await snapshot(request, run)).corridor.ferry.boat.y).toBeLessThan(1.3);
 await page.keyboard.up('w');
 const coasting = (await snapshot(request, run)).corridor.ferry.boat;
 await expect.poll(async () => (await snapshot(request, run)).corridor.ferry.boat.y).toBeLessThan(coasting.y - .1);
 await expect.poll(() => input.some(body => body.action.throttle === 0)).toBe(true);
 await page.keyboard.down('d');
 await expect.poll(async () => (await snapshot(request, run)).corridor.ferry.boat.heading).toBeGreaterThan(.18);
 await page.keyboard.up('d');
 await openMenu(page);
 await page.locator('#lake-menu').getByRole('button', { name: '进入第一人称', exact: true }).click();
 await expect(page.locator('#lake-menu')).toBeHidden();
 await expect.poll(() => page.evaluate(() => document.pointerLockElement?.id)).toBe('corridor-map');
 await page.keyboard.press('Escape');
 await expect(page.locator('#lake-menu')).toBeVisible();
 await expect(page.locator('#lake-menu-close')).toBeEnabled();
 await expect(page.getByRole('region', { name: '视角暂停' })).toBeHidden();
 // Let only an already-sent sample settle, then a paused scene must stop time.
 await page.waitForTimeout(250);
 const paused = (await snapshot(request, run)).corridor;
 await page.waitForTimeout(350);
 expect((await snapshot(request, run)).corridor).toEqual(paused);
 await page.locator('#lake-menu-continue').click();
 await expect(page.locator('#lake-menu')).toBeHidden();
 await expect.poll(() => page.evaluate(() => document.pointerLockElement === null)).toBe(true);
 await expect.poll(async () => (await snapshot(request, run)).corridor.ferry.elapsed).toBeGreaterThan(paused.ferry.elapsed);
 await leave(page);
 const saved = (await snapshot(request, run)).corridor.ferry;
 await page.locator('#start-lake').click();
 await expect(page.locator('#corridor-map')).toHaveAttribute('data-ferry-aboard', 'true');
 const restored = (await snapshot(request, run)).corridor.ferry;
 expect(restored.phase).toBe(saved.phase);
 expect(distance(restored.boat, saved.boat)).toBeLessThan(.2);
 expect(restored.elapsed).toBeGreaterThanOrEqual(saved.elapsed);
 expect(input.every(body => body.action.dt_ms >= 50 && body.action.dt_ms <= 200 && !('boat' in body.action))).toBe(true);
 await page.screenshot({ path: 'test-results/ferry-helm-desktop.png', fullPage: true });
 expect(errors).toEqual([]);
});

test('Touch controls drive and steer the launch without page overflow', async ({ page, request }) => {
 await page.setViewportSize({ width: 390, height: 844 });
 const run = await repaired(request);
 await board(page, run);
 await readableChart(page);
 const touch = await page.context().newCDPSession(page);
 await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true });
 const forward = page.locator('.corridor-shell .world-touch-controls [data-step="0,-1"]');
 const right = page.locator('.corridor-shell .world-touch-controls [data-step="1,0"]');
 await expect(forward).toHaveAttribute('aria-label', '按住推进');
 await expect(right).toHaveAttribute('aria-label', '向右转舵');
 const press = async button => {
  await button.scrollIntoViewIfNeeded(); const rect = await button.boundingBox();
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, id: 0 }] });
 };
 await press(forward);
 await expect.poll(async () => (await snapshot(request, run)).corridor.ferry.boat.y).toBeLessThan(1.65);
 await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
 const before = (await snapshot(request, run)).corridor.ferry.boat;
 await press(right);
 await expect.poll(async () => (await snapshot(request, run)).corridor.ferry.boat.heading).toBeGreaterThan(before.heading + .15);
 await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
 await leave(page);
 const saved = (await snapshot(request, run)).corridor.ferry;
 await page.waitForTimeout(250);
 expect((await snapshot(request, run)).corridor.ferry).toEqual(saved);
 await page.locator('#start-lake').click();
 await expect(page.locator('#ferry-helm')).toBeVisible();
 expect(await page.locator('.corridor-shell').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
 await page.screenshot({ path: 'test-results/ferry-helm-mobile.png', fullPage: true });
});

test('A rejected helm sample stops retries and a fresh direction safely resumes', async ({ page, request }) => {
 const run = await repaired(request);
 await board(page, run);
 let rejected = 0;
 const failHelm = async route => {
  if (route.request().postDataJSON().action.type !== 'helm') return route.continue();
  rejected++;
  await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { message: '测试中的无线电线路中断' } }) });
 };
 await page.route('**/arc3/journeys/*/corridor/actions', failHelm);
 await page.keyboard.down('w');
 await expect(page.locator('#corridor-notice')).toContainText('测试中的无线电线路中断');
 await page.evaluate(() => {
  for (let i = 0; i < 15; i++) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', code: 'KeyW', repeat: true, bubbles: true }));
 });
 await page.waitForTimeout(350);
 expect(rejected).toBe(1);
 const stopped = (await snapshot(request, run)).corridor.ferry;
 await page.waitForTimeout(250);
 expect((await snapshot(request, run)).corridor.ferry).toEqual(stopped);
 await page.keyboard.up('w');
 await page.unroute('**/arc3/journeys/*/corridor/actions', failHelm);
 await page.keyboard.down('d');
 await expect.poll(async () => (await snapshot(request, run)).corridor.ferry.boat.heading).toBeGreaterThan(stopped.boat.heading + .04);
 await page.keyboard.up('d');
 await leave(page);
});

const angle = value => Math.atan2(Math.sin(value), Math.cos(value));
async function navigate(request, run, target, slow = false) {
 for (let step = 0; step < 2500; step++) {
  const b = run.state.corridor.ferry.boat, d = distance(b, target);
  if (d < (slow ? 1.15 : 1.5) && (!slow || speed(b) < .35)) return;
  const desired = Math.atan2(target.x - b.x, -(target.y - b.y)), delta = angle(desired - b.heading);
  const steer = Math.max(-1, Math.min(1, delta * 2.2 - b.turn_rate * .45));
  const forward = b.vx * Math.sin(b.heading) - b.vy * Math.cos(b.heading);
  const desiredSpeed = slow ? Math.max(.08, Math.min(.85, d * .35)) : .9;
  const throttle = Math.abs(delta) > 1 ? 0 : Math.max(-.8, Math.min(1, (desiredSpeed - forward) * 1.8));
  await act(request, run, { type: 'helm', throttle, steer, dt_ms: 100 });
 }
 throw new Error(`Could not navigate to ${JSON.stringify(target)} from ${JSON.stringify(run.state.corridor.ferry.boat)}`);
}

test('A full input-driven tow returns a physical boat and preserves both chart legs after reload', async ({ page, request }) => {
 test.setTimeout(180000);
 const run = await repaired(request);
 await board(page, run);
 await leave(page);
 run.state = await snapshot(request, run);
 for (const [x, y] of [[1, -6], [1, -19], [-7, -27], [-16, -27.4]]) await navigate(request, run, { x, y });
 await navigate(request, run, { x: -16, y: -29 }, true);
 await act(request, run, { type: 'tow', attach: true });
 await act(request, run, { type: 'tow', attach: false });
 await act(request, run, { type: 'tow', attach: true });
 for (const [x, y] of [[-20.5, -27], [-22, -21], [-22, -11], [-16, -5], [-6, -2], [-2, 0]]) await navigate(request, run, { x, y });
 await navigate(request, run, { x: -1.2, y: 2 }, true);
 expect(run.state.corridor.ferry.can_moor).toBe(true);
 await page.locator('#start-lake').click();
 await page.locator('#ferry-helm [data-ferry-action="moor"]').click();
 await expect(page.locator('#corridor-map')).toHaveAttribute('data-ferry-phase', 'returned');
 await expect(page.locator('#corridor-map')).toHaveAttribute('data-ferry-aboard', 'false');
 await expect(page.locator('#ferry-mission')).toContainText('把船带回来了');
 await expect(page.locator('.ferry-chart-caption')).toContainText('保存的航迹');
 await expect(page.locator('.corridor-shell .world-guidance')).toBeHidden();
 await openMenu(page);
 await page.locator('#lake-reference>summary').click();
 await expect(page.locator('#ferry-mission')).toBeVisible();
 await expect(page.locator('#ferry-mission .ferry-pilot-help')).toBeHidden();
 await expect(page.locator('#ferry-mission .ferry-help')).toBeHidden();
 await page.locator('#lake-reference>summary').click();
 await page.locator('#lake-menu-close').click();
 await expect(page.locator('#lake-menu')).toBeHidden();
 if(run.state.arc_ready){
  await expect(page.locator('#lake-guide')).toHaveAttribute('data-guide-state','harbor-recovered');
  await expect(page.locator('#lake-guide-action')).toHaveText('追踪回声信号');
 }else await expect(page.locator('#lake-guide-title')).toContainText('把船带回来了');
 const state = await snapshot(request, run), ferry = state.corridor.ferry;
 expect(ferry.skiff).toMatchObject({ recovered: true, attached: false, x: -2.1, y: 2.6 });
 expect(state.corridor.player).toEqual({ x: 0, y: 2 });
 expect(ferry.route.some(p => p.leg === 'outbound')).toBe(true);
 expect(ferry.route.some(p => p.leg === 'towing')).toBe(true);
 expect(state.signals).toBe(0); expect(state.corridor.bridges).toEqual([false, false]);
 expect(state.corridor.seals).toEqual([false, false, false]);
 await page.screenshot({ path: 'test-results/ferry-returned.png', fullPage: true });
 await page.reload(); await expect(page.locator('#connection')).toHaveText('本地核心已连接');
 await page.locator('#start-lake').click();
 await expect(page.locator('#corridor-map')).toHaveAttribute('data-ferry-phase', 'returned');
 expect((await snapshot(request, run)).corridor.ferry).toEqual(ferry);
 expect((await snapshot(request, run)).corridor.journal.filter(entry => entry.includes('船回来了'))).toHaveLength(1);
 await expect(page.locator('.chart-route polyline')).toHaveCount(2);
 await expect(page.locator('.corridor-shell .world-guidance')).toBeHidden();
 if(run.state.arc_ready){
  await expect(page.locator('#lake-guide')).toHaveAttribute('data-guide-state','harbor-recovered');
  await page.locator('#lake-guide-action').click();
  await expect(page.locator('#lake-guide')).toHaveAttribute('data-guide-state','benchmark-0-approach');
  expect((await snapshot(request,run)).signals).toBe(0);
 }
});
