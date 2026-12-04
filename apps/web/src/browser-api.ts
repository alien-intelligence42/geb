import { gameStorage } from './browser-save-slots';
import { browserEngineReady, engineCall } from './browser-engine';
import { runBrowserPython } from './browser-python';
import {
 openBrowserStore, withBrowserWriteLock, readBrowserSession, listBrowserSessions,
 readBrowserFrames, writeBrowserStep, readBrowserSnapshot, replaceBrowserSnapshot,
 takeImportedUI, clearImportedUI,
 type BrowserSession, type StoredFrame, type StoreSnapshot,
} from './browser-store';
import type { Action, Observation, Position } from './types';

const UI_KEYS = ['geb.farm.v1', 'geb.farm.projects.v1', 'geb.farm.rewards.v1', 'geb.bench.drafts.v1', 'geb.lastRun', 'geb.credentials', 'geb.journey', 'geb.journey.runes', 'geb.journey.rune-expedition'] as const;
const ACTIVE = ['RUNNING', 'PAUSED'];
const MAX_SAVE_BYTES = 32 * 1024 * 1024;
let initialization: Promise<void> | undefined;
const clocks = new Map<string, { revision: string; extra: number; tick: number | null; running: boolean }>();

function failure(status: number, message: string): Error { return Object.assign(new Error(message), { status }); }
function uuid(): string { return crypto.randomUUID(); }
function object(value: unknown): value is Record<string, any> { return !!value && typeof value === 'object' && !Array.isArray(value); }
function visible(): boolean { return typeof document === 'undefined' || document.visibilityState !== 'hidden'; }

/** Count only time observed in this page; closing the browser never expires a local save. */
function elapsed(session: BrowserSession): number {
 let clock = clocks.get(session.id);
 if (!clock || clock.revision !== session.revision) {
  clock = { revision: session.revision, extra: 0, tick: null, running: session.game.status === 'RUNNING' };
  clocks.set(session.id, clock);
 }
 const now = performance.now();
 if (clock.tick !== null) clock.extra += Math.max(0, now - clock.tick);
 clock.running = session.game.status === 'RUNNING';
 clock.tick = clock.running && visible() ? now : null;
 return Math.round(session.elapsed_ms + clock.extra);
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => {
 const now = performance.now();
 for (const clock of clocks.values()) {
  if (clock.tick !== null) clock.extra += Math.max(0, now - clock.tick);
  clock.tick = visible() && clock.running ? now : null;
 }
});

function readUI(): Record<string, string> {
 return Object.fromEntries(UI_KEYS.flatMap(key => {
  const value = gameStorage.getItem(key);
  return value === null ? [] : [[key, value]];
 }));
}
function writeUI(ui: Record<string, string>): void {
 for (const key of UI_KEYS) {
  if (Object.hasOwn(ui, key)) gameStorage.setItem(key, ui[key]);
  else gameStorage.removeItem(key);
 }
}
function savedCredentials(): Record<string, string> {
 try {
  const value = JSON.parse(gameStorage.getItem('geb.credentials') ?? '{}');
  if (object(value)) return Object.fromEntries(Object.entries(value).filter(([, token]) => typeof token === 'string'));
 } catch { /* Rebuild browser-owned credentials from the durable store. */ }
 return {};
}
async function rebuildCredentials(): Promise<void> {
 const credentials = savedCredentials();
 for (const session of await listBrowserSessions()) credentials[session.id] = session.token;
 gameStorage.setItem('geb.credentials', JSON.stringify(credentials));
}

export function browserReady(): Promise<void> {
 return initialization ??= (async () => {
  await Promise.all([browserEngineReady(), openBrowserStore()]);
  await withBrowserWriteLock(async () => {
   const imported = await takeImportedUI();
   if (imported) { writeUI(imported); await clearImportedUI(); }
   await rebuildCredentials();
  });
 })().catch(error => { initialization = undefined; throw error; });
}

