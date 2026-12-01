import { expect } from '@playwright/test';

// Project through the active camera, then send an ordinary pointer click so the
// test exercises the same ray picking and pathfinding as a player.
export async function projectWorld(canvas, x, y, height = 0) {
  await expect(canvas).toHaveAttribute('data-renderer', 'three');
  return canvas.evaluate((element, point) => {
    element.dispatchEvent(new CustomEvent('geb:project', { detail: point }));
    if (!point.result || !Number.isFinite(point.result.x) || !Number.isFinite(point.result.y)) {
      throw new Error('The world camera did not project the requested position');
    }
    return point.result;
  }, { x, y, height });
}

export async function lookAtWorld(canvas, x, y, height = .5) {
  await expect(canvas).toHaveAttribute('data-renderer', 'three');
  await canvas.evaluate((element, point) => {
    element.dispatchEvent(new CustomEvent('geb:look-at', { detail: point }));
  }, { x, y, height });
}

export async function clickWorld(canvas, x, y, height = .5) {
  await lookAtWorld(canvas, x, y, height);
  await canvas.click({ position: await projectWorld(canvas, x, y, height) });
}

export async function expectLiveWorld(canvas) {
  await expect(canvas).toBeVisible();
  await expect(canvas).toHaveAttribute('data-renderer', 'three');
  expect(await canvas.evaluate(element => {
    const context = element.getContext('webgl2');
    return !!context && !context.isContextLost() && context.drawingBufferWidth > 0 && context.drawingBufferHeight > 0;
  })).toBe(true);
}
