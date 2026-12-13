import { test as base, expect } from '@playwright/test';

const farm = {
  'geb.lastRun': 'existing-farm',
  'geb.credentials': JSON.stringify({ 'existing-farm': 'farm-slot' }),
  'geb.journey': 'existing-farm',
};

// Start with a farm save on the same origin. Seed once so reloading cannot
// mask a write to one of the farm's keys by the Guild.
const test = base.extend({
  page: async ({ page, baseURL }, use) => {
    const failures = [];
    page.on('pageerror', error => failures.push(error.message));
    page.on('request', request => {
      if (/\/api\//.test(new URL(request.url()).pathname)) failures.push(request.url());
    });
    await page.addInitScript(values => {
      if (sessionStorage.getItem('fixture-seeded')) return;
      for (const [name, value] of Object.entries(values)) localStorage.setItem(name, value);
      sessionStorage.setItem('fixture-seeded', 'yes');
    }, farm);

    const wasm = new URL('engine/geb-browser.wasm', baseURL);
    const [engine] = await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === wasm.pathname, { timeout: 15000 }),
      page.goto(baseURL),
    ]);
    expect(engine.ok()).toBe(true);
    await expect(page.locator('#open-worlds')).toBeEnabled();
    await expect(page.locator('#resume-last')).toHaveCount(0);
    await use(page);
    expect(failures).toEqual([]);
    const stored = await page.evaluate(keys => keys.map(key => localStorage.getItem(key)), Object.keys(farm));
    expect(stored).toEqual(Object.values(farm));
  },
});

async function tile(page, x, y) {
  const map = page.locator('#world');
  await expect(map).toBeVisible();
  const { width, height } = await map.boundingBox();
  await map.click({ position: { x: (x + .5) * width / 16, y: (y + .5) * height / 12 } });
}

async function resume(page) {
  await page.reload();
  await expect(page.locator('#open-worlds')).toBeEnabled();
  await page.locator('#resume-last').click();
  await expect(page.locator('#world')).toBeVisible();
}

test('The map and adventure controls stay on one screen after resizing', async ({ page }) => {
  await page.locator('#start-human').click();
  await expect(page.locator('#meet-mentor')).toBeVisible();
  await expect(page.locator('[data-quest-entity]')).toHaveCount(4);
  const sizes = [
    [1280, 720], [1366, 768, 870], [1440, 900], [1920, 1080, 1220], [1024, 768],
    [768, 1024], [844, 390], [320, 568], [375, 667], [390, 844],
  ];
  for (const [width, height, minMapWidth = 0] of sizes) {
    await test.step(`${width} × ${height}`, async () => {
      await page.setViewportSize({ width, height });
      const controls = ['#world', '#meet-mentor', '.journal-link', '.garden-link', '#open-details', '.game-toolbar [data-music]', '#sound-toggle'];
      if (width === 390) controls.push('[data-move]', '#touch-interact');
      for (const selector of [...controls, '[data-quest-entity]']) {
        const matches = page.locator(selector);
        await expect(matches.first()).toBeVisible();
        for (const item of await matches.all()) await expect(item).toBeInViewport({ ratio: 1 });
      }
      const map = await page.locator('#world').boundingBox();
      expect(map.width).toBeGreaterThan(minMapWidth);
      expect(Math.abs(map.width - map.height * 4 / 3)).toBeLessThan(1);
      const extent = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]);
      expect(extent).toEqual([width, height]);
    });
  }
  await page.locator('#open-details').click();
  const details = page.locator('dialog#run-details');
  await expect(details.locator('#event-log')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(details).toBeHidden();
  await expect(page.locator('#world')).toBeInViewport({ ratio: 1 });
});

test('Nearby characters offer the same action by keyboard and on the map', async ({ page }) => {
  await page.locator('#start-human').click();
  await expect(page.locator('#panel')).toBeHidden();
  const prompt = page.locator('#interaction-prompt');
  await page.locator('#world').focus();
  for (const y of [8, 7, 6]) {
    await page.keyboard.press('w');
    await expect(page.locator('#coordinates')).toHaveText(`07 : 0${y}`);
    if (y === 8) await expect(prompt).toBeHidden();
    else await expect(prompt).toBeVisible();
  }
  await expect(prompt.locator('kbd')).toBeVisible();
  await expect(prompt.locator('kbd')).toHaveText('E');
  await expect(prompt).toContainText('Talk to Eileen');
  await page.keyboard.press('w');
  await expect(page.locator('#toast')).not.toHaveClass(/visible/);
  await page.locator('#clock-pause').click();
  await expect(prompt).toBeHidden();
  await page.locator('#clock-pause').click();
  await expect(prompt).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#coordinates')).toHaveText('06 : 06');
  await expect(prompt).toContainText('Talk to Eileen');
  await page.keyboard.press('e');
  await page.locator('#accept-quest').click();
  await expect(prompt).toContainText('Ask Eileen');
  const actions = await page.locator('#metric-actions').textContent();
  await prompt.click();
  await expect(page.locator('#panel[open] .challenge-prompt')).toContainText('Milo');
  await expect(page.locator('#panel[open] #accept-quest')).toHaveCount(0);
  await expect(page.locator('#metric-actions')).toHaveText(actions);
  await page.keyboard.press('Escape');

  await tile(page, 3, 5);
  await expect(prompt).toContainText('Talk to Milo');
  await prompt.click();
  await expect(page.locator('#answer-input')).toBeVisible();
  await expect(prompt).toBeHidden();
});

