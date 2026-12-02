import { test, expect } from '@playwright/test';
import { expectLiveWorld } from './world-helpers.js';

const auth = session => ({ Authorization: `Bearer ${session.token}` });
const journeyUrl = session => `/api/v1/arc3/journeys/${session.id}`;
const runUrl = session => `/api/v1/arc3/runs/${session.id}`;

test.beforeEach(async ({ request }) => {
 const health = await (await request.get('/api/v1/health')).json();
 test.skip(!health.arc3_ready, 'Install the official offline ARC environments to exercise the lake benchmark route.');
});

async function home(page) {
 await page.goto('/');
 await expect(page.locator('#connection')).toHaveText('本地核心已连接');
}

async function savedJourney(page) {
 return page.evaluate(() => JSON.parse(localStorage.getItem('geb.corridor.trial')));
}

async function snapshot(request, journey) {
 const response = await request.get(journeyUrl(journey), { headers: auth(journey) });
 expect(response.status()).toBe(200);
 return response.json();
}

async function nativeRun(request, saved) {
 const response = await request.get(runUrl(saved), { headers: auth(saved) });
 expect(response.status()).toBe(200);
 return response.json();
}

async function savedNative(page, journey) {
 return page.evaluate(id => JSON.parse(localStorage.getItem('geb.arc3.runs') ?? '[]').filter(run => run.journey_id === id), journey.id);
}

async function routeMenu(page) {
 await page.locator('#lake-route-open').click();
 await expect(page.locator('#lake-menu')).toBeVisible();
 await expect(page.locator('#lake-menu')).toHaveAttribute('data-ready', 'true');
 await expect(page.locator('#lake-route')).toBeVisible();
}

async function choose(page, route) {
 await routeMenu(page);
 await page.locator(`[data-lake-route="${route}"]`).click();
 await expect(page.locator('#lake-menu')).toBeHidden();
}

