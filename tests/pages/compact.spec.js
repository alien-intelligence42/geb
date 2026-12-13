import { test, expect } from '@playwright/test';

test.use({ viewport: { width: 320, height: 480 }, isMobile: true, hasTouch: true });

test('A phone can page through runs, find a region in Chinese and resume the right save', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('geb.locale', 'zh-CN'));
  await page.goto('./');
  await page.locator('#start-human').tap();
  await expect(page.locator('#meet-mentor')).toBeVisible();
  for (const world of ['arc3', 'bfcl']) {
    await page.locator('.rail [data-open="worlds"]').tap();
    await page.locator(`[data-zone="${world}"]`).tap();
    await page.locator('#zone-human').tap();
    await expect(page.locator('#meet-mentor')).toBeVisible();
  }
  await page.locator('.rail [data-open="library"]').tap();
  await page.locator('#run-next').tap();
  await expect(page.locator('#run-list')).toContainText('公会大厅');
  await page.locator('#run-prev').tap();
  await expect(page.locator('#run-list')).toContainText('工具神殿');
  await page.setViewportSize({ width: 480, height: 320 });
  await expect(page.locator('#run-pager')).toContainText('1 / 3');
  await page.locator('#run-search').fill('折返迷廊');
  await expect(page.locator('#run-pager')).toBeHidden();
  await expect(page.locator('#run-list')).toContainText('未知迷宫');
  await expect(page.locator('#run-list [data-resume]')).toBeInViewport({ ratio: 1 });
  await page.locator('#run-list [data-resume]').tap();
  await expect(page.locator('#world-title')).toHaveText('Unknown Labyrinth');
});

test('Maze directions stay in reach after rotating a short phone', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#open-worlds')).toBeEnabled();
  await page.locator('[data-open-maze]').tap();
  await page.locator('#zone-human').tap();
  await page.locator('#meet-mentor').tap();
  await page.locator('#accept-quest').tap();
  await page.locator('#next-stop').tap();
  const panel = page.locator('#panel[open]');
  await panel.locator('[data-navigate="right"]').tap();
  await expect(panel.locator('.maze-cell').nth(1)).toHaveClass(/player/);
  for (const [width, height] of [[320, 480], [480, 320], [360, 640], [844, 390]]) {
    await page.setViewportSize({ width, height });
    await expect(panel.locator('#leave-challenge')).toBeInViewport({ ratio: 1 });
    await expect(panel.locator('.maze')).toBeInViewport({ ratio: 1 });
    expect(await panel.evaluate(el => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await panel.locator('[data-navigate="down"]').tap();
  await expect(panel.locator('.maze-cell').nth(5)).toHaveClass(/player/);
});

test('Short phones can use the touch row and the character prompt after rotation', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#open-worlds')).toBeEnabled();
  await page.locator('#start-human').tap();
  await expect(page.locator('#meet-mentor')).toBeVisible();
  for (const y of [8, 7, 6]) {
    await page.locator('[data-move="0,-1"]').tap();
    await expect(page.locator('#coordinates')).toHaveText(`07 : 0${y}`);
  }
  const prompt = page.locator('#interaction-prompt');
  const interact = page.locator('#touch-interact');
  await expect(interact).toBeInViewport({ ratio: 1 });
  await expect(prompt).toBeInViewport({ ratio: 1 });
  await interact.tap();
  await page.locator('#accept-quest').tap();

  const map = page.locator('#world');
  const { width, height } = await map.boundingBox();
  await map.tap({ position: { x: 3.5 * width / 16, y: 5.5 * height / 12 } });
  await expect(prompt).toContainText('Talk to Milo');
  await page.setViewportSize({ width: 480, height: 320 });
  await expect(prompt).toBeInViewport({ ratio: 1 });
  await expect(interact).toBeInViewport({ ratio: 1 });
  await prompt.tap();
  await expect(page.locator('#answer-input')).toBeVisible();
});

test('On small screens Eileen’s prompt leaves the portal and the three trials tappable', async ({ page }) => {
  await page.goto('./');
  await page.locator('#start-human').tap();
  await page.locator('#meet-mentor').tap();
  await page.locator('#accept-quest').tap();
  const prompt = page.locator('#interaction-prompt');
  await expect(prompt).toContainText('Ask Eileen');
  for (const [width, height] of [[320, 480], [480, 320]]) {
    await page.setViewportSize({width, height});
    await expect(prompt).toBeInViewport({ratio: 1});
    await expect(prompt.locator('kbd')).toBeVisible();
    expect(await page.locator('#world').evaluate(canvas => {
      const rect = canvas.getBoundingClientRect();
      return [[7, 2], [3, 4], [12, 4], [12, 7.7]].every(([x, y]) =>
        document.elementFromPoint(rect.x + (x + .5) * rect.width / 16, rect.y + (y + .5) * rect.height / 12) === canvas
      );
    })).toBe(true);
  }
  await prompt.tap();
  await expect(page.locator('#mentor-guide')).toBeVisible();
});
