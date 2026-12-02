import { test, expect } from '@playwright/test';

// These regressions exercise the optional camp and ARC routes; the new opening has its own suite.
test.beforeEach(async ({page}) => {
 await page.addInitScript(() => localStorage.setItem('geb.lake.explore', 'true'));
});

const auth = value => ({ Authorization: `Bearer ${value.token}` });
const journeyUrl = value => `/api/v1/arc3/journeys/${value.id}`;
const runUrl = value => `/api/v1/arc3/runs/${value.run.run_id}`;
const crop = (run, x = 32, y = 40) => run.observation.frame.at(-1).slice(y, y + 8).map(row => row.slice(x, x + 8));

test.beforeEach(async ({ request }) => {
  const health = await (await request.get('/api/v1/health')).json();
  test.skip(!health.arc3_ready, 'Install the official offline ARC environments to test the two-step voyage.');
});

async function trial(request) {
  const response = await request.post('/api/v1/arc3/trials');
  expect(response.status()).toBe(200);
  return response.json();
}

async function snapshot(request, journey) {
  const response = await request.get(journeyUrl(journey), { headers: auth(journey) });
  expect(response.status()).toBe(200);
  return response.json();
}

async function worldAction(request, journey, action) {
  const state = await snapshot(request, journey);
  const response = await request.post(`${journeyUrl(journey)}/corridor/actions`, {
    headers: auth(journey), data: { observation_seq: state.corridor.seq, action },
  });
  expect(response.status()).toBe(200);
  return response.json();
}

async function launch(request, journey) {
  for (let step = 0; step < 3; step++) await worldAction(request, journey, { type: 'move', dx: 1, dy: 0 });
  const response = await request.post('/api/v1/arc3/runs', {
    headers: auth(journey), data: { journey_id: journey.id, game_id: journey.state.nodes[0].game_id },
  });
  expect(response.status()).toBe(200);
  return response.json();
}

function startBody(run, seq, route = 'return', x = 32, y = 40) {
  return { type: 'voyage_start', run_id: run.run.run_id, observation_seq: seq, route, x, y };
}

async function voyage(request, journey, body) {
  return request.post(`${journeyUrl(journey)}/echo-hunt`, { headers: auth(journey), data: body });
}

async function native(request, run, seq, name, key = crypto.randomUUID()) {
  const response = await request.post(`${runUrl(run)}/actions`, {
    headers: { ...auth(run), 'Idempotency-Key': key }, data: { observation_seq: seq, action: { name } },
  });
  expect(response.status()).toBe(200);
  return response.json();
}

