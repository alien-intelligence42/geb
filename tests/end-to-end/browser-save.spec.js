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

async function slot(page, action, value) {
 return page.evaluate(async ({ action, value }) => {
  const saves = await import('/src/browser-save-slots.ts');
  if (action === 'create') return saves.createSaveSlot(value);
  if (action === 'select') return saves.selectSaveSlot(value);
  if (action === 'list') return saves.listSaveSlots();
  if (action === 'current') return saves.currentSaveId;
  throw new Error('Unknown save operation');
 }, { action, value });
}

const savedGame = save => ({
 games: save.sessions.map(session => ({ id: session.id, token: session.token, game: session.game })),
 frames: save.frames,
 credentials: save.ui['geb.credentials'],
 cosmetics: save.ui['geb.farm.rewards.v1'],
 drafts: save.ui['geb.bench.drafts.v1'],
 farm: save.ui['geb.farm.v1'],
});

test('a new save starts fresh while the original rewards, progress and drafts remain playable', async ({ page }) => {
 await page.goto('/');
 const run = await page.evaluate(async () => {
  const api = await import('/src/browser-api.ts');
  const run = await api.browserRequest('/sessions', 'POST', { actor: 'agent', world: 'gsm8k', model: 'builtin', max_actions: 1000 });
  let observation = run.observation;
  for (let step = 0; step < 300 && observation.status === 'RUNNING'; step++) {
   observation = (await api.browserRequest(`/sessions/${run.run_id}/agent-step`, 'POST', {}, { Authorization: `Bearer ${run.token}` })).observation;
  }
  if (observation.status !== 'FINISHED') throw new Error('Fixture commission did not complete');
  localStorage.setItem('geb.lastRun', run.run_id);
  localStorage.setItem('geb.farm.rewards.v1', JSON.stringify({ purchased: ['flowerbox'], placed: ['flowerbox'] }));
  const drafts = JSON.stringify({ [`live:${run.run_id}`]: [['gsm8k-s1:answer', 'original draft']] });
  localStorage.setItem('geb.bench.drafts.v1', drafts);
  sessionStorage.setItem('geb.bench.drafts.v1', drafts);
  localStorage.setItem('geb.locale', 'zh-CN');
  localStorage.setItem('geb.audio.v1', JSON.stringify({ enabled: false, effects: false, volume: .15 }));
  return run;
 });
 await page.reload();
 await expect(page.locator('#farm-screen')).toHaveAttribute('data-completed-stages', '3');
 await expect(page.locator('#farm-screen')).toHaveAttribute('data-reward-coins', '50');
 const before = await execute(page, 'export');
 const originalId = await slot(page, 'current');
 const fresh = await slot(page, 'create', '第二座农场');
 expect(fresh.id).not.toBe(originalId);
 await page.reload();
 expect(await slot(page, 'current')).toBe(fresh.id);
 await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
 await expect(page.locator('#farm-screen')).toHaveAttribute('data-completed-stages', '0');
 await expect(page.locator('#farm-screen')).toHaveAttribute('data-reward-coins', '0');
 const empty = await execute(page, 'export');
 expect(empty.sessions).toEqual([]);
 expect(empty.frames).toEqual([]);
 expect(JSON.parse(empty.ui['geb.credentials'])).toEqual({});
 expect(empty.ui['geb.lastRun']).toBeUndefined();
 expect(empty.ui['geb.farm.rewards.v1']).toBeUndefined();
 expect(empty.ui['geb.bench.drafts.v1']).toBeUndefined();
 expect(await page.evaluate(async id => {
  const bench = await import('/src/bench/shared.ts');
  bench.setBenchRun(id, false);
  return bench.draft({ id: 'gsm8k-s1' }, 'answer');
 }, run.run_id)).toBe('');
 expect(await page.evaluate(() => JSON.parse(localStorage.getItem('geb.audio.v1')))).toEqual({ enabled: false, effects: false, volume: .15 });
 await slot(page, 'select', originalId);
 await page.reload();
 await expect(page.locator('#farm-screen')).toHaveAttribute('data-completed-stages', '3');
 await expect(page.locator('#farm-screen')).toHaveAttribute('data-reward-coins', '50');
 expect(savedGame(await execute(page, 'export'))).toEqual(savedGame(before));
 expect((await execute(page, 'read', run)).status).toBe('FINISHED');
 expect((await slot(page, 'list')).map(save => save.id)).toEqual([originalId, fresh.id]);
});

