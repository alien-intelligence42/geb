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
  test.skip(!health.arc3_ready, 'Install the official offline ARC environments to test field observations.');
});

async function trial(request) {
  const response = await request.post('/api/v1/arc3/trials');
  expect(response.status()).toBe(200);
  return response.json();
}

async function launchAtGate(request, journey) {
  for (let seq = 0; seq < 3; seq++) {
    const moved = await request.post(`${journeyUrl(journey)}/corridor/actions`, {
      headers: auth(journey),
      data: { observation_seq: seq, action: { type: 'move', dx: 1, dy: 0 } },
    });
    expect(moved.status()).toBe(200);
  }
  const response = await request.post('/api/v1/arc3/runs', {
    headers: auth(journey),
    data: { journey_id: journey.id, game_id: journey.state.nodes[0].game_id },
  });
  expect(response.status()).toBe(200);
  return response.json();
}

async function nativeAction(request, run, seq, action) {
  const response = await request.post(`${runUrl(run)}/actions`, {
    headers: { ...auth(run), 'Idempotency-Key': crypto.randomUUID() },
    data: { observation_seq: seq, action },
  });
  expect(response.status()).toBe(200);
  return response.json();
}

test('Field notes archive the authoritative transition without granting progress or consuming native actions', async ({ request }) => {
  const journey = await trial(request);
  const run = await launchAtGate(request, journey);
  const after = await nativeAction(request, run, 0, { name: 'ACTION4' });
  const endpoint = `${journeyUrl(journey)}/field-notes`;
  const proof = { run_id: run.run.run_id, seq: after.seq, note: '向右之后，记录实际变化，再找机会验证。' };
  expect((await request.get(endpoint)).status()).toBe(403);
  expect((await request.post(endpoint, { data: proof })).status()).toBe(403);

  const saved = await request.post(endpoint, { headers: auth(journey), data: proof });
  expect(saved.status()).toBe(200);
  const snapshot = await saved.json();
  expect(snapshot.field_notes).toHaveLength(1);
  expect(snapshot.field_notes[0].note).toBe(proof.note);
  expect(snapshot.field_notes[0].before).toBeUndefined();
  expect(snapshot.field_notes[0].after).toBeUndefined();
  expect(snapshot.signals).toBe(0);
  expect(snapshot.corridor.seals).toEqual([false, false, false]);
  expect(snapshot.corridor.bridges).toEqual([false, false]);
  expect(JSON.stringify(snapshot)).not.toContain(journey.token);
  expect(JSON.stringify(snapshot)).not.toContain(run.token);

  const archived = await (await request.get(endpoint, { headers: auth(journey) })).json();
  const note = archived.notes[0];
  expect(note.before).toEqual(lastFrame(run.run));
  expect(note.after).toEqual(lastFrame(after));
  expect(note.action).toEqual({ name: 'ACTION4' });
  expect(note.levels_gained).toBe(0);
  const afterPixels = note.after.flat();
  const changed = note.before.flat().filter((pixel, index) => pixel !== afterPixels[index]).length;
  expect(note.changed_pixels).toBe(changed);
  expect(changed).toBeGreaterThan(0);
  expect(note.palette.length).toBeLessThanOrEqual(8);
  expect(note.palette.every(color => afterPixels.includes(color))).toBe(true);

  const repeated = await request.post(endpoint, { headers: auth(journey), data: { ...proof, note: '重复提交不应覆写' } });
  expect(repeated.status()).toBe(200);
  expect((await repeated.json()).field_notes).toEqual(snapshot.field_notes);
  const current = await (await request.get(runUrl(run), { headers: auth(run) })).json();
  expect(current).toEqual(after);
  expect((await (await request.get(journeyUrl(journey), { headers: auth(journey) })).json()).field_notes).toEqual(snapshot.field_notes);

  const reset = await nativeAction(request, run, after.seq, { name: 'RESET' });
  expect((await request.post(endpoint, { headers: auth(journey), data: { run_id: run.run.run_id, seq: reset.seq } })).status()).toBe(422);
  expect((await (await request.get(endpoint, { headers: auth(journey) })).json()).notes).toEqual(archived.notes);
});

test('Field notes reject foreign runs, nonexistent transitions, and client-supplied evidence', async ({ request }) => {
  const journey = await trial(request);
  const foreignJourney = await trial(request);
  const run = await launchAtGate(request, journey);
  const after = await nativeAction(request, run, 0, { name: 'ACTION4' });
  const endpoint = `${journeyUrl(journey)}/field-notes`;
  const proof = { run_id: run.run.run_id, seq: after.seq };
  expect((await request.post(`${journeyUrl(foreignJourney)}/field-notes`, { headers: auth(foreignJourney), data: proof })).status()).toBe(403);
  for (const seq of [0, after.seq + 100]) {
    expect((await request.post(endpoint, { headers: auth(journey), data: { ...proof, seq } })).status()).toBe(422);
  }
  for (const data of [{ ...proof, before: [[0]], after: [[1]], changed_pixels: 1 }, { ...proof, note: 'x'.repeat(161) }]) {
    expect([400, 422]).toContain((await request.post(endpoint, { headers: auth(journey), data })).status());
  }
  const freeResponse = await request.post('/api/v1/arc3/runs', { data: { game_id: journey.state.nodes[0].game_id } });
  expect(freeResponse.status()).toBe(200);
  const free = await freeResponse.json();
  const freeAfter = await nativeAction(request, free, 0, { name: 'ACTION4' });
  expect((await request.post(endpoint, { headers: auth(journey), data: { run_id: free.run.run_id, seq: freeAfter.seq } })).status()).toBe(403);
  expect((await (await request.get(endpoint, { headers: auth(journey) })).json()).notes).toEqual([]);
});