test('Both voyages use real consecutive native frames and finish with different, idempotent shore endings', async ({ request }) => {
  const endings = [];
  // Verified against public frames of the pinned ls20 environment. These small
  // observations do not solve a native level and deliberately avoid its HUD.
  for (const path of [
    { route: 'return', actions: ['ACTION4', 'ACTION3'], ending: 'harbor' },
    { route: 'steady', actions: ['ACTION2', 'ACTION4'], ending: 'faraway' },
  ]) {
    const journey = await trial(request), run = await launch(request, journey);
    const response = await voyage(request, journey, startBody(run, 0, path.route));
    expect(response.status()).toBe(200);
    const started = await response.json();
    expect(started.echo_hunt.voyage).toMatchObject({ status: 'sailing', route: path.route, run_id: run.run.run_id, step: 0, x: 32, y: 40, attempts: 1 });
    expect((await voyage(request, journey, { type: 'voyage_end', ending: path.ending })).status()).toBe(422);
    expect(await (await request.get(runUrl(run), { headers: auth(run) })).json()).toEqual(run.run);

    const key = crypto.randomUUID();
    const first = await native(request, run, 0, path.actions[0], key);
    const midway = await snapshot(request, journey);
    expect(midway.echo_hunt.voyage).toMatchObject({ status: 'sailing', step: 1, attempts: 1 });
    if (path.route === 'return') expect(crop(first)).not.toEqual(crop(run.run));
    else expect(crop(first)).toEqual(crop(run.run));
    // An HTTP retry of step one must not become the second step of the story.
    expect(await native(request, run, 0, path.actions[0], key)).toEqual(first);
    expect((await snapshot(request, journey)).echo_hunt.voyage).toEqual(midway.echo_hunt.voyage);

    const second = await native(request, run, first.seq, path.actions[1]);
    if (path.route === 'return') expect(crop(second)).toEqual(crop(run.run));
    else expect(crop(second)).not.toEqual(crop(first));
    const ready = await snapshot(request, journey);
    expect(ready.echo_hunt.voyage).toMatchObject({ status: 'ready', step: 2, ending: null });
    expect(ready.signals).toBe(0);
    expect(ready.corridor.bridges).toEqual([false, false]);
    expect(ready.echo_hunt.catches).toEqual([]);
    expect(second.actions).toBe(2);
    expect(second.observation.levels_completed).toBe(0);
    expect(JSON.stringify(ready.echo_hunt.voyage)).not.toContain(run.token);
    expect(JSON.stringify(ready.echo_hunt.voyage)).not.toContain(journey.token);
    await request.get(`${runUrl(run)}/replay`, { headers: auth(run) });
    expect((await snapshot(request, journey)).echo_hunt.voyage).toEqual(ready.echo_hunt.voyage);

    // Returning is a real location requirement, not a client-reported outcome.
    for (let step = 0; step < 3; step++) await worldAction(request, journey, { type: 'move', dx: -1, dy: 0 });
    expect((await voyage(request, journey, { type: 'voyage_end', ending: path.ending })).status()).toBe(422);
    await worldAction(request, journey, { type: 'move', dx: 1, dy: 0 });
    await worldAction(request, journey, { type: 'interact', entity_id: 'seal-0' });
    expect((await voyage(request, journey, { type: 'voyage_end', ending: path.ending })).status()).toBe(422);
    await worldAction(request, journey, { type: 'leave' });
    const ended = await voyage(request, journey, { type: 'voyage_end', ending: path.ending });
    expect(ended.status()).toBe(200);
    const complete = await ended.json();
    expect(complete.echo_hunt.voyage).toMatchObject({ status: 'complete', ending: path.ending, attempts: 1 });
    const again = await voyage(request, journey, { type: 'voyage_end', ending: path.ending });
    expect(again.status()).toBe(200);
    expect((await again.json()).echo_hunt.voyage).toEqual(complete.echo_hunt.voyage);
    expect((await voyage(request, journey, { type: 'voyage_end', ending: path.ending === 'harbor' ? 'faraway' : 'harbor' })).status()).toBe(422);
    expect(await (await request.get(runUrl(run), { headers: auth(run) })).json()).toEqual(second);
    expect(complete.signals).toBe(0);
    endings.push(complete.echo_hunt.voyage.last_message);
  }
  expect(endings[0]).not.toBe(endings[1]);
});

