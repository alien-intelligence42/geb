import { test, expect } from '@playwright/test';

// These tests use Vite's module endpoint to exercise real IndexedDB and Web Locks.
async function execute(page, action, input) {
 return page.evaluate(async ({ action, input }) => {
  const api = await import('/src/browser-api.ts');
  await api.browserReady();
  const headers = run => ({ Authorization: `Bearer ${run.token}` });
  if (action === 'create') return api.browserRequest('/sessions', 'POST', { actor: 'human', world: 'gsm8k', mode: 'adventure', model: 'builtin' });
  if (action === 'pause') return api.browserRequest(`/sessions/${input.run_id}/pause`, 'POST', {}, headers(input));
  if (action === 'read') return api.browserRequest(`/sessions/${input.run_id}/observation`, 'GET', undefined, headers(input));
  if (action === 'export') return api.exportBrowserSave();
  if (action === 'import') {
   try { await api.importBrowserSave(input); return { ok: true }; }
   catch (error) { return { ok: false, status: error.status, message: error.message }; }
  }
  if (action === 'action') {
   try {
    return { ok: true, result: await api.browserRequest(`/sessions/${input.run.run_id}/actions`, 'POST', {
     observation_seq: input.seq, action: { type: 'move', params: input.direction },
    }, { ...headers(input.run), 'Idempotency-Key': input.key }) };
   } catch (error) { return { ok: false, status: error.status, message: error.message }; }
  }
  throw new Error('Unknown test operation');
 }, { action, input });
}

test('complete local save survives reload and backup restore, including cosmetics and credentials', async ({ page }) => {
 await page.goto('/');
 const run = await execute(page, 'create');
 await execute(page, 'pause', run);
 await page.evaluate(run => {
  localStorage.setItem('geb.lastRun', run.run_id);
  localStorage.setItem('geb.farm.v1', JSON.stringify({ x: 500, y: 400, visited: ['gsm8k'] }));
  localStorage.setItem('geb.farm.rewards.v1', JSON.stringify({ purchased: ['flowerbox'], placed: ['flowerbox'] }));
  localStorage.setItem('geb.bench.drafts.v1', JSON.stringify({ [`live:${run.run_id}`]: [['gsm8k-s1:answer', '18']] }));
 }, run);
 const before = await execute(page, 'read', run);
 const backup = await execute(page, 'export');
 await page.reload();
 expect(await execute(page, 'read', run)).toEqual(before);
 expect(await page.evaluate(id => JSON.parse(localStorage.getItem('geb.credentials'))[id], run.run_id)).toBe(run.token);
 const extra = await execute(page, 'create');
 expect((await execute(page, 'export')).sessions).toHaveLength(2);
 expect(await page.evaluate(async () => (await (await import('/src/browser-api.ts')).browserRequest('/runs')).length)).toBe(2);
 const restored = await execute(page, 'import', backup);
 expect(restored).toEqual({ ok: true });
 expect(await execute(page, 'read', run)).toEqual(before);
 const after = await execute(page, 'export');
 expect(after.sessions.map(s => s.id)).toEqual([run.run_id]);
 expect(after.sessions.find(s => s.id === run.run_id).game).toEqual(backup.sessions[0].game);
 expect(after.frames).toEqual(backup.frames);
 expect(after.ui['geb.farm.rewards.v1']).toBe(backup.ui['geb.farm.rewards.v1']);
 expect(after.ui['geb.bench.drafts.v1']).toBe(backup.ui['geb.bench.drafts.v1']);
 expect(after.ui['geb.credentials']).not.toContain(extra.run_id);
});

test('invalid backup is rejected before replacing any local progress or UI choices', async ({ page }) => {
 await page.goto('/');
 const run = await execute(page, 'create');
 await execute(page, 'pause', run);
 const before = await execute(page, 'export');
 const damaged = structuredClone(before);
 damaged.sessions[0].game.world.tiles = null;
 const result = await execute(page, 'import', damaged);
 expect(result.ok).toBe(false);
 const after = await execute(page, 'export');
 expect(after.sessions).toEqual(before.sessions);
 expect(after.frames).toEqual(before.frames);
 expect(after.ui).toEqual(before.ui);
 const oldFrame = structuredClone(before);
 oldFrame.frames[0].observation.world_view.tiles = [['broken']];
 expect((await execute(page, 'import', oldFrame)).ok).toBe(false);
 expect((await execute(page, 'read', run)).status).toBe('PAUSED');
});

