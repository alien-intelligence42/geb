import { test, expect } from '@playwright/test';
import { clickWorld, expectLiveWorld, interactAtEntity, interactWithQuest } from './world-helpers.js';

async function createRun(request, world) {
  const response = await request.post('/api/v1/sessions', { data: {
    actor: 'human', world, mode: 'adventure', model: 'builtin', seed: 42,
    max_actions: 1000, max_seconds: 7200, max_cost_usd: 1,
  } });
  expect(response.ok()).toBe(true);
  return response.json();
}

async function observation(page) {
  return page.evaluate(async () => {
    const id = localStorage.getItem('geb.lastRun');
    const token = JSON.parse(localStorage.getItem('geb.credentials'))[id];
    const response = await fetch(`/api/v1/sessions/${id}/observation`, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error(`Observation failed: ${response.status}`);
    return response.json();
  });
}

async function prepare(page, runs) {
  await page.addInitScript(runs => {
    localStorage.setItem('geb.credentials', JSON.stringify(Object.fromEntries(runs.map(run => [run.run_id, run.token]))));
    if (!localStorage.getItem('geb.lastRun')) localStorage.setItem('geb.lastRun', runs[0].run_id);
  }, runs);
  await page.goto('/');
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  await page.locator('[data-farm-resume]').click();
  await expectLiveWorld(page.locator('#world'));
}

async function acceptResident(page) {
  const resident = (await observation(page)).world_view.entities.find(entity => entity.id === 'mentor');
  await clickWorld(page.locator('#world'), resident.position.x, resident.position.y);
  await interactAtEntity(page, 'mentor');
  await page.getByRole('button', { name: '接受委托', exact: true }).click();
}

async function openStage(page, id, kind) {
  await page.locator('[data-hud-tab="quest"]').click();
  await interactWithQuest(page, id);
  await expect(page.locator(`.bench[data-kind="${kind}"]`)).toBeVisible();
}

test('Leaving during a code save waits for its queued run, then restores walking', async ({ page, request }) => {
  test.setTimeout(90000);
  const health = await (await request.get('/api/v1/health')).json();
  test.skip(!health.code_sandbox_ready, 'The code sequence needs the local Python sandbox.');
  const run = await createRun(request, 'livecodebench');
  await prepare(page, [run]);
  await acceptResident(page);
  await openStage(page, 'livecodebench-s1', 'code');
  await page.locator('#answer-input').fill('[2,1,3,2,1,0,0]');
  await page.getByRole('button', { name: '提交输出', exact: true }).click();
  await expect(page.locator('.bench-result')).toBeVisible();
  await page.getByRole('button', { name: '回到地图', exact: true }).click();
  await openStage(page, 'livecodebench-s2', 'code');
  await page.locator('#code-editor').fill('print(0)\n');

  let release, intercepted;
  const gate = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { intercepted = resolve; });
  const actions = [];
  await page.route(`**/api/v1/sessions/${run.run_id}/actions`, async route => {
    const action = route.request().postDataJSON().action;
    if (action.type === 'task_action') actions.push(action.params.name);
    if (action.type === 'task_action' && action.params.name === 'write') {
      intercepted();
      await gate;
    }
    await route.continue();
  });
  try {
    await page.getByRole('button', { name: '运行公开样例', exact: true }).click();
    await started;
    await page.getByRole('button', { name: '离开任务', exact: true }).click();
    await expect(page.locator('#toast')).toContainText('正在保存');
    release();
    await expect.poll(async () => (await observation(page)).challenge, { timeout: 20000 }).toBeNull();
    await expect(page.locator('#panel')).toBeHidden();
    expect(actions).toEqual(['write', 'run', 'leave']);
    const world = (await observation(page)).world_view;
    const origin = world.walk_position ?? world.player;
    await page.locator('#world').focus();
    await page.keyboard.down('ArrowDown');
    try {
      await expect.poll(async () => {
        const w = (await observation(page)).world_view;
        return (w.walk_position ?? w.player).y;
      }).toBeGreaterThan(origin.y + .2);
    } finally { await page.keyboard.up('ArrowDown'); }
  } finally { release(); }
});

test('Unsent web input stays with its run when leaving, switching runs and refreshing', async ({ page, request }) => {
  test.setTimeout(90000);
  const first = await createRun(request, 'webarena'), second = await createRun(request, 'webarena');
  await prepare(page, [first, second]);
  const site = page.locator('.browser-page');
  const openReport = async () => {
    await acceptResident(page);
    await openStage(page, 'webarena-s1', 'web');
    await site.getByRole('link', { name: 'Reports', exact: true }).click();
    await site.getByRole('link', { name: 'Bestsellers', exact: true }).click();
    await expect(site.getByLabel('From', { exact: true })).toBeVisible();
  };
  const returnFarm = async () => {
    await page.locator('[data-task-home]').click();
    await expect(page.locator('#farm-screen')).toBeVisible();
    await expect.poll(async () => (await observation(page)).status).toBe('PAUSED');
  };
  const resume = async id => {
    await page.evaluate(id => localStorage.setItem('geb.lastRun', id), id);
    await page.locator('[data-farm-resume]').click();
    await expect(page.locator('#farm-screen')).toBeHidden();
    await expect.poll(async () => (await observation(page)).run_id).toBe(id);
  };
  await openReport();
  const initial = await site.getByLabel('From', { exact: true }).inputValue();
  await site.getByLabel('From', { exact: true }).fill('2022-01-01');
  await returnFarm();
  await resume(second.run_id);
  await openReport();
  await expect(site.getByLabel('From', { exact: true })).toHaveValue(initial);
  await site.getByLabel('From', { exact: true }).fill('2023-06-01');
  await returnFarm();
  await resume(first.run_id);
  await openStage(page, 'webarena-s1', 'web');
  await expect(site.getByLabel('From', { exact: true })).toHaveValue('2022-01-01');
  await page.reload();
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  await page.locator('[data-farm-resume]').click();
  await expect(page.locator('.bench[data-kind="web"]')).toBeVisible();
  await expect(site.getByLabel('From', { exact: true })).toHaveValue('2022-01-01');
});
