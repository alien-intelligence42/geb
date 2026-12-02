import { test, expect } from '@playwright/test';
import { closeLakeJourney } from './world-helpers.js';

const auth = saved => ({ Authorization: `Bearer ${saved.token}` });
const nativeUrl = saved => `/api/v1/arc3/runs/${saved.id}`;
const stage = page => page.locator('#corridor-fieldwork .arcade-stage');
const board = page => page.locator('#corridor-fieldwork #arc-board');
const firstCheckpoint = '3331111444111'.split('').map(direction => `ACTION${direction}`);

test.beforeEach(async ({ request }) => {
 const health = await (await request.get('/api/v1/health')).json();
 test.skip(!health.arc3_ready, 'The native-feedback regressions require the official offline ARC environments.');
});

async function readRun(request, saved) {
 const response = await request.get(nativeUrl(saved), { headers: auth(saved) });
 expect(response.status()).toBe(200);
 return response.json();
}
async function readJourney(request, journey) {
 const response = await request.get(`/api/v1/arc3/journeys/${journey.id}`, { headers: auth(journey) });
 expect(response.status()).toBe(200);
 return response.json();
}
async function enterNative(page) {
 await page.goto('/');
 await expect(page.locator('#connection')).toHaveText('本地核心已连接');
 await page.locator('#start-benchmark').click();
 await expect(page.locator('#lake-guide')).toHaveAttribute('data-guide-state', 'benchmark-0-approach');
 await page.locator('#lake-guide-action').click();
 await expect(page.locator('#lake-guide')).toHaveAttribute('data-guide-state', 'benchmark-0-ready');
 await page.locator('#lake-guide-action').click();
 await expect(board(page)).toBeVisible();
 await expect(page.locator('#arc-action-count')).toHaveText('0 / 500');
 const journey = await page.evaluate(() => JSON.parse(localStorage.getItem('geb.corridor.trial')));
 const saved = await page.evaluate(id => JSON.parse(localStorage.getItem('geb.arc3.runs')).find(run => run.journey_id === id), journey.id);
 expect(saved.game_id).toBe('ls20-9607627b');
 await board(page).focus();
 return { journey, saved };
}
function observeActions(page) {
 const actions = [], responses = [];
 page.on('request', req => {
  if (req.method() === 'POST' && /\/arc3\/runs\/[^/]+\/actions$/.test(new URL(req.url()).pathname)) actions.push(req.postDataJSON());
 });
 page.on('response', response => {
  if (response.request().method() === 'POST' && /\/arc3\/runs\/[^/]+\/actions$/.test(new URL(response.url()).pathname) && response.status() === 200) {
   void response.json().then(body => responses.push(body)).catch(() => {});
  }
 });
 return { actions, responses };
}

// The real server executes and persists the action. Only delivery to this
// browser is held; observations, scores, sequences and frames are untouched.
async function holdNextResponse(page) {
 let release, accepted, rejectAccepted, held = false;
 const delivery = new Promise(resolve => { release = resolve; });
 const upstream = new Promise((resolve, reject) => { accepted = resolve; rejectAccepted = reject; });
 const routeHandler = async route => {
  if (held) { await route.continue(); return; }
  held = true;
  try {
   const response = await route.fetch();
   expect(response.status()).toBe(200);
   accepted(await response.json());
   await delivery;
   await route.fulfill({ response });
  } catch (error) { rejectAccepted(error); throw error; }
 };
 await page.route('**/arc3/runs/*/actions', routeHandler);
 return { upstream, release, async dispose() { release(); await page.unroute('**/arc3/runs/*/actions', routeHandler); } };
}
async function expectIdle(page, count) {
 await expect(page.locator('#arc-action-count')).toHaveText(`${count} / 500`);
 await expect(stage(page)).toHaveAttribute('aria-busy', 'false');
 await expect(stage(page)).not.toHaveAttribute('data-buffered', 'true');
}
async function expectSameBoard(handle) {
 expect(await handle.evaluate(element => element.isConnected && element === document.querySelector('#corridor-fieldwork #arc-board'))).toBe(true);
}

