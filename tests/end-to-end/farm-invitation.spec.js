import { test, expect } from '@playwright/test';
import { expectLiveWorld, openFarmConversation, waitAtEntity, interactAtEntity } from './world-helpers.js';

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

async function withinScreen(locator) {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox(), viewport = locator.page().viewportSize();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
}

async function doorstep(page) {
  await expect(page.locator('[data-farm-objective]')).toContainText('米洛');
  await page.locator('[data-farm-objective]').click();
  await openFarmConversation(page);
  await expect(page.locator('[data-farm-help]')).toBeEnabled({ timeout: 20000 });
  await expect(page.locator('#farm-detail .farm-door-head')).toContainText('米洛');
  await expect(page.locator('#farm-detail .farm-door-head img')).toBeVisible();
  await expect(page.locator('#farm-detail details[open]')).toHaveCount(0);
  await withinScreen(page.locator('[data-farm-help]'));
  await withinScreen(page.locator('[data-farm-enter]'));
}

for (const viewport of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
  test(`The doorstep invitation waits for E at the task and resumes saved work at ${viewport.width}px`, async ({ page }) => {
    test.setTimeout(90000);
    await page.setViewportSize(viewport);
    const interactions = [];
    page.on('request', request => {
      if (request.method() !== 'POST' || !request.url().endsWith('/actions')) return;
      const action = request.postDataJSON()?.action;
      if (action?.type === 'interact') interactions.push(action.params.entity_id);
    });
    await page.goto('/');
    await expect(page.locator('#connection')).toHaveText('本地核心已连接');
    await expectLiveWorld(page.locator('#farm-map'));
    await doorstep(page);
    await expect(page.locator('[data-farm-help]')).toHaveText('进去帮米洛');
    await page.screenshot({ path: `test-results/farm-invitation-${viewport.width}.png` });

    // Observe the rendered UI so a transient extra acceptance dialog also fails.
    await page.evaluate(() => {
      window.invitationHadAcceptanceDialog = false;
      new MutationObserver(() => {
        if (document.querySelector('#accept-quest')) window.invitationHadAcceptanceDialog = true;
      }).observe(document.querySelector('#panel-content'), { subtree: true, childList: true });
    });
    await page.locator('[data-farm-help]').click();
    await waitAtEntity(page, 'gsm8k-s1');
    await expect(page.locator('#panel')).toBeHidden();
    expect((await observation(page)).challenge).toBeNull();
    expect(interactions).toEqual(['mentor']);
    await interactAtEntity(page, 'gsm8k-s1');
    await expect(page.locator('.bench[data-kind="ledger"]')).toBeVisible({ timeout: 20000 });
    const started = await observation(page);
    expect(started.progress.quest_started).toBe(true);
    expect(started.challenge.id).toBe('gsm8k-s1');
    expect(interactions).toEqual(['mentor', 'gsm8k-s1']);
    expect(await page.evaluate(() => window.invitationHadAcceptanceDialog)).toBe(false);
    await expect(page.locator('#accept-quest')).toHaveCount(0);
    await expect(page.locator('.bench-prompt')).toContainText('Janet');
    await expect(page.locator('.bench-prompt')).toBeVisible();
    if (viewport.width <= 900) {
      await expect(page.locator('.bench')).toHaveAttribute('data-bench-view', 'brief');
      await expect(page.locator('.bench-env')).toBeHidden();
      await withinScreen(page.locator('[data-bench-start]'));
      await page.locator('[data-bench-start]').click();
    }
    await page.locator('#answer-input').fill('17');
    await page.getByRole('button', { name: '提交数字', exact: true }).click();
    await expect(page.locator('.challenge-feedback')).toContainText('数目不符');
    const before = await observation(page);
    await page.locator('#answer-input').fill('18');
    await page.locator('#tape-expr').fill('(16 - 3 - 4) * 2');
    await page.locator('[data-task-home]').click();
    await expect(page.locator('#farm-screen')).toBeVisible();
    await expect.poll(async () => (await observation(page)).status).toBe('PAUSED');
    expect((await observation(page)).challenge).toBeNull();

    await doorstep(page);
    await expect(page.locator('[data-farm-help]')).toHaveText('继续这份委托');
    await page.locator('[data-farm-help]').click();
    await waitAtEntity(page, 'gsm8k-s1');
    await expect(page.locator('#panel')).toBeHidden();
    expect((await observation(page)).challenge).toBeNull();
    await interactAtEntity(page, 'gsm8k-s1');
    await expect(page.locator('.bench[data-kind="ledger"]')).toBeVisible({ timeout: 20000 });
    const resumed = await observation(page);
    expect(resumed.run_id).toBe(started.run_id);
    expect(resumed.challenge).toEqual(before.challenge);
    expect(resumed.remaining_budget.submissions).toBe(1);
    expect(interactions).toEqual(['mentor', 'gsm8k-s1', 'gsm8k-s1']);
    await expect(page.locator('.bench')).toHaveAttribute('data-bench-view', 'work');
    await expect(page.locator('#answer-input')).toHaveValue('18');
    await expect(page.locator('#tape-expr')).toHaveValue('(16 - 3 - 4) * 2');
    await withinScreen(page.locator('[data-leave-task]'));
    await withinScreen(page.getByRole('button', { name: '提交数字', exact: true }));
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1)).toBe(true);
  });
}

