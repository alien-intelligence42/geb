import { test, expect } from '@playwright/test';
import { clickWorld, closeLakeJourney } from './world-helpers.js';

async function startGuild(page) {
 await page.goto('/');
 await expect(page.locator('#connection')).toHaveText('本地核心已连接');
 await page.locator('#start-human').click();
 await expect(page.locator('#panel')).not.toBeVisible();
 await page.locator('#world').focus();
}

function watchMoves(page) {
 const moves = [];
 page.on('request', request => {
  if (!/\/sessions\/[^/]+\/actions$/.test(request.url())) return;
  const body = request.postDataJSON();
  if (body.action?.type === 'move') moves.push({ ...body, at: Date.now() });
 });
 return moves;
}

test('Held walking uses a steady cadence, ignores key repeat, and stops on release', async ({ page }) => {
 await startGuild(page);
 const moves = watchMoves(page);
 await page.keyboard.down('w');
 await expect.poll(() => moves.length, { intervals: [20] }).toBe(1);
 // An OS repeat burst must not become a burst of network actions.
 await page.evaluate(() => {
  for (let i = 0; i < 25; i++) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', code: 'KeyW', repeat: true, bubbles: true }));
 });
 await expect.poll(() => moves.length, { intervals: [20] }).toBe(3);
 await page.keyboard.up('w');
 await expect(page.locator('#coordinates')).toHaveText('07 : 06');
 await page.waitForTimeout(450);
 expect(moves).toHaveLength(3);
 for (let i = 1; i < moves.length; i++) expect(moves[i].at - moves[i - 1].at).toBeGreaterThanOrEqual(260);
});

test('Slow movement stays serial, follows the newest held key, and queues nothing after release', async ({ page }) => {
 await startGuild(page);
 const moves = [];
 let active = 0, maxActive = 0;
 await page.route('**/api/v1/sessions/*/actions', async route => {
  const body = route.request().postDataJSON();
  if (body.action?.type !== 'move') return route.continue();
  moves.push(body);
  active++; maxActive = Math.max(maxActive, active);
  await new Promise(resolve => setTimeout(resolve, 420));
  const response = await route.fetch();
  active--;
  await route.fulfill({ response });
 });
 await page.keyboard.down('w');
 await expect.poll(() => moves.length, { intervals: [20] }).toBe(1);
 await page.keyboard.down('d');
 await page.keyboard.up('w');
 await expect.poll(() => moves.length, { intervals: [20] }).toBe(2);
 await page.keyboard.up('d');
 await expect(page.locator('#coordinates')).toHaveText('08 : 08');
 await page.waitForTimeout(450);
 expect(moves).toHaveLength(2);
 expect(maxActive).toBe(1);
 expect(moves.map(move => move.action.params)).toEqual([{ dx: 0, dy: -1 }, { dx: 1, dy: 0 }]);
 expect(moves[1].observation_seq).toBeGreaterThan(moves[0].observation_seq);
});

test('Losing focus or opening a panel cancels walking until a fresh press', async ({ page }) => {
 await startGuild(page);
 const moves = watchMoves(page);
 await page.keyboard.down('w');
 await expect(page.locator('#coordinates')).toHaveText('07 : 08');
 await page.evaluate(() => window.dispatchEvent(new Event('blur')));
 await page.waitForTimeout(400);
 expect(moves).toHaveLength(1);
 await page.keyboard.up('w');
 await page.keyboard.down('d');
 await expect(page.locator('#coordinates')).toHaveText('08 : 08');
 await page.locator('.rail [data-open="settings"]').click();
 await expect(page.locator('#panel')).toBeVisible();
 await page.waitForTimeout(400);
 expect(moves).toHaveLength(2);
 await page.keyboard.up('d');
 await page.locator('#panel [data-close]').click();
 await page.waitForTimeout(350);
 expect(moves).toHaveLength(2);
});

test('A blocked held direction stops without repeatedly consuming actions', async ({ page }) => {
 await startGuild(page);
 const moves = watchMoves(page);
 await page.keyboard.down('s');
 await expect(page.locator('#coordinates')).toHaveText('07 : 10');
 await expect.poll(() => moves.length, { intervals: [20] }).toBe(2);
 await page.waitForTimeout(650);
 expect(moves).toHaveLength(2);
 await page.keyboard.up('s');
 await page.keyboard.press('w');
 await expect(page.locator('#coordinates')).toHaveText('07 : 09');
});

test('Esc stops a clicked walking route before it can interact behind the pause menu', async ({ page }) => {
 await startGuild(page);
 const moves = watchMoves(page);
 await page.getByRole('button', { name: '进入第一人称', exact: true }).click();
 await expect.poll(() => page.evaluate(() => document.pointerLockElement?.id)).toBe('world');
 await clickWorld(page.locator('#world'), 7, 5, .6);
 await expect.poll(() => moves.length, { intervals: [20] }).toBe(1);
 await page.keyboard.press('Escape');
 await expect(page.getByRole('region', { name: '视角暂停' })).toBeVisible();
 await page.waitForTimeout(700);
 expect(moves).toHaveLength(1);
 await expect(page.locator('#coordinates')).toHaveText('07 : 08');
 await expect(page.locator('#panel')).not.toBeVisible();
});

test('Lake movement supports holding and does not retain input when reopened', async ({ page }) => {
 await page.goto('/');
 await expect(page.locator('#connection')).toHaveText('本地核心已连接');
 await page.locator('[data-open-corridor]').click();
 await expect(page.locator('#corridor-position')).toHaveText('2 : 9');
 let moves=0;
 page.on('request',request=>{if(request.url().endsWith('/corridor/actions')&&request.postDataJSON()?.action?.type==='walk')moves++;});
 await page.locator('#corridor-map').focus();
 await page.keyboard.down('d');
 try {await expect.poll(()=>moves,{intervals:[20]}).toBeGreaterThanOrEqual(2);}
 finally {await page.keyboard.up('d');}
 const pose=()=>page.locator('#corridor-map').evaluate(canvas=>{const detail={};canvas.dispatchEvent(new CustomEvent('geb:pose',{detail}));return detail.result;});
 await expect.poll(async()=>(await pose()).predicted).toBeNull();
 const saved=(await pose()).authoritative;
 expect(saved.x).toBeGreaterThan(2);expect(saved.x).toBeLessThan(2.7);
 await page.waitForTimeout(350);
 expect((await pose()).authoritative).toEqual(saved);
 await closeLakeJourney(page);
 await page.locator('[data-open-corridor]').click();
 await expect.poll(async()=>(await pose()).authoritative.x).toBeCloseTo(saved.x,5);
 await page.locator('#corridor-map').focus();
 await page.keyboard.down('a');
 await expect.poll(async()=>(await pose()).position.x,{intervals:[20]}).toBeLessThan(saved.x-.1);
 await page.keyboard.up('a');
 await expect.poll(async()=>(await pose()).predicted).toBeNull();
 const moved=(await pose()).authoritative;
 await page.waitForTimeout(350);
 expect((await pose()).authoritative).toEqual(moved);
});