test('two tabs cannot overwrite an action from the same old observation', async ({ page, context }) => {
 await page.goto('/');
 const run = await execute(page, 'create');
 const second = await context.newPage();
 await second.goto('/');
 const world = run.observation.world_view;
 const [dx, dy] = [[0, -1], [-1, 0], [1, 0], [0, 1]].find(([dx, dy]) => {
  const x = world.player.x + dx, y = world.player.y + dy;
  return x >= 0 && y >= 0 && x < world.width && y < world.height && ![1, 2].includes(world.tiles[y][x]) && !world.entities.some(e => e.position.x === x && e.position.y === y);
 });
 const direction = { dx, dy };
 const [first, other] = await Promise.all([
  execute(page, 'action', { run, seq: 0, key: 'first-tab', direction }),
  execute(second, 'action', { run, seq: 0, key: 'second-tab', direction }),
 ]);
 expect([first, other].filter(result => result.ok), JSON.stringify([first, other])).toHaveLength(1);
 expect([first, other].find(result => !result.ok).status).toBe(409);
 expect((await execute(page, 'read', run)).seq).toBe(1);
 const backup = await execute(page, 'export');
 expect(backup.frames.filter(frame => frame.run_id === run.run_id)).toHaveLength(2);
});

test('a failed UI storage write rolls the imported database back to its previous save', async ({ page }) => {
 await page.goto('/');
 const run = await execute(page, 'create');
 await execute(page, 'pause', run);
 const backup = await execute(page, 'export');
 const extra = await execute(page, 'create');
 await execute(page, 'pause', extra);
 const before = await execute(page, 'export');
 backup.ui['geb.farm.v1'] = JSON.stringify({ x: 999, y: 400, visited: [] });
 const result = await page.evaluate(async backup => {
  const api = await import('/src/browser-api.ts'), original = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
   if (key === 'geb.farm.v1' && value.includes('999')) throw new DOMException('Test quota failure', 'QuotaExceededError');
   return original.call(this, key, value);
  };
  try { await api.importBrowserSave(backup); return { rejected: false }; }
  catch { return { rejected: true }; }
  finally { Storage.prototype.setItem = original; }
 }, backup);
 expect(result.rejected).toBe(true);
 const after = await execute(page, 'export');
 expect(after.sessions).toEqual(before.sessions);
 expect(after.frames).toEqual(before.frames);
 expect(after.ui).toEqual(before.ui);
});

test('the browser baseline completes tutorial and arithmetic commissions with real core evaluation', async ({ page }) => {
 await page.goto('/');
 const completed = await page.evaluate(async () => {
  const { browserRequest } = await import('/src/browser-api.ts'), completed = [];
  for (const world of ['guild', 'gsm8k']) {
   const run = await browserRequest('/sessions', 'POST', { actor: 'agent', world, mode: 'adventure', model: 'builtin', max_actions: 1000 });
   let observation = run.observation;
   for (let step = 0; step < 300 && observation.status === 'RUNNING'; step++) {
    observation = (await browserRequest(`/sessions/${run.run_id}/agent-step`, 'POST', {}, { Authorization: `Bearer ${run.token}` })).observation;
   }
   completed.push({ world, status: observation.status, completed: observation.progress.completed, xp: observation.progress.xp });
  }
  return completed;
 });
 for (const run of completed) {
  expect(run.status, run.world).toBe('FINISHED');
  expect(run.completed, run.world).toHaveLength(3);
  expect(run.xp).toBeGreaterThanOrEqual(300);
 }
});

test('corrupt parked workbench data is rejected before replacing a healthy active task', async ({ page }) => {
 await page.goto('/');
 const result = await page.evaluate(async () => {
  const api = await import('/src/browser-api.ts');
  const run = await api.browserRequest('/sessions', 'POST', { actor: 'agent', world: 'gsm8k', model: 'builtin', max_actions: 1000 });
  const headers = { Authorization: `Bearer ${run.token}` };
  let o = run.observation;
  for (let step = 0; step < 100 && !o.challenge; step++) o = (await api.browserRequest(`/sessions/${run.run_id}/agent-step`, 'POST', {}, headers)).observation;
  await api.browserRequest(`/sessions/${run.run_id}/pause`, 'POST', {}, headers);
  const before = await api.exportBrowserSave(), damaged = structuredClone(before), session = damaged.sessions.find(s => s.id === run.run_id);
  session.game.suspended = { [o.challenge.id]: { ...structuredClone(session.game.active), state: null } };
  let rejected = false;
  try { await api.importBrowserSave(damaged); } catch { rejected = true; }
  const after = await api.exportBrowserSave();
  return { rejected, unchanged: JSON.stringify(before.sessions) === JSON.stringify(after.sessions), challenge: (await api.browserRequest(`/sessions/${run.run_id}/observation`, 'GET', undefined, headers)).challenge.id };
 });
 expect(result).toEqual({ rejected: true, unchanged: true, challenge: 'gsm8k-s1' });
});
