import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = new URL('../apps/web/src/guild-music.ts', import.meta.url);
const compiled = ts.transpileModule(readFileSync(source, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

// Drive the audio clock and the browser timers independently without speakers.
function session() {
  const document = new EventTarget();
  const contexts = [], timers = new Set(), releases = new Set();
  const window = {
    setInterval(fn) { timers.add(fn); return fn; },
    clearInterval(fn) { timers.delete(fn); },
    setTimeout(fn) { releases.add(fn); return fn; },
    clearTimeout(fn) { releases.delete(fn); },
  };
  const param = () => ({
    setValueAtTime() {}, setValueCurveAtTime() {}, setTargetAtTime() {},
    linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {},
  });
  class Context {
    currentTime = 0;
    notes = [];
    constructor() { contexts.push(this); }
    async resume() { this.state = 'running'; }
    async suspend() { this.state = 'suspended'; }
    async close() { this.state = 'closed'; }
    createPeriodicWave() { return {}; }
    createGain() { return {connect: node => node, gain: param()}; }
    createStereoPanner() { return {...this.createGain(), pan: {}}; }
    createDelay() { return {...this.createGain(), delayTime: {}}; }
    createOscillator() {
      const frequency = {};
      return {...this.createGain(), frequency, detune: param(), setPeriodicWave() {}, stop() {},
        start: at => this.notes.push({at, hz: frequency.value})};
    }
  }
  const exports = {};
  new Function('exports', 'document', 'window', 'AudioContext', compiled)(exports, document, window, Context);
  function hide(value) {
    document.hidden = value;
    document.dispatchEvent(new Event('visibilitychange'));
  }
  return {music: new exports.GuildMusic(), contexts, timers, releases, hide};
}

test('Repeated gestures, rapid toggles and hidden tabs keep just one soundtrack', () => {
  const {music, contexts, timers, releases, hide} = session();
  assert.equal(contexts.length, 0);
  music.setEnabled(true);
  music.setEnabled(true);
  music.setEnabled(false);
  music.setEnabled(true);
  assert.equal(contexts.length, 1);
  assert.equal(timers.size, 1);
  assert.equal(releases.size, 0);
  hide(true);
  assert.equal(contexts[0].state, 'suspended');
  assert.equal(timers.size, 0);
  hide(false);
  assert.equal(contexts[0].state, 'running');
  assert.equal(timers.size, 1);
  music.setEnabled(false);
  for (const finish of releases) finish();
  hide(true);
  hide(false);
  assert.equal(contexts[0].state, 'closed');
  assert.equal(contexts.length, 1);
  assert.equal(timers.size, 0);
});

test('The score continues through the return and skips stale beats after a long stall', () => {
  const {music, contexts, timers} = session();
  music.setEnabled(true);
  const [ctx] = contexts;
  const [tick] = timers;
  for (; ctx.currentTime < 160; ctx.currentTime += .3) tick();
  assert.ok(ctx.notes.some(note => note.at > 159));
  assert.ok(ctx.notes.every(note => Number.isFinite(note.at) && note.hz > 0));
  ctx.notes.length = 0;
  ctx.currentTime += 60;
  tick();
  assert.ok(ctx.notes.length > 0);
  assert.ok(ctx.notes.every(note => note.at >= ctx.currentTime));
});