test('backup import replaces only the selected save and leaves the original slot intact', async ({ page }) => {
 await page.goto('/');
 const originalId = await slot(page, 'current');
 const originalRun = await execute(page, 'create');
 await execute(page, 'pause', originalRun);
 const original = await execute(page, 'export');
 const fresh = await slot(page, 'create', 'Backup destination');
 await page.reload();
 const newRun = await execute(page, 'create');
 await execute(page, 'pause', newRun);
 const destination = await execute(page, 'export');
 expect(destination.sessions.map(session => session.id)).toEqual([newRun.run_id]);
 expect(await execute(page, 'import', original)).toEqual({ ok: true });
 expect((await execute(page, 'export')).sessions.map(session => session.id)).toEqual([originalRun.run_id]);
 await slot(page, 'select', originalId);
 await page.reload();
 const preserved = await execute(page, 'export');
 expect(preserved.sessions).toEqual(original.sessions);
 expect(preserved.frames).toEqual(original.frames);
 await slot(page, 'select', fresh.id);
 await page.reload();
 expect((await execute(page, 'export')).sessions.map(session => session.id)).toEqual([originalRun.run_id]);
 expect(await execute(page, 'import', destination)).toEqual({ ok: true });
 expect((await execute(page, 'export')).sessions.map(session => session.id)).toEqual([newRun.run_id]);
 await slot(page, 'select', originalId);
 await page.reload();
 expect((await execute(page, 'export')).sessions).toEqual(original.sessions);
});

test('open tabs keep their own save even when another tab starts a new game', async ({ page, context }) => {
 await page.goto('/');
 const originalId = await slot(page, 'current');
 const originalRun = await execute(page, 'create');
 await execute(page, 'pause', originalRun);
 const second = await context.newPage();
 await second.goto('/');
 const fresh = await slot(second, 'create', 'Separate tab');
 await second.reload();
 expect(await slot(page, 'current')).toBe(originalId);
 expect(await slot(second, 'current')).toBe(fresh.id);
 const newRun = await execute(second, 'create');
 await execute(second, 'pause', newRun);
 const oldTabRun = await execute(page, 'create');
 await execute(page, 'pause', oldTabRun);
 await page.evaluate(async () => {
  const { gameStorage } = await import('/src/browser-save-slots.ts');
  gameStorage.setItem('geb.bench.drafts.v1', JSON.stringify({ old: 'only the original tab' }));
 });
 await second.evaluate(async () => {
  const { gameStorage } = await import('/src/browser-save-slots.ts');
  gameStorage.setItem('geb.bench.drafts.v1', JSON.stringify({ fresh: 'only the new tab' }));
 });
 const oldSave = await execute(page, 'export'), newSave = await execute(second, 'export');
 expect(oldSave.sessions.map(session => session.id).sort()).toEqual([originalRun.run_id, oldTabRun.run_id].sort());
 expect(newSave.sessions.map(session => session.id)).toEqual([newRun.run_id]);
 expect(JSON.parse(oldSave.ui['geb.bench.drafts.v1'])).toEqual({ old: 'only the original tab' });
 expect(JSON.parse(newSave.ui['geb.bench.drafts.v1'])).toEqual({ fresh: 'only the new tab' });
 await slot(page, 'select', originalId);
 expect(await slot(second, 'current')).toBe(fresh.id);
 await page.reload();
 expect((await execute(page, 'export')).sessions).toEqual(oldSave.sessions);
 expect((await execute(second, 'export')).sessions).toEqual(newSave.sessions);
});

