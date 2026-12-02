import { test, expect } from '@playwright/test';
import { lookAtWorld, expectLiveWorld } from './world-helpers.js';

const auth = run => ({ Authorization: `Bearer ${run.token}` });
const endpoint = run => `/api/v1/arc3/journeys/${run.id}`;
const norm = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const angle = value => Math.atan2(Math.sin(value), Math.cos(value));
const speed = boat => Math.hypot(boat.vx, boat.vy);
async function read(request, run) {
 const response = await request.get(endpoint(run), { headers: auth(run) });
 expect(response.status()).toBe(200); return response.json();
}
async function act(request, run, action) {
 const response = await request.post(`${endpoint(run)}/corridor/actions`, {
  headers: auth(run), data: { observation_seq: run.state.corridor.seq, action },
 });
 const body = await response.json();
 expect(response.status(), body.error?.message ?? action.type).toBe(200);
 run.state = body.state;
}
async function saved(page) {
 return page.evaluate(() => JSON.parse(localStorage.getItem('geb.corridor.trial')));
}
async function openSaved(page, run) {
 await page.goto('/'); await expect(page.locator('#connection')).toHaveText('本地核心已连接');
 await page.evaluate(value => localStorage.setItem('geb.corridor.trial', JSON.stringify(value)), { id: run.id, token: run.token });
 await page.locator('#start-lake').click();
 await expectLiveWorld(page.locator('#corridor-map'));
 await expect(page.locator('#lake-guide')).toBeVisible();
}
async function openMenu(page) {
 await page.locator('#lake-menu-open').click();
 await expect(page.locator('#lake-menu')).toBeVisible();
}
async function fullscreen(page) {
 await openMenu(page);
 await page.locator('#lake-menu').getByRole('button', { name: '全屏场景', exact: true }).click();
 await expect(page.locator('#lake-menu')).toBeHidden();
}
async function leave(page) {
 await openMenu(page);
 await page.locator('#corridor-close').click();
 await expect(page.locator('#corridor-map')).toHaveCount(0);
}
async function withinViewport(locator) {
 expect(await locator.evaluate(element => {
  const r = element.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
 })).toBe(true);
}
function watchActions(page) {
 const actions = [];
 page.on('request', request => {
  if (request.url().endsWith('/corridor/actions')) actions.push(request.postDataJSON().action);
 });
 return actions;
}

