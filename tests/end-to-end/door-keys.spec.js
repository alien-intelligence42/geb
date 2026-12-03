import { test, expect } from '@playwright/test';
import { waitAtEntity, interactAtEntity } from './world-helpers.js';

async function observation(page) {
  return page.evaluate(async () => {
    const id = localStorage.getItem('geb.lastRun');
    const token = JSON.parse(localStorage.getItem('geb.credentials') ?? '{}')[id];
    const response = await fetch(`/api/v1/sessions/${id}/observation`, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error(`Observation failed: ${response.status}`);
    return response.json();
  });
}

async function doorstep(page) {
  await page.goto('/');
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  await page.locator('[data-farm-objective]').click();
  await expect(page.locator('.farm-nearby [data-farm-interact]')).toBeVisible({ timeout: 20000 });
  await expect(page.locator('#farm-detail')).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('geb.lastRun'))).toBeNull();
}

test('Doors require fresh E presses in both directions, including held keys across re-entry', async ({ page }) => {
  await doorstep(page);
  await page.keyboard.down('e');
  await expect(page.locator('#farm-screen')).toBeHidden();
  const entered = await observation(page);
  expect(entered.world_view.id).toBe('gsm8k');
  expect(entered.progress.quest_started).toBe(false);
  await page.keyboard.down('e'); // Browser repeat must not talk or enter another scene.
  await page.keyboard.up('e');
  await expect(page.locator('#panel')).toBeHidden();
  await page.locator('[data-region-exit]').click();
  await expect(page.locator('#interact')).toHaveText('E 出门');
  await expect(page.locator('#farm-screen')).toBeHidden();
  expect((await observation(page)).status).toBe('RUNNING');
  await page.keyboard.down('e');
  await expect(page.locator('#farm-screen')).toBeVisible();
  await expect.poll(async () => (await observation(page)).status).toBe('PAUSED');
  await page.keyboard.down('e');
  await page.keyboard.up('e');
  await expect(page.locator('#farm-screen')).toBeVisible();
  await page.keyboard.down('e');
  await expect(page.locator('#farm-screen')).toBeHidden();
  await expect.poll(async () => (await observation(page)).status).toBe('RUNNING');
  await page.keyboard.down('e');
  await page.keyboard.up('e');
  await expect(page.locator('#farm-screen')).toBeHidden();
  expect((await observation(page)).run_id).toBe(entered.run_id);
  expect((await observation(page)).challenge).toBeNull();
});

test('Touch buttons expose the same enter and leave actions without scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await doorstep(page);
  const enter = page.locator('.farm-touch-action');
  await expect(enter).toHaveText('进屋 E');
  await page.screenshot({ path: 'test-results/door-mobile-outside.png' });
  await enter.click();
  await expect(page.locator('#farm-screen')).toBeHidden();
  await page.locator('[data-region-exit]').click();
  const leave = page.locator('#touch-interact');
  await expect(leave).toHaveText('E 出门');
  await expect(page.locator('#farm-screen')).toBeHidden();
  await page.screenshot({ path: 'test-results/door-mobile-inside.png' });
  await leave.click();
  await expect(page.locator('#farm-screen')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1)).toBe(true);
});

test('A workstation click only approaches, E opens it, and typing E preserves the task', async ({ page }) => {
  await doorstep(page);
  await page.keyboard.press('e');
  await expect(page.locator('#farm-screen')).toBeHidden();
  await page.locator('[data-farm-resident]').click();
  await interactAtEntity(page, 'mentor');
  await page.getByRole('button', { name: '接受委托', exact: true }).click();
  await page.locator('[data-quest-entity="gsm8k-s1"]').click();
  await waitAtEntity(page, 'gsm8k-s1');
  await expect(page.locator('#interact')).toHaveText('E 打开工作台');
  await expect(page.locator('#panel')).toBeHidden();
  expect((await observation(page)).challenge).toBeNull();
  await page.keyboard.press('e');
  await expect(page.locator('.bench')).toBeVisible();
  await page.locator('#tape-expr').fill('2');
  await page.keyboard.press('e');
  await expect(page.locator('#tape-expr')).toHaveValue('2e');
  await expect(page.locator('.bench')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#panel')).toBeHidden();
  await page.keyboard.press('e');
  await expect(page.locator('#tape-expr')).toHaveValue('2e');
  expect((await observation(page)).remaining_budget.submissions).toBe(0);
});

test('One E press at the exit waits for a pending walk acknowledgement and then leaves', async ({ page }) => {
  await doorstep(page);
  await page.keyboard.press('e');
  await expect(page.locator('#farm-screen')).toBeHidden();
  const entered = await observation(page);
  expect(entered.world_view.id).toBe('gsm8k');

  let release, intercepted, held = false, acknowledged = false;
  const gate = new Promise(resolve => { release = resolve; });
  const pendingWalk = new Promise(resolve => { intercepted = resolve; });
  const pauses = [];
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith(`/sessions/${entered.run_id}/pause`)) pauses.push(request);
  });
  await page.route(`**/api/v1/sessions/${entered.run_id}/actions`, async route => {
    const action = route.request().postDataJSON()?.action;
    if (held || action?.type !== 'walk') { await route.continue(); return; }
    const response = await route.fetch();
    const body = await response.json();
    const world = body.observation.world_view;
    const foot = world.walk_position ?? world.player;
    // Hold the first walk acknowledgement inside the door's interaction range.
    // The renderer already predicts these feet, while main.ts is still busy.
    if (Math.hypot(foot.x - 7, foot.y - 10.25) < .8) {
      held = true;
      intercepted(body.observation);
      await gate;
      await route.fulfill({ response });
      acknowledged = true;
    } else await route.fulfill({ response });
  });

  try {
    await page.locator('[data-region-exit]').click();
    const walking = await pendingWalk;
    expect(walking.status).toBe('RUNNING');
    await expect(page.locator('#interact')).toHaveText('E 出门');
    await expect(page.locator('#interact')).toBeEnabled();
    expect(acknowledged).toBe(false);
    await expect(page.locator('#farm-screen')).toBeHidden();

    await page.locator('#world').focus();
    await page.keyboard.press('e'); // Exactly one press, while the walk is pending.
    await expect(page.locator('#farm-screen')).toBeHidden();
    expect(pauses).toHaveLength(0);
    release();

    await expect(page.locator('#farm-screen')).toBeVisible();
    await expect.poll(async () => (await observation(page)).status).toBe('PAUSED');
    expect(acknowledged).toBe(true);
    expect(pauses).toHaveLength(1);
    expect((await observation(page)).run_id).toBe(entered.run_id);
  } finally { release(); }
});
