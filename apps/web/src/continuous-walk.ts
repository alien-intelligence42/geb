import type { Entity, Position } from './types';
import { isWalkInputTarget } from './walk-input';

export type WalkAction = { type: 'walk'; dx: number; dy: number; dt_ms: number };
export interface WalkWorld { player: Position; tiles: number[][]; entities: Entity[] }
type Direction = { dx: number; dy: number };
type Draft = { x: number; y: number; ms: number };
const SPEED = 1.15, BODY_RADIUS = .14, ENTITY_CLEARANCE = .50;
const BATCH_MS = 90, MAX_PENDING_MS = 600;
const keys: Record<string, Direction> = {
 KeyW: { dx: 0, dy: -1 }, ArrowUp: { dx: 0, dy: -1 },
 KeyS: { dx: 0, dy: 1 }, ArrowDown: { dx: 0, dy: 1 },
 KeyA: { dx: -1, dy: 0 }, ArrowLeft: { dx: -1, dy: 0 },
 KeyD: { dx: 1, dy: 0 }, ArrowRight: { dx: 1, dy: 0 },
};

/** The same public geometry and circle sweep used by the authoritative server. */
export function canStand(world: WalkWorld, p: Position): boolean {
 if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
 if (p.x - BODY_RADIUS < -.5 || p.y - BODY_RADIUS < -.5 ||
     p.x + BODY_RADIUS > (world.tiles[0]?.length ?? 0) - .5 || p.y + BODY_RADIUS > world.tiles.length - .5) return false;
 for (let y = Math.floor(p.y - BODY_RADIUS + .5); y <= Math.floor(p.y + BODY_RADIUS + .5); y++) {
  for (let x = Math.floor(p.x - BODY_RADIUS + .5); x <= Math.floor(p.x + BODY_RADIUS + .5); x++) {
   if (y < 0 || x < 0 || y >= world.tiles.length || x >= world.tiles[0].length) return false;
   if (world.tiles[y]?.[x] === 3) continue;
   const dx = Math.max(x - .5 - p.x, 0, p.x - (x + .5));
   const dy = Math.max(y - .5 - p.y, 0, p.y - (y + .5));
   if (Math.hypot(dx, dy) < BODY_RADIUS - 1e-9) return false;
  }
 }
 return !world.entities.some(e => e.kind !== 'find' &&
  Math.hypot(p.x - e.position.x, p.y - e.position.y) < ENTITY_CLEARANCE - 1e-9);
}

export function advanceWalk(world: WalkWorld, start: Position, action: WalkAction): Position {
 let { dx, dy } = action;
 const length = Math.hypot(dx, dy);
 if (length > 1) { dx /= length; dy /= length; }
 const distance = SPEED * action.dt_ms / 1000;
 const steps = Math.max(1, Math.ceil(distance * Math.min(length, 1) / .04));
 const x = dx * distance / steps, y = dy * distance / steps;
 let p = { ...start };
 for (let i = 0; i < steps; i++) {
  const horizontal = { x: p.x + x, y: p.y };
  if (canStand(world, horizontal)) p = horizontal;
  const vertical = { x: p.x, y: p.y + y };
  if (canStand(world, vertical)) p = vertical;
 }
 return p;
}

/** Continuous local locomotion, with ordered server acknowledgement/replay. */
export class ContinuousWalk {
 private events = new AbortController();
 private held = new Map<string, Direction>();
 private base: WalkWorld | null = null;
 private predicted: Position | null = null;
 private pending: WalkAction[] = [];
 private inFlight: WalkAction | null = null;
 private draft: Draft = { x: 0, y: 0, ms: 0 };
 private frame = 0;
 private retry = 0;
 private last = 0;
 private fraction = 0;
 private destroyed = false;
 private failed = false;
 private waiters: ((ok: boolean) => void)[] = [];
 private taps = new Set<number>();
 private tapId = 0;
 private route: { points: Position[]; index: number; valid: () => boolean; resolve: (ok: boolean) => void } | null = null;

