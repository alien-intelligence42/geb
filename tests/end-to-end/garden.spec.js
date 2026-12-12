import { test, expect } from '@playwright/test';

async function visit(page) {
  await page.goto('/');
  await expect(page.locator('#connection')).toHaveClass(/online/);
}

async function status(page) {
  return page.evaluate(async () => {
    const id = localStorage.getItem('geb.lastRun');
    const token = JSON.parse(localStorage.getItem('geb.credentials'))[id];
    const response = await fetch('/api/v1/sessions/' + id + '/results', {
      headers: { Authorization: 'Bearer ' + token },
    });
    return response.json();
  });
}

test('The phone garden works without an expedition and keeps each size, the album and quiet mode on reload', async ({ page }) => {
  await page.setViewportSize({width: 390, height: 844});
  await visit(page);
  await page.locator('.welcome [data-quiet]').click();
  await page.locator('.welcome [data-open-garden]').click();
  await expect(page.locator('.stream-board')).toBeInViewport({ratio: 1});
  await expect(page.locator('[data-tile]')).toHaveCount(9);
  await expect(page.locator('#garden-flow')).toHaveText('通水 4 / 9 格');
  const suggested = page.locator('.stream-board .suggested');
  const first = await suggested.getAttribute('data-tile');
  await suggested.click();
  await expect(page.locator('#garden-objective')).toHaveText('花开 1 / 2');
  await expect(page.locator('#garden-flow')).toHaveText('通水 5 / 9 格');
  await page.keyboard.press('Control+z');
  await expect(page.locator(`[data-tile="${first}"]`)).toBeFocused();
  await expect(page.locator('#garden-flow')).toHaveText('通水 4 / 9 格');
  await page.keyboard.press('Enter');
  await page.locator('#garden-undo').click();
  await expect(page.locator('#garden-objective')).toHaveText('花开 0 / 2');
  await suggested.click();
  await page.locator('[data-size="4"]').click();
  await expect(page.locator('[data-tile]')).toHaveCount(16);
  await page.locator('#garden-hint').click();
  await expect(suggested).toBeFocused();
  await page.keyboard.press('Enter');
  const progress = await page.locator('.stream-board').innerHTML();
  await page.locator('[data-size="5"]').click();
  await expect(page.locator('[data-tile]')).toHaveCount(25);
  await expect(page.locator('.stream-board')).toBeInViewport({ratio:1});
  await page.reload();
  await expect(page.locator('.welcome [data-quiet]')).toHaveAttribute('aria-pressed','true');
  await page.locator('.welcome [data-open-garden]').click();
  await expect(page.locator('[data-tile]')).toHaveCount(25);
  await page.locator('[data-size="4"]').click();
  await expect(page.locator('#garden-undo')).toBeEnabled();
  const masks = html => [...html.matchAll(/data-state="(.+?)"/g)].map(match => match[1]);
  expect(masks(await page.locator('.stream-board').innerHTML())).toEqual(masks(progress));
  await page.locator('[data-size="3"]').click();
  await expect(page.locator('#garden-objective')).toHaveText('花开 1 / 2');
  await suggested.click();
  await expect(page.locator('#garden-next')).toBeVisible();
  await expect(page.locator('#garden-flow')).toHaveText('通水 9 / 9 格');
  await expect(page.locator('#garden-count')).toHaveText('1 / 6');
  await page.reload();
  await page.locator('.welcome [data-open-garden]').click();
  await expect(page.locator('#garden-count')).toHaveText('1 / 6');
  await page.locator('#garden-next').click();
  await expect(page.locator('#garden-undo')).toBeDisabled();
  await expect(page.locator('#garden-count')).toHaveText('1 / 6');
  await page.keyboard.press('Escape');
  await expect(page.locator('.welcome')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('geb.lastRun'))).toBeNull();
});

test('More gardens remain playable after all six flowers bloom, with no extra awards for revisiting', async ({page}) => {
  await visit(page);
  await page.locator('.welcome [data-set-locale="en"]').click();
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await page.locator('.welcome [data-open-garden]').click();
  const board = page.locator('#garden');
  for (let i = 1; i <= 7; i++) {
    for (let tap = 0; tap < 27 && !await page.locator('#garden-next').isVisible(); tap++) {
      await page.locator('#garden-hint').click();
      await page.locator('.stream-board .suggested').click();
    }
    await expect(page.locator('#garden-next')).toBeVisible();
    await expect(board.locator('#garden-count')).toHaveText(Math.min(i, 6)+' / 6');
    await expect(board.locator('#garden-save')).toContainText('Gardens watered · '+i+' ·');
    expect(await board.innerText()).not.toMatch(/\p{Script=Han}/u);
    if (i !== 7) await page.locator('#garden-next').click();
  }
  await board.locator('[data-plant="3"]').click();
  await expect(board.locator('#garden-arrangement')).toContainText('Daisy');
  await page.keyboard.press('Escape');
  await page.locator('#start-human').click();
  await expect(page.locator('.garden-link .bloom')).toHaveCount(6);
  const box = await page.locator('#world').boundingBox();
  await page.locator('#world').click({position: {x:box.width*3.5/16, y:box.height*8.5/12}});
  await expect(board.locator('#garden-arrangement')).toContainText('Daisy');
  await expect(board.locator('#garden-save')).toContainText('Gardens watered · 7 ·');
});

test('Garden breaks stop the adventure clock and retain a tucked-away answer and the next waypoint', async ({page}) => {
  await visit(page);
  await page.locator('#start-human').click();
  await expect(page.locator('[data-quest-entity="supply"]')).toBeDisabled();
  await page.locator('#meet-mentor').click();
  await page.locator('#accept-quest').click();
  await expect(page.locator('#next-stop')).toHaveAttribute('data-target','supply');
  await page.locator('#next-stop').click();
  await page.locator('#answer-input').fill('49');
  await page.keyboard.press('Escape');
  await expect(page.locator('#next-stop')).toContainText('继续挑战');
  const before = await status(page);
  await page.locator('.garden-link').click();
  await expect(page.locator('#garden')).toBeVisible();
  const paused = await status(page);
  expect(paused.status).toBe('PAUSED');
  await page.locator('.suggested').click();
  await page.locator('.suggested').click();
  const after = await status(page);
  expect(after.metrics.latency_ms).toBe(paused.metrics.latency_ms);
  expect(after.metrics.game_actions).toBe(before.metrics.game_actions);
  await page.locator('#garden [data-close]').click();
  await expect(page.locator('#next-stop')).toContainText('继续挑战');
  await expect(page.locator('.garden-link .bloom')).toHaveCount(1);
  await page.locator('#next-stop').click();
  await expect(page.locator('#answer-input')).toHaveValue('49');
  await page.locator('#challenge-form button[type="submit"]').click();
  await expect(page.locator('#next-stop')).toHaveAttribute('data-target','runes');
  await page.locator('#clock-pause').click();
  await expect(page.locator('#map-hint')).toHaveText('远征已暂停');
  await page.locator('.garden-link').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#map-hint')).toHaveText('远征已暂停');
  await page.locator('#next-stop').click();
  await expect(page.locator('#next-stop')).toHaveAttribute('data-target','runes');
  expect((await status(page)).status).toBe('RUNNING');
});
