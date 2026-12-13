import { test, expect } from '@playwright/test';

test('艾琳会转身，四面都可以交谈，接下委托后还能问路', async ({ page, baseURL }) => {
  await page.addInitScript(() => localStorage.setItem('geb.locale', 'zh-CN'));
  await page.goto(baseURL);
  await page.locator('.welcome [data-quiet]').click();
  await page.locator('#start-human').click();
  const map = page.locator('#world');
  const prompt = page.locator('#interaction-prompt');
  await expect(page.locator('#meet-mentor')).toBeVisible();
  const poses = new Set();
  // Sample just Eileen's head and shoulders in the actual 2x canvas.
  async function portrait() {
    return map.evaluate(async canvas => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const ctx = canvas.getContext('2d');
      const data = ctx.getImageData((7 * 32 + 9) * 2, (5 * 32 + 6) * 2, 28, 32).data;
      return data.reduce((hash, value) => (hash * 31 + value) | 0, 0);
    });
  }
  async function move(key, x, y) {
    await map.press(key);
    await expect(page.locator('#coordinates')).toHaveText(`0${x} : 0${y}`);
    if (y <= 7) await expect(prompt).toBeInViewport({ ratio: 1 });
  }
  await move('w', 7, 8);
  await move('w', 7, 7);
  await expect(prompt).toContainText('与艾琳交谈');
  await expect(prompt.locator('kbd')).toHaveText('E');
  await prompt.click();
  await page.locator('#accept-quest').click();
  await expect(page.locator('#coordinates')).toHaveText('07 : 06');
  await expect(prompt).toContainText('向艾琳问路');
  poses.add(await portrait());
  for (const [key, x, y] of [
    ['a', 6, 6], ['w', 6, 5], ['w', 6, 4], ['d', 7, 4], ['d', 8, 4], ['s', 8, 5],
  ]) {
    await move(key, x, y);
    if (x === 7 || y === 5) poses.add(await portrait());
  }
  expect(poses.size).toBe(4);
  await map.press('a');
  await expect(page.locator('#coordinates')).toHaveText('08 : 05');
  await map.press('e');
  await page.locator('#mentor-guide').click();
  await expect(page.locator('#panel[open] #answer-input')).toBeVisible();
});

test('Music starts with play, stays independent of effects and remembers mute', async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    window.contexts = [];
    window.AudioContext = class extends AudioContext {
      constructor(...args) {
        super(...args);
        window.contexts.push(this);
      }
    };
  });
  await page.goto(baseURL);
  const contexts = () => page.evaluate(() => window.contexts.map(c => c.state));
  const music = page.locator('.game-toolbar [data-music]');
  await expect(page.locator('#start-human')).toBeEnabled();
  expect(await contexts()).toEqual([]);
  await page.locator('#start-human').click();
  await expect.poll(contexts).toEqual(['running']);
  await expect(page.locator('#sound-toggle')).toHaveAttribute('aria-pressed', 'false');
  await music.click();
  await expect.poll(contexts).toEqual(['closed']);
  await page.reload();
  await expect(page.locator('.welcome [data-music]')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#resume-last').click();
  await expect(page.locator('#meet-mentor')).toBeVisible();
  expect(await contexts()).toEqual([]);
  await music.click();
  await expect.poll(contexts).toEqual(['running']);
  await page.locator('.rail [data-open="home"]').click();
  await expect(page.locator('.welcome [data-music]')).toHaveAttribute('aria-pressed', 'true');
});
