import { test, expect } from '@playwright/test';

// These regressions exercise the optional camp and ARC routes; the new opening has its own suite.
test.beforeEach(async ({page}) => {
 await page.addInitScript(() => localStorage.setItem('geb.lake.explore', 'true'));
});

const auth = session => ({ Authorization: `Bearer ${session.token}` });
const journeyUrl = session => `/api/v1/arc3/journeys/${session.id}`;
const runUrl = run => `/api/v1/arc3/runs/${run.run.run_id}`;
const lastFrame = run => run.observation.frame.at(-1);

test.beforeEach(async ({ request }) => {
  const health = await (await request.get('/api/v1/health')).json();
  test.skip(!health.arc3_ready, 'Install the official offline ARC environments to test native prediction play.');
});

async function trial(request) {
  const response = await request.post('/api/v1/arc3/trials');
  expect(response.status()).toBe(200);
  return response.json();
}

async function launch(request, journey) {
  for (let seq = 0; seq < 3; seq++) {
    const response = await request.post(`${journeyUrl(journey)}/corridor/actions`, {
      headers: auth(journey), data: { observation_seq: seq, action: { type: 'move', dx: 1, dy: 0 } },
    });
    expect(response.status()).toBe(200);
  }
  const response = await request.post('/api/v1/arc3/runs', {
    headers: auth(journey), data: { journey_id: journey.id, game_id: journey.state.nodes[0].game_id },
  });
  expect(response.status()).toBe(200);
  return response.json();
}

async function snapshot(request, journey) {
  const response = await request.get(journeyUrl(journey), { headers: auth(journey) });
  expect(response.status()).toBe(200);
  return response.json();
}

function predict(run, seq, x, y, expectation) {
  return { type: 'predict', run_id: run.run.run_id, observation_seq: seq, x, y, expectation };
}

async function hunt(request, journey, body) {
  return request.post(`${journeyUrl(journey)}/echo-hunt`, { headers: auth(journey), data: body });
}

async function native(request, run, seq, name, key = crypto.randomUUID()) {
  return request.post(`${runUrl(run)}/actions`, {
    headers: { ...auth(run), 'Idempotency-Key': key },
    data: { observation_seq: seq, action: { name } },
  });
}

function changedIn(before, after, x, y) {
  const first = lastFrame(before), last = lastFrame(after);
  let count = 0;
  for (let row = y; row < y + 8; row++) for (let column = x; column < x + 8; column++) {
    if (first[row][column] !== last[row][column]) count++;
  }
  return count;
}

