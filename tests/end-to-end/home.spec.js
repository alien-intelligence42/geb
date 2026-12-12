import { test, expect } from '@playwright/test';

test('The title menu fits on a phone, returns from setup and keeps sound in sync', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const home = page.locator('.welcome');
  await expect(home.locator('#welcome-status')).toHaveText('本地核心已连接');
  await expect(home.locator('#open-history')).toBeInViewport({ ratio: 1 });
  await expect(home.locator('#start-human')).toBeFocused();

  await home.locator('[data-sound]').click();
  await home.locator('#start-agent').click();
  await expect(page.locator('#setup-form')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(home.locator('[data-sound]')).toHaveAttribute('aria-pressed', 'true');
  await home.locator('#start-human').click();
  await expect(page.locator('#sound-toggle')).toHaveAttribute('aria-pressed', 'true');

  await page.locator('#meet-mentor').click();
  await page.locator('#accept-quest').click();
  await expect(page.locator('#meet-mentor')).toBeHidden();
  await page.locator('[data-open="home"]').click();
  await expect(home.locator('#resume-last')).toBeFocused();
  await expect(home.locator('#open-history')).toBeInViewport({ ratio: 1 });
  await home.locator('#resume-last').click();
  await expect(page.locator('#world')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#meet-mentor')).toBeHidden();
});

test('Desktop menu and the playable map fit a laptop viewport', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await expect(page.locator('#welcome-status')).toHaveText('本地核心已连接');
  await expect(page.locator('#open-history')).toBeInViewport({ ratio: 1 });
  await page.locator('#start-human').click();
  await expect(page.locator('#world')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#interact')).toBeInViewport({ ratio: 1 });
  const bounds = await page.locator('#world').boundingBox();
  expect(Math.abs(bounds.width - bounds.height * 4 / 3)).toBeLessThan(1);
  // The quest marker over Eileen is in the tile above her sprite.
  await page.locator('#world').click({ position: { x: bounds.width * 240 / 512, y: bounds.height * 150 / 384 } });
  await expect(page.locator('#accept-quest')).toBeVisible();
});

test('A late courtyard image repaints the still map without a move', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let release;
  const loading = new Promise(resolve => { release = resolve; });
  await page.route(/\/courtyard-dusk[^/]*\.webp$/, async route => {
    await loading;
    await route.continue();
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcome-status')).toHaveText('本地核心已连接');
  await page.locator('#start-human').click();
  await expect(page.locator('#map-area')).toHaveText('暮星庭院');
  const world = page.locator('#world');
  await expect(world).toHaveAccessibleName(/暮星庭院/);
  // The upper left hall has lit windows. In the fallback it is a plain tile.
  const litHall = () => world.evaluate(canvas => {
    const w = canvas.width / 8, h = canvas.height / 8;
    const pixels = canvas.getContext('2d').getImageData(w, h, w, h).data;
    if (!pixels[3]) return null;
    let lights = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] > 215 && pixels[i + 1] > 135 && pixels[i + 2] < 150) lights++;
    }
    return lights > 20;
  });
  try {
    await expect.poll(litHall).toBe(false);
  } finally {
    release();
  }
  await expect.poll(litHall).toBe(true);
  await expect(page.locator('#coordinates')).toHaveText('07 : 09');
});

test('Agent setup reveals the cost limit before using a configured model', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 600 });
  await page.goto('/');
  await expect(page.locator('#welcome-status')).toHaveText('本地核心已连接');
  await page.locator('#start-agent').click();
  await expect(page.locator('#setup-form button[type="submit"]')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#max-cost')).toBeHidden();
  await page.locator('#model').selectOption('configured');
  await expect(page.locator('#model-note')).toBeVisible();
  await expect(page.locator('#max-cost')).toBeVisible();
});

test('The camp journal becomes available once the corridor has loaded', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#welcome-status')).toHaveText('本地核心已连接');
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route('**/journeys/*/corridor', async route => {
    await pending;
    await route.continue();
  }, { times: 1 });
  await page.locator('.welcome [data-open-corridor]').click();
  const journal = page.locator('#camp-book-open');
  await expect(journal).toBeDisabled();
  release();
  await journal.click();
  await expect(page.locator('#camp-book')).toBeVisible();
});

test('The cold menu keeps its map shortcut and rapid starts create one expedition', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#welcome-status')).toHaveText('本地核心已连接');
  await page.keyboard.press('Escape');
  await expect(page.locator('.welcome')).toBeVisible();
  await page.locator('#open-worlds').click();
  await expect(page.locator('.world-card')).toHaveCount(10);
  await page.keyboard.press('Escape');
  let starts = 0;
  await page.route('**/api/v1/sessions', async route => {
    if (route.request().method() === 'POST') starts++;
    await route.continue();
  });
  // Dispatch both before the create response can arrive.
  await page.locator('#start-human').evaluate(button => { button.click(); button.click(); });
  await expect(page.locator('#meet-mentor')).toBeVisible();
  expect(starts).toBe(1);
  await page.locator('.game-toolbar [data-quiet]').click();
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('#coordinates')).toHaveText('07 : 08');
  await page.keyboard.press('Shift+W');
  await expect(page.locator('#coordinates')).toHaveText('07 : 07');
});

test('An older move response cannot undo a confirmed pause', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#welcome-status')).toHaveText('本地核心已连接');
  await page.locator('#start-human').click();
  await expect(page.locator('#meet-mentor')).toBeVisible();
  let hold, sent;
  const waiting = new Promise(resolve => { hold = resolve; });
  const received = new Promise(resolve => { sent = resolve; });
  await page.route('**/actions', async route => {
    const response = await route.fetch();
    sent();
    await waiting;
    await route.fulfill({ response });
  }, { times: 1 });
  await page.locator('#world').press('ArrowUp');
  await received;
  try {
    await page.locator('#clock-pause').click();
    await expect(page.locator('#map-hint')).toHaveText('远征已暂停');
    await expect(page.locator('#coordinates')).toHaveText('07 : 08');
  } finally {
    hold();
  }
  await expect(page.locator('#clock-pause')).toBeEnabled();
  await expect(page.locator('#map-hint')).toHaveText('远征已暂停');
  await page.locator('#clock-pause').click();
  await expect(page.locator('#meet-mentor')).toBeVisible();
});

test('Only the current map shortcut is exposed across a slow start', async ({ page }) => {
  let release;
  const creating = new Promise(resolve => { release = resolve; });
  await page.route('**/api/v1/sessions', async route => {
    await creating;
    await route.continue();
  });
  await page.goto('/');
  await expect(page.locator('#welcome-status')).toHaveText('本地核心已连接');
  const map = page.getByRole('button', {name:'远征地图', exact:true});
  await expect(map).toHaveCount(1);
  await page.locator('#start-human').click();
  try {
    await expect(page.locator('#panel')).toHaveAttribute('aria-busy','true');
    await expect(map).toHaveCount(0);
  } finally {
    release();
  }
  await map.click();
  await expect(page.locator('.world-card')).toHaveCount(10);
});