async function authorized(id: string, headers: Record<string, string>): Promise<BrowserSession> {
 const session = await readBrowserSession(id);
 if (!session) throw failure(404, '此浏览器没有这份存档。');
 const authorization = headers.Authorization ?? headers.authorization;
 if (authorization !== `Bearer ${session.token}`) throw failure(403, '缺少有效的本地会话凭据。');
 return session;
}
async function observation(session: BrowserSession): Promise<Observation> {
 elapsed(session);
 return engineCall<Observation>('observe', { game: session.game });
}
async function summary(session: BrowserSession): Promise<any> {
 const o = await observation(session);
 return { run_id: session.id, world: o.world_view.id, actor: o.actor, status: o.status,
  actions: o.remaining_budget.actions, xp: o.progress.xp, started_at: session.started,
  evaluation_label: o.evaluation_label, task_id: null };
}
async function record(session: BrowserSession, previousRevision: string | null, result: any, action: Action | null): Promise<void> {
 const timestamp = Date.now();
 session.updated = timestamp;
 if (!ACTIVE.includes(session.game.status) && session.ended === null) session.ended = timestamp;
 session.revision = uuid();
 const frame: StoredFrame = { run_id: session.id, seq: result.observation.seq, timestamp_ms: timestamp,
  action, events: result.events ?? [], observation: result.observation };
 await writeBrowserStep(session, frame, previousRevision);
 clocks.delete(session.id);
 elapsed(session);
}

async function applyAction(session: BrowserSession, request: any, key?: string): Promise<any> {
 if (!object(request) || !object(request.action) || !Number.isSafeInteger(request.observation_seq)) throw failure(422, '动作请求格式无效。');
 const fingerprint = JSON.stringify(request);
 if (key && Object.hasOwn(session.idempotency, key)) {
  const cached = session.idempotency[key];
  if (cached.fingerprint !== fingerprint) throw failure(409, '此操作编号已用于另一动作。');
  return cached.result;
 }
 const revision = session.revision;
 const execution = await engineCall('execution', { game: session.game, request });
 const report = execution ? await runBrowserPython(execution) : undefined;
 const outcome = await engineCall('action', { game: session.game, request, ...(report === undefined ? {} : { report }) });
 session.elapsed_ms = elapsed(session);
 session.game = outcome.game;
 if (key) {
  session.idempotency[key] = { fingerprint, result: outcome.result };
  const keys = Object.keys(session.idempotency);
  for (const expired of keys.slice(0, Math.max(0, keys.length - 256))) delete session.idempotency[expired];
 }
 await record(session, revision, outcome.result, request.action as Action);
 return outcome.result;
}

/** The original tutorial's transparent rules; benchmark work uses the engine's reference action. */
function baseline(o: Observation): Action | null {
 const c = o.challenge;
 if (c) {
  if (c.kind === 'number' && typeof c.data.people === 'number') return { type: 'submit_answer', params: { answer: c.data.people * c.data.daily * c.data.days - c.data.stock } };
  if (c.kind === 'grid') return { type: 'submit_answer', params: { answer: c.data.input.map((row: unknown[]) => [...row].reverse()) } };
  if (c.kind === 'switches') {
   const next = c.data.switches.find((s: any) => c.state[s.id] !== true && s.requires.every((id: string) => c.state[id] === true));
   return next ? { type: 'task_action', params: { name: 'toggle', args: { switch: next.id } } } : { type: 'submit_answer', params: { answer: true } };
  }
  return null;
 }
 const world = o.world_view;
 const target = !o.progress.quest_started ? world.entities.find(e => e.id === 'mentor')
  : world.entities.find(e => e.challenge_id && !e.completed) ?? world.entities.find(e => e.kind === 'portal');
 if (!target) return null;
 const distance = (p: Position) => Math.abs(p.x - target.position.x) + Math.abs(p.y - target.position.y);
 if (distance(world.player) <= 1) return { type: 'interact', params: { entity_id: target.id } };
 const queue: { p: Position; first: Position | null }[] = [{ p: world.player, first: null }], seen = new Set<string>();
 for (let cursor = 0; cursor < queue.length; cursor++) {
  const { p, first } = queue[cursor];
  if (distance(p) <= 1 && first) return { type: 'move', params: { dx: first.x, dy: first.y } };
  for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) {
   const n = { x: p.x + dx, y: p.y + dy }, key = `${n.x},${n.y}`;
   if (n.x < 0 || n.y < 0 || n.x >= world.width || n.y >= world.height || [1, 2].includes(world.tiles[n.y][n.x]) || world.entities.some(e => e.position.x === n.x && e.position.y === n.y) || seen.has(key)) continue;
   seen.add(key); queue.push({ p: n, first: first ?? { x: dx, y: dy } });
  }
 }
 return null;
}

