import { test, expect } from '@playwright/test';

async function openWorlds(page) {
  await page.goto('/');
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  await page.getByRole('button', { name: '开始冒险', exact: true }).click();
  await page.getByRole('button', { name: /远征地图/ }).click();
}

test('The complete catalog pages through every source task and searches beyond the first page', async ({ page }) => {
  const requests = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === '/api/v1/tasks') requests.push(url);
  });
  await openWorlds(page);
  expect(requests).toHaveLength(0);
  await page.locator('[data-tasks=""]').click();
  await expect(page.locator('#catalog-summary')).toHaveText('共收录 33 题 · 当前筛选 33 题 · 显示 1–24');
  await expect(page.locator('[data-task-id]')).toHaveCount(24);
  const ids = await page.locator('[data-task-id]').evaluateAll(cards => cards.map(card => card.dataset.taskId));
  await page.getByRole('button', { name: '下一页', exact: true }).click();
  await expect(page.locator('#catalog-summary')).toContainText('显示 25–33');
  await expect(page.locator('[data-task-id]')).toHaveCount(9);
  ids.push(...await page.locator('[data-task-id]').evaluateAll(cards => cards.map(card => card.dataset.taskId)));
  expect(new Set(ids).size).toBe(33);
  await expect(page.locator('#catalog-next')).toBeDisabled();
  expect(requests.map(url => url.searchParams.get('offset'))).toEqual(['0', '24']);
  expect(requests.every(url => url.searchParams.get('limit') === '24')).toBe(true);

  await page.getByLabel('Benchmark', { exact: true }).selectOption('gsm8k');
  await expect(page.locator('#catalog-summary')).toContainText('当前筛选 31 题 · 显示 1–24');
  await page.getByLabel('数据切分', { exact: true }).selectOption('test');
  await expect(page.locator('[data-task-id]')).toHaveCount(10);
  await expect(page.locator('#catalog-summary')).toContainText('当前筛选 10 题 · 显示 1–10');
  await page.getByLabel('搜索题目', { exact: true }).fill('pagination fixture 29');
  await expect(page.locator('[data-task-id]')).toHaveCount(1);
  await expect(page.locator('[data-task-id]')).toHaveAttribute('data-task-id', 'qa-page-029');
  await page.getByRole('button', { name: '阅读原题', exact: true }).click();
  await expect(page.locator('.catalog-prompt')).toHaveText('Synthetic pagination fixture 29: count twelve items.');
  await expect(page.locator('#task-catalog')).not.toContainText('PRIVATE_REFERENCE_SOLUTION');
  await page.getByRole('button', { name: '返回题目列表', exact: true }).click();
  await expect(page.getByLabel('搜索题目', { exact: true })).toHaveValue('pagination fixture 29');
  await expect(page.locator('[data-task-id]')).toHaveCount(1);
  await page.getByLabel('搜索题目', { exact: true }).fill('no matching task');
  await expect(page.locator('#catalog-summary')).toContainText('当前筛选 0 题');
  await expect(page.locator('.empty-state')).toContainText('没有符合条件的题目');
  await expect(page.locator('#catalog-prev')).toBeDisabled();
  await expect(page.locator('#catalog-next')).toBeDisabled();
});

test('Catalog-only tasks can be read on mobile while preserving their execution prerequisites', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWorlds(page);
  await page.locator('[data-tasks="swebench"]').click();
  await expect(page.locator('[data-task-id]')).toHaveCount(1);
  await expect(page.locator('[data-task-id]')).toContainText('已收录原题');
  await expect(page.locator('[data-import-human]')).toHaveCount(0);
  await page.getByRole('button', { name: '阅读原题', exact: true }).click();
  await expect(page.locator('.catalog-detail')).toContainText('Synthetic fixture: repair the failing counter.');
  await expect(page.locator('.catalog-detail')).toContainText('Repository: fixture/example');
  await expect(page.locator('.catalog-detail')).toContainText('需要隔离代码环境与原生测试。');
  await expect(page.locator('[data-import-human]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.locator('#panel').evaluate(panel => panel.scrollWidth <= panel.clientWidth)).toBe(true);
  await page.getByRole('button', { name: '返回题目列表', exact: true }).click();
  await expect(page.getByLabel('Benchmark', { exact: true })).toHaveValue('swebench');
  await expect(page.locator('[data-task-id]')).toHaveCount(1);
});

test('Every benchmark exposes its catalog, including missing data and import failures', async ({ page }) => {
  await page.route('**/api/v1/tasks?**', async route => {
    const response = await route.fetch();
    const body = await response.json();
    body.sources = [{ pack: 'math', status: 'failed', imported: 0, playable: 0, reason: 'Fixture source download unavailable', source_url: 'https://example.org/fixture-source' }];
    await route.fulfill({ response, json: body });
  });
  await openWorlds(page);
  await expect(page.locator('.world-card [data-tasks]')).toHaveCount(10);
  await page.locator('[data-tasks="math"]').click();
  await expect(page.locator('#catalog-summary')).toContainText('当前筛选 0 题');
  await expect(page.locator('.empty-state')).toContainText('尚未导入源题目');
  await expect(page.locator('#catalog-status')).toContainText('Fixture source download unavailable');
  await expect(page.locator('#catalog-status')).toContainText('导入未完成');
  await expect(page.getByRole('link', { name: '查看官方题库 ↗', exact: true })).toBeVisible();
});
