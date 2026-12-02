import { test, expect } from '@playwright/test';
import { clickWorld, lookAtWorld, closeLakeMenu, lakeMenuAction, closeLakeJourney } from './world-helpers.js';

export async function lakePose(page) {
 return page.locator('#corridor-map').evaluate(canvas => {
  const detail = {};
  canvas.dispatchEvent(new CustomEvent('geb:pose', { detail }));
  return detail.result;
 });
}
export async function settled(page) {
 await page.waitForFunction(() => {
  const canvas = document.querySelector('#corridor-map'), detail = {};
  canvas?.dispatchEvent(new CustomEvent('geb:pose', { detail }));
  return detail.result && detail.result.predicted === null;
 });
 return lakePose(page);
}
async function openLake(page) {
 await page.goto('/');
 await expect(page.locator('#connection')).toHaveText('本地核心已连接');
 await page.locator('#start-lake').click();
 await expect(page.locator('#corridor-position')).toHaveText('2 : 9');
 await page.locator('#corridor-map').focus();
}
async function waitX(page, x, comparison = 'greater') {
 await page.waitForFunction(({ x, comparison }) => {
  const detail = {};
  document.querySelector('#corridor-map').dispatchEvent(new CustomEvent('geb:pose', { detail }));
  return comparison === 'greater' ? detail.result.position.x > x : detail.result.position.x < x;
 }, { x, comparison });
}

test('The camera predicts fractional walking before a delayed reply and saves every final millisecond', async ({ page }) => {
 await openLake(page);
 let release;
 const barrier = new Promise(resolve => { release = resolve; });
 const actions = [];
 let outstanding = 0, maxOutstanding = 0;
 await page.route('**/arc3/journeys/*/corridor/actions', async route => {
  const body = route.request().postDataJSON();
  if (body.action.type !== 'walk') return route.continue();
  actions.push(body); outstanding++; maxOutstanding = Math.max(maxOutstanding, outstanding);
  if (actions.length === 1) await barrier;
  const response = await route.fetch();
  outstanding--; await route.fulfill({ response });
 });
 await page.keyboard.down('d');
 await waitX(page, 2.22);
 expect((await lakePose(page)).authoritative.x).toBe(2);
 await page.keyboard.up('d');
 const stopped = (await lakePose(page)).position;
 release();
 const saved = await settled(page);
 expect(saved.authoritative.x).toBeCloseTo(stopped.x, 5);
 expect(saved.authoritative.y).toBe(9);
 expect(saved.authoritative.x % 1).not.toBe(0);
 expect(maxOutstanding).toBe(1);
 expect(actions.every(({ action }) => action.dt_ms >= 1 && action.dt_ms <= 150)).toBe(true);
 const duration = actions.reduce((sum, { action }) => sum + action.dt_ms, 0);
 expect(saved.authoritative.x - 2).toBeCloseTo(duration * 1.15 / 1000, 7);
 const count = actions.length;
 await page.waitForTimeout(350);
 expect(actions).toHaveLength(count);
 await page.reload();
 await expect(page.locator('#connection')).toHaveText('本地核心已连接');
 await page.locator('#start-lake').click();
 await expect.poll(async () => (await lakePose(page)).authoritative.x).toBeCloseTo(saved.authoritative.x, 5);
});

test('Walking follows a thirty-degree look direction instead of snapping to a grid axis', async ({ page }) => {
 await openLake(page);
 const actions = [];
 page.on('request', request => {
  if (request.url().endsWith('/corridor/actions') && request.postDataJSON()?.action?.type === 'walk') actions.push(request.postDataJSON().action);
 });
 await lookAtWorld(page.locator('#corridor-map'), 3, 9 - Math.sqrt(3), .62);
 await page.keyboard.down('w');
 await waitX(page, 2.10);
 await page.keyboard.up('w');
 const { authoritative: p } = await settled(page);
 expect(p.x).toBeGreaterThan(2.10);
 expect(p.y).toBeLessThan(8.85);
 expect((p.x - 2) / (9 - p.y)).toBeCloseTo(1 / Math.sqrt(3), 4);
 expect(actions.length).toBeGreaterThan(1);
 for (const action of actions) {
  expect(action.dx).toBeCloseTo(.5, 5);
  expect(action.dy).toBeCloseTo(-Math.sqrt(3) / 2, 5);
 }
});

test('One journal click stops held walking, waits for its delayed reply and saves the final position', async ({ page, request }) => {
 await page.addInitScript(() => localStorage.setItem('geb.lake.explore', 'true'));
 await openLake(page);
 let release;
 const barrier = new Promise(resolve => { release = resolve; });
 let actions = 0;
 await page.route('**/arc3/journeys/*/corridor/actions', async route => {
  if (route.request().postDataJSON().action.type === 'walk' && ++actions === 1) await barrier;
  await route.continue();
 });
 await page.keyboard.down('d'); await waitX(page, 2.20);
 await page.locator('#camp-book-open').click();
 const stopped = (await lakePose(page)).position;
 release();
 await expect(page.locator('#camp-book')).toBeVisible();
 const saved = (await settled(page)).authoritative;
 expect(saved.x).toBeCloseTo(stopped.x, 5); expect(saved.y).toBe(stopped.y);
 const sent = actions;
 await page.waitForTimeout(300);
 expect(actions).toBe(sent);
 expect((await lakePose(page)).authoritative).toEqual(saved);
 await page.keyboard.up('d');
 const journey = await page.evaluate(() => JSON.parse(localStorage.getItem('geb.corridor.trial')));
 const response = await request.get(`/api/v1/arc3/journeys/${journey.id}`, { headers: { Authorization: `Bearer ${journey.token}` } });
 expect(response.status()).toBe(200);
 expect((await response.json()).corridor.player).toEqual(saved);
});

