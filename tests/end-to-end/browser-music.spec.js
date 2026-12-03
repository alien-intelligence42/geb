import { test, expect } from '@playwright/test';
import { farmArt } from '../helpers/farm-geometry.mjs';

// Observe the real Web Audio graph: no fake context, timers or playback methods.
async function observeAudio(page) {
 await page.addInitScript(() => {
  const contexts = [], connect = AudioNode.prototype.connect;
  const probe = window.__gebAudioProbe = {
   oscillators: 0,
   sample() {
    return {
     count: contexts.length, oscillators: this.oscillators,
     contexts: contexts.map(({ context, analyser }) => {
      const samples = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(samples);
      return { state: context.state, peak: Math.max(...samples.map(Math.abs)) };
     }),
    };
   },
  };
  AudioNode.prototype.connect = function (destination, ...args) {
   const observed = contexts.find(({ context }) => destination === context.destination);
   if (!observed) return connect.call(this, destination, ...args);
   connect.call(this, observed.analyser, ...args);
   return destination;
  };
  window.AudioContext = new Proxy(window.AudioContext, {
   construct(Context, args) {
    const context = new Context(...args), analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    connect.call(analyser, context.destination);
    contexts.push({ context, analyser });
    const createOscillator = context.createOscillator.bind(context);
    context.createOscillator = (...args) => { probe.oscillators++; return createOscillator(...args); };
    return context;
   },
  });
 });
}

const audio = page => page.evaluate(() => window.__gebAudioProbe.sample());
const preferences = page => page.evaluate(() => JSON.parse(localStorage.getItem('geb.audio.v1')));

async function openFarm(page) {
 await page.goto('/');
 await expect(page.locator('#connection')).toHaveText('本机存档已开启');
 await expect(page.locator('#farm-screen')).toBeVisible();
}

async function expectInScreen(page, locator) {
 await expect(locator).toBeVisible();
 const box = await locator.boundingBox(), viewport = page.viewportSize();
 expect(box.x).toBeGreaterThanOrEqual(-1);
 expect(box.y).toBeGreaterThanOrEqual(-1);
 expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
 expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
 expect(await page.evaluate(() =>
  document.documentElement.scrollHeight <= innerHeight + 1 &&
  document.documentElement.scrollWidth <= innerWidth + 1 && scrollY === 0 && scrollX === 0,
 )).toBe(true);
}

test('music waits for a real gesture, produces audio, and handles mute and page visibility', async ({ page }) => {
 const errors = [];
 page.on('pageerror', error => errors.push(error.message));
 await observeAudio(page);
 await openFarm(page);
 expect((await audio(page)).count).toBe(0);
 await page.evaluate(() => document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
 expect((await audio(page)).count).toBe(0);

 await page.locator('#farm-screen [data-audio-open]').click();
 await expect(page.locator('#audio-panel')).toBeVisible();
 await page.locator('#farm-screen [data-audio-open]').click();
 await expect(page.locator('#audio-panel')).toBeHidden();
 await page.locator('#farm-screen [data-audio-open]').click();
 await expect(page.locator('#audio-panel')).toBeVisible();
 await expect(page.locator('#music-enabled')).toBeChecked();
 await expect(page.locator('#music-volume')).toHaveValue('30');
 await expect.poll(async () => (await audio(page)).contexts[0]?.peak ?? 0).toBeGreaterThan(.0001);
 expect((await audio(page)).count).toBe(1);
 expect((await audio(page)).oscillators).toBeGreaterThan(0);

 await page.locator('#music-enabled').uncheck();
 await expect.poll(async () => {
  const state = (await audio(page)).contexts[0];
  return state.state !== 'running' || state.peak < .00001;
 }).toBe(true);
 await page.locator('#music-enabled').check();
 await expect.poll(async () => (await audio(page)).contexts[0]?.peak ?? 0).toBeGreaterThan(.0001);
 // Chromium automation keeps separate pages visible; inject only the visibility
 // signal and verify that the real context suspends and resumes.
 await page.evaluate(() => {
  Object.defineProperty(document, 'hidden', { configurable: true, value: true });
  document.dispatchEvent(new Event('visibilitychange'));
 });
 await expect.poll(async () => (await audio(page)).contexts[0]?.state).toBe('suspended');
 await page.evaluate(() => {
  delete document.hidden;
  document.dispatchEvent(new Event('visibilitychange'));
 });
 await expect.poll(async () => (await audio(page)).contexts[0]?.state).toBe('running');
 await expect.poll(async () => (await audio(page)).contexts[0]?.peak ?? 0).toBeGreaterThan(.0001);
 expect((await audio(page)).count).toBe(1);
 expect(errors).toEqual([]);
});

test('music volume, mute and sound-effect choices survive a reload', async ({ page }) => {
 await observeAudio(page);
 await openFarm(page);
 await page.locator('#farm-screen [data-audio-open]').click();
 const slider = page.locator('#music-volume');
 await slider.press('Home');
 await slider.press('ArrowRight');
 const volume = await slider.inputValue();
 expect(Number(volume)).toBeGreaterThan(0);
 expect(Number(volume)).toBeLessThan(30);
 await page.locator('#effects-enabled').uncheck();
 await page.locator('#music-enabled').uncheck();
 await expect.poll(() => preferences(page)).toMatchObject({ enabled: false, effects: false });
 const saved = await preferences(page);

 await page.reload();
 await expect(page.locator('#connection')).toHaveText('本机存档已开启');
 expect((await audio(page)).count).toBe(0);
 expect(await preferences(page)).toEqual(saved);
 await page.locator('#farm-screen [data-audio-open]').click();
 await expect(page.locator('#music-enabled')).not.toBeChecked();
 await expect(page.locator('#effects-enabled')).not.toBeChecked();
 await expect(slider).toHaveValue(volume);
 await page.locator('#music-enabled').check();
 await expect.poll(async () => (await audio(page)).contexts[0]?.peak ?? 0).toBeGreaterThan(.00001);
});

test('phone music controls fit one screen and preserve E doors and one audio context', async ({ page }) => {
 await page.setViewportSize({ width: 320, height: 568 });
 await observeAudio(page);
 const door = farmArt.FARM_LOCATIONS.find(location => location.id === 'gsm8k').door;
 await page.addInitScript(door => localStorage.setItem('geb.farm.v1', JSON.stringify({ ...door, visited: [] })), door);
 await openFarm(page);
 const outside = page.locator('#farm-screen [data-audio-open]'), panel = page.locator('#audio-panel');
 await expectInScreen(page, outside);
 await outside.click();
 await expectInScreen(page, panel);
 await expectInScreen(page, page.locator('#music-volume'));
 await page.keyboard.press('Escape');
 await expect(panel).toBeHidden();
 await page.locator('#farm-map').focus();
 await page.keyboard.press('e');
 await expect(page.locator('#farm-screen')).toBeHidden();

 const inside = page.locator('#sound-toggle[data-audio-open]');
 await expectInScreen(page, inside);
 await inside.click();
 await expectInScreen(page, panel);
 await page.keyboard.press('Escape');
 await expect(panel).toBeHidden();
 await page.locator('[data-region-exit]').click();
 await expect(page.locator('#interact')).toHaveText('E 出门');
 await page.locator('#world').focus();
 await page.keyboard.press('e');
 await expect(page.locator('#farm-screen')).toBeVisible();
 await expectInScreen(page, outside);
 expect((await audio(page)).count).toBe(1);
 await expect.poll(async () => (await audio(page)).contexts[0]?.peak ?? 0).toBeGreaterThan(.0001);
});