test('A prediction settles once from the next native transition and three different echoes awaken a companion', async ({ request }) => {
  const journey = await trial(request), run = await launch(request, journey);
  let current = run.run;
  const steps = [
    { x: 32, y: 40, expectation: 'change', name: 'ACTION4', slot: 'change' },
    { x: 0, y: 0, expectation: 'change', name: 'ACTION4', slot: null },
    { x: 0, y: 0, expectation: 'still', name: 'ACTION3', slot: 'still' },
    { x: 40, y: 40, expectation: 'change', name: 'ACTION3', slot: 'wander' },
  ];
  const catches = [];
  for (const step of steps) {
    const armed = await hunt(request, journey, predict(run, current.seq, step.x, step.y, step.expectation));
    expect(armed.status()).toBe(200);
    const pending = (await armed.json()).echo_hunt;
    expect(pending.pending).toMatchObject({ run_id: run.run.run_id, observation_seq: current.seq, x: step.x, y: step.y, expectation: step.expectation });
    expect(pending.catches.map(catch_ => catch_.slot)).toEqual(catches);
    expect(await (await request.get(runUrl(run), { headers: auth(run) })).json()).toEqual(current);

    const key = crypto.randomUUID(), previous = current;
    const response = await native(request, run, current.seq, step.name, key);
    expect(response.status()).toBe(200);
    current = await response.json();
    const state = await snapshot(request, journey), result = state.echo_hunt.last_result;
    expect(result.changed_pixels).toBe(changedIn(previous, current, step.x, step.y));
    expect(result).toMatchObject({ run_id: run.run.run_id, seq: current.seq, x: step.x, y: step.y, expectation: step.expectation, cancelled: false, matched: step.slot !== null, new_catch: step.slot });
    if (step.slot) catches.push(step.slot);
    expect(state.echo_hunt.pending).toBeNull();
    expect(state.echo_hunt.catches.map(catch_ => catch_.slot)).toEqual(catches);
    if (!step.slot) expect(state.echo_hunt.streak).toBe(0);
    expect(state.signals).toBe(0);
    expect(state.corridor.bridges).toEqual([false, false]);
    expect(current.actions).toBe(previous.actions + 1);
    expect(current.observation.levels_completed).toBe(0);

    // Retrying an already committed native request cannot recapture its light.
    const duplicate = await native(request, run, previous.seq, step.name, key);
    expect(duplicate.status()).toBe(200);
    expect(await duplicate.json()).toEqual(current);
    expect((await snapshot(request, journey)).echo_hunt).toEqual(state.echo_hunt);
  }
  const complete = await snapshot(request, journey);
  expect(complete.echo_hunt.companion).toBe(true);
  expect(complete.echo_hunt.name).toBe('小满');
  expect(complete.echo_hunt.best_streak).toBe(2);
  expect(JSON.stringify(complete.echo_hunt)).not.toContain(run.token);
  expect(JSON.stringify(complete.echo_hunt)).not.toContain(journey.token);
  expect((await hunt(request, journey, { type: 'name', name: '字'.repeat(13) })).status()).toBe(422);
  const named = await hunt(request, journey, { type: 'name', name: '  小萤  ' });
  expect(named.status()).toBe(200);
  expect((await named.json()).echo_hunt.name).toBe('小萤');
  expect((await snapshot(request, journey)).echo_hunt.name).toBe('小萤');
  expect(await (await request.get(runUrl(run), { headers: auth(run) })).json()).toEqual(current);
});

test('Quiet corners cannot fill all bottles, repeated regions do not create new catches, and reset or finish withdraws a prediction', async ({ request }) => {
  const journey = await trial(request), run = await launch(request, journey);
  let current = run.run;
  for (const [x, y, expectation, action] of [[0, 0, 'still', 'ACTION4'], [0, 8, 'still', 'ACTION3'], [32, 40, 'change', 'ACTION4'], [32, 40, 'change', 'ACTION3']]) {
    expect((await hunt(request, journey, predict(run, current.seq, x, y, expectation))).status()).toBe(200);
    const response = await native(request, run, current.seq, action);
    expect(response.status()).toBe(200); current = await response.json();
    expect((await snapshot(request, journey)).echo_hunt.last_result.matched).toBe(true);
  }
  const collected = (await snapshot(request, journey)).echo_hunt;
  expect(collected.catches.map(catch_ => catch_.slot).sort()).toEqual(['change', 'still']);
  expect(collected.companion).toBe(false);

  expect((await hunt(request, journey, predict(run, current.seq, 40, 40, 'change'))).status()).toBe(200);
  const reset = await native(request, run, current.seq, 'RESET');
  expect(reset.status()).toBe(200); current = await reset.json();
  let state = await snapshot(request, journey);
  expect(state.echo_hunt.pending).toBeNull();
  expect(state.echo_hunt.last_result.cancelled).toBe(true);
  expect(state.echo_hunt.catches).toEqual(collected.catches);
  expect(current.resets).toBe(1);

  expect((await hunt(request, journey, predict(run, current.seq, 40, 40, 'change'))).status()).toBe(200);
  const cancelled = await hunt(request, journey, { type: 'cancel' });
  expect(cancelled.status()).toBe(200);
  expect((await cancelled.json()).echo_hunt.pending).toBeNull();
  expect(await (await request.get(runUrl(run), { headers: auth(run) })).json()).toEqual(current);

  expect((await hunt(request, journey, predict(run, current.seq, 40, 40, 'change'))).status()).toBe(200);
  const stopped = await request.post(`${runUrl(run)}/finish`, { headers: auth(run), data: {} });
  expect(stopped.status()).toBe(200); current = await stopped.json();
  state = await snapshot(request, journey);
  expect(state.echo_hunt.pending).toBeNull();
  expect(state.echo_hunt.last_result.cancelled).toBe(true);
  expect(state.echo_hunt.catches).toEqual(collected.catches);
  expect((await hunt(request, journey, predict(run, current.seq, 40, 40, 'change'))).status()).toBe(422);
  await request.get(`${runUrl(run)}/replay`, { headers: auth(run) });
  expect((await snapshot(request, journey)).echo_hunt).toEqual(state.echo_hunt);
});

