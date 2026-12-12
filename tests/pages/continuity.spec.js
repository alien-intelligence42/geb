import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page, baseURL }) => {
  await page.goto(baseURL);
  await page.locator('#start-human').click();
  await expect(page.locator('#meet-mentor')).toBeVisible();
});

async function acceptQuest(page) {
  await page.locator('#meet-mentor').click();
  await page.locator('#panel[open] #accept-quest').click();
  await expect(page.locator('#panel')).toBeHidden();
}

async function reloadAndResume(page) {
  await page.reload();
  await page.locator('#panel[open] #resume-last').click();
}

async function visitToolSanctumAndResume(page) {
  const guild = await page.evaluate(() => localStorage.getItem('geb.guild.lastRun'));
  await page.keyboard.press('Escape');
  await expect(page.locator('#panel')).toBeHidden();
  await page.locator('.rail [data-open="worlds"]').click();
  await page.locator('[data-zone="bfcl"]').click();
  await page.locator('#zone-human').click();
  await expect(page.locator('#world-title')).toHaveText('Tool Sanctum');
  await page.locator('.rail [data-open="library"]').click();
  await page.locator(`#panel[open] [data-resume="${guild}"]`).click();
}

test('Milo’s answer survives a reload and a trip to another region', async ({ page }) => {
  await acceptQuest(page);
  await page.locator('[data-quest-entity="supply"]').click();
  const answer = page.locator('#panel[open] #answer-input');
  await answer.fill('49');
  await reloadAndResume(page);
  await expect(answer).toHaveValue('49');
  await visitToolSanctumAndResume(page);
  await expect(answer).toHaveValue('49');
  await page.locator('#panel[open] #challenge-form [type="submit"]').click();
  await expect(page.locator('#rune-count')).toHaveText('1 / 3');
});

test('Bumping the mentor is quiet and only leaving the rune trial resets the grid', async ({ page }) => {
  await acceptQuest(page);
  await page.locator('#world').press('ArrowUp');
  await page.locator('#clock-pause').click();
  await expect(page.locator('#next-stop')).toContainText('Resume');
  await expect(page.locator('#coordinates')).toHaveText('07 : 06');
  await expect(page.locator('#toast')).not.toHaveClass(/visible/);
  await page.locator('#clock-pause').click();
  await page.locator('[data-quest-entity="runes"]').click();

  const cells = page.locator('#panel[open] [data-cell]');
  const painted = page.locator('#panel[open] [data-cell][aria-pressed="true"]');
  await cells.nth(2).click();
  await cells.nth(4).click();
  for (const resume of [reloadAndResume, visitToolSanctumAndResume]) {
    await resume(page);
    await expect(painted).toHaveCount(2);
    for (const i of [2, 4]) await expect(cells.nth(i)).toHaveAttribute('aria-pressed', 'true');
  }
  await page.locator('#panel[open] #leave-challenge').click();
  await expect(page.locator('#panel')).toBeHidden();
  await page.locator('#interaction-prompt').click();
  await expect(cells.first()).toBeVisible();
  await expect(painted).toHaveCount(0);
});

test('A finished replay can restart from the first frame and play to the end', async ({ page }) => {
  const coordinates = page.locator('#coordinates');
  for (const y of [8, 7]) {
    await page.locator('#world').press('ArrowUp');
    await expect(coordinates).toHaveText(`07 : 0${y}`);
  }
  await page.locator('.rail [data-open="library"]').click();
  await page.locator('#panel[open] [data-replay]').click();
  const step = page.locator('#step');
  const play = page.locator('#pause');
  await expect(coordinates).toHaveText('07 : 09');
  await step.click();
  await expect(coordinates).toHaveText('07 : 08');
  await step.click();
  await expect(coordinates).toHaveText('07 : 07');
  await expect(step).toBeDisabled();
  await expect(play).toContainText('Restart');
  await play.click();
  await expect(coordinates).toHaveText('07 : 09');
  await expect(coordinates).toHaveText('07 : 07');
  await expect(step).toBeDisabled();
  await expect(play).toContainText('Restart');
});
