import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = new URL('../apps/web/src/replay-time.ts', import.meta.url);
const compiled = ts.transpileModule(readFileSync(source, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const exports = {};
new Function('exports', compiled)(exports);
const { replayTimes } = exports;

function playback(...steps) {
  return {
    configuration: { initial_actor: 'human', session: { mode: 'adventure', actor: 'human', task_id: null } },
    benchmark_task: null,
    frames: steps.map(([timestamp_ms, status], seq) => ({
      timestamp_ms, seq, observation: { status, actor: 'human', mode: 'adventure', task: null },
    })),
  };
}

test('A garden break and a manual pause stay out of the clock when seeking through a replay', () => {
  const replay = playback([1000, 'RUNNING'], [3500, 'PAUSED'], [60000, 'RUNNING'],
    [61500, 'PAUSED'], [80000, 'RUNNING'], [81000, 'FINISHED']);
  const original = structuredClone(replay);
  assert.deepEqual(replayTimes(replay), [0, 2500, 2500, 4000, 4000, 5000]);
  assert.deepEqual(replay, original);
});

test('Cancellation while paused and later notes keep the final play time', () => {
  const replay = playback([1000, 'RUNNING'], [2000, 'PAUSED'], [7000, 'CANCELLED'], [9000, 'CANCELLED']);
  assert.deepEqual(replayTimes(replay), [0, 1000, 1000, 1000]);
});

test('Agents, takeovers, challenges, imported tasks and legacy exports keep wall time', () => {
  const replay = playback([1000, 'RUNNING'], [3500, 'PAUSED'], [60000, 'RUNNING']);
  const session = replay.configuration.session;
  for (const configuration of [
    undefined, { session }, { initial_actor: 'human' },
    { initial_actor: 'agent', session: { ...session, actor: 'agent' } },
    { initial_actor: 'agent', session },
    { initial_actor: 'human', session: { ...session, mode: 'challenge' } },
    { initial_actor: 'human', session: { ...session, task_id: 'task' } },
  ]) {
    assert.deepEqual(replayTimes({ ...replay, configuration }), [0, 2500, 59000]);
  }
  assert.deepEqual(replayTimes({ ...replay, benchmark_task: { id: 'task' } }), [0, 2500, 59000]);
});

test('Empty, single-frame and backward-clock recordings never show negative time', () => {
  assert.deepEqual(replayTimes(playback()), []);
  assert.deepEqual(replayTimes(playback([5000, 'RUNNING'])), [0]);
  assert.deepEqual(replayTimes(playback([5000, 'RUNNING'], [4000, 'PAUSED'], [6500, 'RUNNING'])), [0, 0, 0]);
});