test('The static build completes the Guild, restores a partial run and reads its replay', async ({ page }) => {
  await page.locator('#start-human').click();
  await tile(page, 7, 8);
  await expect(page.locator('#coordinates')).toHaveText('07 : 08');
  await tile(page, 7, 5);
  await page.locator('#accept-quest').click();
  await tile(page, 3, 4);
  await page.locator('#answer-input').fill('49');
  const submit = page.locator('#challenge-form [type="submit"]');
  await submit.click();
  await expect(page.locator('#rune-count')).toHaveText('1 / 3');
  await resume(page);
  await expect(page.locator('#rune-count')).toHaveText('1 / 3');
  await expect(page.locator('#next-stop')).toHaveAttribute('data-target', 'runes');
  await tile(page, 12, 4);
  for (const cell of ['2,0', '1,1', '1,2', '2,2']) {
    await page.locator(`[data-cell="${cell}"]`).click();
  }
  await submit.click();
  await expect(page.locator('#rune-count')).toHaveText('2 / 3');
  await tile(page, 12, 8);
  for (let i = 0; i < 3; i++) {
    const device = page.locator('[data-switch]').nth(i);
    await device.click();
    await expect(device).toHaveAttribute('aria-checked', 'true');
  }
  await submit.click();
  await expect(page.locator('#rune-count')).toHaveText('3 / 3');
  await tile(page, 7, 2);
  await expect(page.locator('.result-grid')).toContainText('450');
  await page.locator('#results-replay').click();
  await expect(page.locator('#mode-tag')).toHaveText('REPLAY');
  await page.locator('#step').click();
  await expect(page.locator('#agent-detail')).toHaveText(/^(?:Frame 2 of |第 2 \/ )\d+/);
  await page.locator('#step').click();
  await page.locator('#step').click();
  await expect(page.locator('#coordinates')).toHaveText('07 : 06');
  await expect(page.locator('#interaction-prompt')).toBeHidden();
});

test.describe('Touch controls', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('A flower survives a reload and a new regional expedition', async ({ page }) => {
    await page.locator('.welcome [data-open-garden]').tap();
    const suggestion = page.locator('.stream-board .suggested');
    await suggestion.tap();
    await suggestion.tap();
    await expect(page.locator('#garden-count')).toHaveText('1 / 6');
    await page.reload();
    await expect(page.locator('#open-worlds')).toBeEnabled();
    await page.locator('#start-human').tap();
    await expect(page.locator('.garden-link .bloom')).toHaveCount(1);
    await page.locator('[data-move="0,-1"]').tap();
    await expect(page.locator('#coordinates')).toHaveText('07 : 08');
    await page.locator('.rail [data-open="worlds"]').tap();
    await expect(page.locator('.world-card')).toHaveCount(10);
    await page.locator('[data-zone="bfcl"]').tap();
    await page.locator('#zone-human').tap();
    await expect(page.locator('#world-title')).toContainText('Tool Sanctum');
    const prompt = page.locator('#interaction-prompt');
    await expect(prompt).toContainText('Talk to Eileen');
    await expect(prompt.locator('kbd')).toBeVisible();
    await prompt.tap();
    await page.locator('#accept-quest').tap();
    await expect(page.locator('[data-quest-entity="tool"]')).toBeEnabled();
    await expect(page.locator('[data-quest-entity="tool-2"]')).toBeDisabled();
    await resume(page);
    await expect(page.locator('#world-title')).toContainText('Tool Sanctum');
    await expect(page.locator('.garden-link .bloom')).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});

test('The web journey, guide and local Agent are usable without server-only entries', async ({page}) => {
  await expect(page.locator('.welcome')).not.toContainText('Among the Fields');
  await expect(page.locator('#open-benchmarks')).toHaveCount(0);
  await page.locator('#open-handbook').click();
  await expect(page.locator('#panel')).toContainText('WASD');
  await page.keyboard.press('Escape');
  await page.locator('.welcome [data-open-journey]').click();
  await page.locator('#story-continue').click();
  await expect(page.locator('#meet-mentor')).toBeVisible();
  await page.locator('.rail [data-open="home"]').click();
  await page.locator('#start-agent').click();
  await page.locator('#setup-form button[type="submit"]').click();
  await page.locator('#speed').selectOption('350');
  await expect(page.locator('.result-grid')).toContainText('450', {timeout:42000});
  await page.locator('#panel [data-open-journey]').click();
  await page.locator('#story-continue').click();
  await expect(page.locator('#world-title')).toHaveText('Pattern Ruins');
});

test('The installed Pages shell opens without a connection', async ({page,context}) => {
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.locator('#open-worlds')).toBeEnabled();
    await page.locator('#start-human').click();
    await expect(page.locator('#meet-mentor')).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
});