test('A failed voyage can restart, but stale, foreign, reset and stopped actions cannot manufacture its success', async ({ request }) => {
  const journey = await trial(request), foreign = await trial(request), run = await launch(request, journey);
  const endpoint = `${journeyUrl(journey)}/echo-hunt`;
  expect((await request.post(endpoint, { data: startBody(run, 0) })).status()).toBe(403);
  expect((await voyage(request, foreign, startBody(run, 0))).status()).toBe(403);
  const freeResponse = await request.post('/api/v1/arc3/runs', { data: { game_id: run.run.game_id } });
  expect(freeResponse.status()).toBe(200);
  const free = await freeResponse.json();
  expect((await voyage(request, journey, startBody(free, 0))).status()).toBe(403);
  for (const addition of [{ x: 1 }, { y: 64 }, { route: 'teleport' }, { step: 2 }, { status: 'ready' }]) {
    expect([400, 422]).toContain((await voyage(request, journey, { ...startBody(run, 0), ...addition })).status());
  }
  expect((await voyage(request, journey, startBody(run, 1))).status()).toBe(409);
  expect((await voyage(request, journey, startBody(run, 0, 'return', 0, 0))).status()).toBe(200);
  expect((await voyage(request, journey, startBody(run, 0))).status()).toBe(409);
  expect((await voyage(request, journey, { type: 'predict', run_id: run.run.run_id, observation_seq: 0, x: 32, y: 40, expectation: 'change' })).status()).toBe(409);
  let current = await native(request, run, 0, 'ACTION4');
  let state = await snapshot(request, journey);
  expect(state.echo_hunt.voyage).toMatchObject({ status: 'failed', attempts: 1, ending: null });
  expect((await voyage(request, journey, { type: 'voyage_end', ending: 'harbor' })).status()).toBe(422);
  expect((await voyage(request, journey, startBody(run, 0))).status()).toBe(409);
  expect((await voyage(request, journey, startBody(run, current.seq))).status()).toBe(200);
  state = await snapshot(request, journey);
  expect(state.echo_hunt.voyage).toMatchObject({ status: 'sailing', step: 0, attempts: 2 });
  // Begin from the new current picture: left then right restores that picture.
  current = await native(request, run, current.seq, 'ACTION3');
  current = await native(request, run, current.seq, 'ACTION4');
  state = await snapshot(request, journey);
  expect(state.echo_hunt.voyage).toMatchObject({ status: 'ready', attempts: 2 });
  expect(state.signals).toBe(0);
  expect(current.actions).toBe(3);

  // A separate unfinished voyage exercises cancellation without overwriting an ending.
  const cancelledJourney = await trial(request), cancelledRun = await launch(request, cancelledJourney);
  expect((await voyage(request, cancelledJourney, startBody(cancelledRun, 0))).status()).toBe(200);
  const reset = await native(request, cancelledRun, 0, 'RESET');
  expect((await snapshot(request, cancelledJourney)).echo_hunt.voyage.status).toBe('failed');
  expect((await voyage(request, cancelledJourney, startBody(cancelledRun, reset.seq))).status()).toBe(200);
  const firstBeat = await native(request, cancelledRun, reset.seq, 'ACTION4');
  const beforeCancel = await snapshot(request, cancelledJourney);
  expect(beforeCancel.echo_hunt.voyage).toMatchObject({ status: 'sailing', step: 1, attempts: 2 });
  const attempts = beforeCancel.echo_hunt.voyage.attempts;
  expect((await voyage(request, cancelledJourney, { type: 'voyage_cancel' })).status()).toBe(422);
  expect(await snapshot(request, cancelledJourney)).toEqual(beforeCancel);
  const cancelled = await voyage(request, cancelledJourney, { type: 'voyage_cancel', attempts });
  expect(cancelled.status()).toBe(200);
  const cancelledState = await cancelled.json();
  expect(cancelledState.echo_hunt.voyage).toMatchObject({ status: 'idle', step: 0, attempts });
  const repeatedCancel = await voyage(request, cancelledJourney, { type: 'voyage_cancel', attempts });
  expect(repeatedCancel.status()).toBe(200);
  expect((await repeatedCancel.json()).echo_hunt.voyage).toEqual(cancelledState.echo_hunt.voyage);
  expect(await (await request.get(runUrl(cancelledRun), { headers: auth(cancelledRun) })).json()).toEqual(firstBeat);

  // A delayed cancellation from an older tab must not erase a newer voyage.
  expect((await voyage(request, cancelledJourney, startBody(cancelledRun, firstBeat.seq))).status()).toBe(200);
  const restarted = await snapshot(request, cancelledJourney);
  expect(restarted.echo_hunt.voyage).toMatchObject({ status: 'sailing', step: 0, attempts: attempts + 1 });
  expect((await voyage(request, cancelledJourney, { type: 'voyage_cancel', attempts })).status()).toBe(409);
  expect(await snapshot(request, cancelledJourney)).toEqual(restarted);
  const currentCancel = await voyage(request, cancelledJourney, { type: 'voyage_cancel', attempts: attempts + 1 });
  expect(currentCancel.status()).toBe(200);
  expect((await currentCancel.json()).echo_hunt.voyage).toMatchObject({ status: 'idle', step: 0, attempts: attempts + 1 });
  expect(await (await request.get(runUrl(cancelledRun), { headers: auth(cancelledRun) })).json()).toEqual(firstBeat);
  expect((await voyage(request, cancelledJourney, startBody(cancelledRun, firstBeat.seq))).status()).toBe(200);
  const stopped = await request.post(`${runUrl(cancelledRun)}/finish`, { headers: auth(cancelledRun), data: {} });
  expect(stopped.status()).toBe(200);
  const finalRun = await stopped.json();
  const finalState = await snapshot(request, cancelledJourney);
  expect(finalState.echo_hunt.voyage.status).toBe('failed');
  expect(finalState.signals).toBe(0);
  expect(finalState.corridor.bridges).toEqual([false, false]);
  expect((await voyage(request, cancelledJourney, startBody(cancelledRun, finalRun.seq))).status()).toBe(422);
});

