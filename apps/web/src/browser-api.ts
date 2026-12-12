import { browserEngineReady, engineCall } from './browser-engine';
import { findRequest, getSession, listSessions, openBrowserStore, readFrames, writeStep, type BrowserSession } from './browser-store';
import type { Action, Frame, Observation } from './types';

type Step = Pick<Frame, 'observation' | 'events'>;
type Outcome = { game: BrowserSession['game']; result: Step };
type SavedRequest = { request_key: string; fingerprint: string };

function failure(status: number, message: string) {
  return Object.assign(new Error(message), {status});
}

// Only foreground play consumes a browser session's budget. Checkpoint the
// accumulated time with the step so closing the page never expires a save.
const clocks = new Map<string, {seq: number; elapsed: number; tick: number | null}>();
function running(session: BrowserSession) {
  const {status, config} = session.game;
  return status === 'RUNNING' || (status === 'PAUSED' &&
    (session.original_actor !== 'human' || config.mode !== 'adventure'));
}

function elapsed(session: BrowserSession) {
  if (!running(session)) return session.elapsed_ms;
  const now = performance.now();
  let clock = clocks.get(session.id);
  if (!clock || clock.seq !== session.game.seq) {
    clock = {seq: session.game.seq, elapsed: session.elapsed_ms, tick: null};
    clocks.set(session.id, clock);
  }
  if (clock.tick !== null) clock.elapsed += now - clock.tick;
  clock.tick = document.hidden ? null : now;
  return Math.round(clock.elapsed);
}

document.addEventListener('visibilitychange', () => {
  const now = performance.now();
  for (const clock of clocks.values()) {
    if (clock.tick !== null) clock.elapsed += now - clock.tick;
    clock.tick = document.hidden ? null : now;
  }
});

async function record(session: BrowserSession, result: Step, action: Action | null, previousSeq?: number, request?: SavedRequest) {
  const {observation, events} = result;
  // Use the same foreground clock for the replay timeline as for results.
  await writeStep(session, {
    run_id: session.id, seq: observation.seq, timestamp_ms: session.started + session.elapsed_ms,
    action, events, observation, ...request,
  }, previousSeq);
  clocks.delete(session.id);
  elapsed(session);
}

async function create(body: unknown) {
  const id = 'run_' + crypto.randomUUID().replaceAll('-', '');
  const token = crypto.randomUUID();
  const {game, observation} = await engineCall<{game: BrowserSession['game']; observation: Observation}>('new', {id, config: body});
  const session = {id, token, game, started: Date.now(), elapsed_ms: 0, original_actor: observation.actor};
  await record(session, {observation, events: []}, null);
  return {run_id: id, token, observation};
}

async function summary(session: BrowserSession) {
  const o = await engineCall<Observation>('observe', {game: session.game});
  return {run_id: session.id, world: o.world_view.id, actor: o.actor, status: o.status,
    actions: o.remaining_budget.actions, xp: o.progress.xp, started_at: session.started,
    evaluation_label: o.evaluation_label, task_id: null};
}

async function commit(session: BrowserSession, outcome: Outcome, action: Action | null, request?: SavedRequest) {
  const previous = session.game.seq;
  session.elapsed_ms = elapsed(session);
  session.game = outcome.game;
  await record(session, outcome.result, action, previous, request);
  return outcome.result;
}

async function control(session: BrowserSession, operation: string) {
  const outcome = await engineCall<Outcome>('control', {game: session.game, operation});
  return commit(session, outcome, null);
}