// Observe completed canvas paints, so a final-frame → first-frame flash cannot
// pass merely because the last image eventually matches the response.
const palette = ['ffffff', 'cccccc', '999999', '666666', '333333', '000000', 'e53aa3', 'ff7bcc', 'f93c31', '1e93ff', '88d8f1', 'ffdc00', 'ff851b', '921231', '4fcc30', 'a356d6'];
function frameHash(frame) {
 let hash = 2166136261;
 for (const row of frame) for (const pixel of row) {
  const color = palette[pixel];
  for (const value of [parseInt(color.slice(0, 2), 16), parseInt(color.slice(2, 4), 16), parseInt(color.slice(4, 6), 16), 255]) hash = Math.imul(hash ^ value, 16777619);
 }
 return hash >>> 0;
}
async function recordPaints(canvas) {
 await canvas.evaluate(element => {
  const context = element.getContext('2d'), fillRect = context.fillRect;
  element.__nativePaints = [];
  context.fillRect = function (...args) {
   fillRect.apply(this, args);
   if (args[0] !== 63 || args[1] !== 63 || args[2] !== 1 || args[3] !== 1) return;
   let hash = 2166136261;
   for (const value of this.getImageData(0, 0, 64, 64).data) hash = Math.imul(hash ^ value, 16777619);
   element.__nativePaints.push(hash >>> 0);
  };
 });
}
const transitions = (hashes, initial) => hashes.filter((hash, index) => hash !== (index ? hashes[index - 1] : initial));

