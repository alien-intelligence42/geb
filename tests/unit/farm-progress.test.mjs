import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const compile = source => ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const moduleURL = source => `data:text/javascript;base64,${Buffer.from(compile(source)).toString('base64')}`;
const questsURL = moduleURL(await readFile(new URL('../../apps/web/src/farm-quests.ts', import.meta.url), 'utf8'));
const source = (await readFile(new URL('../../apps/web/src/farm-progress.ts', import.meta.url), 'utf8')).replace("from './farm-quests'", `from '${questsURL}'`);
const { FarmProgress } = await import(moduleURL(source));
const { FARM_PROJECTS, FARM_QUESTS } = await import(questsURL);
const packs = Object.keys(FARM_QUESTS).map(id => ({ id, stages: [1, 2, 3].map(stage => ({ id: `${id}-s${stage}`, title: `Stage ${stage}` })) }));
const observation = ({ id = 'run-one', pack = 'gsm8k', seq = 1, done = [], actor = 'human', status = 'RUNNING', ...overrides } = {}) => ({
 run_id: id, seq, actor, status, mode: 'adventure', task: null,
 world_view: { id: pack, quest_order: [1, 2, 3].map(stage => `${pack}-s${stage}`) },
 progress: { completed: done.map(stage => typeof stage === 'number' ? `${pack}-s${stage}` : stage) },
 ...overrides,
});
const deferred = () => {
 let resolve, reject;
 const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
 return { promise, resolve, reject };
};

function storage(t, saved = {}) {
 const old = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
 const values = new Map(Object.entries(saved).map(([key, value]) => [key, JSON.stringify(value)]));
 Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) } });
 t.after(() => { if (old) Object.defineProperty(globalThis, 'localStorage', old); else delete globalThis.localStorage; });
 return values;
}

test('visits, forged cached completion, replay and unrelated tasks cannot restore the village', t => {
 storage(t, {
  'geb.farm.v1': { visited: Object.keys(FARM_QUESTS) },
  'geb.farm.projects.v1': { selected: 'garden', restored: FARM_PROJECTS.map(project => project.id), completed: { gsm8k: ['gsm8k-s1'] } },
 });
 const feed = new FarmProgress(() => {}); feed.setPacks(packs);
 assert.equal(feed.snapshot().selected, 'garden');
 assert.equal(feed.snapshot().total, 0);
 assert.deepEqual(feed.snapshot().restored, []);
 assert.deepEqual(feed.ingest(observation({ done: [1] }), true), []);
 feed.ingest(observation({ done: [1], task: { id: 'external' } }));
 feed.ingest(observation({ done: [1], mode: 'challenge' }));
 feed.ingest(observation({ pack: 'unknown', done: [1] }));
 feed.ingest(observation({ pack: 'guild', done: [1] }));
 feed.ingest(observation({ done: [1], world_view: { id: 'gsm8k', quest_order: ['gsm8k-s2'] } }));
 assert.equal(feed.snapshot().total, 0);
 assert.equal(feed.isReady('first-stall'), false);
 assert.equal(feed.restore('first-stall'), false);
 assert.deepEqual(feed.ingest(observation({ seq: 2, done: [1, 'invented-stage', 'math-s1'] })), ['gsm8k-s1']);
 assert.equal(feed.snapshot().total, 1);
 // A saved decoration choice only becomes effective after its real prerequisites exist.
 assert.deepEqual(feed.snapshot().restored, ['first-stall']);
});

test('successful stages are unique across runs and snapshot callers cannot alter evidence', t => {
 storage(t);
 const feed = new FarmProgress(() => {}); feed.setPacks(packs);
 assert.deepEqual(feed.ingest(observation({ id: 'a', done: [1] })), ['gsm8k-s1']);
 assert.deepEqual(feed.ingest(observation({ id: 'b', done: [1, 1], actor: 'agent' })), []);
 assert.deepEqual(feed.ingest(observation({ id: 'c', done: [1, 2] })), ['gsm8k-s2']);
 assert.deepEqual(feed.snapshot().completed.gsm8k, ['gsm8k-s1', 'gsm8k-s2']);
 assert.equal(feed.snapshot().total, 2);
 const copied = feed.snapshot(); copied.completed.gsm8k.push('gsm8k-s3'); copied.restored.push('festival');
 assert.equal(feed.snapshot().total, 2);
 assert.deepEqual(feed.snapshot().restored, []);
});