test('Choosing to look around enters the region without accepting a commission', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  await doorstep(page);
  const interactions = [];
  page.on('request', request => {
    if (request.method() !== 'POST' || !request.url().endsWith('/actions')) return;
    const action = request.postDataJSON()?.action;
    if (action?.type === 'interact') interactions.push(action.params.entity_id);
  });
  await page.getByRole('button', { name: '先逛逛', exact: true }).click();
  await expect(page.locator('#farm-screen')).toBeHidden();
  await expectLiveWorld(page.locator('#world'));
  await expect(page.locator('#panel')).toBeHidden();
  await expect(page.locator('[data-farm-resident]')).toBeVisible();
  await page.locator('#world').focus();
  await page.keyboard.down('ArrowRight');
  try {
    await expect.poll(async () => {
      const world = (await observation(page)).world_view;
      return (world.walk_position ?? world.player).x;
    }).toBeGreaterThan(7.2);
  } finally { await page.keyboard.up('ArrowRight'); }
  const wandering = await observation(page);
  expect(wandering.world_view.id).toBe('gsm8k');
  expect(wandering.progress.quest_started).toBe(false);
  expect(wandering.challenge).toBeNull();
  expect(interactions).toEqual([]);
});

async function gateMentor(page) {
  let release, entered, waiting = false;
  const gate = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { entered = resolve; });
  const interactions = [];
  await page.route('**/api/v1/sessions/*/actions', async route => {
    const action = route.request().postDataJSON()?.action;
    if (action?.type === 'interact') interactions.push(action.params.entity_id);
    if (!waiting && action?.type === 'interact' && action.params.entity_id === 'mentor') {
      waiting = true;
      entered();
      await gate;
    }
    await route.continue();
  });
  return { started, release, interactions };
}

test('Manual movement cancels the invitation while its resident interaction is still pending', async ({ page }) => {
  test.setTimeout(60000);
  await page.goto('/');
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  await doorstep(page);
  const pending = await gateMentor(page);
  try {
    await page.locator('[data-farm-help]').click();
    await pending.started;
    await expect(page.locator('#farm-screen')).toBeHidden();
    const waiting = await observation(page);
    const origin = waiting.world_view.walk_position ?? waiting.world_view.player;
    expect(waiting.progress.quest_started).toBe(false);
    await page.locator('#world').focus();
    await page.keyboard.press('ArrowRight');
    pending.release();
    await expect.poll(async () => (await observation(page)).progress.quest_started).toBe(true);
    // Give a resumed automatic route time to move, rather than accepting an
    // immediate hidden-dialog assertion while the pending action is settling.
    await page.waitForTimeout(1600);
    const stopped = await observation(page);
    const foot = stopped.world_view.walk_position ?? stopped.world_view.player;
    expect(Math.hypot(foot.x - origin.x, foot.y - origin.y)).toBeLessThan(.75);
    expect(stopped.challenge).toBeNull();
    expect(stopped.status).toBe('RUNNING');
    expect(pending.interactions).toEqual(['mentor']);
    await expect(page.locator('#panel')).toBeHidden();
    await expect(page.locator('#farm-screen')).toBeHidden();
    await expect(page.locator('[data-quest-entity="gsm8k-s1"]')).toBeEnabled();
  } finally { pending.release(); }
});

test('Returning to the farm during a pending invitation does not reopen the old doorstep', async ({ page }) => {
  test.setTimeout(60000);
  await page.goto('/');
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  await doorstep(page);
  const pending = await gateMentor(page);
  try {
    await page.locator('[data-farm-help]').click();
    await pending.started;
    await expect(page.locator('#farm-screen')).toBeHidden();
    await page.locator('[data-farm-home]').click();
    // Returning is immediate, even though the accepted action has not landed.
    await expect(page.locator('#farm-screen')).toBeVisible();
    await expect(page.locator('#farm-detail')).toBeHidden();
    await page.evaluate(() => {
      window.staleDoorReopened = false;
      const detail = document.querySelector('#farm-detail');
      new MutationObserver(() => {
        if (!document.querySelector('#farm-screen').hidden && !detail.hidden) window.staleDoorReopened = true;
      }).observe(detail, { attributes: true, attributeFilter: ['hidden'] });
    });
    pending.release();
    await expect.poll(async () => (await observation(page)).status).toBe('PAUSED');
    // The invitation's finally callback runs after the original request settles.
    await page.waitForTimeout(300);
    await expect(page.locator('#farm-screen')).toBeVisible();
    await expect(page.locator('#farm-detail')).toBeHidden();
    await expect(page.locator('#panel')).toBeHidden();
    expect(await page.evaluate(() => window.staleDoorReopened)).toBe(false);
    expect((await observation(page)).challenge).toBeNull();
    expect(pending.interactions).toEqual(['mentor']);
  } finally { pending.release(); }
});