 constructor(private hooks: {
  world: () => WalkWorld | null;
  canMove: () => boolean;
  busy: () => boolean;
  toWorld: (dx: number, dy: number) => Direction;
  predict: (position: Position | null) => void;
  send: (action: WalkAction) => Promise<WalkWorld | null>;
  onStart: () => void;
  onAck: () => void;
  onRouteTarget?: (position: Position) => void;
  /** Regions can share the input/acknowledgement loop with their own geometry. */
  advance?: (world: WalkWorld, start: Position, action: WalkAction) => Position;
  speed?: number;
  batchMs?: number;
 }) {
  const signal = this.events.signal;
  window.addEventListener('keydown', e => {
   if (e.ctrlKey || e.metaKey || e.altKey) { this.cancel(); return; }
   const code = e.code || (e.key.length === 1 ? `Key${e.key.toUpperCase()}` : e.key);
   const direction = keys[code];
   if (!direction) return;
   if (e.defaultPrevented || isWalkInputTarget(e.target) || !this.allowed()) return;
   e.preventDefault();
   if (!e.repeat && !this.held.has(code)) this.hold(code, direction);
  }, { signal });
  window.addEventListener('keyup', e => {
   const code = e.code || (e.key.length === 1 ? `Key${e.key.toUpperCase()}` : e.key);
   this.release(code);
  }, { signal });
  window.addEventListener('blur', () => this.cancel(), { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) this.cancel(); }, { signal });
  document.addEventListener('focusin', e => { if (isWalkInputTarget(e.target)) this.cancel(); }, { signal });
 }

 get predictedPosition() { return this.predicted ? { ...this.predicted } : null; }
 private simulate(world: WalkWorld, start: Position, action: WalkAction) { return (this.hooks.advance ?? advanceWalk)(world,start,action); }
 private get batchMs() { return this.hooks.batchMs ?? BATCH_MS; }
 private get speed() { return this.hooks.speed ?? SPEED; }
 private allowed() { return !this.destroyed && !document.hidden && this.hooks.canMove(); }
 private get queuedMs() { return (this.inFlight?.dt_ms ?? 0) + this.pending.reduce((n, a) => n + a.dt_ms, 0) + this.draft.ms; }
 private draftAction(): WalkAction | null {
  return this.draft.ms ? { type: 'walk', dx: this.draft.x / this.draft.ms, dy: this.draft.y / this.draft.ms, dt_ms: this.draft.ms } : null;
 }
 private rebase() {
  if (!this.base) return;
  let p = { ...this.base.player };
  for (const action of [...(this.inFlight ? [this.inFlight] : []), ...this.pending]) p = this.simulate(this.base, p, action);
  const draft = this.draftAction();
  if (draft) p = this.simulate(this.base, p, draft);
  this.predicted = p;
  this.hooks.predict(p);
 }
 sync() {
  if (this.inFlight || this.pending.length || this.draft.ms) return;
  const world = this.hooks.world();
  this.base = world ? { ...world, player: { ...world.player } } : null;
  this.predicted = world ? { ...world.player } : null;
  this.hooks.predict(null);
 }
 private hold(key: string, direction: Direction) {
  this.advance(performance.now());
  this.seal();
  this.endRoute(false);
  if (!this.held.size && !this.inFlight && !this.pending.length) this.sync();
  this.failed = false;
  this.held.set(key, direction);
  this.hooks.onStart();
  this.last = performance.now();
  this.schedule();
 }
 private release(key: string) {
  if (!this.held.has(key)) return;
  this.advance(performance.now());
  this.held.delete(key);
  this.seal();
  if (!this.held.size) { this.fraction = 0; this.stopFrame(); }
  void this.pump();
 }
 private inputDirection(): Direction {
  const values = [...this.held.values()];
  const dx = Number(values.some(v => v.dx > 0)) - Number(values.some(v => v.dx < 0));
  const dy = Number(values.some(v => v.dy > 0)) - Number(values.some(v => v.dy < 0));
  const length = Math.max(1, Math.hypot(dx, dy));
  return this.hooks.toWorld(dx / length, dy / length);
 }
 private advance(now: number) {
  // RAF timestamps can precede a key event handled earlier in the same frame.
  // Never rewind the input clock and count that interval twice.
  now = Math.max(now, this.last);
  const elapsed = this.last ? Math.max(0, Math.min(100, now - this.last)) : 0;
  this.last = now;
  if ((!this.held.size && !this.route) || !this.allowed() || (this.hooks.busy() && !this.inFlight)) return;
  if (!this.base) this.sync();
  if (!this.base || !this.predicted) return;
  let remaining = Math.min(Math.floor(elapsed + this.fraction), Math.max(0, MAX_PENDING_MS - this.queuedMs));
  this.fraction = (elapsed + this.fraction) % 1;
  while (remaining > 0) {
   let direction = this.inputDirection();
   let ms = Math.min(remaining, this.batchMs - this.draft.ms);
   if (this.route) {
    if (!this.route.valid()) { this.endRoute(false); break; }
    while (this.route && this.route.index < this.route.points.length && Math.hypot(this.route.points[this.route.index].x - this.predicted.x, this.route.points[this.route.index].y - this.predicted.y) <= .006) {
     this.seal(); this.route.index++;
    }
    if (!this.route || this.route.index === this.route.points.length) { this.endRoute(true); break; }
    const point = this.route.points[this.route.index], dx = point.x - this.predicted.x, dy = point.y - this.predicted.y, distance = Math.hypot(dx, dy);
    this.hooks.onRouteTarget?.(point);
    ms = Math.min(ms, Math.max(1, Math.ceil(distance / this.speed * 1000)));
    const scale = Math.min(1, distance / (this.speed * ms / 1000));
    direction = { dx: dx / distance * scale, dy: dy / distance * scale };
   }
   if (!direction.dx && !direction.dy) { this.seal(); break; }
   const before = this.predicted, oldDraft = { ...this.draft };
   this.draft.x += direction.dx * ms; this.draft.y += direction.dy * ms; this.draft.ms += ms;
   this.rebase();
   if (Math.hypot(this.predicted!.x - before.x, this.predicted!.y - before.y) < 1e-9) {
    this.draft = oldDraft; this.seal();
    if (this.route) this.endRoute(false);
    break;
   }
   remaining -= ms;
   if (this.draft.ms >= this.batchMs) this.seal();
  }
  void this.pump();
 }
 private tick = (now: number) => {
  this.frame = 0;
  if (!this.allowed()) { this.stop(false); return; }
  this.advance(now);
  if (this.held.size || this.route) this.schedule();
 };
 private schedule() { if (!this.frame && !this.destroyed) this.frame = requestAnimationFrame(this.tick); }
 private stopFrame() { cancelAnimationFrame(this.frame); this.frame = 0; this.last = 0; }
 private seal() {
  const action = this.draftAction();
  if (action) this.pending.push(action);
  this.draft = { x: 0, y: 0, ms: 0 };
 }
 private async pump() {
  if (this.destroyed || this.inFlight) return;
  if (!this.pending.length) { this.settle(); return; }
  if (this.hooks.busy()) {
   if (!this.retry) this.retry = window.setTimeout(() => { this.retry = 0; void this.pump(); }, 25);
   return;
  }
  const action = this.pending.shift()!;
  this.inFlight = action;
  let world: WalkWorld | null = null;
  try { world = await this.hooks.send(action); } catch { /* The caller reports and reloads failed requests. */ }
  if (this.destroyed) return;
  this.inFlight = null;
  if (!world) {
   this.failed = true; this.held.clear(); this.pending = []; this.draft = { x: 0, y: 0, ms: 0 };
   this.stopFrame(); this.endRoute(false); this.sync();
  } else {
   this.base = { ...world, player: { ...world.player } };
   this.rebase();
  }
  this.hooks.onAck();
  void this.pump();
 }
 private settle() {
  if (this.inFlight || this.pending.length || this.draft.ms) return;
  if (!this.held.size && !this.route) this.hooks.predict(null);
  const waiters = this.waiters.splice(0);
  const ok = !this.failed && !this.destroyed;
  for (const resolve of waiters) resolve(ok);
  // A failed batch rejects actions already waiting on it. Once resynchronised,
  // a fresh click must be able to try again without requiring a keyboard step.
  this.failed = false;
 }
 private whenIdle(): Promise<boolean> {
  if (!this.inFlight && !this.pending.length && !this.draft.ms) return Promise.resolve(!this.failed && !this.destroyed);
  return new Promise(resolve => this.waiters.push(resolve));
 }
 private stop(capture: boolean) {
  if (capture) this.advance(performance.now());
  this.held.clear(); this.fraction = 0; this.stopFrame(); this.seal(); this.endRoute(false);
  void this.pump();
 }
 cancel() { this.stop(true); }
 flush(): Promise<boolean> { this.cancel(); return this.whenIdle(); }
 private endRoute(ok: boolean) {
  const route = this.route;
  if (!route) return;
  this.route = null; this.seal();
  void this.whenIdle().then(saved => route.resolve(ok && saved));
  void this.pump();
 }
 async follow(points: Position[], valid: () => boolean): Promise<boolean> {
  if (!await this.flush() || !valid() || !this.allowed()) return false;
  this.sync(); this.failed = false;
  if (!points.length) return true;
  return new Promise(resolve => {
   this.route = { points: points.map(p => ({ ...p })), index: 0, valid, resolve };
   this.last = performance.now(); this.schedule();
  });
 }
 tap(dx: number, dy: number) {
  if (!this.allowed()) return;
  const key = `tap:${++this.tapId}`; this.hold(key, { dx, dy });
  const timer = window.setTimeout(() => { this.taps.delete(timer); this.release(key); }, 80);
  this.taps.add(timer);
 }
 bindButton(button: HTMLButtonElement, dx: number, dy: number) {
  const signal = this.events.signal;
  button.style.touchAction = 'none';
  button.addEventListener('pointerdown', e => {
   if (e.button !== 0 || !this.allowed()) return;
   e.preventDefault(); button.setPointerCapture(e.pointerId); this.hold(`pointer:${e.pointerId}`, { dx, dy });
  }, { signal });
  const release = (e: PointerEvent) => this.release(`pointer:${e.pointerId}`);
  button.addEventListener('pointerup', release, { signal });
  button.addEventListener('pointercancel', release, { signal });
  button.addEventListener('lostpointercapture', release, { signal });
  button.addEventListener('click', e => { if (!e.detail) this.tap(dx, dy); }, { signal });
 }
 destroy() {
  this.destroyed = true; this.held.clear(); this.pending = []; this.draft = { x: 0, y: 0, ms: 0 };
  this.stopFrame(); this.endRoute(false); this.events.abort(); clearTimeout(this.retry);
  for (const timer of this.taps) clearTimeout(timer);
  for (const resolve of this.waiters.splice(0)) resolve(false);
  this.hooks.predict(null);
 }
}