test('Players cannot predict after the fact, access foreign runs, or submit their own result', async ({ request }) => {
  const journey = await trial(request), foreign = await trial(request), run = await launch(request, journey);
  const endpoint = `${journeyUrl(journey)}/echo-hunt`;
  const prediction = predict(run, 0, 32, 40, 'change');
  expect((await request.post(endpoint, { data: prediction })).status()).toBe(403);
  expect((await hunt(request, foreign, prediction)).status()).toBe(403);
  expect((await hunt(request, journey, { type: 'name', name: '未获得的灯灵' })).status()).toBe(422);
  for (const extra of [
    { x: 1 }, { y: 64 }, { x: -8 }, { expectation: 'win' },
    { matched: true }, { changed_pixels: 3 }, { catches: [{ slot: 'wander' }] },
  ]) {
    expect([400, 422]).toContain((await hunt(request, journey, { ...prediction, ...extra })).status());
  }
  const response = await native(request, run, 0, 'ACTION4');
  expect(response.status()).toBe(200);
  const current = await response.json();
  for (const seq of [0, current.seq + 1]) {
    expect([409, 422]).toContain((await hunt(request, journey, { ...prediction, observation_seq: seq })).status());
  }
  const freeResponse = await request.post('/api/v1/arc3/runs', { data: { game_id: run.run.game_id } });
  expect(freeResponse.status()).toBe(200);
  const free = await freeResponse.json();
  expect((await hunt(request, journey, predict(free, 0, 32, 40, 'change'))).status()).toBe(403);
  const state = await snapshot(request, journey);
  expect(state.echo_hunt.pending).toBeNull();
  expect(state.echo_hunt.catches).toEqual([]);
  expect(state.signals).toBe(0);
});

async function enter(page) {
  await page.goto('/');
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  await page.locator('[data-open-corridor]').click();
  await page.locator('[data-corridor-target="gate-0"]').click();
  await expect(page.locator('#arc-board')).toBeVisible();
  const optional = page.locator('#arc-optional-tools');
  await expect(optional).not.toHaveAttribute('open', '');
  await optional.locator(':scope > summary').click();
  await expect(optional).toHaveAttribute('open', '');
  await expect(page.locator('#echo-spirit')).toBeVisible();
}

async function selectWindow(page, x, y, quick = false) {
  await page.locator(quick ? '[data-echo-quick="aim"]' : '#echo-aim').click();
  const box = await page.locator('#arc-board').boundingBox();
  await page.locator('#arc-board').click({ position: { x: box.width * (x + 4) / 64, y: box.height * (y + 4) / 64 } });
  await expect(page.locator('#echo-target')).toHaveAttribute('data-x', String(x));
  await expect(page.locator('#echo-target')).toHaveAttribute('data-y', String(y));
}