for (const path of [
  { width: 1440, route: 'return', actions: ['ACTION4', 'ACTION3'], ending: 'harbor', title: '岸上有了归航灯' },
  { width: 390, route: 'steady', actions: ['ACTION2', 'ACTION4'], ending: 'faraway', title: '你的回信出发了' },
]) test(`A ${path.width}px player sends the ${path.route} signal, resumes midway, and chooses the ${path.ending} ending`, async ({ page, request }) => {
  await page.setViewportSize({ width: path.width, height: path.width === 390 ? 844 : 1050 });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  await page.locator('[data-open-corridor]').click();
  await expect(page.locator('#camp-voyage')).toContainText('雾里，有一只纸船');
  // The shore-story entry also works when the boat is outside the first-person view.
  await page.locator('#voyage-go').click();
  const optional = page.locator('#arc-optional-tools');
  await expect(optional).not.toHaveAttribute('open', '');
  await optional.locator(':scope > summary').click();
  await expect(page.locator('#voyage-panel')).toBeVisible();
  await expect(page.locator('#arc-board')).toBeVisible();
  const journey = await page.evaluate(() => JSON.parse(localStorage.getItem('geb.corridor.trial')));
  const initial = await page.locator('#arc-board').evaluate(canvas => canvas.toDataURL());
  const mobile = path.width === 390;
  await page.locator(mobile ? `[data-voyage-quick="${path.route}"]` : `[data-voyage-route="${path.route}"]`).click();
  await page.locator(mobile ? '[data-voyage-quick="aim"]' : '#voyage-aim').click();
  const box = await page.locator('#arc-board').boundingBox();
  await page.locator('#arc-board').click({ position: { x: box.width * 36 / 64, y: box.height * 44 / 64 } });
  await expect(page.locator('#echo-target')).toHaveAttribute('data-x', '32');
  await expect(page.locator('#echo-target')).toHaveAttribute('data-y', '40');
  expect(await page.locator('#arc-board').evaluate(canvas => canvas.toDataURL())).toBe(initial);
  await expect(page.locator('#arc-action-count')).toHaveText('0 / 500');
  await page.locator(mobile ? '[data-voyage-quick="start"]' : '#voyage-start').click();
  await expect.poll(async () => (await snapshot(request, journey)).echo_hunt.voyage.status).toBe('sailing');
  await page.locator(`[data-arc-action="${path.actions[0]}"]`).click();
  await expect(page.locator('#arc-action-count')).toHaveText('1 / 500');
  await expect.poll(async () => (await snapshot(request, journey)).echo_hunt.voyage.step).toBe(1);
  await expect(page.locator('#voyage-message')).not.toBeEmpty();
  await expect(page.locator('#voyage-ribbon')).toBeHidden();
  if (mobile) {
    const preview = await page.locator('.corridor-map-panel').boundingBox();
    expect(preview.height).toBeLessThan(190);
    await expect(page.locator('.echo-mobile-intro')).toContainText('雾湖来信');
  }
  const saved = await snapshot(request, journey);
  await page.screenshot({ path: `test-results/voyage-step-one-${path.width}.png`, fullPage: true });

  let newerRun;
  if (!mobile) {
    // Both runs and credentials are real. Put the newer run first, as another
    // session can do, without changing either run's native observation or score.
    const response = await request.post('/api/v1/arc3/runs', {
      headers: auth(journey), data: { journey_id: journey.id, game_id: saved.nodes[0].game_id, seed: 0, max_actions: 500 },
    });
    expect(response.status()).toBe(200);
    newerRun = await response.json();
    expect(newerRun.run).toMatchObject({ status: 'RUNNING', actions: 0 });
    expect(newerRun.run.run_id).not.toBe(saved.echo_hunt.voyage.run_id);
    await page.evaluate(({ run, token }) => {
      const sessions = JSON.parse(localStorage.getItem('geb.arc3.runs'));
      sessions.unshift({ journey_id: run.journey_id, id: run.run_id, token, title: run.title, game_id: run.game_id, updated: run.updated, status: run.status });
      localStorage.setItem('geb.arc3.runs', JSON.stringify(sessions));
    }, newerRun);
  }

  // Refresh and close/reopen only restore the existing two-beat task.
  await page.reload();
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  await page.locator('[data-open-corridor]').click();
  await expect(page.locator('#camp-voyage')).toContainText('第一拍');
  expect((await snapshot(request, journey)).echo_hunt.voyage).toEqual(saved.echo_hunt.voyage);
  await page.locator('#voyage-go').click();
  await expect(page.locator('#arc-action-count')).toHaveText('1 / 500');
  await expect(page.locator('#echo-target')).toHaveAttribute('data-x', '32');
  await expect(page.locator('#echo-target')).toHaveAttribute('data-y', '40');
  await page.locator(`[data-arc-action="${path.actions[1]}"]`).click();
  await expect(page.locator('#arc-action-count')).toHaveText('2 / 500');
  await expect.poll(async () => (await snapshot(request, journey)).echo_hunt.voyage.status).toBe('ready');
  await expect(page.locator('#arc-level-count')).toHaveText('0 / 7');
  expect((await snapshot(request, journey)).signals).toBe(0);
  expect(await page.locator('.arcade-embedded').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.screenshot({ path: `test-results/voyage-ready-${path.width}.png`, fullPage: true });
  await page.locator('#voyage-return').click();
  await expect(page.locator('#corridor-map')).toBeVisible();
  await page.locator('#voyage-map-cta').click();
  await expect(page.locator('#corridor-position')).toHaveText('4 : 9');
  if (!mobile) {
    // The server commits; only its response is lost. Recovery must show the saved ending.
    await page.route('**/echo-hunt', async route => {
      if (route.request().postDataJSON()?.type !== 'voyage_end') return route.continue();
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      await route.abort('failed');
    });
  }
  await page.locator(`[data-voyage-ending="${path.ending}"]`).click();
  await expect(page.locator('#camp-voyage')).toContainText(path.title);
  await expect(page.locator('#camp-voyage h2')).toBeFocused();
  const complete = await snapshot(request, journey);
  expect(complete.echo_hunt.voyage).toMatchObject({ status: 'complete', route: path.route, ending: path.ending, step: 2, attempts: 1 });
  expect(complete.signals).toBe(0);
  expect(complete.corridor.bridges).toEqual([false, false]);
  expect(complete.echo_hunt.catches).toEqual([]);
  const localRun = await page.evaluate(id => JSON.parse(localStorage.getItem('geb.arc3.runs')).find(run => run.id === id), saved.echo_hunt.voyage.run_id);
  const nativeRun = await (await request.get(`/api/v1/arc3/runs/${localRun.id}`, { headers: auth(localRun) })).json();
  expect(nativeRun.actions).toBe(2);
  expect(nativeRun.observation.levels_completed).toBe(0);
  if (newerRun) expect(await (await request.get(runUrl(newerRun), { headers: auth(newerRun) })).json()).toEqual(newerRun.run);
  await page.screenshot({ path: `test-results/voyage-ending-${path.ending}-${path.width}.png`, fullPage: true });
  await page.reload();
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  await page.locator('[data-open-corridor]').click();
  await expect(page.locator('#camp-voyage')).toContainText(path.title);
  await expect(page.locator('[data-voyage-ending]')).toHaveCount(0);
  expect((await snapshot(request, journey)).echo_hunt.voyage).toEqual(complete.echo_hunt.voyage);
  expect(await page.locator('.corridor-shell').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await expect(page.locator('#camp-voyage')).toContainText('装置里的一关');
  await page.locator('#voyage-next-echo').click();
  await expect(page.locator('#arc-board')).toBeVisible();
  await expect(page.locator('#arc-action-count')).toHaveText('2 / 500');
  await expect(page.locator('#arc-level-count')).toHaveText('0 / 7');
  expect((await snapshot(request, journey)).echo_hunt.voyage).toEqual(complete.echo_hunt.voyage);
  expect(await (await request.get(`/api/v1/arc3/runs/${localRun.id}`, { headers: auth(localRun) })).json()).toEqual(nativeRun);
  if (newerRun) expect(await (await request.get(runUrl(newerRun), { headers: auth(newerRun) })).json()).toEqual(newerRun.run);
  expect(errors).toEqual([]);
});

test('Native keyboard play resumes after comparison while summaries and the replay slider retain their own keys', async ({ page, request }) => {
  const nativeRequests = [];
  page.on('request', req => {
    if (req.method() === 'POST' && /\/arc3\/runs\/[^/]+\/actions$/.test(req.url())) nativeRequests.push(req.postDataJSON().action);
  });
  await page.goto('/');
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  await page.locator('[data-open-corridor]').click();
  await page.locator('#voyage-go').click();
  await expect(page.locator('#arc-board')).toBeVisible();

  const tools = page.locator('#arc-field-tools'), summary = tools.locator(':scope > summary');
  await expect(tools).not.toHaveAttribute('open', '');
  await summary.focus();
  await page.keyboard.press('Space');
  await expect(tools).toHaveAttribute('open', '');
  await expect(summary).toBeFocused();
  await page.keyboard.press('Space');
  await expect(tools).not.toHaveAttribute('open', '');
  await expect(summary).toBeFocused();
  expect(nativeRequests).toEqual([]);
  await expect(page.locator('#arc-action-count')).toHaveText('0 / 500');

  await page.locator('#arc-board').focus();
  // Synthetic dispatch exercises the game listener without opening the
  // browser's Save dialog. Ctrl+S must not turn its S into native ACTION2.
  const shortcutPrevented = await page.locator('#arc-board').evaluate(canvas => {
    const event = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true });
    canvas.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(shortcutPrevented).toBe(false);
  expect(nativeRequests).toEqual([]);
  await expect(page.locator('#arc-action-count')).toHaveText('0 / 500');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#arc-action-count')).toHaveText('1 / 500');
  await page.locator('[data-arc-view="before"]').click();
  await expect(page.locator('[data-arc-view="before"]')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('ArrowLeft');
  expect(nativeRequests).toEqual([{ name: 'ACTION4' }]);
  await page.locator('[data-arc-view="now"]').click();
  // Do not focus the canvas here: returning to the live view must itself make
  // the next directional key usable without an extra, undiscoverable click.
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#arc-action-count')).toHaveText('2 / 500');
  expect(nativeRequests).toEqual([{ name: 'ACTION4' }, { name: 'ACTION3' }]);

  const run = await page.evaluate(() => JSON.parse(localStorage.getItem('geb.arc3.runs'))[0]);
  const beforeReplay = await (await request.get(`/api/v1/arc3/runs/${run.id}`, { headers: auth(run) })).json();
  await page.locator('#arc-replay').click();
  const timeline = page.locator('#arc-timeline');
  await expect(timeline).toHaveValue('0');
  await timeline.focus();
  for (const [key, value] of [['ArrowRight', '1'], ['ArrowRight', '2'], ['ArrowLeft', '1']]) {
    await page.keyboard.press(key);
    await expect(timeline).toHaveValue(value);
    await expect(timeline).toBeFocused();
  }
  expect(nativeRequests).toHaveLength(2);
  expect(await (await request.get(`/api/v1/arc3/runs/${run.id}`, { headers: auth(run) })).json()).toEqual(beforeReplay);
});
