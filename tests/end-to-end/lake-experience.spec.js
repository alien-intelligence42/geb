import { test, expect } from '@playwright/test';
import { closeLakeJourney, lookAtWorld } from './world-helpers.js';

const pose = canvas => canvas.evaluate(element => {
 const detail = {}; element.dispatchEvent(new CustomEvent('geb:pose', { detail })); return detail.result;
});
const auth = run => ({ Authorization: `Bearer ${run.token}` });
async function read(request, run) {
 const r = await request.get(`/api/v1/arc3/journeys/${run.id}`, { headers: auth(run) });
 expect(r.status()).toBe(200); return r.json();
}
async function home(page) {
 await page.goto('/'); await expect(page.locator('#connection')).toHaveText('本地核心已连接');
}

test('Automatic approach can stop immediately and free looking stays in the players hands through arrival', async ({ page, request }) => {
 test.setTimeout(60000);
 await home(page); await page.locator('#start-lake').click();
 const guide = page.locator('#lake-guide'), canvas = page.locator('#corridor-map');
 await expect(guide).toHaveAttribute('data-guide-state', 'find-source');
 const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('geb.corridor.trial')));
 const start = await pose(canvas);
 await page.locator('#lake-guide-action').click();
 await expect(guide).toHaveAttribute('data-walking', 'true');
 await expect(page.locator('#lake-guide-action')).toHaveAccessibleName('停止自动走近');
 await expect.poll(async () => Math.abs((await pose(canvas)).yaw - start.yaw)).toBeGreaterThan(.1);
 await page.locator('#lake-guide-action').click();
 await expect(guide).toHaveAttribute('data-walking', 'false');
 await expect.poll(async () => (await pose(canvas)).predicted).toBeNull();
 const stopped = (await read(request, saved)).corridor;
 await page.waitForTimeout(250);
 expect((await read(request, saved)).corridor.player).toEqual(stopped.player);
 expect(stopped.optics.powered).toBe(false);
 await expect(page.locator('#lake-guide-action')).toHaveAccessibleName('走到探照灯旁');

 await page.locator('#lake-guide-action').click();
 await expect(guide).toHaveAttribute('data-walking', 'true');
 await page.keyboard.down('d');
 await expect(guide).toHaveAttribute('data-walking', 'false');
 await page.keyboard.up('d');
 await expect.poll(async () => (await pose(canvas)).predicted).toBeNull();

 await page.locator('#lake-guide-action').click();
 await expect(guide).toHaveAttribute('data-walking', 'true');
 const box = await canvas.boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
 await page.mouse.move(x, y); await page.mouse.down({ button: 'right' });
 await page.mouse.move(x + 90, y + 25, { steps: 12 }); await page.mouse.up({ button: 'right' });
 const chosen = await pose(canvas);
 await expect(guide).toHaveAttribute('data-walking', 'false', { timeout: 20000 });
 await expect(guide).toHaveAttribute('data-guide-state', 'power-ready');
 const arrived = await pose(canvas);
 expect(arrived.yaw).toBeCloseTo(chosen.yaw, 6);
 expect((await read(request, saved)).corridor.optics.powered).toBe(false);
 await closeLakeJourney(page);
});

test('Looking at a nearby stone controls that stone even when the current quest points to the relay beside it', async ({ page, request }) => {
 const response = await request.post('/api/v1/arc3/trials'); expect(response.status()).toBe(200);
 const run = await response.json(); test.skip(!run.state.arc_ready, 'Native environment required');
 const c = run.state.corridor, queue = [{ ...c.player, moves: [] }], seen = new Set(); let moves;
 while (queue.length) {
  const p = queue.shift(); if (p.x === 4 && p.y === 8) { moves = p.moves; break; }
  for (const [dx, dy] of [[1, 0], [0, -1], [-1, 0], [0, 1]]) {
   const x = p.x + dx, y = p.y + dy, key = `${x},${y}`;
   if (seen.has(key) || c.tiles[y]?.[x] !== 3 || c.entities.some(e => e.kind !== 'find' && e.position.x === x && e.position.y === y)) continue;
   seen.add(key); queue.push({ x, y, moves: [...p.moves, { type: 'move', dx, dy }] });
  }
 }
 expect(moves).toBeDefined();
 for (const action of moves) {
  const result = await request.post(`/api/v1/arc3/journeys/${run.id}/corridor/actions`, { headers: auth(run), data: { observation_seq: run.state.corridor.seq, action } });
  expect(result.status()).toBe(200); run.state = (await result.json()).state;
 }
 await home(page);
 await page.evaluate(saved => localStorage.setItem('geb.corridor.trial', JSON.stringify(saved)), { id: run.id, token: run.token });
 let nativeStarts = 0;
 page.on('request', r => { if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/v1/arc3/runs') nativeStarts++; });
 await page.locator('#start-benchmark').click();
 const canvas = page.locator('#corridor-map');
 await expect(page.locator('#lake-guide')).toHaveAttribute('data-guide-state', 'benchmark-0-ready');
 await lookAtWorld(canvas, 3, 8, .5);
 await expect(page.locator('#optics-controls')).toHaveAttribute('data-entity-id', 'seal-0');
 await expect(page.locator('#lake-context-action')).toBeVisible();
 await canvas.focus(); await page.keyboard.press('e');
 await expect(page.locator('#corridor-puzzle')).toBeVisible();
 expect(nativeStarts).toBe(0); expect((await read(request, run)).corridor.active).not.toBeNull();
 await page.locator('#corridor-leave').click();
 await expect(page.locator('#corridor-puzzle')).toBeHidden();
 await lookAtWorld(canvas, 5, 8, .665); await canvas.focus();
 let release, accepted;
 const delivery = new Promise(resolve => { release = resolve; });
 const upstream = new Promise(resolve => { accepted = resolve; });
 const url = `**/arc3/journeys/${run.id}/corridor/actions`;
 const hold = async route => { const response = await route.fetch(); accepted(); await delivery; await route.fulfill({ response }); };
 await page.route(url, hold, { times: 1 });
 try {
  await page.keyboard.press('e'); await upstream;
  await expect(page.locator('#optics-controls')).toHaveAttribute('aria-busy', 'true');
  await page.keyboard.press('e'); release();
  await expect(page.locator('#arc-board')).toBeVisible();
 } finally { release(); await page.unroute(url, hold); }
 expect(nativeStarts).toBe(1); expect((await read(request, run)).signals).toBe(0);
 await page.locator('#arc-close').click(); await closeLakeJourney(page);
});
