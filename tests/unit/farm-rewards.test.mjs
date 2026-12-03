import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const compile = source => ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const moduleURL = source => `data:text/javascript;base64,${Buffer.from(compile(source)).toString('base64')}`;
const questsURL = moduleURL(await readFile(new URL('../../apps/web/src/farm-quests.ts', import.meta.url), 'utf8'));
const load = async name => import(moduleURL((await readFile(new URL(`../../apps/web/src/${name}.ts`, import.meta.url), 'utf8')).replace("from './farm-quests'", `from '${questsURL}'`)));
const { FarmProgress } = await load('farm-progress');
const { FarmRewards, farmStageReward, FARM_DECORATIONS } = await load('farm-rewards');
const { FARM_QUESTS } = await import(questsURL);
const packs = Object.keys(FARM_QUESTS).map(id => ({ id, stages: [1, 2, 3].map(stage => ({ id: `${id}-s${stage}`, title: `Stage ${stage}` })) }));
const observation = ({ id = 'run-one', pack = 'gsm8k', seq = 1, done = [], ...overrides } = {}) => ({
 run_id: id, seq, actor: 'human', status: 'RUNNING', mode: 'adventure', task: null,
 world_view: { id: pack, quest_order: [1, 2, 3].map(stage => `${pack}-s${stage}`) },
 progress: { completed: done.map(stage => typeof stage === 'number' ? `${pack}-s${stage}` : stage) }, ...overrides,
});

function storage(t, saved = {}) {
 const old = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
 const values = new Map(Object.entries(saved).map(([key, value]) => [key, JSON.stringify(value)]));
 Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) } });
 t.after(() => { if (old) Object.defineProperty(globalThis, 'localStorage', old); else delete globalThis.localStorage; });
 return values;
}
function farm(onChange = () => {}) {
 const progress = new FarmProgress(() => {}); progress.setPacks(packs);
 const rewards = new FarmRewards(progress, () => packs, onChange);
 return { progress, rewards };
}

test('all thirty real stages offer a distinct resident gift and the core-sized reward', () => {
 const items = [];
 for (const pack of packs) for (const [index, stage] of pack.stages.entries()) {
  const reward = farmStageReward(pack, stage.id);
  assert.equal(reward.pack, pack.id);
  assert.equal(reward.stage, index + 1);
  assert.equal(reward.item, FARM_QUESTS[pack.id].outcomes[index]);
  assert.equal(reward.resident, FARM_QUESTS[pack.id].resident);
  assert.equal(reward.coins, 25);
  assert.equal(reward.xp, 100);
  assert.equal(!!reward.projectId, index === 0);
  items.push(reward.item);
 }
 assert.equal(new Set(items).size, 30);
 assert.equal(farmStageReward(packs[0], 'invented-stage'), undefined);
 assert.equal(farmStageReward(undefined, 'gsm8k-s1'), undefined);
 assert.equal(farmStageReward({ id: 'guild', stages: [{ id: 'supply' }] }, 'supply'), undefined);
});

test('repeated runs, duplicate notifications and replay cannot mint extra first-clear rewards', t => {
 storage(t);
 const { progress, rewards } = farm();
 progress.ingest(observation({ done: [1] }));
 progress.ingest(observation({ seq: 2, done: [1, 1] }));
 progress.ingest(observation({ id: 'other-run', done: [1], actor: 'agent' }));
 progress.ingest(observation({ id: 'replayed', done: [1, 2, 3] }), true);
 progress.ingest(observation({ id: 'imported', done: [1, 2, 3], task: { id: 'source-task' } }));
 const first = rewards.snapshot();
 assert.equal(first.gifts.length, 1);
 assert.equal(first.coins, 25);
 assert.equal(first.xp, 100);
 first.gifts.length = 0; first.purchased.push('lamps'); first.coins = 99999;
 assert.equal(rewards.snapshot().gifts.length, 1);
 assert.equal(rewards.snapshot().coins, 25);
 progress.ingest(observation({ id: 'second-real-run', done: [1, 2, 3] }));
 assert.equal(rewards.snapshot().earnedCoins, 75);
 assert.equal(rewards.snapshot().xp, 300);
 assert.equal(rewards.snapshot().level, 2);
});

test('a first clear buys a visible flowerbox once; moving it in and out never charges again', t => {
 const values = storage(t);
 let changes = 0;
 const { progress, rewards } = farm(() => changes++);
 assert.equal(rewards.buy('flowerbox'), false);
 assert.equal(rewards.toggle('flowerbox'), false);
 progress.ingest(observation({ done: [1] }));
 assert.equal(rewards.buy('flowerbox'), true);
 assert.deepEqual(rewards.snapshot().purchased, ['flowerbox']);
 assert.deepEqual(rewards.snapshot().placed, ['flowerbox']);
 assert.equal(rewards.snapshot().earnedCoins, 25);
 assert.equal(rewards.snapshot().coins, 0);
 assert.equal(rewards.buy('flowerbox'), false);
 assert.equal(rewards.buy('bench'), false);
 assert.equal(rewards.toggle('lamps'), false);
 assert.equal(rewards.toggle('flowerbox'), true);
 assert.deepEqual(rewards.snapshot().placed, []);
 assert.equal(rewards.snapshot().coins, 0);
 assert.equal(rewards.toggle('flowerbox'), true);
 assert.equal(rewards.snapshot().coins, 0);
 assert.equal(changes, 3);
 const saved = JSON.parse(values.get('geb.farm.rewards.v1'));
 assert.deepEqual(Object.keys(saved).sort(), ['placed', 'purchased']);
 assert.deepEqual(saved, { purchased: ['flowerbox'], placed: ['flowerbox'] });
});

