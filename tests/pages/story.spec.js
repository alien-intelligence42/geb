import { test, expect } from '@playwright/test';

const patterns = [[2, 4, 7, 8], [0, 2, 5, 6], [0, 1, 5, 7, 8]];
const paths = ['dssdds', 'sddssd', 'dddsss'];

async function solve(page, world, trial) {
  const panel = page.locator('#panel[open]');
  if (world === 'guild' && trial === 0) {
    await panel.locator('#answer-input').fill('49');
  } else if (world === 'guild' && trial === 2) {
    for (const i of [0, 1, 2]) {
      const device = panel.locator('[data-switch]').nth(i);
      await device.click();
      await expect(device).toHaveAttribute('aria-checked', 'true');
    }
  } else if (world === 'maze') {
    const cells = panel.locator('.maze-cell');
    await expect(cells.first()).toHaveClass(/player/);
    let position = 0;
    for (const key of paths[trial]) {
      const right = key === 'd';
      if (trial === 0) await page.keyboard.press(key);
      if (trial === 1) await page.keyboard.press(right ? 'ArrowRight' : 'ArrowDown');
      if (trial === 2) await panel.locator(right ? '[data-navigate="right"]' : '[data-navigate="down"]').click();
      position += right ? 1 : 4;
      await expect(cells.nth(position)).toHaveClass(/player/);
    }
    await expect(panel.locator('.goal.player')).toBeVisible();
  } else {
    for (const i of patterns[world === 'guild' ? 0 : trial]) {
      await panel.locator('[data-cell]').nth(i).click();
    }
  }
  await panel.locator('#challenge-form [type="submit"]').click();
  await expect(page.locator('#rune-count')).toHaveText(`${trial + 1} / 3`);
}

async function finishChapter(page, world) {
  await page.locator('#meet-mentor').click();
  await page.locator('#panel[open] #accept-quest').click();
  for (const trial of [0, 1, 2]) {
    await page.locator('#next-stop').click();
    await solve(page, world, trial);
  }
  await page.locator('#next-stop').click();
  await page.locator('#panel[open] [data-open-journey]').click();
}

test('The full route can be played again while keeping the homecoming emblem', async ({ page, baseURL }) => {
  test.setTimeout(90000);
  await page.addInitScript(() => localStorage.setItem('geb.locale', 'zh-CN'));
  await page.goto(baseURL);
  await page.locator('#start-human').click();
  const next = page.locator('#panel[open] #story-continue');
  for (const world of ['guild', 'ruins', 'maze']) {
    await test.step(world, () => finishChapter(page, world));
    if (world !== 'maze') await next.click();
  }
  await expect(next).toHaveText('再走一次航路');
  await next.click();
  await finishChapter(page, 'guild');
  await expect(page.locator('.story-chapter')).toContainText('第一幕');
  await expect(page.locator('.story-reward')).toContainText('归航者徽记');
  await page.reload();
  await expect(page.locator('#open-worlds')).toBeEnabled();
  await expect(page.locator('#resume-last')).toHaveCount(0);
});