async function sessionRequest(id: string, operation: string, method: string, body: unknown, headers: Record<string,string>) {
  const session = await getSession(id);
  if (!session) throw failure(404, '此浏览器没有这份存档。');
  if ((headers.Authorization ?? headers.authorization) !== 'Bearer ' + session.token) {
    throw failure(403, '缺少有效的本地会话凭据。');
  }

  let saved: SavedRequest | undefined;
  if (method === 'POST' && operation === 'actions') {
    if (session.game.config.actor !== 'human') throw failure(403, '请先接管这份演示会话。');
    const key = headers['Idempotency-Key'] ?? headers['idempotency-key'];
    if (!key || key.length > 127) throw failure(422, '请提供有效的 Idempotency-Key。');
    const fingerprint = JSON.stringify(body);
    const original = await findRequest(id, key);
    if (original) {
      if (original.fingerprint !== fingerprint) throw failure(409, '此操作编号已用于另一动作。');
      const {seq, observation, events} = original;
      return {seq, observation, events, status: observation.status};
    }
    saved = {request_key: key, fingerprint};
  }

  if (running(session) && elapsed(session) >= session.game.config.max_seconds * 1000) {
    const ended = await control(session, 'timeout');
    if (method === 'POST') return ended;
  }
  const {game, original_actor} = session;
  if (method === 'GET') {
    if (operation === 'observation') return engineCall('observe', {game});
    if (operation === 'results') return engineCall('results', {game, original_actor, elapsed_ms: elapsed(session)});
    if (operation === 'replay') return {
      run_id: id, integrity: 'browser-local', frames: await readFrames(id),
      configuration: {session: game.config, initial_actor: original_actor,
        model_id: original_actor === 'human' ? 'human' : 'builtin-rule-agent-v1'},
      evaluations: [], benchmark_task: null,
    };
  } else if (method === 'POST') {
    if (operation === 'actions') {
      // Rust validates the observation sequence, action and parameters.
      const outcome = await engineCall<Outcome>('action', {game, request: body});
      return commit(session, outcome, (body as {action: Action}).action, saved);
    }
    if (operation === 'agent-step') {
      if (game.config.actor !== 'agent' || game.status !== 'RUNNING') throw failure(422, '当前会话不处于演示运行状态。');
      const action = await engineCall<Action | null>('reference', {game});
      if (!action) throw failure(422, '此状态没有演示动作，请暂停并接管。');
      const outcome = await engineCall<Outcome>('action', {game, request: {observation_seq: game.seq, action}});
      return commit(session, outcome, action);
    }
    if (['pause','resume','cancel','takeover'].includes(operation)) return control(session, operation);
  }
  throw failure(405, '此接口不支持这个操作。');
}

export async function browserRequest(path: string, method = 'GET', body?: unknown, headers: Record<string,string> = {}): Promise<any> {
  const url = new URL(path, 'https://local.invalid');
  const route = url.pathname.replace(/^\/api\/v1/, '');
  if (method === 'GET') {
    if (route === '/health') {
      await Promise.all([browserEngineReady(), openBrowserStore()]);
      return {status: 'ok', runtime: 'browser', version: '0.4.0', protocol_version: '1',
        model_configured: false, model_id: null, imported_tasks: 0, static_worker_ready: false,
        arc3_ready: false, official_runners: 'NOT_CONFIGURED'};
    }
    if (route === '/benchmarks') return engineCall('registry');
    if (route === '/worlds') return engineCall('worlds');
    if (route === '/runs') {
      const runs = await Promise.all((await listSessions()).map(summary));
      return runs.sort((a,b) => b.started_at - a.started_at);
    }
    if (route === '/tasks') return {tasks: [], total: 0, catalog_total: 0, worker_ready: false, import_errors: 0,
      offset: Number(url.searchParams.get('offset')) || 0, limit: Number(url.searchParams.get('limit')) || 24, splits: [], sources: []};
  }
  if (route === '/sessions' && method === 'POST') return create(body);
  const match = /^\/sessions\/([^/]+)\/([^/]+)$/.exec(route);
  if (!match) throw failure(404, '浏览器版没有这个接口。');
  const [, id, operation] = match;
  const run = () => sessionRequest(id, operation, method, body, headers);
  // Sequence checking in IndexedDB is also enforced without Web Locks.
  return navigator.locks ? navigator.locks.request('geb-guild-v1.' + id, run) : run();
}