test('failed save creation or selection does not change the selected slot or its progress', async ({ page }) => {
 await page.goto('/');
 const run = await execute(page, 'create');
 await execute(page, 'pause', run);
 const before = await execute(page, 'export');
 const originalId = await slot(page, 'current');
 const other = await slot(page, 'create', 'Existing alternate');
 await slot(page, 'select', originalId);
 const slots = await slot(page, 'list');
 const failed = await page.evaluate(async other => {
  const saves = await import('/src/browser-save-slots.ts');
  const original = Storage.prototype.setItem;
  const registry = localStorage.getItem('geb.save-slots.v1');
  Storage.prototype.setItem = function (key, value) {
   if (key === 'geb.save-slots.v1') throw new DOMException('Test save registry quota failure', 'QuotaExceededError');
   return original.call(this, key, value);
  };
  const rejected = [];
  try {
   for (const operation of [() => saves.createSaveSlot('Must not replace old save'), () => saves.selectSaveSlot(other.id)]) {
    try { await operation(); rejected.push(false); } catch { rejected.push(true); }
   }
   return { rejected, unchanged: localStorage.getItem('geb.save-slots.v1') === registry };
  } finally { Storage.prototype.setItem = original; }
 }, other);
 expect(failed).toEqual({ rejected: [true, true], unchanged: true });
 expect(await slot(page, 'list')).toEqual(slots);
 await page.reload();
 expect(await slot(page, 'current')).toBe(originalId);
 const after = await execute(page, 'export');
 expect(after.sessions).toEqual(before.sessions);
 expect(after.frames).toEqual(before.frames);
});

test('concurrent save creation without Web Locks retains both slots and the original game', async ({ page, context }) => {
 await context.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true }));
 await page.goto('/');
 const originalRun = await execute(page, 'create');
 await execute(page, 'pause', originalRun);
 const before = await execute(page, 'export');
 const second = await context.newPage();
 await second.goto('/');
 expect(await page.evaluate(() => navigator.locks)).toBeUndefined();
 expect(await second.evaluate(() => navigator.locks)).toBeUndefined();
 const created = await Promise.all([slot(page, 'create', 'First simultaneous farm'), slot(second, 'create', 'Second simultaneous farm')]);
 const saves = await slot(page, 'list');
 expect(saves).toHaveLength(3);
 expect(new Set(saves.map(save => save.id)).size).toBe(3);
 expect(saves.map(save => save.number).sort()).toEqual([1, 2, 3]);
 expect(saves.map(save => save.id).sort()).toEqual(['default', ...created.map(save => save.id)].sort());
 const active = await page.evaluate(() => JSON.parse(localStorage.getItem('geb.save-slots.v1')).active);
 expect(created.map(save => save.id)).toContain(active);
 const after = await execute(page, 'export');
 expect(after.sessions).toEqual(before.sessions);
 expect(after.frames).toEqual(before.frames);
 await page.reload();
 expect(await slot(page, 'current')).toBe(active);
 expect((await execute(page, 'export')).sessions).toEqual([]);
 await slot(page, 'select', 'default');
 await page.reload();
 expect((await execute(page, 'export')).sessions).toEqual(before.sessions);
});

test('a malformed save registry rejects slot operations without overwriting the original game', async ({ page }) => {
 await page.goto('/');
 const run = await execute(page, 'create');
 await execute(page, 'pause', run);
 const before = await execute(page, 'export');
 const malformed = '{"version":1,"active":"missing","slots":[]}';
 await page.evaluate(raw => localStorage.setItem('geb.save-slots.v1', raw), malformed);
 await page.reload();
 const result = await page.evaluate(async () => {
  const saves = await import('/src/browser-save-slots.ts');
  const rejected = [];
  for (const operation of [() => saves.listSaveSlots(), () => saves.createSaveSlot('Must not discard existing saves'), () => saves.selectSaveSlot('default')]) {
   try { await operation(); rejected.push(false); } catch { rejected.push(true); }
  }
  const records = await new Promise((resolve, reject) => {
   const open = indexedDB.open('geb.browser.v1', 1);
   open.onerror = () => reject(open.error);
   open.onsuccess = () => {
    const db = open.result, transaction = db.transaction(['sessions', 'frames']);
    const sessions = transaction.objectStore('sessions').getAll(), frames = transaction.objectStore('frames').getAll();
    transaction.oncomplete = () => { db.close(); resolve({ sessions: sessions.result, frames: frames.result }); };
    transaction.onabort = () => { db.close(); reject(transaction.error); };
   };
  });
  return { rejected, registry: localStorage.getItem('geb.save-slots.v1'), records };
 });
 expect(result.rejected).toEqual([true, true, true]);
 expect(result.registry).toBe(malformed);
 expect(result.records.sessions.map(session => ({ id: session.id, token: session.token, game: session.game }))).toEqual(savedGame(before).games);
 expect(result.records.frames).toEqual(before.frames);
 await page.evaluate(() => localStorage.removeItem('geb.save-slots.v1'));
 await page.reload();
 expect((await execute(page, 'export')).sessions).toEqual(before.sessions);
});