test('Mobile guidance names the next task without operating the mirrors or piloting for the player', async ({ page, request }) => {
 test.setTimeout(120000);
 await page.setViewportSize({ width: 390, height: 844 });
 await page.goto('/'); await expect(page.locator('#connection')).toHaveText('本地核心已连接');
 await page.locator('#start-lake').click();
 const guide = page.locator('#lake-guide'), title = page.locator('#lake-guide-title'), button = page.locator('#lake-guide-action');
 const canvas = page.locator('#corridor-map');
 await expect(guide).toHaveAttribute('data-guide-state', 'find-source');
 await expect(title).toContainText('旧探照灯');
 await withinViewport(guide);
 await expect(page.locator('#lake-reference')).not.toHaveAttribute('open', '');
 // Explanations start folded without removing the objective or its action.
 await expect(guide.locator('[data-guide-detail]')).toBeHidden();
 await page.locator('#lake-guide-toggle').click();
 await expect(guide.locator('[data-guide-detail]')).toBeVisible();
 await expect(title).toBeVisible();await expect(button).toBeVisible();
 await page.locator('#lake-guide-toggle').click();
 await expect(guide.locator('[data-guide-detail]')).toBeHidden();
 await expect(page.locator('.corridor-shell .world-guidance')).toBeVisible();
 await expect(page.locator('.corridor-shell .world-guidance-label')).toContainText('旧探照灯');
 const run = await saved(page), actions = watchActions(page);
 await expect(button).toHaveAttribute('aria-label', '走到探照灯旁');
 await button.click();
 await expect(guide).toHaveAttribute('data-guide-state', 'power-ready', { timeout: 20000 });
 let state = await read(request, run);
 expect(state.corridor.optics).toMatchObject({ powered: false, mirrors: [0, 0, 2], turns: 0, restored: false });
 expect(actions.length).toBeGreaterThan(0);
 expect(actions.every(action => action.type === 'walk' || action.type === 'move')).toBe(true);

 // Opening the power is a separate, explicit player action.
 await expect(button).toBeHidden();
 await expect(page.locator('#optics-power')).toHaveText(/打开电源/);
 await page.locator('#optics-power').click();
 await expect(title).toContainText('1号反光镜');
 await expect(guide).toHaveAttribute('data-guide-step', '2');
 await expect(page.locator('.corridor-shell .world-guidance-label')).toContainText('1号反光镜');
 await button.click();
 await expect(page.locator('#optics-controls strong')).toHaveText('1号反光镜');
 await expect(button).toBeHidden();
 state = await read(request, run);
 const beforeLook = actions.length;
 await lookAtWorld(canvas, 3, 6, .6);
 await lookAtWorld(canvas, 4, 4, .65);
 await expect.poll(() => actions.length).toBe(beforeLook);
 expect((await read(request, run)).corridor).toEqual(state.corridor);
 await expect(page.locator('#optics-controls [data-optics-turn]')).toHaveCount(2);
 await expect(page.locator('#optics-controls [data-optics-turn="-1"]')).toBeEnabled();
 await expect(page.locator('#optics-controls [data-optics-turn="1"]')).toBeEnabled();

 // Try a wrong orientation. Guidance describes the observed miss and keeps
 // the device available; it never chooses an angle or submits a solution.
 const clockwise = number => page.getByRole('button', { name: `向右转动${number}号反光镜`, exact: true });
 await clockwise(1).click(); await clockwise(1).click();
 await expect(guide.locator('[data-guide-detail]')).toContainText('偏向了别处');
 await expect(title).toContainText('1号反光镜');
 state = await read(request, run);
 expect(state.corridor.optics.mirrors).toEqual([2, 0, 2]);
 expect(state.corridor.optics.lit).toBe(false);
 const beforeHelp = actions.length;
 await page.locator('#lake-guide-toggle').click();
 await expect(guide.locator('[data-guide-detail]')).toBeVisible();
 await expect.poll(() => actions.length).toBe(beforeHelp);
 expect((await read(request, run)).corridor.optics).toEqual(state.corridor.optics);
 await page.locator('#lake-guide-toggle').click();
 await clockwise(1).click();
 await expect(title).toContainText('2号反光镜');
 await button.click(); await expect(page.locator('#optics-controls strong')).toHaveText('2号反光镜');
 await expect(button).toBeHidden();
 await clockwise(2).click(); await clockwise(2).click();
 await expect(title).toContainText('3号反光镜');
 await button.click(); await expect(page.locator('#optics-controls strong')).toHaveText('3号反光镜');
 await expect(button).toBeHidden();
 await page.getByRole('button', { name: '向左转动3号反光镜', exact: true }).click();

 await expect(guide).toHaveAttribute('data-guide-step', '3');
 await expect(title).toContainText('码头');
 await expect(button).toHaveAttribute('aria-label', '走到码头');
 await button.click(); await expect(guide).toHaveAttribute('data-guide-state', 'board');
 state = await read(request, run);
 expect(state.corridor.ferry.aboard).toBe(false);
 await button.click();
 await expect(guide).toHaveAttribute('data-guide-state', 'depart');
 await expect(title).toHaveText('按住推进，驶离码头');
 await expect(button).toBeHidden();
 const chart = page.locator('#ferry-helm [data-ferry-action="chart"]');
 await expect(chart).toBeVisible();
 const beforeChart = (await read(request, run)).corridor.ferry.boat, chartActions = actions.length;
 await chart.click();
 await expect(page.locator('.ferry-chart-overlay')).toBeVisible();
 await page.waitForTimeout(250);
 const chartBoat = (await read(request, run)).corridor.ferry.boat;
 expect(norm(chartBoat, beforeChart)).toBeLessThan(.001);
 expect(Math.abs(chartBoat.heading - beforeChart.heading)).toBeLessThan(.001);
 expect(actions.slice(chartActions).every(action => action.type === 'helm' && action.throttle === 0 && action.steer === 0)).toBe(true);
 await page.getByRole('button', { name: '收起航图', exact: true }).click();

 await fullscreen(page);
 await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
 await expect(guide).toHaveAttribute('data-guide-state', 'depart');
 await withinViewport(guide);
 await page.evaluate(() => document.exitFullscreen());
 await page.reload(); await expect(page.locator('#connection')).toHaveText('本地核心已连接');
 await page.locator('#start-lake').click();
 await expect(guide).toHaveAttribute('data-guide-state', 'depart');
 await expect(page.locator('.corridor-shell .world-guidance-label')).toContainText('勘测艇');
 state = await read(request, run);
 expect(state.signals).toBe(0); expect(state.corridor.bridges).toEqual([false, false]);
 await page.screenshot({ path: 'test-results/guidance-mobile-depart.png', fullPage: true });
 await leave(page);
});

