// No server, browser automation or npm dependencies: exercise the shipped WASM
// artifact exactly through the memory ABI used by browser-engine.ts.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const wasm = await WebAssembly.compile(await readFile(new URL('../apps/web/public/engine/geb-browser.wasm', import.meta.url)));
assert.deepEqual(WebAssembly.Module.imports(wasm), [], 'the engine must not depend on a server or host APIs');
const { exports: engine } = await WebAssembly.instantiate(wasm, {});
const encoder = new TextEncoder(), decoder = new TextDecoder();

function invoke(request) {
  const bytes = encoder.encode(JSON.stringify(request)), pointer = engine.geb_alloc(bytes.length);
  let output, length;
  try {
    new Uint8Array(engine.memory.buffer, pointer, bytes.length).set(bytes);
    output = engine.geb_call(pointer, bytes.length);
    length = engine.geb_result_len();
    // A call can grow memory, so create the output view after it returns.
    return JSON.parse(decoder.decode(new Uint8Array(engine.memory.buffer, output, length)));
  } finally {
    if (output !== undefined) engine.geb_free(output, length);
    engine.geb_free(pointer, bytes.length);
  }
}

function value(request) {
  const response = invoke(request);
  assert.equal(response.ok, true, `${request.op}: ${JSON.stringify(response.error)}`);
  return response.value;
}
function create(world = 'guild') {
  return value({ op: 'new', id: `wasm-${world}`, config: { world, max_actions: 5000, max_seconds: 7200 } }).game;
}
const observe = game => value({ op: 'observe', game });
const step = (game, action, report) => value({ op: 'action', game, request: { observation_seq: game.seq, action }, ...(report === undefined ? {} : { report }) });

function next(game) {
  const observation = observe(game);
  if (observation.challenge) {
    const action = value({ op: 'reference', game });
    assert(action, `missing reference action in ${observation.challenge.id}`);
    return action;
  }
  const world = observation.world_view;
  const target = !observation.progress.quest_started
    ? world.entities.find(entity => entity.id === 'mentor')
    : world.entities.find(entity => entity.challenge_id && !entity.completed) ?? world.entities.find(entity => entity.kind === 'portal');
  assert(target, `no destination in ${world.id}`);
  const distance = point => Math.abs(point.x - target.position.x) + Math.abs(point.y - target.position.y);
  if (distance(world.player) <= 1) return { type: 'interact', params: { entity_id: target.id } };
  const queue = [{ point: world.player, first: null }], seen = new Set();
  for (let index = 0; index < queue.length; index++) {
    const { point, first } = queue[index];
    if (distance(point) <= 1) return { type: 'move', params: first };
    for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) {
      const pointNext = { x: point.x + dx, y: point.y + dy }, key = `${pointNext.x},${pointNext.y}`;
      const tile = world.tiles[pointNext.y]?.[pointNext.x];
      if (tile === undefined || [1, 2].includes(tile) || seen.has(key)
        || world.entities.some(entity => entity.position.x === pointNext.x && entity.position.y === pointNext.y)) continue;
      seen.add(key);
      queue.push({ point: pointNext, first: first ?? { dx, dy } });
    }
  }
  assert.fail(`no path to ${target.id}`);
}

function firstWorkbench(world) {
  let game = create(world);
  for (let moves = 0; moves < 100 && !observe(game).challenge; moves++) game = step(game, next(game)).game;
  assert(observe(game).challenge, `could not enter ${world} workbench`);
  return game;
}

test('WASM preserves all ten regions and thirty stage summaries', () => {
  const packs = value({ op: 'registry' });
  assert.equal(packs.length, 10);
  assert.equal(packs.flatMap(pack => pack.stages).length, 30);
  assert.equal(value({ op: 'worlds' }).length, 11);
  for (const pack of packs) {
    assert.equal(pack.native_ready, true);
    for (const secret of ['challenge', 'private', 'answer', 'reference']) assert(!(secret in pack));
    const game = create(pack.id);
    assert.deepEqual(observe(JSON.parse(JSON.stringify(game))), observe(game));
  }
});