test('each project needs all its real stages, can be placed once and revalidates after refresh', async t => {
 const values = storage(t);
 const feed = new FarmProgress(() => {}); feed.setPacks(packs);
 const proofs = {};
 for (const project of FARM_PROJECTS) {
  assert.equal(feed.restore(project.id), false);
  for (const [index, requirement] of project.requirements.entries()) {
   assert.equal(feed.isReady(project.id), false);
   const id = `proof-${requirement.pack}`;
   const proof = observation({ id, pack: requirement.pack, done: [requirement.stage] });
   proofs[id] = proof;
   feed.ingest(proof);
   assert.equal(feed.isReady(project.id), index === project.requirements.length - 1);
  }
  assert.equal(feed.restore(project.id), true);
  const placed = values.get('geb.farm.projects.v1');
  assert.equal(feed.restore(project.id), false);
  assert.equal(values.get('geb.farm.projects.v1'), placed);
 }
 assert.equal(feed.restore('missing'), false);
 feed.select('water'); feed.select('invalid');
 assert.equal(feed.snapshot().selected, 'water');
 const refreshed = new FarmProgress(() => {}); refreshed.setPacks(packs);
 assert.deepEqual(refreshed.snapshot().restored, []);
 assert.equal(refreshed.snapshot().selected, 'water');
 await refreshed.hydrate(Object.fromEntries(Object.keys(proofs).map(id => [id, `token-${id}`])), async id => proofs[id]);
 assert.deepEqual(refreshed.snapshot().restored, FARM_PROJECTS.map(project => project.id));
 assert.equal(refreshed.restore('water'), false);
});

test('hydration bounds concurrency, isolates failed authorization and checks returned run identity', async t => {
 storage(t);
 let active = 0, maximum = 0, changes = 0;
 const feed = new FarmProgress(() => { changes++; }); feed.setPacks(packs);
 const entries = Object.fromEntries(Array.from({ length: 9 }, (_, index) => [`r${index}`, `token-r${index}`]));
 const pending = feed.hydrate(entries, async (id, token) => {
  assert.equal(token, `token-${id}`);
  active++; maximum = Math.max(maximum, active);
  await new Promise(resolve => setImmediate(resolve)); active--;
  if (id === 'r1') throw Object.assign(new Error('Forbidden'), { status: 403 });
  if (id === 'r2') throw new Error('Offline');
  if (id === 'r3') return observation({ id: 'different-run', done: [3] });
  return observation({ id, done: [1] });
 });
 assert.equal(feed.snapshot().loading, true);
 await pending;
 assert.equal(feed.snapshot().loading, false);
 assert.ok(maximum > 1 && maximum <= 4);
 assert.equal(feed.snapshot().total, 1);
 assert.deepEqual(feed.snapshot().restored, []);
 assert.equal(feed.resumeId('gsm8k'), 'r8');
 assert.ok(changes >= 3);
 // Reading historical success does not make the next live observation a new reward.
 assert.deepEqual(feed.ingest(observation({ id: 'r8', done: [1] })), []);
});

