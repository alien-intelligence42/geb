import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = new URL('../apps/web/src/pages-journey.ts', import.meta.url);
const compiled = ts.transpileModule(readFileSync(source, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const key = 'geb.guild.route.v1';
const route = ['guild', 'arc12', 'arc3'];

function frame(world, run, status, seq = 0) {
  return {
    world_view: { id: world }, run_id: run, seq, status, mode: 'adventure',
    progress: { portal_open: status === 'FINISHED' },
  };
}

function journal(saved) {
  const storage = new Map([[key, JSON.stringify(saved)]]);
  const credentials = {};
  const started = [], resumed = [];
  const button = {
    addEventListener(event, click) {
      assert.equal(event, 'click');
      this.click = click;
    },
  };
  const exports = {};
  new Function('exports', 'localStorage', 'document', compiled)(exports, {
    getItem: name => storage.get(name) ?? null,
    setItem: (name, value) => storage.set(name, value),
  }, {
    querySelector(selector) {
      assert.equal(selector, '#story-continue');
      return button;
    },
  });
  let html, journey;
  const hooks = {
    show: text => { html = text; },
    credentials: () => credentials,
    resume: run => resumed.push(run),
    start: async world => {
      const run = 'new-' + world;
      started.push(world);
      credentials[run] = 'token';
      journey.observe(frame(world, run, 'RUNNING'));
    },
  };
  function reload() { journey = new exports.PagesJourney(hooks); }
  reload();
  return {
    hooks, started, resumed, storage, credentials, reload,
    open() { journey.open(); return html; },
    click: () => button.click(),
    observe: o => journey.observe(o),
    saved: () => JSON.parse(storage.get(key)),
  };
}

test('A legacy journal can resume a paused chapter after a detour, even after a reload', async () => {
  const game = journal({ completed: ['guild'], active: {world: 'arc12', run: 'ruins'} });
  game.credentials.ruins = 'token';
  assert.match(game.open(), /继续上次远征/);
  game.observe(frame('arc12', 'ruins', 'PAUSED', 7));
  game.observe(frame('arc3', 'detour', 'RUNNING'));
  game.storage.set('geb.guild.lastRun', 'detour');
  game.reload();
  assert.match(game.open(), /继续上次远征/);
  await game.click();
  assert.deepEqual(game.resumed, ['ruins']);
  game.observe(frame('arc12', 'ruins', 'CANCELLED', 8));
  assert.doesNotMatch(game.open(), /继续上次远征/);
});

test('An unsuccessful restart keeps the completed route and cannot reset an unrelated future run', async () => {
  const game = journal({completed: route});
  game.hooks.start = async () => { throw new Error('storage unavailable'); };
  assert.match(game.open(), /再走一次航路/);
  await assert.rejects(game.click(), /storage unavailable/);
  assert.deepEqual(game.saved(), {completed: route});
  game.hooks.start = async () => {}; // Launch declined by the main menu.
  await game.click();
  game.observe(frame('guild', 'unrelated', 'RUNNING'));
  game.reload();
  assert.match(game.open(), /再走一次航路/);
});

test('A second route advances all three chapters without forfeiting the first clear', async () => {
  const game = journal({});
  for (const world of route) game.observe(frame(world, 'first-' + world, 'FINISHED', 20));
  game.reload();
  assert.match(game.open(), /再走一次航路/);
  await game.click();
  game.reload();
  assert.match(game.open(), /已获得：归航者徽记/);
  assert.match(game.open(), /继续上次远征/);
  await game.click();
  assert.deepEqual(game.resumed, ['new-guild']);
  assert.deepEqual(game.saved().progress, []);
  for (const world of route) {
    if (world !== 'guild') {
      assert.match(game.open(), /开始冒险/);
      await game.click();
    }
    game.observe(frame(world, 'new-' + world, 'FINISHED', 20));
    game.reload();
  }
  assert.deepEqual(game.started, route);
  assert.deepEqual(game.saved().completed, route);
  assert.deepEqual(game.saved().progress, route);
  assert.match(game.open(), /再走一次航路/);
});

test('A brief Agent demo in the same chapter leaves the paused player resumable', async () => {
  const game = journal({});
  game.credentials.player = 'token';
  game.observe(frame('guild', 'player', 'PAUSED', 8));
  game.observe({...frame('guild', 'demo', 'RUNNING'), actor: 'agent'});
  game.observe({...frame('guild', 'demo', 'CANCELLED', 4), actor: 'agent'});
  game.reload();
  game.open();
  await game.click();
  assert.deepEqual(game.resumed, ['player']);
});

test('A stale tab cannot erase a completed chapter when saving another world', () => {
  const game = journal({});
  game.open();
  game.storage.set(key, JSON.stringify({completed: ['guild'], progress: ['guild']}));
  game.observe(frame('arc3', 'detour', 'RUNNING'));
  assert.deepEqual(game.saved().progress, ['guild']);
  assert.deepEqual(game.saved().completed, ['guild']);
});