test('all eight regions without Python complete their original three-stage rules through WASM', () => {
  for (const world of ['gsm8k', 'math', 'arc12', 'arc3', 'webarena', 'bfcl', 'osworld', 'gaia']) {
    let game = create(world);
    for (let actions = 0; actions < 1000 && game.status === 'RUNNING'; actions++) {
      const action = next(game);
      assert.equal(value({ op: 'execution', game, request: { observation_seq: game.seq, action } }), null, world);
      game = step(game, action).game;
      assert.deepEqual(value({ op: 'validate', game }), observe(game), `${world} save should remain importable`);
    }
    const observation = observe(game);
    assert.equal(game.status, 'FINISHED', `${world} should finish`);
    assert.equal(observation.progress.completed.length, 3, `${world} should have three real passes`);
    assert.equal(value({ op: 'results', game, elapsed_ms: 1234 }).metrics.native_success, true);
  }
});

test('a suspended workbench survives JSON save, pause, reload and resume without losing its draft', () => {
  let game = firstWorkbench('gsm8k');
  game = step(game, next(game)).game;
  const before = observe(game), station = before.world_view.entities.find(entity => entity.challenge_id === before.challenge.id);
  game = step(game, { type: 'task_action', params: { name: 'leave', args: {} } }).game;
  assert.equal(observe(game).challenge, null);
  game = value({ op: 'control', game, operation: 'pause' }).game;
  game = JSON.parse(JSON.stringify(game));
  assert.deepEqual(value({ op: 'validate', game }), observe(game));
  assert.equal(observe(game).status, 'PAUSED');
  game = value({ op: 'control', game, operation: 'resume' }).game;
  game = step(game, { type: 'interact', params: { entity_id: station.id } }).game;
  const after = observe(game);
  assert.deepEqual(after.challenge, before.challenge);
  assert.deepEqual(after.progress, before.progress);
  assert.equal(after.remaining_budget.submissions, before.remaining_budget.submissions);
});

test('code actions require a real execution report and preserve a failed test result', () => {
  const game = firstWorkbench('swebench');
  const action = { type: 'task_action', params: { name: 'run_tests', args: {} } };
  const request = { observation_seq: game.seq, action };
  const execution = value({ op: 'execution', game, request });
  assert.equal(execution.mode, 'repo');
  assert(Object.keys(execution.files).length > 0);
  assert.equal(invoke({ op: 'action', game, request }).error.code, 422);
  const report = { ok: true, isolation: 'browser-worker', tests: [{ name: 'test_fixture.py::test_failure', status: 'fail', message: 'AssertionError' }] };
  const updated = step(game, action, report);
  assert.equal(updated.result.observation.challenge.state.run.passed, 0);
  assert.equal(updated.result.observation.challenge.state.run.total, 1);
  assert.equal(updated.result.observation.progress.completed.length, 0);
  assert.equal(invoke({ op: 'action', game: updated.game, request, report }).error.code, 409);
});

test('invalid requests stay structured errors and repeated calls release their buffers', () => {
  assert.equal(invoke({ op: 'observe', game: {} }).ok, false);
  assert.equal(invoke({ op: 'unknown' }).ok, false);
  assert.equal(invoke({ op: 'new', id: 'x', config: { model: 'configured' } }).ok, false);
  for (let index = 0; index < 10; index++) value({ op: 'registry' });
  const heap = engine.memory.buffer.byteLength;
  for (let index = 0; index < 1000; index++) value({ op: 'registry' });
  assert.equal(engine.memory.buffer.byteLength, heap, 'buffers must be reused after free');
});

test('import validation rejects damaged maps, definitions and suspended workbenches before replacing a save', () => {
  const game = firstWorkbench('gsm8k');
  const damagedMap = structuredClone(game);
  damagedMap.world.tiles[0].pop();
  assert.equal(invoke({ op: 'validate', game: damagedMap }).ok, false);
  const damagedDefinition = structuredClone(game);
  damagedDefinition.native_definitions[0].data = [];
  assert.equal(invoke({ op: 'validate', game: damagedDefinition }).ok, false);
  const damagedActive = structuredClone(game);
  damagedActive.active.state.tape = 'broken';
  assert.equal(invoke({ op: 'validate', game: damagedActive }).ok, false);
  const parked = step(game, { type: 'task_action', params: { name: 'leave', args: {} } }).game;
  const damagedSuspended = structuredClone(parked);
  Object.values(damagedSuspended.suspended)[0].state = [];
  assert.equal(invoke({ op: 'validate', game: damagedSuspended }).ok, false);
  assert.deepEqual(value({ op: 'validate', game: parked }), observe(parked), 'valid original must still load after rejected imports');
});