test('Mobile click-action UI contract fixture: quick aiming does not dispatch ACTION6 and normal clicking retains native coordinates', async ({ page }) => {
  // This is an input-routing fixture, not evidence of solving or executing a
  // different official game. Only the client action space/response is replaced.
  // The separate arcade suite exercises real ACTION6 in its native environment.
  await page.setViewportSize({ width: 390, height: 844 });
  let current;
  const sent = [];
  await page.route('**/api/v1/arc3/runs', async route => {
    const response = await route.fetch(), body = await response.json();
    if (response.ok() && body.run) {
      body.run.observation.available_actions = [6];
      current = body.run;
      await route.fulfill({ response, json: body });
    } else await route.fulfill({ response });
  });
  await page.route('**/api/v1/arc3/runs/*/actions', async route => {
    const body = route.request().postDataJSON();
    sent.push(body.action);
    current = { ...current, seq: current.seq + 1, actions: current.actions + 1 };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(current) });
  });
  await enter(page);
  await page.locator('[data-echo-quick="aim"]').click();
  await page.locator('#arc-board').focus();
  await page.keyboard.press('ArrowRight');
  const box = await page.locator('#arc-board').boundingBox();
  await page.locator('#arc-board').click({ position: { x: box.width * 36 / 64, y: box.height * 44 / 64 } });
  await expect(page.locator('#echo-target')).toHaveAttribute('data-x', '32');
  await expect(page.locator('#echo-target')).toHaveAttribute('data-y', '40');
  await expect(page.locator('#arc-action-count')).toHaveText('0 / 500');
  expect(sent).toEqual([]);
  await page.locator('#arc-board').click({ position: { x: box.width * 10.5 / 64, y: box.height * 20.5 / 64 } });
  await expect(page.locator('#arc-action-count')).toHaveText('1 / 500');
  expect(sent).toEqual([{ name: 'ACTION6', x: 10, y: 20 }]);
  await expect(page.locator('[data-echo-slot].caught')).toHaveCount(0);
});

