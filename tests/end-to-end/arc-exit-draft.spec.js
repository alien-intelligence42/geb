import { test, expect } from '@playwright/test';
import { clickWorld, interactAtEntity, interactWithQuest, openFarmConversation } from './world-helpers.js';

async function observation(page) {
  return page.evaluate(async () => {
    const id = localStorage.getItem('geb.lastRun');
    const token = JSON.parse(localStorage.getItem('geb.credentials'))[id];
    return (await fetch(`/api/v1/sessions/${id}/observation`, {
      headers: { Authorization: `Bearer ${token}` },
    })).json();
  });
}

async function enterLocation(page, pack) {
  await expect(page.locator('#farm-screen')).toBeVisible();
  const overview = page.getByRole('button', { name: '查看整幅农场地图', exact: true });
  if (await overview.getAttribute('aria-pressed') !== 'true') await overview.click();
  await page.locator(`[data-farm-location="${pack}"]`).click();
  await openFarmConversation(page);
  await expect(page.locator('[data-farm-enter]')).toBeEnabled({ timeout: 20000 });
  await page.locator('[data-farm-enter]').click();
  await expect(page.locator('#farm-screen')).toBeHidden();
  await expect(page.locator('#world')).toHaveAttribute('data-world', pack);
  return observation(page);
}

async function openBoard(page) {
  await page.locator('[data-hud-tab="quest"]').click();
  await interactWithQuest(page, 'arc12-s1');
  await expect(page.locator('.bench[data-kind="arc"]')).toBeVisible();
}

async function expectDraft(page) {
  await expect(page.locator('[data-arc-cell="0,0"]')).toHaveClass(/arc-color-4/);
  await expect(page.locator('[data-arc-cell="3,3"]')).toHaveClass(/arc-color-8/);
  await expect(page.locator('#arc-rows')).toHaveValue('4');
  await expect(page.locator('#arc-cols')).toHaveValue('4');
  await expect(page.locator('[data-arc-color="8"]')).toHaveAttribute('aria-pressed', 'true');
  expect((await observation(page)).remaining_budget.submissions).toBe(0);
}

test('Unsubmitted ARC drawing and resized grid survive leaving, another region and refresh', async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  const first = await enterLocation(page, 'arc12');
  const resident = first.world_view.entities.find(entity => entity.id === 'mentor');
  await clickWorld(page.locator('#world'), resident.position.x, resident.position.y);
  await interactAtEntity(page, 'mentor');
  await page.getByRole('button', { name: '接受委托', exact: true }).click();
  await openBoard(page);
  await page.locator('[data-arc-color="4"]').click();
  await page.locator('[data-arc-cell="0,0"]').click();
  await page.locator('#arc-rows').fill('4');
  await page.locator('#arc-cols').fill('4');
  await page.locator('#arc-resize').click();
  await page.locator('[data-arc-color="8"]').click();
  await page.locator('[data-arc-cell="3,3"]').click();
  await expectDraft(page);

  await page.locator('[data-task-home]').click();
  await expect(page.locator('#farm-screen')).toBeVisible();
  expect((await observation(page)).challenge).toBeNull();
  const other = await enterLocation(page, 'gsm8k');
  expect(other.run_id).not.toBe(first.run_id);
  await page.locator('[data-farm-home]').click();
  const resumed = await enterLocation(page, 'arc12');
  expect(resumed.run_id).toBe(first.run_id);
  await openBoard(page);
  await expectDraft(page);

  await page.locator('[data-task-home]').click();
  await expect(page.locator('#farm-screen')).toBeVisible();
  await page.reload();
  await expect(page.locator('#connection')).toHaveText('本地核心已连接');
  await page.locator('[data-farm-resume]').click();
  await expect(page.locator('#farm-screen')).toBeHidden();
  await expect(page.locator('#world')).toHaveAttribute('data-world', 'arc12');
  await openBoard(page);
  await expectDraft(page);
  expect((await observation(page)).run_id).toBe(first.run_id);
});
