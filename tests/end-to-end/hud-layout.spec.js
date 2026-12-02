import { test, expect } from '@playwright/test';
import { expectLiveWorld, lookAtWorld } from './world-helpers.js';

const scene = page => page.locator('.corridor-shell .world-viewport');
const menu = page => page.locator('#lake-menu');

async function openLake(page, run) {
 await page.goto('/');
 await expect(page.locator('#connection')).toHaveText('本地核心已连接');
 if (run) await page.evaluate(saved => localStorage.setItem('geb.corridor.trial', JSON.stringify(saved)), { id: run.id, token: run.token });
 await page.locator('#start-lake').click();
 await expectLiveWorld(page.locator('#corridor-map'));
}

async function openMenu(page) {
 await page.locator('#lake-menu-open').click();
 await expect(menu(page)).toBeVisible();
 await expect(page.locator('#lake-menu-close')).toBeEnabled();
}

async function closeMenu(page) {
 await expect(page.locator('#lake-menu-close')).toBeEnabled();
 await page.locator('#lake-menu-close').click();
 await expect(menu(page)).toBeHidden();
}

async function expandGuide(page) {
 const toggle = page.locator('#lake-guide-toggle');
 if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
 await expect(page.locator('#lake-guide-detail')).toBeVisible();
}

// Measure actual painted regions, including the marker's clearance around the
// aiming point. A screenshot can look plausible while a button covers another.
async function layoutProblems(page, { optics = false, touch = false, minimumSceneHeight = 200 } = {}) {
 return scene(page).evaluate((viewport, options) => {
  const errors = [];
  const rect = element => {
   if (!element || getComputedStyle(element).visibility === 'hidden') return null;
   const r = element.getBoundingClientRect();
   return r.width && r.height ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height } : null;
  };
  const intersects = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  const contains = (outer, inner) => inner.left >= outer.left - 1 && inner.right <= outer.right + 1 && inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1;
  const labels = { guide: '#lake-guide', menu: '#lake-menu-open', canvas: '#corridor-map' };
  if (options.optics) labels.optics = '#optics-controls';
  if (options.touch) labels.touch = '.world-touch-controls';
  const boxes = {};
  const frame = rect(viewport);
  const browser = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  if (!frame) return ['the game viewport has no visible area'];
  if (!contains(browser, frame)) errors.push('the whole game viewport does not fit on the first screen');
  for (const [name, selector] of Object.entries(labels)) {
   const box = rect(viewport.querySelector(selector));
   if (!box) { errors.push(`${name} is missing or has no visible area`); continue; }
   boxes[name] = box;
   if (!contains(frame, box)) errors.push(`${name} escapes the game viewport`);
   if (!contains(browser, box)) errors.push(`${name} is clipped outside the browser screen`);
  }
  const entries = Object.entries(boxes);
  for (let i = 0; i < entries.length; i++) for (let j = i + 1; j < entries.length; j++) {
   if (intersects(entries[i][1], entries[j][1])) errors.push(`${entries[i][0]} overlaps ${entries[j][0]}`);
  }
  const canvas = boxes.canvas, reticle = rect(viewport.querySelector('.world-crosshair'));
  if (canvas && canvas.height < options.minimumSceneHeight - 1) errors.push(`the playable scene is shorter than ${options.minimumSceneHeight}px`);
  if (canvas && reticle) {
   const cx = (canvas.left + canvas.right) / 2, cy = (canvas.top + canvas.bottom) / 2;
   if (Math.abs((reticle.left + reticle.right) / 2 - cx) > 2 || Math.abs((reticle.top + reticle.bottom) / 2 - cy) > 2) errors.push('reticle is not centred on the canvas');
   const marker = rect(viewport.querySelector('.world-guidance'));
   if (marker) {
    if (!contains(canvas, marker)) errors.push('world marker escapes the canvas into the interface');
    if (intersects(marker, { left: cx - 34, right: cx + 34, top: cy - 27, bottom: cy + 27 })) errors.push('world marker covers the aiming area');
    for (const button of viewport.querySelectorAll('button')) {
     const r = rect(button);
     if (r && intersects(marker, r)) errors.push(`world marker covers button: ${button.getAttribute('aria-label') || button.textContent.trim()}`);
    }
   }
  } else if (!reticle) errors.push('aiming reticle is missing');
  const shell = viewport.closest('.corridor-shell');
  if (shell.scrollWidth > shell.clientWidth + 1) errors.push('game has horizontal overflow');
  if (shell.scrollHeight > shell.clientHeight + 1) errors.push('the game shell requires vertical scrolling');
  return errors;
 }, { optics, touch, minimumSceneHeight });
}

