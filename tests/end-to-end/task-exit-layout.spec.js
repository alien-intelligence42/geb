import { test, expect } from '@playwright/test';
import { clickWorld, expectLiveWorld, interactAtEntity, interactWithQuest, openFarmConversation, confirmRegionExit } from './world-helpers.js';

async function observation(page) {
  return page.evaluate(async () => {
    const id = localStorage.getItem('geb.lastRun');
    const token = JSON.parse(localStorage.getItem('geb.credentials') ?? '{}')[id];
    const response = await fetch(`/api/v1/sessions/${id}/observation`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error(`Observation failed: ${response.status}`);
    return response.json();
  });
}

async function openFarm(page) {
  await page.goto('/');
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  await expectLiveWorld(page.locator('#farm-map'));
}

async function enterLedger(page) {
  await page.locator('[data-farm-board]').click();
  await page.locator('[data-project-select="first-stall"]').click();
  await page.locator('[data-project-go="gsm8k"]').click();
  await openFarmConversation(page);
  await expect(page.locator('[data-farm-enter]')).toBeEnabled({ timeout: 20000 });
  await page.locator('[data-farm-enter]').click();
  await expect(page.locator('#farm-screen')).toBeHidden();
  await expectLiveWorld(page.locator('#world'));
  const resident = (await observation(page)).world_view.entities.find(entity => entity.id === 'mentor');
  await clickWorld(page.locator('#world'), resident.position.x, resident.position.y);
  await interactAtEntity(page, 'mentor');
  await page.getByRole('button', { name: '接受委托', exact: true }).click();
  await expect.poll(async () => (await observation(page)).progress.quest_started).toBe(true);
}

async function openWorkbench(page) {
  await page.locator('[data-hud-tab="quest"]').click();
  await interactWithQuest(page, 'gsm8k-s1');
  await expect(page.locator('.bench[data-kind="ledger"]')).toBeVisible();
}

async function expectLeftTask(page) {
  await expect(page.locator('#panel')).toBeHidden();
  await expect.poll(async () => (await observation(page)).challenge).toBeNull();
  expect((await observation(page)).status).toBe('RUNNING');
  await expect(page.locator('[data-region-exit]')).toBeVisible();
}

async function expectWithinViewport(locator) {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  const viewport = locator.page().viewportSize();
  expect(box.x).toBeGreaterThanOrEqual(-1);
  expect(box.y).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
}

async function expectOneScreen(page) {
  const dimensions = await page.evaluate(() => ({
    width: innerWidth, height: innerHeight,
    scrollWidth: document.documentElement.scrollWidth,
    scrollHeight: document.documentElement.scrollHeight,
    bodyHeight: document.body.scrollHeight,
    scrollX, scrollY,
  }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.width + 1);
  expect(dimensions.scrollHeight).toBeLessThanOrEqual(dimensions.height + 1);
  expect(dimensions.bodyHeight).toBeLessThanOrEqual(dimensions.height + 1);
  expect(dimensions.scrollX).toBe(0);
  expect(dimensions.scrollY).toBe(0);
}

test('Leaving a task restores walking and keeps attempts, hints, tool state and unsent drafts', async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await openFarm(page);
  await enterLedger(page);
  await openWorkbench(page);
  await page.locator('#tape-expr').fill('16 - 3');
  await page.getByRole('button', { name: '记一步', exact: true }).click();
  await expect(page.locator('.tape-value')).toHaveText('13');
  await page.locator('#answer-input').fill('17');
  await page.getByRole('button', { name: '提交数字', exact: true }).click();
  await expect(page.locator('.challenge-feedback')).toContainText('数目不符');
  await page.locator('#hint').click();
  await expect.poll(async () => (await observation(page)).challenge.hint_level).toBe(1);
  const before = await observation(page);
  await page.locator('#answer-input').fill('18');
  await page.locator('#tape-expr').fill('(16 - 3 - 4) * 2');

  await page.getByRole('button', { name: '离开任务', exact: true }).click();
  await expectLeftTask(page);
  const position = (await observation(page)).world_view;
  const origin = position.walk_position ?? position.player;
  await page.locator('#world').focus();
  await page.keyboard.down('ArrowDown');
  try {
    await expect.poll(async () => {
      const world = (await observation(page)).world_view;
      return (world.walk_position ?? world.player).y;
    }).toBeGreaterThan(origin.y + .3);
  } finally {
    await page.keyboard.up('ArrowDown');
  }
  await openWorkbench(page);
  const resumed = await observation(page);
  expect(resumed.run_id).toBe(before.run_id);
  expect(resumed.challenge).toEqual(before.challenge);
  expect(resumed.remaining_budget.submissions).toBe(1);
  expect(resumed.remaining_budget.tool_calls).toBe(1);
  expect(resumed.remaining_budget.actions).toBeGreaterThan(before.remaining_budget.actions);
  await expect(page.locator('.tape-value')).toHaveText('13');
  await expect(page.locator('#answer-input')).toHaveValue('18');
  await expect(page.locator('#tape-expr')).toHaveValue('(16 - 3 - 4) * 2');

  // Escape must leave the task even when an editable field has keyboard focus.
  await page.locator('#answer-input').focus();
  await page.keyboard.press('Escape');
  await expectLeftTask(page);
  await page.locator('[data-region-exit]').click();
  await confirmRegionExit(page);
  await expect(page.locator('#farm-screen')).toBeVisible();
  await expect.poll(async () => (await observation(page)).status).toBe('PAUSED');
  expect((await observation(page)).challenge).toBeNull();
  await page.reload();
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  await page.locator('[data-farm-resume]').click();
  await expect(page.locator('#farm-screen')).toBeHidden();
  await expect.poll(async () => (await observation(page)).status).toBe('RUNNING');
  await expect(page.locator('#panel')).toBeHidden();
  await openWorkbench(page);
  expect((await observation(page)).challenge).toEqual(before.challenge);
  await expect(page.locator('#answer-input')).toHaveValue('18');
  await expect(page.locator('#tape-expr')).toHaveValue('(16 - 3 - 4) * 2');
});

test('Walking to the south exit waits for E and resuming stays inside the room', async ({ page }) => {
  await openFarm(page);
  await page.locator('#start-human').click();
  await expectLiveWorld(page.locator('#world'));
  const runId = (await observation(page)).run_id;
  await page.locator('#world').focus();
  await page.keyboard.down('ArrowDown');
  try {
    await expect.poll(async () => {
      const world = (await observation(page)).world_view;
      return (world.walk_position ?? world.player).y;
    }).toBeGreaterThan(9.8);
  } finally {
    await page.keyboard.up('ArrowDown');
  }
  await expect(page.locator('#farm-screen')).toBeHidden();
  expect((await observation(page)).status).toBe('RUNNING');
  await confirmRegionExit(page);
  await expect(page.locator('#farm-screen')).toBeVisible();
  await expect.poll(async () => (await observation(page)).status).toBe('PAUSED');
  const exited = await observation(page);
  expect(exited.world_view.walk_position.y).toBeGreaterThan(9.8);

  await page.locator('[data-farm-resume]').click();
  await expect(page.locator('#farm-screen')).toBeHidden();
  await expect.poll(async () => (await observation(page)).status).toBe('RUNNING');
  await expectLiveWorld(page.locator('#world'));
  await expect(page.locator('#farm-screen')).toBeHidden();
  expect((await observation(page)).run_id).toBe(runId);
  await page.locator('#world').focus();
  await page.keyboard.down('ArrowUp');
  try {
    await expect.poll(async () => (await observation(page)).world_view.walk_position.y).toBeLessThan(9.5);
  } finally {
    await page.keyboard.up('ArrowUp');
  }
  await expect(page.locator('#farm-screen')).toBeHidden();
});

for (const viewport of [
  { width: 1440, height: 900 }, { width: 1366, height: 768 },
  { width: 390, height: 844 }, { width: 844, height: 390 },
]) {
  test(`Farm, region information and workbench fit one screen at ${viewport.width} × ${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openFarm(page);
    await expectOneScreen(page);
    await expectWithinViewport(page.locator('#farm-map'));
    await enterLedger(page);
    await expectOneScreen(page);
    await expectWithinViewport(page.locator('#world'));
    await expectWithinViewport(page.locator('[data-region-exit]'));
    for (const tab of ['log', 'agent', 'quest']) {
      await page.locator(`[data-hud-tab="${tab}"]`).click();
      await expect(page.locator(`[data-hud-tab="${tab}"]`)).toHaveAttribute('aria-selected', 'true');
      await expectWithinViewport(page.locator('.game-hud-tabs'));
      await expectOneScreen(page);
      if (tab === 'log') await expectWithinViewport(page.locator('#log-filter'));
      if (tab === 'agent') await expectWithinViewport(page.locator('#pause'));
    }
    await openWorkbench(page);
    await expectOneScreen(page);
    await expectWithinViewport(page.locator('[data-leave-task]'));
    await expectWithinViewport(page.locator('[data-task-home]'));
    if (viewport.width <= 900) {
      await expect(page.locator('.bench')).toHaveAttribute('data-bench-view', 'brief');
      await expect(page.locator('.bench-prompt')).toBeVisible();
      await expect(page.locator('.bench-env')).toBeHidden();
      await expectWithinViewport(page.locator('[data-bench-start]'));
      await expectOneScreen(page);
      await page.locator('[data-bench-start]').click();
      await expect(page.locator('#answer-input')).toBeVisible();
      await expect(page.locator('.bench-brief')).toBeHidden();
    }
    await expectWithinViewport(page.getByRole('button', { name: '提交数字', exact: true }));
    await page.locator('#answer-input').fill('18');
    await expectOneScreen(page);
    const answerBox = await page.locator('#answer-input').boundingBox();
    const workBox = await page.locator('.bench-env').boundingBox();
    expect(answerBox.y).toBeGreaterThanOrEqual(workBox.y);
    expect(answerBox.y + answerBox.height).toBeLessThanOrEqual(workBox.y + workBox.height + 1);
    await page.screenshot({ path: `test-results/task-one-screen-${viewport.width}x${viewport.height}.png` });
    await page.locator('[data-leave-task]').click();
    await expectLeftTask(page);
    await expectOneScreen(page);
  });
}