// Later-stage fixtures also use only real game actions. No database writes,
// client poses, or fabricated completion flags are involved.
async function walk(request, run, target, adjacent = true) {
 const c = run.state.corridor, queue = [{ x: Math.round(c.player.x), y: Math.round(c.player.y), route: [] }], seen = new Set();
 while (queue.length) {
  const p = queue.shift();
  if (Math.abs(p.x - target.x) + Math.abs(p.y - target.y) <= (adjacent ? 1 : 0)) {
   for (const action of p.route) await act(request, run, action); return;
  }
  for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) {
   const x = p.x + dx, y = p.y + dy, key = `${x},${y}`;
   if (seen.has(key) || c.tiles[y]?.[x] !== 3 || c.entities.some(e => e.kind !== 'find' && e.position.x === x && e.position.y === y)) continue;
   seen.add(key); queue.push({ x, y, route: [...p.route, { type: 'move', dx, dy }] });
  }
 }
 throw new Error('Prepared landmark is not reachable');
}
async function launch(request) {
 const response = await request.post('/api/v1/arc3/trials'); expect(response.status()).toBe(200);
 const run = await response.json();
 await walk(request, run, { x: 1, y: 4 }); await act(request, run, { type: 'interact', entity_id: 'lamp-source' });
 for (const [mirror, x, y, deltas] of [[0, 4, 4, [-1]], [1, 4, 1, [1, 1]], [2, 1, 1, [-1]]]) {
  await walk(request, run, { x, y });
  for (const delta of deltas) await act(request, run, { type: 'rotate', mirror, delta });
 }
 await walk(request, run, { x: 0, y: 2 }, false); await act(request, run, { type: 'board' });
 return run;
}
async function navigate(request, run, target, { slow = false, fastApproach = false } = {}) {
 for (let step = 0; step < 2500; step++) {
  const b = run.state.corridor.ferry.boat, d = norm(b, target);
  if (fastApproach ? d < 2.8 && speed(b) > .6 : d < (slow ? 1.15 : 1.5) && (!slow || speed(b) < .35)) return;
  const delta = angle(Math.atan2(target.x - b.x, -(target.y - b.y)) - b.heading);
  const steer = Math.max(-1, Math.min(1, delta * 2.2 - b.turn_rate * .45));
  const forward = b.vx * Math.sin(b.heading) - b.vy * Math.cos(b.heading);
  const desired = slow ? Math.max(.08, Math.min(.85, d * .35)) : .9;
  const throttle = Math.abs(delta) > 1 ? 0 : fastApproach ? 1 : Math.max(-.8, Math.min(1, (desired - forward) * 1.8));
  await act(request, run, { type: 'helm', throttle, steer, dt_ms: 100 });
 }
 throw new Error(`Could not prepare voyage near ${JSON.stringify(target)}`);
}