async function expectLayout(page, options = {}) {
 await expect.poll(() => layoutProblems(page, options), {
  timeout: 5000,
  intervals: [100, 200, 300],
 }).toEqual([]);
 await expect(scene(page).locator('.world-view-status')).toBeHidden();
 await expect(page.locator('.corridor-header')).toBeHidden();
 await expect(page.locator('.corridor-title')).toBeHidden();
 await expect(page.locator('.corridor-touch')).toBeHidden();
 await expect(page.locator('.corridor-shell .world-view-controls')).toBeHidden();
 if (options.optics) {
  await expect(scene(page).locator('.world-view-tooltip')).toBeHidden();
  await expect(page.locator('#corridor-interact')).toBeHidden();
 }
}

async function walkToFirstMirror(page, options) {
 await page.locator('#lake-guide-action').click();
 await expect(page.locator('#lake-guide')).toHaveAttribute('data-guide-state', 'power-ready', { timeout: 20000 });
 await expect(page.locator('#optics-power')).toBeVisible();
 await expect(page.locator('#lake-guide-action')).toBeHidden();
 await expectLayout(page, { ...options, optics: true });

 // The source is powered through its real control, separate from walking.
 await page.locator('#optics-power').click();
 await expect(page.locator('#lake-guide')).toHaveAttribute('data-guide-step', '2');
 await expect(page.locator('#lake-guide-action')).toBeVisible();
 await page.locator('#lake-guide-action').click();
 await expect(page.locator('#lake-guide-title')).toHaveText(/^检查.*反光镜$/, { timeout: 15000 });
 if (await page.locator('#lake-guide-action').isVisible()) await page.locator('#lake-guide-action').click();
 await expect(page.locator('#optics-controls [data-optics-turn="1"]')).toBeVisible();
 await expect(page.locator('#optics-controls [data-optics-turn="-1"]')).toBeVisible();
 await expect(page.locator('#lake-guide-action')).toBeHidden();
}

for (const size of [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 768, height: 1024 }, { width: 1440, height: 900 }]) test(`Lake HUD at ${size.width}x${size.height} keeps the whole game and its controls on one screen`, async ({ page }) => {
 test.setTimeout(60000);
 await page.setViewportSize(size);
 await openLake(page);
 const canvas = page.locator('#corridor-map');
 const options = { touch: size.width <= 900 };
 await expect(page.locator('#lake-guide-toggle')).toHaveAttribute('aria-expanded', 'false');
 await expect(page.locator('#lake-guide-detail')).toBeHidden();
 await expect(page.locator('.corridor-shell .world-guidance')).toBeVisible();
 await expectLayout(page, { ...options, minimumSceneHeight: size.width === 390 ? 600 : 200 });
 if (size.width === 390) {
  // The ordinary window must provide real held movement, not arrows that
  // become usable only after requesting browser fullscreen.
  const right = scene(page).locator('.world-touch-controls [data-step="1,0"]');
  const box = await right.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect.poll(async () => (await lakePose(page)).position.x).toBeGreaterThan(2.15);
  await page.mouse.move(box.x - 25, box.y - 25); await page.mouse.up();
  const stopped = (await settledPose(page)).authoritative;
  await page.waitForTimeout(250);
  expect((await lakePose(page)).authoritative).toEqual(stopped);
  await expectLayout(page, { ...options, minimumSceneHeight: 600 });
 }

 await expandGuide(page);
 await expectLayout(page, options);
 // Clicking the visible expanded guide must still reach the source; opening
 // its explanation cannot place an invisible layer over the action or scene.
 await walkToFirstMirror(page, options);
 await expectLayout(page, { ...options, optics: true });
 await expandGuide(page);
 await expectLayout(page, { ...options, optics: true });

 // Exercise both an aimed-at target and an offscreen bearing. Nearby markers
 // may deliberately hide; any marker that is shown must avoid all controls.
 await lookAtWorld(canvas, 4, 4, .69);
 await expectLayout(page, { ...options, optics: true });
 await lookAtWorld(canvas, 8, 8, .69);
 await expectLayout(page, { ...options, optics: await page.locator('#optics-controls').isVisible() });
 await lookAtWorld(canvas, 4, 4, .69);
 await expect(page.locator('#optics-controls [data-optics-turn="1"]')).toBeVisible();

 if (size.width === 390) {
  await openMenu(page);
  await menu(page).getByRole('button', { name: '全屏场景', exact: true }).click();
  const gameIsFullscreen = () => page.evaluate(() => !!document.fullscreenElement?.contains(document.querySelector('#corridor-map')));
  await expect.poll(gameIsFullscreen).toBe(true);
  if (await menu(page).isVisible()) await closeMenu(page);
  // Opening a native game menu must not trigger the renderer's old generic
  // dialog handler, which used to force every fullscreen scene to exit.
  const yaw = (await lakePose(page)).yaw;
  await openMenu(page);
  await expect.poll(gameIsFullscreen).toBe(true);
  await page.waitForTimeout(200);
  expect(await gameIsFullscreen()).toBe(true);
  await closeMenu(page);
  expect(await gameIsFullscreen()).toBe(true);
  expect((await lakePose(page)).yaw).toBeCloseTo(yaw, 8);
  await expect(scene(page).locator('.world-touch-controls')).toBeVisible();
  await expectLayout(page, { ...options, optics: true });
  if (await page.locator('#lake-guide-toggle').getAttribute('aria-expanded') === 'true') await page.locator('#lake-guide-toggle').click();
  await expectLayout(page, { ...options, optics: true, minimumSceneHeight: 600 });
  await expandGuide(page);
  await expectLayout(page, { ...options, optics: true });

  // One ordinary mirror input proves the touch control is reachable. This
  // test neither supplies a solution nor checks any correct orientation.
  const action = page.waitForResponse(response => {
   if (!response.url().endsWith('/corridor/actions') || response.request().method() !== 'POST') return false;
   return response.request().postDataJSON()?.action?.type === 'rotate';
  });
  await page.locator('#optics-controls [data-optics-turn="1"]').click();
  expect((await action).status()).toBe(200);
  await expect(page.locator('#optics-controls [data-optics-turn="-1"]')).toBeEnabled();
  await expectLayout(page, { ...options, optics: true });
  await page.evaluate(() => document.exitFullscreen());
 }
});

