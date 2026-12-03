import { test, expect } from '@playwright/test';
import { clickWorld, expectLiveWorld, interactAtEntity, interactWithQuest, openFarmConversation } from './world-helpers.js';

async function observation(page, requestedId) {
  return page.evaluate(async requestedId => {
    const id = requestedId ?? localStorage.getItem('geb.lastRun');
    const token = JSON.parse(localStorage.getItem('geb.credentials') ?? '{}')[id];
    const response = await fetch(`/api/v1/sessions/${id}/observation`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error(`Observation failed: ${response.status}`);
    return response.json();
  }, requestedId);
}

async function openFarm(page) {
  await page.goto('/');
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  await expect(page.locator('#farm-screen')).toBeVisible();
  await expectLiveWorld(page.locator('#farm-map'));
}

async function openBoard(page, project = 'first-stall') {
  await page.locator('[data-farm-board]').click();
  await expect(page.locator('.farm-project-tabs')).toBeVisible();
  await page.locator(`[data-project-select="${project}"]`).click();
  await expect(page.locator(`[data-project="${project}"]`)).toBeVisible();
  return page.locator(`[data-project-restore="${project}"]`);
}

async function enterFromBoard(page, pack, project = 'first-stall') {
  await openBoard(page, project);
  await page.locator(`[data-project-go="${pack}"]`).click();
  await openFarmConversation(page);
  await expect(page.locator('[data-farm-enter]')).toBeVisible({ timeout: 20000 });
  await expect(page.locator('[data-farm-enter]')).toBeEnabled();
  await page.locator('[data-farm-enter]').click();
  await expect(page.locator('#farm-screen')).toBeHidden();
  await expectLiveWorld(page.locator('#world'));
  await expect.poll(async () => (await observation(page)).world_view.id).toBe(pack);
  return observation(page);
}

async function acceptResident(page) {
  const current = await observation(page);
  const resident = current.world_view.entities.find(entity => entity.id === 'mentor');
  await clickWorld(page.locator('#world'), resident.position.x, resident.position.y);
  await interactAtEntity(page, 'mentor');
  await expect(page.locator('#panel-content')).toContainText(resident.name.split('·').at(-1).trim());
  await page.getByRole('button', { name: '接受委托', exact: true }).click();
  await expect.poll(async () => (await observation(page)).progress.quest_started).toBe(true);
}

async function openLedger(page) {
  await acceptResident(page);
  await interactWithQuest(page, 'gsm8k-s1');
  await expect(page.locator('.bench[data-kind="ledger"]')).toBeVisible();
  await expect(page.locator('.bench-prompt')).toContainText('Janet');
  await expect(page.locator('.farm-commission')).toContainText('米洛');
}

async function submitLedger(page, answer) {
  if(await page.locator('[data-bench-start]').isVisible())await page.locator('[data-bench-start]').click();
  await page.locator('#answer-input').fill(answer);
  await page.getByRole('button', { name: '提交数字', exact: true }).click();
}

async function returnFromWorkbench(page) {
  await page.getByRole('button', { name: '离开任务', exact: true }).click();
  await expect(page.locator('#panel')).toBeHidden();
  await expect.poll(async () => (await observation(page)).challenge).toBeNull();
  await page.locator('[data-farm-home]').click();
  await expect(page.locator('#farm-screen')).toBeVisible();
}

test('A real evaluated commission restores the farm once, survives refresh, and replay grants nothing', async ({ page }) => {
  test.setTimeout(90000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await openFarm(page);
  const restore = await openBoard(page);
  await expect(restore).toBeDisabled();
  await page.locator('[data-project-go="gsm8k"]').click();
  await openFarmConversation(page);
  await expect(page.locator('[data-farm-enter]')).toBeEnabled({ timeout: 20000 });
  await page.locator('[data-farm-enter]').click();
  await expectLiveWorld(page.locator('#world'));
  await openLedger(page);
  const runId = (await observation(page)).run_id;

  await submitLedger(page, '17');
  await expect(page.locator('.challenge-feedback')).toContainText('数目不符');
  expect((await observation(page)).progress.completed).not.toContain('gsm8k-s1');
  await returnFromWorkbench(page);
  await expect.poll(async () => (await observation(page, runId)).status).toBe('PAUSED');
  await expect(page.locator('#farm-screen')).toHaveAttribute('data-completed-stages', '0');
  await expect(await openBoard(page)).toBeDisabled();

  // The failed attempt remains in the same authoritative workbench on return.
  await page.locator('[data-project-go="gsm8k"]').click();
  await openFarmConversation(page);
  await expect(page.locator('[data-farm-enter]')).toBeEnabled({ timeout: 20000 });
  await page.locator('[data-farm-enter]').click();
  await expectLiveWorld(page.locator('#world'));
  expect((await observation(page)).challenge).toBeNull();
  await interactWithQuest(page, 'gsm8k-s1');
  await expect(page.locator('.bench[data-kind="ledger"]')).toBeVisible();
  expect((await observation(page)).run_id).toBe(runId);
  expect((await observation(page)).challenge.attempts).toBe(1);
  await submitLedger(page, '18');
  await expect(page.locator('.bench-result')).toBeVisible();
  await expect(page.locator('.farm-result-outcome')).toContainText('杂货铺木招牌');
  expect((await observation(page)).progress.completed).toContain('gsm8k-s1');
  await page.locator('[data-farm-result-home]').click();
  await expect(page.locator('#farm-screen')).toBeVisible();
  await expect(page.locator('#farm-screen')).toHaveAttribute('data-completed-stages', '1');
  await expect.poll(async () => (await observation(page, runId)).status).toBe('PAUSED');

  const ready = await openBoard(page);
  await expect(page.locator('[data-request="gsm8k"]')).toHaveClass(/is-done/);
  await expect(ready).toBeEnabled();
  await ready.click();
  await expect(page.locator('#farm-screen')).toHaveAttribute('data-restored-projects', /first-stall/);
  await expect(page.locator('[data-project-restore="first-stall"]')).toBeDisabled();
  await expect(page.locator('[data-project-restore="first-stall"]')).toContainText('已经布置好了');
  await page.screenshot({ path: 'test-results/farm-project-restored.png', fullPage: true });

  await page.reload();
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  await expect(page.locator('#farm-screen')).toHaveAttribute('data-completed-stages', '1');
  await expect(page.locator('#farm-screen')).toHaveAttribute('data-restored-projects', /first-stall/);
  await expect(await openBoard(page)).toBeDisabled();
  await page.getByRole('button', { name: '关闭委托手账', exact: true }).click();

  await page.locator('[data-farm-history]').click();
  await page.locator(`[data-replay="${runId}"]`).click();
  await expect(page.locator('#mode-tag')).toHaveText('REPLAY');
  await page.locator('[data-hud-tab="agent"]').click();
  await page.locator('#speed').selectOption('350');
  await page.locator('#pause').click();
  await expect(page.locator('#rune-count')).toHaveText('1 / 3', { timeout: 30000 });
  await page.locator('[data-farm-home]').click();
  await expect(page.locator('#farm-screen')).toBeVisible();
  await expect(page.locator('#farm-screen')).toHaveAttribute('data-completed-stages', '1');
  await expect(await openBoard(page)).toBeDisabled();
  expect((await observation(page, runId)).progress.completed).toEqual(['gsm8k-s1']);
  expect(errors).toEqual([]);
});

test('Visiting another resident pauses the previous run and restores its unfinished workbench', async ({ page }) => {
  await openFarm(page);
  const first = await enterFromBoard(page, 'gsm8k');
  await openLedger(page);
  await page.locator('#tape-expr').fill('16 - 3');
  await page.getByRole('button', { name: '记一步', exact: true }).click();
  await expect(page.locator('.tape-value')).toHaveText('13');
  await submitLedger(page, '17');
  await expect(page.locator('.challenge-feedback')).toContainText('数目不符');
  await returnFromWorkbench(page);

  const second = await enterFromBoard(page, 'math', 'festival');
  expect(second.run_id).not.toBe(first.run_id);
  const paused = await observation(page, first.run_id);
  expect(paused.status).toBe('PAUSED');
  expect(paused.challenge).toBeNull();
  expect(paused.remaining_budget.submissions).toBe(1);

  await page.locator('[data-farm-home]').click();
  await expect(page.locator('#farm-screen')).toBeVisible();
  await enterFromBoard(page, 'gsm8k');
  expect((await observation(page)).challenge).toBeNull();
  await interactWithQuest(page, 'gsm8k-s1');
  await expect(page.locator('.bench[data-kind="ledger"]')).toBeVisible();
  const resumed = await observation(page);
  expect(resumed.run_id).toBe(first.run_id);
  expect(resumed.status).toBe('RUNNING');
  expect(resumed.challenge.id).toBe('gsm8k-s1');
  expect(resumed.challenge.attempts).toBe(1);
  expect(resumed.challenge.state.tape).toEqual([{ expr: '16 - 3', value: '13' }]);
  await expect(page.locator('.tape-value')).toHaveText('13');
  expect((await observation(page, second.run_id)).status).toBe('PAUSED');
  await expect(page.locator('#farm-screen')).toHaveAttribute('data-completed-stages', '0');
});

test('A 390px journal keeps project selection, scrolling, and an earned restoration usable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openFarm(page);
  const festival = await openBoard(page, 'festival');
  await expect(page.locator('[data-project-select="festival"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-request]')).toHaveCount(4);
  await festival.scrollIntoViewIfNeeded();
  const bounds = await festival.boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
  expect(bounds.y).toBeGreaterThanOrEqual(0);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(844);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/farm-project-journal-mobile.png', fullPage: true });

  await page.locator('[data-project-select="first-stall"]').click();
  await page.locator('[data-project-go="gsm8k"]').click();
  await openFarmConversation(page);
  await expect(page.locator('[data-farm-enter]')).toBeEnabled({ timeout: 20000 });
  await page.locator('[data-farm-enter]').click();
  await expectLiveWorld(page.locator('#world'));
  await openLedger(page);
  await submitLedger(page, '18');
  await expect(page.locator('[data-farm-result-home]')).toBeVisible();
  await page.locator('[data-farm-result-home]').click();
  await expect(page.locator('#farm-screen')).toBeVisible();
  const ready = await openBoard(page);
  await expect(ready).toBeEnabled();
  await ready.scrollIntoViewIfNeeded();
  const button = await ready.boundingBox();
  expect(button.x + button.width).toBeLessThanOrEqual(390);
  expect(button.y + button.height).toBeLessThanOrEqual(844);
  await ready.click();
  await expect(page.locator('#farm-screen')).toHaveAttribute('data-restored-projects', /first-stall/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/farm-project-restored-mobile.png', fullPage: true });
});