for (const width of [1440, 390]) test(`Echo hunting at ${width}px predicts native changes and brings a named companion home`, async ({ page, request }) => {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 1050 });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await enter(page);
  const journey = await page.evaluate(() => JSON.parse(localStorage.getItem('geb.corridor.trial')));
  const original = await page.locator('#arc-board').evaluate(canvas => canvas.toDataURL());
  let nativeRequests = 0;
  page.on('request', req => { if (req.method() === 'POST' && /\/arc3\/runs\/[^/]+\/actions$/.test(req.url())) nativeRequests++; });

  // Keyboard aiming and the target overlay are not native inputs or painted evidence.
  await page.locator('#echo-aim').click();
  await page.locator('#arc-board').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#arc-action-count')).toHaveText('0 / 500');
  expect(nativeRequests).toBe(0);
  const box = await page.locator('#arc-board').boundingBox();
  await page.locator('#arc-board').click({ position: { x: box.width * 36 / 64, y: box.height * 44 / 64 } });
  await expect(page.locator('#echo-target')).toHaveAttribute('data-x', '32');
  expect(await page.locator('#arc-board').evaluate(canvas => canvas.toDataURL())).toBe(original);

  const steps = [
    { x: 32, y: 40, expectation: 'change', action: 'ACTION4' },
    { x: 0, y: 0, expectation: 'still', action: 'ACTION4' },
    { x: 40, y: 40, expectation: 'change', action: 'ACTION3' },
  ];
  for (let index = 0; index < steps.length; index++) {
    const step = steps[index];
    const quick = width === 390 && index === 1;
    if (index) await selectWindow(page, step.x, step.y, quick);
    const prediction = page.locator(quick ? `[data-echo-quick="${step.expectation}"]` : `[data-echo-predict="${step.expectation}"]`);
    await prediction.click();
    await expect.poll(async () => (await snapshot(request, journey)).echo_hunt.pending?.expectation).toBe(step.expectation);
    await expect(page.locator('#arc-action-count')).toHaveText(`${index} / 500`);
    if (quick) {
      await page.locator('[data-echo-quick="cancel"]').click();
      await expect.poll(async () => (await snapshot(request, journey)).echo_hunt.pending).toBeNull();
      expect(nativeRequests).toBe(index);
      await prediction.click();
      await expect.poll(async () => (await snapshot(request, journey)).echo_hunt.pending?.expectation).toBe(step.expectation);
    }
    await page.locator(`[data-arc-action="${step.action}"]`).click();
    await expect(page.locator('#arc-action-count')).toHaveText(`${index + 1} / 500`);
    await expect(page.locator('[data-echo-slot].caught')).toHaveCount(index + 1);
    await expect(page.locator('#echo-status')).toContainText('捉到了');
    if (index === 0) {
      await page.locator('[data-arc-view="before"]').click();
      await expect(page.locator('#echo-aim')).toBeDisabled();
      await expect(page.locator('[data-echo-predict="change"]')).toBeDisabled();
      if (width === 390) {
        await expect(page.locator('[data-echo-quick="aim"]')).toBeDisabled();
        await expect(page.locator('[data-echo-quick="change"]')).toBeDisabled();
        await expect(page.locator('[data-echo-quick="still"]')).toBeDisabled();
      }
      await page.locator('#arc-board').focus(); await page.keyboard.press('ArrowRight');
      await expect(page.locator('#arc-action-count')).toHaveText('1 / 500');
      await page.locator('#arc-return-now').click();
    }
  }
  const state = await snapshot(request, journey);
  expect(state.echo_hunt.companion).toBe(true);
  expect(state.echo_hunt.streak).toBe(3);
  expect(state.signals).toBe(0);
  expect(state.corridor.bridges).toEqual([false, false]);
  expect(nativeRequests).toBe(3);
  expect(await page.locator('.arcade-embedded').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.screenshot({ path: `test-results/echo-hunt-${width}.png`, fullPage: true });

  await page.locator('#arc-replay').click();
  await expect(page.locator('#echo-aim')).toBeDisabled();
  await expect(page.locator('[data-echo-predict="change"]')).toBeDisabled();
  expect((await snapshot(request, journey)).echo_hunt).toEqual(state.echo_hunt);
  await page.locator('#arc-replay').click();
  await page.locator('#arc-close').click();
  await expect(page.locator('#camp-companion')).toBeVisible();
  await page.locator('#companion-customize > summary').click();
  await page.locator('#companion-name-input').fill('小萤');
  await page.locator('#companion-name-save').click();
  await expect.poll(async () => (await snapshot(request, journey)).echo_hunt.name).toBe('小萤');
  await expect(page.locator('#camp-companion')).toContainText('小萤');
  const beforePet = await snapshot(request, journey);
  await page.locator('#companion-pet').click();
  await expect(page.locator('#camp-companion')).toHaveClass(/is-playful/);
  expect(await snapshot(request, journey)).toEqual(beforePet);
  expect(nativeRequests).toBe(3);
  await page.screenshot({ path: `test-results/echo-companion-${width}.png`, fullPage: true });
  await page.locator('[data-camp-target="garden"]').click();
  await expect(page.locator('#corridor-notice')).toContainText('工具篮');
  await expect(page.locator('#camp-companion .companion-dialogue')).toContainText('花叶');
  const garden = await snapshot(request, journey);
  expect(Math.abs(garden.corridor.player.x - 4) + Math.abs(garden.corridor.player.y - 6)).toBeLessThanOrEqual(1);
  expect(garden.echo_hunt).toEqual(beforePet.echo_hunt);
  expect(garden.signals).toBe(0);
  expect(nativeRequests).toBe(3);
  await page.reload();
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  await page.locator('[data-open-corridor]').click();
  await expect(page.locator('#camp-companion')).toContainText('小萤');
  expect(await page.locator('.corridor-shell').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(errors).toEqual([]);
});