export async function browserRequest(path: string, method = 'GET', body?: any, headers: Record<string, string> = {}): Promise<any> {
 await browserReady();
 const url = new URL(path, 'https://local.invalid'), route = url.pathname.replace(/^\/api\/v1/, '');
 if (route === '/health' && method === 'GET') return { status: 'ok', runtime: 'browser', version: '0.4.0', protocol_version: '1',
  public_mode: false, static_worker_ready: false, code_sandbox_ready: true, code_sandbox_isolation: 'browser-worker',
  arc3_ready: false, model_configured: false, model_id: null, imported_tasks: 0, official_runners: 'NOT_CONFIGURED' };
 if (route === '/benchmarks' && method === 'GET') return engineCall('registry');
 if (route === '/worlds' && method === 'GET') return engineCall('worlds');
 if (route === '/tasks' && method === 'GET') return { tasks: [], total: 0, catalog_total: 0,
  offset: Number(url.searchParams.get('offset')) || 0, limit: Number(url.searchParams.get('limit')) || 24,
  worker_ready: false, import_errors: 0, splits: [], sources: [] };
 if (route.startsWith('/arc3/')) throw failure(503, '浏览器版暂未提供真实 ARC-AGI-3 环境，农场里的矿洞委托仍可探索。');
 if (route === '/sessions' && method === 'POST') return withBrowserWriteLock(async () => {
  if (!object(body)) throw failure(422, '会话配置无效。');
  if (body.model && body.model !== 'builtin') throw failure(422, '浏览器版使用真人游玩或本地演示基线。');
  if (body.task_id) throw failure(422, '浏览器版提供内置委托，尚未下载外部源题库。');
  const id = `run_${uuid().replaceAll('-', '')}`, token = uuid(), timestamp = Date.now();
  const created = await engineCall('new', { id, config: body });
  const session: BrowserSession = { id, token, game: created.game, started: timestamp, updated: timestamp,
   ended: null, elapsed_ms: 0, original_actor: created.observation.actor, revision: '', idempotency: {} };
  await record(session, null, { observation: created.observation, events: [] }, null);
  return { run_id: id, token, observation: created.observation };
 });
 if (route === '/runs' && method === 'GET') {
  const runs = await Promise.all((await listBrowserSessions()).map(summary));
  return runs.sort((a, b) => b.started_at - a.started_at);
 }
 if (route === '/runs' && method === 'POST') {
  if (!object(body) || !Array.isArray(body.credentials) || body.credentials.length > 256) throw failure(422, '每次最多查询 256 份会话凭据。');
  const runs: any[] = [], seen = new Set<string>();
  for (const credential of body.credentials) {
   if (!object(credential) || typeof credential.run_id !== 'string' || typeof credential.token !== 'string') throw failure(422, '会话凭据格式无效。');
   if (seen.has(credential.run_id)) continue;
   const session = await readBrowserSession(credential.run_id);
   if (session?.token !== credential.token) continue;
   seen.add(credential.run_id); runs.push(await summary(session));
  }
  return runs.sort((a, b) => b.started_at - a.started_at);
 }
 const match = /^\/sessions\/([^/]+)\/(observation|results|replay|actions|agent-step|pause|resume|cancel|takeover)$/.exec(route);
 if (!match) throw failure(404, '浏览器版没有这个接口。');
 const [, id, operation] = match;
 if (method === 'GET') {
  const session = await authorized(id, headers);
  if (operation === 'observation') return observation(session);
  if (operation === 'results') return engineCall('results', { game: session.game, elapsed_ms: elapsed(session), started_at: session.started,
   ended_at: session.ended, original_actor: session.original_actor });
  if (operation === 'replay') return { run_id: id, integrity: 'browser-local', frames: (await readBrowserFrames(id)).map(({ run_id: _id, ...frame }) => frame),
   configuration: { session: session.game.config, initial_actor: session.original_actor, model_id: session.original_actor === 'human' ? 'human' : 'demonstration-baseline-v2' }, evaluations: [], benchmark_task: null };
 } else if (method === 'POST') return withBrowserWriteLock(async () => {
  const session = await authorized(id, headers);
  if (operation === 'actions') {
   if (session.game.config.actor !== 'human') throw failure(403, '请先接管这份演示会话。');
   const key = headers['Idempotency-Key'] ?? headers['idempotency-key'];
   if (!key || key.length > 127) throw failure(422, '请提供有效的 Idempotency-Key。');
   return applyAction(session, body, key);
  }
  if (operation === 'agent-step') {
   if (session.game.config.actor !== 'agent' || session.game.status !== 'RUNNING') throw failure(422, '当前会话不处于演示运行状态。');
   const o = await observation(session);
   const action = await engineCall<Action | null>('reference', { game: session.game }) ?? baseline(o);
   if (!action) throw failure(422, '此状态没有演示动作，请暂停并接管。');
   return applyAction(session, { observation_seq: o.seq, action });
  }
  if (['pause', 'resume', 'cancel', 'takeover'].includes(operation)) {
   const revision = session.revision;
   session.elapsed_ms = elapsed(session);
   const outcome = await engineCall('control', { game: session.game, operation });
   session.game = outcome.game;
   await record(session, revision, outcome.result, null);
   return outcome.result;
  }
  throw failure(405, '此接口不支持这个操作。');
 });
 throw failure(405, '此接口不支持这个操作。');
}