for (const width of [1440, 390]) test(`Fieldwork at ${width}px stays in the lake, compares an action, and brings its evidence home`, async ({ page, request }) => {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 1050 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  await page.locator('[data-open-corridor]').click();
  await expect(page.locator('#corridor-position')).toHaveText('2 : 9');
  await page.locator('[data-corridor-target="gate-0"]').click();
  await expect(page.locator('#corridor-fieldwork #arc-board')).toBeVisible();
  await expect(page.locator('#corridor-map')).toBeVisible();
  const preview = await page.locator('#corridor-map').boundingBox();
  expect(preview.height).toBeLessThan(200);
  expect(Math.abs(preview.height - preview.width * .75)).toBeLessThan(2);
  await expect(page.locator('#corridor-puzzle')).not.toBeVisible();
  const journey = await page.evaluate(() => JSON.parse(localStorage.getItem('geb.corridor.trial')));
  const position = await page.locator('#corridor-position').textContent();
  const initial = await page.locator('#arc-board').evaluate(canvas => canvas.toDataURL());
  const thought = '向右会留下哪些变化？先保存这次观察。';
  await page.locator('#arc-field-tools > summary').click();
  await page.locator('#arc-note-input').fill(thought);
  await page.locator('[data-arc-action="ACTION4"]').click();
  await expect(page.locator('#arc-action-count')).toHaveText('1 / 500');
  const after = await page.locator('#arc-board').evaluate(canvas => canvas.toDataURL());
  expect(after).not.toBe(initial);
  await expect(page.locator('#arc-observation-summary')).not.toBeEmpty();
  await expect(page.locator('#corridor-position')).toHaveText(position);

  let actionsSent = 0;
  page.on('request', req => { if (req.method() === 'POST' && /\/arc3\/runs\/[^/]+\/actions$/.test(req.url())) actionsSent++; });
  await page.locator('[data-arc-view="before"]').click();
  expect(await page.locator('#arc-board').evaluate(canvas => canvas.toDataURL())).toBe(initial);
  await expect(page.locator('[data-arc-action="ACTION4"]')).toBeDisabled();
  await expect(page.locator('#arc-reset')).toBeDisabled();
  await page.locator('#arc-board').focus();
  await page.keyboard.press('ArrowRight');
  await page.locator('#arc-board').click();
  await page.locator('[data-arc-view="changes"]').click();
  await expect(page.locator('#arc-action-count')).toHaveText('1 / 500');
  expect(actionsSent).toBe(0);
  await page.locator('#arc-return-now').click();
  expect(await page.locator('#arc-board').evaluate(canvas => canvas.toDataURL())).toBe(after);
  await page.locator('#arc-pin-note').click();
  await expect(page.locator('#arc-note-status')).toContainText('已收进营地手账');
  const snapshot = await (await request.get(journeyUrl(journey), { headers: auth(journey) })).json();
  expect(snapshot.field_notes).toHaveLength(1);
  expect(snapshot.field_notes[0].note).toBe(thought);
  expect(snapshot.corridor.seals).toEqual([false, false, false]);
  expect(snapshot.signals).toBe(0);
  expect(snapshot.corridor.bridges).toEqual([false, false]);
  expect(await page.locator('.corridor-shell').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(await page.locator('.arcade-embedded').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.screenshot({ path: `test-results/fieldwork-${width}.png`, fullPage: true });

  await page.locator('#arc-replay').click();
  await expect(page.locator('#arc-frame-label')).toHaveText('1 / 2');
  await expect(page.locator('#arc-pin-note')).toBeDisabled();
  await page.locator('#arc-replay').click();
  await page.locator('#arc-close').click();
  await expect(page.locator('#corridor-fieldwork #arc-board')).toHaveCount(0);
  await page.locator('#camp-book-open').click();
  await expect(page.locator('#camp-field-notes [data-field-note]')).toHaveCount(1);
  await page.locator('#camp-field-notes [data-field-note]').click();
  await expect(page.locator('#camp-film')).toBeVisible();
  await expect(page.locator('#camp-film')).toContainText(thought);
  await expect(page.locator('#camp-film canvas')).toHaveCount(2);
  expect(await page.locator('#camp-film').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.screenshot({ path: `test-results/fieldwork-film-${width}.png`, fullPage: true });
  const campPosition = await page.locator('#corridor-position').textContent();
  await page.keyboard.down('d');
  await page.waitForTimeout(200);
  await page.keyboard.up('d');
  await expect(page.locator('#corridor-position')).toHaveText(campPosition);
  await page.keyboard.press('Escape');
  await expect(page.locator('#camp-film')).not.toBeVisible();
  await expect(page.locator('#camp-book')).toBeVisible();
  await page.reload();
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  await page.locator('[data-open-corridor]').click();
  await page.locator('#camp-book-open').click();
  await expect(page.locator('#camp-field-notes [data-field-note]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('#camp-book')).not.toBeVisible();
  await page.locator('[data-corridor-target="gate-0"]').click();
  await expect(page.locator('#arc-action-count')).toHaveText('1 / 500');
  await page.locator('[data-arc-view="before"]').click();
  expect(await page.locator('#arc-board').evaluate(canvas => canvas.toDataURL())).toBe(initial);
  await expect(page.locator('#arc-pin-note')).toBeDisabled();
  expect(errors).toEqual([]);
});