async function lakePose(page) {
 return page.locator('#corridor-map').evaluate(canvas => {
  const detail = {};
  canvas.dispatchEvent(new CustomEvent('geb:pose', { detail }));
  return detail.result;
 });
}

async function settledPose(page) {
 await expect.poll(async () => (await lakePose(page)).predicted).toBeNull();
 return lakePose(page);
}

const journeyPath = run => `/api/v1/arc3/journeys/${run.id}`;
const authorization = run => ({ Authorization: `Bearer ${run.token}` });

async function readJourney(request, run) {
 const response = await request.get(journeyPath(run), { headers: authorization(run) });
 expect(response.status()).toBe(200);
 return response.json();
}

test('One menu click flushes delayed walking, blocks fresh input and does not resume the held direction', async ({ page, request }) => {
 await page.setViewportSize({ width: 390, height: 844 });
 await openLake(page);
 await page.locator('#corridor-map').focus();
 const run = await page.evaluate(() => JSON.parse(localStorage.getItem('geb.corridor.trial')));
 let release;
 const barrier = new Promise(resolve => { release = resolve; });
 let walks = 0;
 await page.route('**/arc3/journeys/*/corridor/actions', async route => {
  if (route.request().postDataJSON().action.type === 'walk' && ++walks === 1) await barrier;
  await route.continue();
 });
 try {
  await page.keyboard.down('d');
  await expect.poll(async () => (await lakePose(page)).position.x).toBeGreaterThan(2.20);
  expect((await lakePose(page)).authoritative.x).toBe(2);
  // Click once while a movement response is still pending. Showing the menu
  // immediately must cancel held input without discarding predicted travel.
  await page.locator('#lake-menu-open').click();
  await expect(menu(page)).toBeVisible();
  const stopped = (await lakePose(page)).position;
  release();
  await expect(page.locator('#lake-menu-close')).toBeEnabled();
  const saved = (await settledPose(page)).authoritative;
  expect(saved.x).toBeCloseTo(stopped.x, 5);
  expect(saved.y).toBeCloseTo(stopped.y, 5);
  expect((await readJourney(request, run)).corridor.player).toEqual(saved);

  const count = walks;
  await page.keyboard.down('w');
  await page.waitForTimeout(300);
  expect(walks).toBe(count);
  expect((await readJourney(request, run)).corridor.player).toEqual(saved);
  await page.keyboard.up('w');
  // D deliberately remains held across both opening and closing the menu.
  await closeMenu(page);
  await page.waitForTimeout(300);
  expect(walks).toBe(count);
  expect((await lakePose(page)).authoritative).toEqual(saved);
  await page.keyboard.up('d');
  await page.keyboard.down('d');
  await expect.poll(async () => (await lakePose(page)).position.x).toBeGreaterThan(saved.x + .10);
  await page.keyboard.up('d');
  await settledPose(page);
 } finally {
  release();
  await page.keyboard.up('d');
  await page.keyboard.up('w');
 }
});

