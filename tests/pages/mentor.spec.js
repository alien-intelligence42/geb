import { test, expect } from '@playwright/test';

// Read the head and shoulders of the selected sprite, not the whole scene.
async function portrait(map, x, y) {
  return map.evaluate(async (canvas, [x, y]) => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const ctx = canvas.getContext('2d');
    const data = ctx.getImageData((x * 32 + 9) * 2, (y * 32 + 6) * 2, 28, 32).data;
    return data.reduce((hash, value) => (hash * 31 + value) | 0, 0);
  }, [x, y]);
}

test('玩家在艾琳旁边保留行进方向，原地转身不消耗行动，交谈时面向她', async ({ page, baseURL }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(baseURL);
  await page.locator('#start-human').click();
  await expect(page.locator('#meet-mentor')).toBeVisible();
  const map = page.locator('#world');
  for (const [key, x, y] of [['a', 6, 9], ['w', 6, 8], ['w', 6, 7], ['w', 6, 6], ['w', 6, 5]]) {
    await map.press(key);
    await expect(page.locator('#coordinates')).toHaveText(`0${x} : 0${y}`);
  }
  const player = () => portrait(map, 6, 5);
  const actions = await page.locator('#metric-actions').textContent();
  const up = await player();
  await map.press('ArrowRight');
  const right = await player();
  await map.press('Shift+ArrowDown');
  const down = await player();
  await map.press('Shift+a');
  const left = await player();
  expect(new Set([up, right, down, left]).size).toBe(4);
  await map.press('Shift+ArrowUp');
  expect(await player()).toBe(up);
  await expect(page.locator('#coordinates')).toHaveText('06 : 05');
  await expect(page.locator('#metric-actions')).toHaveText(actions);
  await expect(page.locator('#interaction-prompt')).toBeVisible();
  await map.press('e');
  await page.locator('#accept-quest').click();
  expect(await player()).toBe(right);
  await map.press('Shift+a');
  await page.locator('#clock-pause').click();
  await expect(page.locator('#interaction-prompt')).toBeHidden();
  await page.locator('#clock-pause').click();
  await expect(page.locator('#interaction-prompt')).toBeVisible();
  expect(await player()).toBe(left);
});

test('Holding a direction turns the player, releasing stays put and tapping walks', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(baseURL);
  await page.locator('#start-human').click();
  await page.locator('#meet-mentor').click();
  await page.locator('#accept-quest').click();
  const actions = await page.locator('#metric-actions').textContent();
  const player = () => portrait(page.locator('#world'), 7, 6);
  const up = await player();
  const left = page.locator('[data-move="-1,0"]');
  await left.hover();
  await page.mouse.down();
  await expect.poll(player).not.toBe(up);
  await page.mouse.up();
  await expect(page.locator('#coordinates')).toHaveText('07 : 06');
  await expect(page.locator('#metric-actions')).toHaveText(actions);
  await left.click();
  await expect(page.locator('#coordinates')).toHaveText('06 : 06');
});

test('艾琳会转身，四面都可以交谈，接下委托后还能问路', async ({ page, baseURL }) => {
  await page.addInitScript(() => localStorage.setItem('geb.locale', 'zh-CN'));
  await page.goto(baseURL);
  await page.locator('.welcome [data-quiet]').click();
  await page.locator('#start-human').click();
  const map = page.locator('#world');
  const prompt = page.locator('#interaction-prompt');
  await expect(page.locator('#meet-mentor')).toBeVisible();
  const poses = new Set();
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
  poses.add(await portrait(map, 7, 5));
  for (const [key, x, y] of [
    ['a', 6, 6], ['w', 6, 5], ['w', 6, 4], ['d', 7, 4], ['d', 8, 4], ['s', 8, 5],
  ]) {
    await move(key, x, y);
    if (x === 7 || y === 5) poses.add(await portrait(map, 7, 5));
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