test('Delayed native actions keep one explicit input, ignore key repeat, and preserve the board and frame order', async ({ page, request }) => {
 test.setTimeout(90000);
 await page.setViewportSize({ width: 390, height: 844 });
 const { saved } = await enterNative(page), sent = observeActions(page);
 const initial = await readRun(request, saved), original = await board(page).elementHandle();
 await recordPaints(board(page));
 const delay = await holdNextResponse(page);
 try {
  const scroll = await page.evaluate(() => ({ x: scrollX, y: scrollY }));
  await page.keyboard.press('ArrowLeft');
  expect((await delay.upstream).actions).toBe(1);
  await expect(stage(page)).toHaveAttribute('aria-busy', 'true');
  await expectSameBoard(original);
  // A held key is one explicit press. The following down events are browser
  // repeat, and the third distinct press cannot replace the first buffered one.
  await page.keyboard.down('ArrowDown');
  await expect(stage(page)).toHaveAttribute('data-buffered', 'true');
  for (let repeat = 0; repeat < 8; repeat++) await page.keyboard.down('ArrowDown');
  await page.keyboard.up('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => ({ x: scrollX, y: scrollY }))).toEqual(scroll);
  expect(sent.actions.map(body => body.action.name)).toEqual(['ACTION3']);
  expect((await readRun(request, saved)).actions).toBe(1);
  delay.release();
  await expectIdle(page, 2);
  await expectSameBoard(original);
  await expect.poll(() => sent.responses.length).toBe(2);
  expect(sent.actions.map(body => body.action.name)).toEqual(['ACTION3', 'ACTION2']);
  expect(sent.actions.map(body => body.observation_seq)).toEqual([initial.seq, initial.seq + 1]);
  expect((await readRun(request, saved)).actions).toBe(2);
  const initialHash = frameHash(initial.observation.frame.at(-1));
  const expected = [...sent.responses].sort((a, b) => a.seq - b.seq).flatMap(response => response.observation.frame.map(frameHash));
  const painted = await original.evaluate(element => element.__nativePaints);
  expect(transitions(painted, initialHash)).toEqual(transitions(expected, initialHash));
 } finally { await delay.dispose(); }
 await page.locator('#arc-close').click();
 await closeLakeJourney(page);
});

test('Losing focus drops a buffered button action and a fresh input still works after returning', async ({ page, request }) => {
 const { saved } = await enterNative(page), sent = observeActions(page);
 const delay = await holdNextResponse(page);
 try {
  await page.keyboard.press('ArrowLeft');
  await delay.upstream;
  await expect(stage(page)).toHaveAttribute('aria-busy', 'true');
  await page.locator('[data-arc-action="ACTION1"]').click();
  await expect(stage(page)).toHaveAttribute('data-buffered', 'true');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(stage(page)).not.toHaveAttribute('data-buffered', 'true');
  delay.release();
  await expectIdle(page, 1);
  expect((await readRun(request, saved)).actions).toBe(1);
  expect(sent.actions.map(body => body.action.name)).toEqual(['ACTION3']);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await board(page).focus();
  await page.keyboard.press('ArrowUp');
  await expectIdle(page, 2);
  expect(sent.actions.map(body => body.action.name)).toEqual(['ACTION3', 'ACTION1']);
 } finally { await delay.dispose(); }
 await page.locator('#arc-close').click();
 await closeLakeJourney(page);
});

test('A native response preserves focus and text when the player moves to their observation note', async ({ page, request }) => {
 const { saved } = await enterNative(page);
 await page.locator('#arc-tools-toggle').click();
 await page.locator('#arc-field-tools > summary').click();
 await expect(page.locator('#arc-note-input')).toBeVisible();
 await board(page).focus();
 const delay = await holdNextResponse(page);
 try {
  await page.keyboard.press('ArrowLeft');
  await delay.upstream;
  const note = page.locator('#arc-note-input');
  await expect(note).toBeEditable();
  await note.fill('我想继续比较这次移动。');
  await expect(note).toBeFocused();
  delay.release();
  await expectIdle(page, 1);
  await expect(note).toBeFocused();
  await expect(note).toHaveValue('我想继续比较这次移动。');
  expect((await readRun(request, saved)).actions).toBe(1);
 } finally { await delay.dispose(); }
 await page.locator('#arc-close').click();
 await closeLakeJourney(page);
});

test('A real checkpoint discards the buffered next action and gives an explicit return to the newly opened bridge', async ({ page, request }) => {
 test.setTimeout(120000);
 await page.setViewportSize({ width: 390, height: 844 });
 const { journey, saved } = await enterNative(page), sent = observeActions(page);
 for (const [index, name] of firstCheckpoint.slice(0, -1).entries()) {
  await page.locator(`[data-arc-action="${name}"]`).click();
  await expectIdle(page, index + 1);
 }
 const delay = await holdNextResponse(page);
 try {
  await page.locator(`[data-arc-action="${firstCheckpoint.at(-1)}"]`).click();
  const accepted = await delay.upstream;
  expect(accepted).toMatchObject({ actions: firstCheckpoint.length, signal_recovered: true });
  expect(accepted.observation.levels_completed).toBe(1);
  await board(page).focus();
  await page.keyboard.press('ArrowRight');
  await expect(stage(page)).toHaveAttribute('data-buffered', 'true');
  delay.release();
  await expectIdle(page, firstCheckpoint.length);
  await expect(page.locator('#arc-native-objective')).toHaveAttribute('data-checkpoint', 'true');
  await expect(page.locator('#arc-native-objective')).toBeVisible();
  await expect(page.locator('#arc-checkpoint-return')).toBeVisible();
  await expect(page.locator('#arc-checkpoint-continue')).toBeVisible();
  expect(sent.actions.map(body => body.action.name)).toEqual(firstCheckpoint);
  const native = await readRun(request, saved), state = await readJourney(request, journey);
  expect(native).toMatchObject({ actions: firstCheckpoint.length, signal_recovered: true });
  expect(native.observation.levels_completed).toBe(1);
  expect(state.signals).toBe(1);
  expect(state.corridor.bridges).toEqual([true, false]);
  expect(state.nodes[0]).toMatchObject({ recovered: true, mastered: false, evidence_run_id: saved.id });
  expect(state.nodes[1]).toMatchObject({ unlocked: true, recovered: false });
  expect(state.corridor.optics.restored).toBe(false);
  expect(state.corridor.seals).toEqual([false, false, false]);
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }, { width: 844, height: 390 }]) {
   await page.setViewportSize(viewport);
   for (const selector of ['#arc-board', '.arcade-inputs', '#arc-checkpoint-return', '#arc-checkpoint-continue']) {
    await expect(page.locator(selector)).toBeInViewport({ ratio: 1 });
   }
   await page.screenshot({ path: `test-results/native-checkpoint-${viewport.width}.png` });
  }
  await page.locator('#arc-checkpoint-return').click();
  await expect(board(page)).toHaveCount(0);
  await expect(page.locator('#lake-guide')).toHaveAttribute('data-guide-state', /^benchmark-1-(approach|ready)$/);
  await expect(page.locator('#lake-guide-title')).toContainText(state.nodes[1].title);
  expect((await readRun(request, saved)).actions).toBe(firstCheckpoint.length);
 } finally { await delay.dispose(); }
 await closeLakeJourney(page);
});

