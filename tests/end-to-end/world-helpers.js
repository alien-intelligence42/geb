import { expect } from '@playwright/test';

// Project through the active renderer, then send an ordinary pointer click so
// both pixel maps and the retained lake scene use real picking and pathfinding.
export async function projectWorld(canvas, x, y, height = 0) {
  await expect(canvas).toHaveAttribute('data-renderer', /^(pixel|three)$/);
  return canvas.evaluate((element, point) => {
    element.dispatchEvent(new CustomEvent('geb:project', { detail: point }));
    if (!point.result || !Number.isFinite(point.result.x) || !Number.isFinite(point.result.y)) {
      throw new Error('The world camera did not project the requested position');
    }
    return point.result;
  }, { x, y, height });
}

export async function lookAtWorld(canvas, x, y, height = .5) {
  await expect(canvas).toHaveAttribute('data-renderer', /^(pixel|three)$/);
  await canvas.evaluate((element, point) => {
    element.dispatchEvent(new CustomEvent('geb:look-at', { detail: point }));
  }, { x, y, height });
}

export async function clickWorld(canvas, x, y, height = .5) {
  await lookAtWorld(canvas, x, y, height);
  await canvas.scrollIntoViewIfNeeded();
  const point = await projectWorld(canvas, x, y, height), box = await canvas.boundingBox();
  if (!box) throw new Error('The world canvas is not laid out');
  await canvas.page().mouse.click(box.x + point.x, box.y + point.y);
}

// Clicks only navigate. Wait for the authoritative position before issuing the
// separate E action, so these tests exercise the same approach/confirm flow.
async function currentWorld(page) {
  return page.evaluate(async () => {
    const id = localStorage.getItem('geb.lastRun');
    const token = JSON.parse(localStorage.getItem('geb.credentials') ?? '{}')[id];
    const response = await fetch(`/api/v1/sessions/${id}/observation`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error(`Observation failed: ${response.status}`);
    return (await response.json()).world_view;
  });
}

export async function waitAtEntity(page, id) {
  await expect(page.locator('#farm-screen')).toBeHidden({ timeout: 20000 });
  await expect.poll(async () => {
    const world = await currentWorld(page);
    const target = world.entities.find(entity => entity.id === id);
    if (!target) throw new Error(`Missing interactable entity: ${id}`);
    const foot = world.walk_position ?? world.player;
    return Math.hypot(foot.x - target.position.x, foot.y - target.position.y);
  }, { timeout: 20000, message: `Walk into interaction range of ${id}` }).toBeLessThanOrEqual(1.1);
}

export async function interactAtEntity(page, id) {
  await waitAtEntity(page, id);
  await page.locator('#world').focus();
  await page.keyboard.press('e');
}

export async function interactWithQuest(page, id) {
  await page.locator(`[data-quest-entity="${id}"]`).click();
  await interactAtEntity(page, id);
}

export async function openFarmConversation(page) {
  await expect(page.locator('#farm-detail')).toBeHidden();
  const talk = page.locator('.farm-nearby [data-farm-talk]');
  await expect(talk).toBeVisible({ timeout: 20000 });
  await talk.click();
  await expect(page.locator('#farm-detail')).toBeVisible();
}

export async function confirmRegionExit(page) {
  await expect.poll(async () => {
    const world = await currentWorld(page);
    const foot = world.walk_position ?? world.player;
    return Math.hypot(foot.x - 7, foot.y - 10.25);
  }, { timeout: 20000, message: 'Walk to the south exit before confirming' }).toBeLessThan(.8);
  await expect(page.locator('#farm-screen')).toBeHidden();
  await page.locator('#world').focus();
  await page.keyboard.press('e');
}

export async function expectLiveWorld(canvas) {
  await expect(canvas).toBeVisible();
  await expect(canvas).toHaveAttribute('data-renderer', /^(pixel|three)$/);
  expect(await canvas.evaluate(element => {
    if (element.dataset.renderer === 'pixel') {
      return !!element.getContext('2d') && element.width > 0 && element.height > 0;
    }
    const context = element.getContext('webgl2');
    return !!context && !context.isContextLost() && context.drawingBufferWidth > 0 && context.drawingBufferHeight > 0;
  })).toBe(true);
}

// Lake utilities live in the pause menu; guild WorldRenderer controls still
// use their original direct buttons and pause overlay.
export async function openLakeMenu(page) {
  const menu = page.locator('#lake-menu');
  if (!await menu.isVisible()) await page.locator('#lake-menu-open').click();
  await expect(menu).toBeVisible();
  await expect(menu).toHaveAttribute('data-ready', 'true');
  return menu;
}

export async function closeLakeMenu(page) {
  await expect(page.locator('#lake-menu-continue')).toBeEnabled();
  await page.locator('#lake-menu-continue').click();
  await expect(page.locator('#lake-menu')).toBeHidden();
}

export async function lakeMenuAction(page, name) {
  const menu = await openLakeMenu(page);
  await menu.getByRole('button', { name, exact: true }).click();
}

export async function closeLakeJourney(page) {
  await openLakeMenu(page);
  await page.locator('#corridor-close').click();
  await expect(page.locator('#corridor-map')).toHaveCount(0);
}