test('Voyage guidance explains approach speed, offers explicit hitching, then points home across reload', async ({ page, request }) => {
 test.setTimeout(120000);
 await page.setViewportSize({ width: 390, height: 844 });
 const run = await launch(request);
 for (const [x, y] of [[1, -6], [1, -19], [-7, -24], [-16, -23]]) await navigate(request, run, { x, y });
 await navigate(request, run, { x: -16, y: -29 }, { fastApproach: true });
 expect(run.state.corridor.ferry.can_attach).toBe(false);
 await openSaved(page, run);
 const guide = page.locator('#lake-guide'), button = page.locator('#lake-guide-action');
 const chart = page.locator('#ferry-helm [data-ferry-action="chart"]');
 await expect(guide).toHaveAttribute('data-guide-state', 'target-brake');
 await expect(guide.locator('[data-guide-detail]')).toBeHidden();
 await expect(page.locator('#lake-guide-alert')).toBeVisible();
 await expect(page.locator('#lake-guide-alert')).toContainText('S / ↓ 减速至 2.6 节以下');
 await expect(page.locator('#lake-guide-title')).toContainText('先减速');
 await page.locator('#lake-guide-toggle').click();
 await expect(guide.locator('[data-guide-detail]')).toBeVisible();
 await expect(guide.locator('[data-guide-control]')).toHaveText(/松开加油.*S\s*\/\s*↓\s*减速/);
 await expect(guide.locator('[data-guide-detail]')).toContainText('S / ↓ 减速至 2.6 节以下');
 await expect(button).toBeHidden();
 const sceneHeight = (await page.locator('#corridor-map').boundingBox()).height;
 await chart.click();
 await expect(page.locator('.ferry-chart-overlay')).toBeVisible();
 await expect(guide.locator('[data-guide-detail]')).toBeVisible();
 // Only an already-sent sample may settle. Reading the chart must then
 // pause drift as well as controls, without hitching the other boat.
 await page.waitForTimeout(250);
 const chartPaused = (await read(request, run)).corridor.ferry;
 await page.waitForTimeout(250);
 expect((await read(request, run)).corridor.ferry).toEqual(chartPaused);
 await expect(page.locator('#lake-guide-title')).toHaveText(/接近.*减速|慢慢靠近|系上拖缆/);
 expect(Math.abs((await page.locator('.ferry-chart-overlay').boundingBox()).height - sceneHeight)).toBeLessThan(2);
 await withinViewport(page.locator('#ferry-helm'));
 await withinViewport(page.locator('.corridor-shell .world-touch-controls'));
 await page.screenshot({ path: 'test-results/guidance-mobile-chart.png', fullPage: true });
 await page.getByRole('button', { name: '收起航图', exact: true }).click();
 expect((await read(request, run)).corridor.ferry.skiff.attached).toBe(false);
 await leave(page);
 run.state = await read(request, run);
 await navigate(request, run, { x: -16, y: -29 }, { slow: true });
 expect(run.state.corridor.ferry.can_attach).toBe(true);
 await page.locator('#start-lake').click();
 await expect(guide).toHaveAttribute('data-guide-state', 'attach');
 await expect(guide.locator('[data-guide-detail]')).toBeHidden();
 await page.locator('#lake-guide-toggle').click();
 await expect(guide.locator('[data-guide-detail]')).toBeVisible();
 await expect(button).toBeHidden();
 await expect(page.locator('#ferry-helm [data-ferry-action="attach"]')).toHaveText(/系上拖缆.*E/);
 const before = (await read(request, run)).corridor.ferry;
 expect(before.skiff.attached).toBe(false);
 await page.locator('#corridor-map').focus(); await page.keyboard.press('e');
 await expect(guide).toHaveAttribute('data-guide-state', 'return');
 await expect(page.locator('#lake-guide-title')).toContainText('返航');
 await expect(page.locator('.corridor-shell .world-guidance-label')).toHaveText('码头');
 await expect(page.locator('.corridor-shell .world-guidance-note')).toContainText('注意绕礁');
 expect((await read(request, run)).corridor.ferry.skiff.attached).toBe(true);
 const actions = watchActions(page);
 await chart.click(); await expect(page.locator('.ferry-chart-overlay')).toBeVisible();
 const sidebarLegend = page.locator('#ferry-mission .ferry-chart-legend');
 const overlayLegend = page.locator('.ferry-chart-overlay .ferry-chart-legend');
 await expect(sidebarLegend).toContainText('目标 · 码头');
 await expect(sidebarLegend).toContainText('勘测艇 · 拖带中');
 await expect(sidebarLegend).not.toContainText('目标 · 勘测艇');
 await expect(overlayLegend).toHaveText(await sidebarLegend.textContent());
 await page.waitForTimeout(200);
 expect(actions.every(action => action.type === 'helm' && action.throttle === 0 && action.steer === 0)).toBe(true);
 await page.getByRole('button', { name: '收起航图', exact: true }).click();
 await fullscreen(page);
 await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
 await expect(guide).toHaveAttribute('data-guide-state', 'return'); await withinViewport(guide);
 await page.evaluate(() => document.exitFullscreen());
 await page.reload(); await expect(page.locator('#connection')).toHaveText('本地核心已连接');
 await page.locator('#start-lake').click();
 await expect(guide).toHaveAttribute('data-guide-state', 'return');
 await expect(page.locator('.corridor-shell .world-guidance-label')).toHaveText('码头');
 await expect(page.locator('#corridor-notice')).toContainText('返航');
 await expect(page.locator('#corridor-notice')).not.toContainText('登船');
 await expect(page.locator('#corridor-notice')).not.toContainText('去西侧码头驾驶');
 await chart.click(); await expect(page.locator('.ferry-chart-overlay')).toBeVisible();
 await expect(sidebarLegend).toContainText('目标 · 码头');
 await expect(overlayLegend).toHaveText(await sidebarLegend.textContent());
 await page.getByRole('button', { name: '收起航图', exact: true }).click();
 await page.screenshot({ path: 'test-results/guidance-return.png', fullPage: true });
 await leave(page);
});