async function ferryAction(request, run, action) {
 const response = await request.post(`${journeyPath(run)}/corridor/actions`, {
  headers: authorization(run), data: { observation_seq: run.state.corridor.seq, action },
 });
 const result = await response.json();
 expect(response.status(), result.error?.message ?? action.type).toBe(200);
 run.state = result.state;
}

// This is the same short preparation as ferry.spec: use authorized movement
// and physical devices to board at the dock, without fabricating a saved pose
// or spending the regression's time on a complete towing voyage.
async function walkFixture(request, run, target, adjacent = true) {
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
 expect(route, 'The ferry fixture target must be reachable through the real island').toBeDefined();
 for (const action of route) await ferryAction(request, run, action);
}

async function boardedFixture(request) {
 const response = await request.post('/api/v1/arc3/trials');
 expect(response.status()).toBe(200);
 const run = await response.json();
 await walkFixture(request, run, { x: 1, y: 4 });
 await ferryAction(request, run, { type: 'interact', entity_id: 'lamp-source' });
 for (const [mirror, target, deltas] of [
  [0, { x: 4, y: 4 }, [-1]], [1, { x: 4, y: 1 }, [1, 1]], [2, { x: 1, y: 1 }, [-1]],
 ]) {
  await walkFixture(request, run, target);
  for (const delta of deltas) await ferryAction(request, run, { type: 'rotate', mirror, delta });
 }
 expect(run.state.corridor.optics.lit).toBe(true);
 await walkFixture(request, run, { x: 0, y: 2 }, false);
 await ferryAction(request, run, { type: 'board' });
 return run;
}

for (const panel of ['menu', 'chart']) test(`The ${panel} pauses delayed helm input and closing it cannot resume a held throttle`, async ({ page, request }) => {
 test.setTimeout(60000);
 const run = await boardedFixture(request);
 await openLake(page, run);
 await expect(page.locator('#ferry-helm')).toBeVisible();
 await page.locator('#corridor-map').focus();
 let release;
 const barrier = new Promise(resolve => { release = resolve; });
 let blocked = false, outstanding = 0;
 const samples = [];
 await page.route('**/arc3/journeys/*/corridor/actions', async route => {
  const action = route.request().postDataJSON().action;
  if (action.type !== 'helm') return route.continue();
  samples.push(action); outstanding++;
  try {
   if (!blocked && action.throttle > 0) { blocked = true; await barrier; }
   const response = await route.fetch();
   await route.fulfill({ response });
  } finally { outstanding--; }
 });
 try {
  await page.keyboard.down('w');
  await expect.poll(() => blocked).toBe(true);
  if (panel === 'menu') await page.locator('#lake-menu-open').click();
  else await page.locator('#ferry-helm [data-ferry-action="chart"]').click();
  release();
  if (panel === 'menu') {
   await expect(menu(page)).toBeVisible();
   await expect(page.locator('#lake-menu-close')).toBeEnabled();
  } else await expect(page.locator('.ferry-chart-overlay')).toBeVisible();
  await expect.poll(() => outstanding).toBe(0);
  // Allow a queued final sample to be processed, then compare the actual
  // simulation, including elapsed time: hiding the canvas alone is not pause.
  await page.waitForTimeout(200);
  const paused = (await readJourney(request, run)).corridor.ferry;
  const count = samples.length;
  await page.keyboard.down('d');
  await page.waitForTimeout(350);
  expect(samples).toHaveLength(count);
  expect((await readJourney(request, run)).corridor.ferry).toEqual(paused);
  await page.keyboard.up('d');
  if (panel === 'menu') await closeMenu(page);
  else {
   await page.getByRole('button', { name: '收起航图', exact: true }).click();
   await expect(page.locator('.ferry-chart-overlay')).toBeHidden();
  }
  // Physics may coast again after closing. The previously held W must not
  // contribute throttle; only a new key press can do that.
  await expect.poll(() => samples.length).toBeGreaterThan(count + 1);
  expect(samples.slice(count).every(action => action.throttle === 0 && action.steer === 0)).toBe(true);
  expect((await readJourney(request, run)).corridor.ferry.elapsed).toBeGreaterThan(paused.elapsed);
  await page.keyboard.up('w');
  const resumed = samples.length;
  await page.keyboard.down('w');
  await expect.poll(() => samples.slice(resumed).some(action => action.throttle > 0)).toBe(true);
  await page.keyboard.up('w');
 } finally {
  release();
  await page.keyboard.up('w');
  await page.keyboard.up('d');
 }
});