test('resume selects recently used active human runs per region without comparing cross-run sequence', async t => {
 storage(t);
 const feed = new FarmProgress(() => {}); feed.setPacks(packs);
 const old = deferred();
 const pending = feed.hydrate({ older: 'old', newer: 'new', garden: 'garden', robot: 'robot' }, async id => {
  if (id === 'older') return old.promise;
  if (id === 'garden') return observation({ id, pack: 'arc12', seq: 90 });
  if (id === 'robot') return observation({ id, seq: 1000, actor: 'agent' });
  return observation({ id, seq: 2 });
 });
 old.resolve(observation({ id: 'older', seq: 500 })); await pending;
 assert.equal(feed.resumeId('gsm8k'), 'newer');
 assert.equal(feed.resumeId('arc12'), 'garden');
 feed.ingest(observation({ id: 'older', seq: 501, status: 'PAUSED' }));
 assert.equal(feed.resumeId('gsm8k'), 'older');
 const refreshed = new FarmProgress(() => {}); refreshed.setPacks(packs);
 await refreshed.hydrate({ older: 'old', newer: 'new' }, async id => observation({ id, seq: id === 'older' ? 501 : 2, status: 'PAUSED' }));
 assert.equal(refreshed.resumeId('gsm8k'), 'older');
 feed.ingest(observation({ id: 'older', seq: 502, status: 'FINISHED' }));
 assert.equal(feed.resumeId('gsm8k'), 'newer');
 assert.equal(feed.resumeId('arc12'), 'garden');
 feed.ingest(observation({ id: 'newer', seq: 3, status: 'CANCELLED' }));
 assert.equal(feed.resumeId('gsm8k'), undefined);
});

test('old and equal-sequence observations cannot remove or invent completed stages', async t => {
 storage(t);
 const feed = new FarmProgress(() => {}); feed.setPacks(packs);
 feed.ingest(observation({ seq: 7, done: [1], status: 'PAUSED' }));
 feed.ingest(observation({ seq: 5, done: [], status: 'FINISHED' }));
 feed.ingest(observation({ seq: 7, done: [1, 2] }));
 assert.deepEqual(feed.snapshot().completed.gsm8k, ['gsm8k-s1']);
 assert.equal(feed.resumeId('gsm8k'), 'run-one');
 const late = deferred();
 const pending = feed.hydrate({ 'run-one': 'token' }, () => late.promise);
 assert.deepEqual(feed.ingest(observation({ seq: 8, done: [1, 2] })), ['gsm8k-s2']);
 late.resolve(observation({ seq: 6, done: [] })); await pending;
 assert.deepEqual(feed.snapshot().completed.gsm8k, ['gsm8k-s1', 'gsm8k-s2']);
});

test('revoked authorization removes old evidence, but cannot undo a newer live authorization', async t => {
 storage(t);
 const feed = new FarmProgress(() => {}); feed.setPacks(packs);
 feed.ingest(observation({ done: [1] }));
 await feed.hydrate({ 'run-one': 'token' }, async () => { throw new Error('Offline'); });
 assert.equal(feed.snapshot().total, 1);
 await feed.hydrate({ 'run-one': 'token' }, async () => { throw Object.assign(new Error('Forbidden'), { status: 403 }); });
 assert.equal(feed.snapshot().total, 0);
 assert.equal(feed.resumeId('gsm8k'), undefined);
 feed.ingest(observation({ seq: 2, done: [1] }));
 const oldRequest = deferred();
 const pending = feed.hydrate({ 'run-one': 'old-token' }, () => oldRequest.promise);
 feed.ingest(observation({ seq: 3, done: [1, 2] }));
 oldRequest.reject(Object.assign(new Error('Forbidden'), { status: 403 })); await pending;
 assert.equal(feed.snapshot().total, 2);
});

test('a replacement hydration ignores late previous requests and preserves the newest loading state', async t => {
 storage(t);
 const feed = new FarmProgress(() => {}); feed.setPacks(packs);
 const slow = deferred();
 const first = feed.hydrate({ abandoned: 'old' }, () => slow.promise);
 await feed.hydrate({ current: 'new' }, async id => observation({ id, pack: 'arc12', done: [1] }));
 assert.equal(feed.snapshot().loading, false);
 slow.resolve(observation({ id: 'abandoned', done: [1, 2, 3] })); await first;
 assert.equal(feed.snapshot().loading, false);
 assert.equal(feed.snapshot().total, 1);
 assert.equal(feed.resumeId('gsm8k'), undefined);
 assert.equal(feed.resumeId('arc12'), 'current');
});

test('decoration and progress work when browser storage is unavailable', t => {
 storage(t);
 Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('Storage denied'); } });
 const feed = new FarmProgress(() => {}); feed.setPacks(packs);
 feed.ingest(observation({ done: [1] }));
 assert.equal(feed.restore('first-stall'), true);
 assert.deepEqual(feed.snapshot().restored, ['first-stall']);
});