test('refresh revalidates purchases after hydration without erasing choices or allowing early spending', async t => {
 const values = storage(t);
 const before = farm();
 const proof = observation({ done: [1, 2, 3] });
 before.progress.ingest(proof);
 assert.equal(before.rewards.buy('bench'), true);
 assert.equal(before.rewards.toggle('bench'), true);
 const saved = values.get('geb.farm.rewards.v1');

 const refreshed = farm();
 assert.equal(refreshed.rewards.snapshot().coins, 0);
 assert.deepEqual(refreshed.rewards.snapshot().purchased, []);
 let release;
 const held = new Promise(resolve => { release = resolve; });
 const loading = refreshed.progress.hydrate({ 'run-one': 'token' }, () => held);
 assert.equal(refreshed.rewards.snapshot().loading, true);
 assert.equal(refreshed.rewards.buy('flowerbox'), false);
 assert.equal(values.get('geb.farm.rewards.v1'), saved);
 release(proof); await loading;
 assert.equal(refreshed.rewards.snapshot().loading, false);
 assert.equal(refreshed.rewards.snapshot().earnedCoins, 75);
 assert.equal(refreshed.rewards.snapshot().coins, 0);
 assert.deepEqual(refreshed.rewards.snapshot().purchased, ['bench']);
 assert.deepEqual(refreshed.rewards.snapshot().placed, []);
 assert.equal(refreshed.rewards.buy('bench'), false);
 assert.equal(values.get('geb.farm.rewards.v1'), saved);
});

test('forged cached balances and completion do not buy anything, and saved choices cannot exceed proven earnings', t => {
 storage(t, {
  'geb.farm.projects.v1': { completed: { gsm8k: ['gsm8k-s1', 'gsm8k-s2', 'gsm8k-s3'] } },
  'geb.farm.rewards.v1': { coins: 99999, xp: 99999, completed: { gsm8k: ['gsm8k-s1'] }, purchased: ['bench', 'flowerbox', 'flowerbox', 'lamps', 'unknown'], placed: ['bench', 'flowerbox', 'lamps'] },
 });
 const { progress, rewards } = farm();
 assert.equal(rewards.snapshot().coins, 0);
 assert.equal(rewards.snapshot().xp, 0);
 assert.deepEqual(rewards.snapshot().placed, []);
 for (const item of FARM_DECORATIONS) assert.equal(rewards.buy(item.id), false);
 progress.ingest(observation({ done: [1] }));
 assert.deepEqual(rewards.snapshot().purchased, ['flowerbox']);
 assert.deepEqual(rewards.snapshot().placed, ['flowerbox']);
 assert.equal(rewards.snapshot().coins, 0);
 assert.equal(rewards.buy('bench'), false);
});

test('a newer tab purchase is read before spending a stale balance', t => {
 storage(t);
 const a = farm(), b = farm();
 for (const current of [a, b]) {
  current.progress.ingest(observation({ done: [1, 2, 3] }));
  current.progress.ingest(observation({ id: 'other-region', pack: 'math', done: [1] }));
 }
 assert.equal(a.rewards.buy('flowerbox'), true);
 assert.equal(b.rewards.buy('bench'), true);
 assert.equal(b.rewards.snapshot().coins, 0);
 assert.equal(a.rewards.buy('flowerbox'), false);
 assert.deepEqual(a.rewards.snapshot().purchased, ['flowerbox', 'bench']);
 assert.equal(a.rewards.snapshot().coins, 0);
 assert.equal(a.rewards.buy('lamps'), false);
});

test('revoked proof suspends cosmetics without deleting saved purchases', async t => {
 const values = storage(t), { progress, rewards } = farm();
 progress.ingest(observation({ done: [1] }));
 assert.equal(rewards.buy('flowerbox'), true);
 const saved = values.get('geb.farm.rewards.v1');
 await progress.hydrate({ 'run-one': 'token' }, async () => { throw Object.assign(new Error('Forbidden'), { status: 403 }); });
 assert.equal(rewards.snapshot().earnedCoins, 0);
 assert.deepEqual(rewards.snapshot().placed, []);
 assert.equal(values.get('geb.farm.rewards.v1'), saved);
 progress.ingest(observation({ seq: 2, done: [1] }));
 assert.deepEqual(rewards.snapshot().placed, ['flowerbox']);
 assert.equal(rewards.snapshot().coins, 0);
});

test('denied browser storage retains rewards and cosmetic changes for this tab', t => {
 storage(t);
 Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('Storage denied'); } });
 const { progress, rewards } = farm();
 progress.ingest(observation({ done: [1] }));
 assert.equal(rewards.buy('flowerbox'), true);
 assert.equal(rewards.snapshot().coins, 0);
 assert.equal(rewards.toggle('flowerbox'), true);
 assert.deepEqual(rewards.snapshot().placed, []);
 assert.equal(rewards.buy('flowerbox'), false);
});