export interface BrowserSave extends StoreSnapshot { format: 'geb-browser-save'; version: 1; created_at: number; ui: Record<string, string> }
export async function exportBrowserSave(): Promise<BrowserSave> {
 await browserReady();
 return withBrowserWriteLock(async () => {
  const snapshot = await readBrowserSnapshot(), ui = readUI();
  for (const session of snapshot.sessions) {
   session.elapsed_ms = elapsed(session);
   session.idempotency = {};
  }
  ui['geb.credentials'] = JSON.stringify(Object.fromEntries(snapshot.sessions.map(s => [s.id, s.token])));
  if (!snapshot.sessions.some(s => s.id === ui['geb.lastRun'])) delete ui['geb.lastRun'];
  const save: BrowserSave = { format: 'geb-browser-save', version: 1, created_at: Date.now(), ...snapshot, ui };
  if (new TextEncoder().encode(JSON.stringify(save)).length > MAX_SAVE_BYTES) throw failure(413, '存档超过 32 MiB，暂时无法生成完整备份。');
  return save;
 });
}

function validateFrame(frame: any, session: BrowserSession, sequence: number): void {
 if (!object(frame) || frame.run_id !== session.id || frame.seq !== sequence || !Number.isSafeInteger(frame.timestamp_ms)
  || !Array.isArray(frame.events) || frame.events.some((e: any) => !object(e) || typeof e.kind !== 'string' || typeof e.message !== 'string')
  || (frame.action !== null && (!object(frame.action) || typeof frame.action.type !== 'string' || !object(frame.action.params)))) throw failure(422, '存档中的回放记录无效。');
 const o = frame.observation;
 if (!object(o) || o.run_id !== session.id || o.seq !== sequence || !object(o.world_view) || !Array.isArray(o.world_view.tiles)
  || !object(o.progress) || !Array.isArray(o.progress.completed) || !object(o.remaining_budget)
  || !Array.isArray(o.available_actions) || !['RUNNING', 'PAUSED', 'FINISHED', 'FAILED', 'CANCELLED'].includes(o.status)
  || !['human', 'agent'].includes(o.actor) || !['adventure', 'challenge'].includes(o.mode)) throw failure(422, '存档中的观察记录无效。');
 const world = o.world_view, point = (p: any) => object(p) && Number.isFinite(p.x) && Number.isFinite(p.y);
 if (!Number.isInteger(world.width) || !Number.isInteger(world.height) || world.width < 1 || world.height < 1
  || world.width > 256 || world.height > 256 || world.tiles.length !== world.height
  || world.tiles.some((row: any) => !Array.isArray(row) || row.length !== world.width || row.some((tile: any) => !Number.isInteger(tile) || tile < 0 || tile > 255))
  || !point(world.player) || (world.walk_position != null && !point(world.walk_position))
  || typeof world.id !== 'string' || typeof world.name !== 'string' || typeof world.facing !== 'string'
  || !Array.isArray(world.entities) || world.entities.some((e: any) => !object(e) || typeof e.id !== 'string' || typeof e.name !== 'string' || typeof e.kind !== 'string' || !point(e.position) || typeof e.completed !== 'boolean')
  || !Array.isArray(o.progress.inventory) || o.progress.inventory.some((item: any) => typeof item !== 'string')
  || o.progress.completed.some((id: any) => typeof id !== 'string')
  || ['quest_started', 'portal_open', 'assisted'].some(key => typeof o.progress[key] !== 'boolean')
  || ['xp', 'coins'].some(key => !Number.isSafeInteger(o.progress[key]) || o.progress[key] < 0)
  || ['actions', 'max_actions', 'submissions', 'max_submissions', 'tool_calls', 'max_tools', 'max_seconds'].some(key => !Number.isSafeInteger(o.remaining_budget[key]) || o.remaining_budget[key] < 0)
  || o.available_actions.some((action: any) => typeof action !== 'string')
  || typeof o.message !== 'string' || typeof o.protocol_version !== 'string' || typeof o.evaluation_label !== 'string'
  || (o.challenge !== null && (!object(o.challenge) || typeof o.challenge.id !== 'string' || typeof o.challenge.kind !== 'string' || !object(o.challenge.data) || !object(o.challenge.state)))) throw failure(422, '存档中的地图或任务记录无效。');
}
async function validateSave(value: unknown): Promise<BrowserSave> {
 let bytes: number;
 try { bytes = new TextEncoder().encode(JSON.stringify(value)).length; }
 catch { throw failure(422, '存档必须是有效的 JSON。'); }
 if (bytes > MAX_SAVE_BYTES) throw failure(413, '存档文件不能超过 32 MiB。');
 if (!object(value) || value.format !== 'geb-browser-save' || value.version !== 1 || !Array.isArray(value.sessions)
  || !Array.isArray(value.frames) || !object(value.ui) || !Number.isSafeInteger(value.created_at)) throw failure(422, '请选择此游戏导出的浏览器存档文件。');
 const copy = structuredClone(value) as BrowserSave, ids = new Set<string>(), byRun = new Map<string, StoredFrame[]>();
 for (const [key, entry] of Object.entries(copy.ui)) {
  if (!(UI_KEYS as readonly string[]).includes(key) || typeof entry !== 'string') throw failure(422, '存档中的界面设置无效。');
  if (!['geb.lastRun', 'geb.journey', 'geb.journey.runes', 'geb.journey.rune-expedition'].includes(key)) {
   try { if (!object(JSON.parse(entry))) throw new Error(); } catch { throw failure(422, '存档中的界面设置无法读取。'); }
  }
 }
 for (const frame of copy.frames) {
  if (!object(frame) || typeof frame.run_id !== 'string') throw failure(422, '回放缺少会话编号。');
  const frames = byRun.get(frame.run_id) ?? []; frames.push(frame); byRun.set(frame.run_id, frames);
 }
 for (const session of copy.sessions) {
  if (!object(session) || typeof session.id !== 'string' || !/^run_[a-f0-9]{32}$/.test(session.id) || ids.has(session.id)
   || typeof session.token !== 'string' || session.token.length < 16 || session.token.length > 128 || !object(session.game)
   || session.game.id !== session.id || !Number.isSafeInteger(session.game.seq) || session.game.seq < 0
   || !Number.isSafeInteger(session.started) || session.started < 0 || !Number.isSafeInteger(session.updated) || session.updated < session.started
   || (session.ended !== null && (!Number.isSafeInteger(session.ended) || session.ended < session.started))
   || !Number.isSafeInteger(session.elapsed_ms) || session.elapsed_ms < 0 || !['human', 'agent'].includes(session.original_actor)) throw failure(422, '存档中的会话无效。');
  ids.add(session.id);
  // Validate current and parked workbenches before replacing any durable record.
  const o = await engineCall<Observation>('validate', { game: session.game });
  if (session.game.config.model !== 'builtin' || session.game.config.task_id || session.game.external_definition) throw failure(422, '这份存档需要浏览器版尚未提供的运行环境。');
  const frames = (byRun.get(session.id) ?? []).sort((a, b) => a.seq - b.seq);
  if (frames.length !== o.seq + 1) throw failure(422, '存档缺少完整回放，原有进度未改变。');
  frames.forEach((frame, index) => validateFrame(frame, session, index));
  if (JSON.stringify(frames.at(-1)!.observation) !== JSON.stringify(o)) throw failure(422, '存档进度与最后一帧不一致。');
  // Idempotent response caches are transient; never import executable-operation results.
  session.idempotency = {};
  session.revision = uuid();
 }
 if ([...byRun.keys()].some(id => !ids.has(id))) throw failure(422, '回放引用了不存在的会话。');
 if (copy.ui['geb.lastRun'] && !ids.has(copy.ui['geb.lastRun'])) throw failure(422, '最后使用的会话不在此存档中。');
 copy.ui['geb.credentials'] = JSON.stringify(Object.fromEntries(copy.sessions.map(s => [s.id, s.token])));
 return copy;
}

export async function importBrowserSave(value: unknown): Promise<void> {
 await browserReady();
 const validated = await validateSave(value);
 await withBrowserWriteLock(async () => {
  const previous = await readBrowserSnapshot(), previousUI = readUI();
  let committed = false;
  try {
   await replaceBrowserSnapshot(validated, validated.ui); committed = true;
   writeUI(validated.ui);
   await clearImportedUI();
   clocks.clear();
  } catch (error) {
   if (committed) {
    await replaceBrowserSnapshot(previous, previousUI);
    writeUI(previousUI);
    await clearImportedUI();
   }
   throw error;
  }
 });
}