test('A lost checkpoint response restores authoritative progress without replaying the accepted action', async ({ page, request }) => {
 test.setTimeout(120000);
 const { journey, saved } = await enterNative(page), sent = observeActions(page);
 for (const [index, name] of firstCheckpoint.slice(0, -1).entries()) {
  await page.locator(`[data-arc-action="${name}"]`).click();
  await expectIdle(page, index + 1);
 }
 let accepted, rejectAccepted;
 const upstream = new Promise((resolve, reject) => { accepted = resolve; rejectAccepted = reject; });
 const routePattern = `**${nativeUrl(saved)}/actions`;
 const abortAcceptedResponse = async route => {
  try {
   // Persist the real thirteenth action, then lose only its delivery to the
   // browser. Recovery must read this run, never submit the action again.
   const response = await route.fetch();
   expect(response.status()).toBe(200);
   accepted(await response.json());
   await route.abort('failed');
  } catch (error) { rejectAccepted(error); throw error; }
 };
 await page.route(routePattern, abortAcceptedResponse, { times: 1 });
 const recovery = page.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname === nativeUrl(saved));
 const sync = page.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname === `/api/v1/arc3/journeys/${journey.id}`);
 try {
  await page.locator(`[data-arc-action="${firstCheckpoint.at(-1)}"]`).click();
  const executed = await upstream;
  expect(executed).toMatchObject({ actions: firstCheckpoint.length, signal_recovered: true });
  expect(executed.observation.levels_completed).toBe(1);
  const restoredResponse = await recovery, syncedResponse = await sync;
  expect(restoredResponse.status()).toBe(200);
  expect(syncedResponse.status()).toBe(200);
  const restored = await restoredResponse.json(), synced = await syncedResponse.json();
  expect(restored).toMatchObject({ seq: executed.seq, actions: firstCheckpoint.length, signal_recovered: true });
  expect(restored.observation.levels_completed).toBe(1);
  expect(synced.signals).toBe(1);
  expect(synced.nodes[0]).toMatchObject({ recovered: true, evidence_run_id: saved.id });
  expect(synced.corridor.bridges).toEqual([true, false]);
  await expectIdle(page, firstCheckpoint.length);
  await expect(page.locator('#arc-native-objective')).toHaveAttribute('data-checkpoint', 'true');
  await expect(page.locator('#arc-checkpoint-return')).toBeVisible();
  await expect(page.locator('#arc-feedback')).toContainText('已找回服务器进度');
  expect(sent.actions.map(body => body.action.name)).toEqual(firstCheckpoint);
  expect((await readRun(request, saved)).actions).toBe(firstCheckpoint.length);
  await page.locator('#arc-checkpoint-return').click();
  await expect(board(page)).toHaveCount(0);
  await expect(page.locator('#lake-guide')).toHaveAttribute('data-guide-state', /^benchmark-1-(approach|ready)$/);
  expect(sent.actions).toHaveLength(firstCheckpoint.length);
  expect((await readRun(request, saved)).actions).toBe(firstCheckpoint.length);
 } finally { await page.unroute(routePattern, abortAcceptedResponse); }
 await closeLakeJourney(page);
});