async function expectFocusedLake(page, stage) {
 await expectLiveWorld(page.locator('#corridor-map'));
 await expect(page.locator('.corridor-shell')).toHaveClass(/lake-focused/);
 await expect(page.locator('#lake-guide')).toHaveAttribute('data-guide-state', stage, {timeout:20000});
 await expect(page.locator('#lake-explore')).toHaveAttribute('aria-expanded', 'false');
 expect(await page.locator('.corridor-shell').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
}

function observeNativeRequests(page) {
 const requests = { launches: [], actions: [] };
 page.on('request', request => {
  if (request.method() !== 'POST') return;
  const pathname = new URL(request.url()).pathname;
  if (pathname === '/api/v1/arc3/runs') requests.launches.push(request.postDataJSON());
  if (/^\/api\/v1\/arc3\/runs\/[^/]+\/actions$/.test(pathname)) requests.actions.push(request.postDataJSON());
 });
 return requests;
}

test('390px benchmark entry reaches a real native run and preserves its action, route and frame across return and refresh', async ({ page, request }) => {
 test.setTimeout(120000);
 await page.setViewportSize({ width: 390, height: 844 });
 const errors = [];page.on('pageerror', error => errors.push(error.message));
 const sent = observeNativeRequests(page);
 await home(page);
 await page.locator('#start-benchmark').click();
 await expectFocusedLake(page, 'benchmark-0-approach');
 const journey = await savedJourney(page), before = await snapshot(request, journey);
 expect(before.signals).toBe(0);
 expect(before.corridor.optics.restored).toBe(false);
 expect(before.corridor.bridges).toEqual([false, false]);
 expect(before.corridor.seals).toEqual([false, false, false]);

 // The ordinary route menu is enough; optional camp exploration stays closed.
 await routeMenu(page);
 await expect(page.locator('[data-lake-route="benchmark"]')).toHaveAttribute('aria-pressed', 'true');
 await page.locator('#lake-route-nodes > summary').click();
 await expect(page.locator('#lake-route-nodes li')).toHaveCount(3);
 await expect(page.locator('#lake-route-nodes li').first()).toHaveAttribute('data-unlocked', 'true');
 await expect(page.locator('#lake-route-nodes li').nth(1)).toHaveAttribute('data-unlocked', 'false');
 await page.locator('[data-lake-route="harbor"]').click();
 await expect(page.locator('#lake-menu')).toBeHidden();
 await expect(page.locator('#lake-guide')).not.toHaveAttribute('data-guide-state', /^benchmark-/);
 await choose(page, 'benchmark');
 await expectFocusedLake(page, 'benchmark-0-approach');
 const selected = await snapshot(request, journey);
 expect(selected.signals).toBe(0);
 expect(selected.corridor.seq).toBe(before.corridor.seq);
 expect(selected.corridor.bridges).toEqual([false, false]);
 expect(sent).toEqual({ launches: [], actions: [] });
 await page.screenshot({ path: 'test-results/benchmark-route-mobile.png', fullPage: true });

 // Navigation stops beside the actual gate; a second, explicit click enters ARC.
 await page.locator('#lake-guide-action').click();
 await expectFocusedLake(page, 'benchmark-0-ready');
 await expect(page.locator('#lake-guide-action')).toHaveText('展开原生挑战');
 expect(sent.launches).toHaveLength(0);
 await page.locator('#lake-guide-action').click();
 await expect(page.locator('#corridor-fieldwork #arc-board')).toBeVisible();
 await expect(page.locator('#arc-action-count')).toHaveText('0 / 500');
 await expect(page.locator('#arc-optional-tools')).not.toHaveAttribute('open');
 await expect(page.locator('#echo-aim')).toBeHidden();
 const nativeLayout=()=>page.evaluate(() => {
  const problems = [];
  for (const selector of ['#arc-board', '.arcade-inputs']) {
   const element = document.querySelector(selector), rect = element?.getBoundingClientRect();
   if (!rect || rect.width <= 0 || rect.height <= 0) problems.push(`${selector} is not visible`);
   else if (rect.left < -1 || rect.top < -1 || rect.right > innerWidth + 1 || rect.bottom > innerHeight + 1) problems.push(`${selector} escapes the mobile viewport`);
  }
  for (const selector of ['.corridor-shell', '.arcade-embedded']) {
   const element = document.querySelector(selector);
   if (element && element.scrollWidth > element.clientWidth + 1) problems.push(`${selector} has horizontal overflow`);
  }
  return problems;
 });
 await expect.poll(nativeLayout).toEqual([]);
 await page.screenshot({ path: 'test-results/benchmark-native-mobile.png', fullPage: true });
 for(const viewport of [{width:844,height:390},{width:1440,height:900}]){
  await page.setViewportSize(viewport);await page.evaluate(()=>window.scrollTo(0,0));
  await expect.poll(nativeLayout).toEqual([]);
  await page.screenshot({path:`test-results/benchmark-native-${viewport.width}.png`});
 }
 await page.setViewportSize({width:390,height:844});
 expect(sent.launches).toHaveLength(1);
 expect(sent.launches[0]).toMatchObject({ journey_id: journey.id, game_id: before.nodes[0].game_id });
 const runs = await savedNative(page, journey);expect(runs).toHaveLength(1);
 const saved = runs[0], initial = await nativeRun(request, saved);
 expect(initial.actions).toBe(0);expect(initial.signal_recovered).toBe(false);
 const initialFrame = await page.locator('#arc-board').evaluate(canvas => canvas.toDataURL());
 await page.locator('[data-arc-action="ACTION4"]').click();
 await expect(page.locator('#arc-action-count')).toHaveText('1 / 500');
 await expect(page.locator('[data-arc-action="ACTION4"]')).toBeEnabled();
 const afterFrame = await page.locator('#arc-board').evaluate(canvas => canvas.toDataURL());
 expect(afterFrame).not.toBe(initialFrame);
 expect(sent.actions).toHaveLength(1);
 const acted = await nativeRun(request, saved);
 expect(acted.actions).toBe(1);expect(acted.seq).toBe(initial.seq + 1);
 expect(acted.observation.levels_completed).toBe(0);
 expect(acted.signal_recovered).toBe(false);

 await page.locator('#arc-close').click();
 await expect(page.locator('#corridor-fieldwork #arc-board')).toHaveCount(0);
 await expectFocusedLake(page, 'benchmark-0-ready');
 await choose(page, 'harbor');
 await choose(page, 'benchmark');
 expect((await nativeRun(request, saved)).actions).toBe(1);
 expect((await snapshot(request, journey)).signals).toBe(0);
 expect(sent.actions).toHaveLength(1);expect(sent.launches).toHaveLength(1);

 // Re-enter through the regular lake button so the saved task, rather than the
 // benchmark shortcut, must restore the route choice after a browser reload.
 await page.reload();
 await expect(page.locator('#connection')).toHaveText('本地核心已连接');
 await page.locator('#start-lake').click();
 await expectFocusedLake(page, 'benchmark-0-ready');
 expect((await savedJourney(page)).id).toBe(journey.id);
 await page.locator('#lake-guide-action').click();
 await expect(page.locator('#arc-action-count')).toHaveText('1 / 500');
 expect(await page.locator('#arc-board').evaluate(canvas => canvas.toDataURL())).toBe(afterFrame);
 const restored = await savedNative(page, journey);
 expect(restored.map(run => run.id)).toEqual([saved.id]);
 expect(sent.launches).toHaveLength(1);expect(sent.actions).toHaveLength(1);
 // A new action proves the restored run is playable, not a static saved frame.
 await page.locator('[data-arc-action="ACTION3"]').click();
 await expect(page.locator('#arc-action-count')).toHaveText('2 / 500');
 expect((await nativeRun(request, saved)).actions).toBe(2);
 await page.locator('#arc-close').click();
 await expectFocusedLake(page, 'benchmark-0-ready');
 const final = await snapshot(request, journey);
 expect(final.signals).toBe(0);expect(final.corridor.bridges).toEqual([false, false]);
 expect(final.corridor.optics.restored).toBe(false);
 expect(final.corridor.seals).toEqual([false, false, false]);
 expect(errors).toEqual([]);
});

test('The unfinished harbor prologue can select the native route from its task menu without repairing the lamp', async ({ page, request }) => {
 const sent = observeNativeRequests(page);
 await home(page);await page.locator('#start-lake').click();
 await expectLiveWorld(page.locator('#corridor-map'));
 await expect(page.locator('#lake-guide')).not.toHaveAttribute('data-guide-state', /^benchmark-/);
 const journey = await savedJourney(page), before = await snapshot(request, journey);
 expect(before.corridor.optics.restored).toBe(false);
 await choose(page, 'benchmark');
 await expectFocusedLake(page, 'benchmark-0-approach');
 expect(await page.evaluate(id => localStorage.getItem(`geb.lake.route.${id}`), journey.id)).toBe('benchmark');
 await page.locator('#lake-guide-action').click();
 await expectFocusedLake(page, 'benchmark-0-ready');
 const after = await snapshot(request, journey);
 expect(after.corridor.optics).toEqual(before.corridor.optics);
 expect(after.signals).toBe(0);expect(after.corridor.bridges).toEqual([false, false]);
 expect(after.corridor.seals).toEqual([false, false, false]);
 expect(sent).toEqual({ launches: [], actions: [] });
 const gate = after.corridor.entities.find(entity => entity.id === 'gate-0');
 expect(Math.hypot(after.corridor.player.x - gate.position.x, after.corridor.player.y - gate.position.y)).toBeLessThanOrEqual(1.05);
});

test('Completing the first native level through visible controls restores its real signal and opens the next island', async ({ page, request }) => {
 test.setTimeout(120000);
 const errors = [];page.on('pageerror', error => errors.push(error.message));
 const sent = observeNativeRequests(page);
 await home(page);await page.locator('#start-benchmark').click();
 await expectFocusedLake(page, 'benchmark-0-approach');
 const journey = await savedJourney(page);
 await page.locator('#lake-guide-action').click();
 await expectFocusedLake(page, 'benchmark-0-ready');
 await page.locator('#lake-guide-action').click();
 await expect(page.locator('#arc-action-count')).toHaveText('0 / 500');
 const [saved] = await savedNative(page, journey);
 expect(saved.game_id).toBe('ls20-9607627b');

 // Observed and verified by playing only public frames of the pinned native
 // environment: visit the visible white rotation pad, then reach the matching
 // blue doorway. This is a regression fixture, never guidance sent to players.
 const firstLevel = '3331111444111'.split('').map(direction => `ACTION${direction}`);
 for (const [index, action] of firstLevel.entries()) {
  await page.locator(`[data-arc-action="${action}"]`).click();
  await expect(page.locator('#arc-action-count')).toHaveText(`${index + 1} / 500`);
  await expect(page.locator(`[data-arc-action="${action}"]`)).toBeEnabled();
 }
 const completed = await nativeRun(request, saved);
 expect(completed.actions).toBe(firstLevel.length);
 expect(completed.observation.levels_completed).toBe(1);
 expect(completed.signal_recovered).toBe(true);
 expect(sent.actions.map(body => body.action.name)).toEqual(firstLevel);
 const replayResponse = await request.get(`${runUrl(saved)}/replay`, { headers: auth(saved) });
 expect(replayResponse.status()).toBe(200);
 const replay = await replayResponse.json();
 expect(replay.integrity).toBe('sha256-chain-valid');
 expect(replay.frames.slice(1).map(frame => frame.action.name)).toEqual(firstLevel);
 const recovered = await snapshot(request, journey);
 expect(recovered.signals).toBe(1);
 expect(recovered.corridor.bridges).toEqual([true, false]);
 expect(recovered.nodes[0]).toMatchObject({ recovered: true, mastered: false, evidence_run_id: saved.id });
 expect(recovered.nodes[1]).toMatchObject({ unlocked: true, recovered: false });
 expect(recovered.corridor.optics.restored).toBe(false);
 expect(recovered.corridor.seals).toEqual([false, false, false]);

 await page.locator('#arc-close').click();
 await expectFocusedLake(page, /^benchmark-1-(approach|ready)$/);
 await expect(page.locator('#lake-guide-title')).toContainText(recovered.nodes[1].title);
 await routeMenu(page);
 await expect(page.locator('[data-lake-route="benchmark"]')).toContainText('信标 1 / 3');
 await page.locator('#lake-route-nodes > summary').click();
 await expect(page.locator('#lake-route-nodes li').first()).toHaveAttribute('data-recovered', 'true');
 await expect(page.locator('#lake-route-nodes li').first()).toHaveAttribute('data-mastered', 'false');
 await expect(page.locator('#lake-route-nodes li').nth(1)).toHaveAttribute('data-unlocked', 'true');
 await page.locator('#lake-menu-continue').click();
 await page.screenshot({ path: 'test-results/benchmark-first-bridge.png', fullPage: true });
 // The bridge must lead somewhere playable, and revisiting a recovered node
 // must resume its own native run rather than force the next unfinished one.
 await page.locator('#lake-guide-action').click();
 await expectFocusedLake(page,'benchmark-1-ready');
 const arrived=await snapshot(request,journey),gate=arrived.corridor.entities.find(e=>e.id==='gate-1');
 expect(Math.hypot(arrived.corridor.player.x-gate.position.x,arrived.corridor.player.y-gate.position.y)).toBeLessThanOrEqual(1.05);
 await page.locator('#lake-guide-action').click();
 await expect(page.locator('#arc-native-identity')).toContainText(arrived.nodes[1].game_id);
 await expect(page.locator('#arc-action-count')).toHaveText('0 / 500');
 await page.locator('#arc-close').click();await routeMenu(page);
 if(!await page.locator('#lake-route-nodes').evaluate(el=>el.open))await page.locator('#lake-route-nodes > summary').click();
 await expect(page.locator('[data-lake-node="2"]')).toBeDisabled();
 await page.locator('[data-lake-node="0"]').click();
 await expectFocusedLake(page,'benchmark-0-approach');
 await page.locator('#lake-guide-action').click();
 await expectFocusedLake(page,'benchmark-0-ready');
 await page.reload();await expect(page.locator('#connection')).toHaveText('本地核心已连接');await page.locator('#start-lake').click();
 await expectFocusedLake(page,'benchmark-0-ready');
 await page.locator('#lake-guide-action').click();
 await expect(page.locator('#arc-native-identity')).toContainText(saved.game_id);
 await expect(page.locator('#arc-action-count')).toHaveText('13 / 500');
 expect((await nativeRun(request,saved)).run_id).toBe(saved.id);
 expect((await snapshot(request,journey)).signals).toBe(1);
 expect(sent.launches).toHaveLength(2);expect(errors).toEqual([]);
});

test('Pausing a delayed gate interaction and choosing harbor prevents a late native launch', async ({ page, request }) => {
 test.setTimeout(90000);
 const sent = observeNativeRequests(page);
 await home(page);await page.locator('#start-benchmark').click();
 await expectFocusedLake(page, 'benchmark-0-approach');
 const journey = await savedJourney(page);
 await page.locator('#lake-guide-action').click();
 await expectFocusedLake(page, 'benchmark-0-ready');

 let releaseGate, delayed = false, held = false, receivedMessage = '';
 const release = new Promise(resolve => { releaseGate = resolve; });
 await page.route('**/arc3/journeys/*/corridor/actions', async route => {
  const action = route.request().postDataJSON()?.action;
  if (!delayed && action?.type === 'interact' && action.entity_id === 'gate-0') {
   delayed = true;
   // The real server accepts the interaction; only delivery is delayed. No
   // state, reward or native observation is replaced with a fabricated value.
   const upstream = await route.fetch();
   expect(upstream.status()).toBe(200);
   receivedMessage = (await upstream.json()).message;held = true;
   await release;
   await route.fulfill({ response: upstream });
  } else await route.continue();
 });
 try {
  await page.locator('#lake-guide-action').click();
  await expect.poll(() => held).toBe(true);
  await choose(page, 'harbor');
  await expect(page.locator('#lake-guide')).not.toHaveAttribute('data-guide-state', /^benchmark-/);
  expect(sent.launches).toHaveLength(0);
  releaseGate();
  // This notice is written by the actual completed request, so subsequent
  // assertions cannot pass merely because the held response is still pending.
  await expect(page.locator('#corridor-notice')).toHaveText(receivedMessage);
  await expect(page.locator('#lake-guide')).not.toHaveAttribute('data-guide-state', /^benchmark-/);
  await expect(page.locator('.corridor-shell')).not.toHaveClass(/surveying/);
  await expect(page.locator('#corridor-fieldwork #arc-board')).toHaveCount(0);
  expect(await page.evaluate(id => localStorage.getItem(`geb.lake.route.${id}`), journey.id)).toBe('harbor');
  expect(await savedNative(page, journey)).toEqual([]);
  expect(sent).toEqual({ launches: [], actions: [] });
  expect((await snapshot(request, journey)).signals).toBe(0);

  await choose(page, 'benchmark');
  await expectFocusedLake(page, 'benchmark-0-ready');
  await page.locator('#lake-guide-action').click();
  await expect(page.locator('#corridor-fieldwork #arc-board')).toBeVisible();
  await expect(page.locator('#arc-action-count')).toHaveText('0 / 500');
  expect(sent.launches).toHaveLength(1);expect(sent.actions).toHaveLength(0);
 } finally {
  releaseGate();
 }
});