test('Diagonal strafing has the same speed as walking forward', async ({ page }) => {
 await openLake(page);
 const actions = [];
 page.on('request', request => {
  if (request.url().endsWith('/corridor/actions') && request.postDataJSON()?.action?.type === 'walk') actions.push(request.postDataJSON().action);
 });
 await page.keyboard.down('w'); await page.keyboard.down('d');
 await waitX(page, 2.16);
 await page.keyboard.up('w'); await page.keyboard.up('d');
 const { authoritative: p } = await settled(page);
 const duration = actions.reduce((sum, action) => sum + action.dt_ms, 0);
 expect(Math.hypot(p.x - 2, p.y - 9)).toBeLessThanOrEqual(duration * 1.15 / 1000 + 1e-8);
 expect(actions.some(a => a.dx > .6 && a.dy < -.6)).toBe(true);
 for (const action of actions) expect(Math.hypot(action.dx, action.dy)).toBeLessThanOrEqual(1 + 1e-9);
});

test('Esc and loss of focus stop prediction and do not resume a held key', async ({ page }) => {
 await openLake(page);
 await lakeMenuAction(page, '进入第一人称');
 await expect.poll(() => page.evaluate(() => document.pointerLockElement?.id)).toBe('corridor-map');
 await page.keyboard.down('d'); await waitX(page, 2.16);
 await page.keyboard.press('Escape');
 await expect(page.locator('#lake-menu')).toBeVisible();
 const paused = (await settled(page)).authoritative;
 await page.waitForTimeout(300);
 expect((await lakePose(page)).authoritative).toEqual(paused);
 await closeLakeMenu(page);
 await page.waitForTimeout(250);
 expect((await lakePose(page)).authoritative).toEqual(paused);
 await page.keyboard.up('d');
 await page.keyboard.down('d'); await waitX(page, paused.x + .10);
 await page.evaluate(() => window.dispatchEvent(new Event('blur')));
 const blurred = (await settled(page)).authoritative;
 await page.waitForTimeout(250);
 expect((await lakePose(page)).authoritative).toEqual(blurred);
 await page.keyboard.up('d');
});

test('The predicted body stops at the shoreline and slides around a pedestal', async ({ page }) => {
 await openLake(page);
 await page.keyboard.down('a');
 await waitX(page, .70, 'less');
 await page.waitForTimeout(300);
 await page.keyboard.up('a');
 const shore = (await settled(page)).authoritative;
 expect(shore.x).toBeGreaterThanOrEqual(.64 - 1e-8);
 expect(shore.x).toBeLessThan(.70);
 await clickWorld(page.locator('#corridor-map'), 2, 8, .01);
 await page.waitForFunction(() => {
  const detail = {}; document.querySelector('#corridor-map').dispatchEvent(new CustomEvent('geb:pose', { detail }));
  return !detail.result.predicted && Math.hypot(detail.result.authoritative.x - 2, detail.result.authoritative.y - 8) < .01;
 });
 await lakeMenuAction(page, '重置朝向');
 await page.keyboard.down('d'); await waitX(page, 2.46);
 await page.waitForTimeout(250);
 expect((await lakePose(page)).position.x).toBeLessThanOrEqual(2.5 + 1e-8);
 await page.keyboard.down('s');
 await page.waitForFunction(() => {
  const detail = {}; document.querySelector('#corridor-map').dispatchEvent(new CustomEvent('geb:pose', { detail }));
  return detail.result.position.y > 8.30;
 });
 await page.keyboard.up('d'); await page.keyboard.up('s');
 const p = (await settled(page)).authoritative;
 expect(p.y).toBeGreaterThan(8.30);
 expect(Math.hypot(p.x - 3, p.y - 8)).toBeGreaterThanOrEqual(.5 - 1e-8);
});

test('Full-screen touch arrows hold continuously and release without an extra click step', async ({ page }) => {
 await page.setViewportSize({ width: 390, height: 844 });
 await openLake(page);
 await lakeMenuAction(page, '全屏场景');
 await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
 const button = page.locator('.corridor-shell .world-touch-controls [data-step="1,0"]');
 await expect(button).toBeVisible();
 const box = await button.boundingBox();
 await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
 await page.mouse.down(); await waitX(page, 2.20);
 await page.mouse.move(box.x - 30, box.y - 30); await page.mouse.up();
 const saved = (await settled(page)).authoritative;
 expect(saved.x).toBeGreaterThan(2.20); expect(saved.x).toBeLessThan(2.7);
 await page.waitForTimeout(300);
 expect((await lakePose(page)).authoritative).toEqual(saved);
});

test('A rejected movement clears prediction and a fresh clicked route can recover', async ({ page }) => {
 await openLake(page);
 let rejected = false;
 await page.route('**/arc3/journeys/*/corridor/actions', async route => {
  if (!rejected && route.request().postDataJSON().action.type === 'walk') {
   rejected = true;
   return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { message: '测试中的临时断线' } }) });
  }
  return route.continue();
 });
 await page.keyboard.down('d');
 await expect(page.locator('#corridor-notice')).toContainText('临时断线');
 await page.keyboard.up('d');
 expect((await settled(page)).authoritative).toEqual({ x: 2, y: 9 });
 await page.locator('#lake-guide-action').click();
 await page.waitForFunction(() => {
  const detail = {}; document.querySelector('#corridor-map').dispatchEvent(new CustomEvent('geb:pose', { detail }));
  return detail.result.authoritative.y < 8.85;
 });
 await closeLakeJourney(page);
 await expect(page.locator('#start-lake')).toBeVisible();
});
