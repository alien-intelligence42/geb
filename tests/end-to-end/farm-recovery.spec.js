import { test, expect } from '@playwright/test';
import { expectLiveWorld, openFarmConversation } from './world-helpers.js';

async function createRun(request, world) {
 const response = await request.post('/api/v1/sessions', { data: {
  actor: 'human', world, mode: 'adventure', model: 'builtin', seed: 42,
  max_actions: 1000, max_seconds: 7200, max_cost_usd: 1,
 } });
 expect(response.ok()).toBe(true);
 return response.json();
}

async function current(page) {
 return page.evaluate(async () => {
  const id = localStorage.getItem('geb.lastRun');
  const token = JSON.parse(localStorage.getItem('geb.credentials'))[id];
  const response = await fetch(`/api/v1/sessions/${id}/observation`, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error(`Observation failed: ${response.status}`);
  return response.json();
 });
}

async function returnFarm(page) {
 await page.locator('[data-farm-home]').click();
 await expect(page.locator('#farm-screen')).toBeVisible();
 await expect.poll(async () => (await current(page)).status).toBe('PAUSED');
}

async function enterPlace(page, pack) {
 await page.getByRole('button', { name: '查看整幅农场地图', exact: true }).click();
 await page.locator(`[data-farm-location="${pack}"]`).click();
 await openFarmConversation(page);
 await expect(page.locator('[data-farm-enter]')).toBeEnabled({ timeout: 20000 });
 await page.locator('[data-farm-enter]').click();
}

test('Failed and superseded recoveries preserve the selected session and its credentials', async ({ page, request }) => {
 test.setTimeout(90000);
 const first = await createRun(request, 'gsm8k');
 const other = await createRun(request, 'math');
 await page.addInitScript(({ first, other }) => {
  localStorage.setItem('geb.credentials', JSON.stringify({ [first.run_id]: first.token, [other.run_id]: other.token }));
  localStorage.setItem('geb.lastRun', first.run_id);
 }, { first, other });
 await page.goto('/');
 await expect(page.locator('#connection')).toHaveText('本地核心已连接');
 await page.locator('[data-farm-resume]').click();
 await expectLiveWorld(page.locator('#world'));
 await expect(page.locator('#farm-screen')).toBeHidden();
 expect((await current(page)).run_id).toBe(first.run_id);
 await returnFarm(page);

 // One failed member of recovery's parallel reads must not change currentToken.
 const otherResult = `**/api/v1/sessions/${other.run_id}/results`;
 await page.route(otherResult, route => route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: { message: '模拟恢复失败' } }) }), { times: 1 });
 await enterPlace(page, 'math');
 await expect(page.locator('#toast')).toContainText('模拟恢复失败');
 await expect(page.locator('#farm-screen')).toBeVisible();
 expect((await current(page)).run_id).toBe(first.run_id);
 await expect(page.locator('#farm-screen')).toHaveAttribute('data-completed-stages', '0');
 const resumed = page.waitForRequest(req => req.url().endsWith(`/sessions/${first.run_id}/resume`));
 await enterPlace(page, 'gsm8k');
 expect((await resumed).headers().authorization).toBe(`Bearer ${first.token}`);
 await expect.poll(async () => (await current(page)).status).toBe('RUNNING');
 await expect(page.locator('#farm-screen')).toBeHidden();
 await returnFarm(page);

 // A slow recovery must not replace a newer explicit navigation after it returns.
 let release, intercepted;
 const gate = new Promise(resolve => { release = resolve; });
 const started = new Promise(resolve => { intercepted = resolve; });
 await page.route(otherResult, async route => { intercepted(); await gate; await route.continue(); }, { times: 1 });
 try {
  await enterPlace(page, 'math');
  await started;
  await page.locator('#start-human').click();
  await expect(page.locator('#farm-screen')).toBeHidden();
  await expect.poll(async () => (await current(page)).world_view.id).toBe('guild');
  const chosen = await current(page);
  const returned = page.waitForResponse(response => response.url().endsWith(`/sessions/${other.run_id}/results`));
  release(); await returned;

  const canvas = page.locator('#world');
  await canvas.focus();
  const requestMade = page.waitForRequest(req => req.url().endsWith(`/sessions/${chosen.run_id}/actions`));
  await page.keyboard.down('ArrowRight');
  const action = await requestMade;
  await page.keyboard.up('ArrowRight');
  const token = await page.evaluate(id => JSON.parse(localStorage.getItem('geb.credentials'))[id], chosen.run_id);
  expect(action.headers().authorization).toBe(`Bearer ${token}`);
  await expect.poll(async () => {
   const observed = await current(page);
   return observed.run_id === chosen.run_id && (observed.world_view.walk_position ?? observed.world_view.player).x > chosen.world_view.player.x;
  }).toBe(true);
  await expect(page.locator('#farm-screen')).toHaveAttribute('data-completed-stages', '0');
 } finally { release(); }
});
