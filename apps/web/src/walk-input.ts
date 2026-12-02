type Direction = { dx: number; dy: number };

const directions: Record<string, Direction> = {
 KeyW: { dx: 0, dy: -1 }, ArrowUp: { dx: 0, dy: -1 },
 KeyS: { dx: 0, dy: 1 }, ArrowDown: { dx: 0, dy: 1 },
 KeyA: { dx: -1, dy: 0 }, ArrowLeft: { dx: -1, dy: 0 },
 KeyD: { dx: 1, dy: 0 }, ArrowRight: { dx: 1, dy: 0 },
};

export function isWalkInputTarget(target: EventTarget | null): boolean {
 return target instanceof Element && !!target.closest('input,textarea,select,button,summary,a[href],[contenteditable]:not([contenteditable="false"]),[role="button"],[role="slider"],[role="textbox"]');
}

/** Physical key state controls walking; browser key repeat never queues steps. */
export class WalkInput {
 private held = new Map<string, Direction>();
 private events = new AbortController();
 private frame = 0;
 private inFlight = false;
 private due = 0;
 private epoch = 0;

 constructor(private hooks: {
  canMove: () => boolean;
  busy: () => boolean;
  step: (dx: number, dy: number) => Promise<boolean>;
  cadence?: number;
 }) {
  const signal = this.events.signal;
  window.addEventListener('keydown', e => {
   if (e.ctrlKey || e.metaKey || e.altKey) { this.cancel(); return; }
   const code = e.code || (e.key.length === 1 ? `Key${e.key.toUpperCase()}` : e.key);
   const direction = directions[code];
   if (!direction) return;
   if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isWalkInputTarget(e.target) || !this.allowed()) {
    this.cancel(); return;
   }
   e.preventDefault();
   if (e.repeat || this.held.has(code)) return;
   this.hold(code, direction);
  }, { signal });
  window.addEventListener('keyup', e => {
   const code = e.code || (e.key.length === 1 ? `Key${e.key.toUpperCase()}` : e.key);
   this.release(code);
  }, { signal });
  window.addEventListener('blur', () => this.cancel(), { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) this.cancel(); }, { signal });
  document.addEventListener('focusin', e => { if (isWalkInputTarget(e.target)) this.cancel(); }, { signal });
 }

 private allowed() { return !document.hidden && this.hooks.canMove(); }
 private current() { return [...this.held.entries()].at(-1); }
 private hold(key: string, direction: Direction) {
  this.held.delete(key); this.held.set(key, direction);
  this.due = performance.now();
  this.tick();
 }
 private release(key: string) {
  this.held.delete(key);
  if (!this.held.size) this.cancel();
 }
 private tick = () => {
  if (this.frame) cancelAnimationFrame(this.frame);
  this.frame = 0;
  if (!this.held.size) return;
  if (!this.allowed()) { this.cancel(); return; }
  if (!this.inFlight && !this.hooks.busy() && performance.now() >= this.due) {
   const [key, direction] = this.current()!;
   const epoch = this.epoch;
   this.due = performance.now() + (this.hooks.cadence ?? 300);
   void this.perform(direction).then(moved => {
    // A blocked direction stops until a fresh press. A newer held direction
    // can still take over after the old request finishes.
    if (!moved && epoch === this.epoch && this.current()?.[0] === key) this.cancel();
   });
  }
  if (this.held.size) this.frame = requestAnimationFrame(this.tick);
 };
 private async perform(direction: Direction): Promise<boolean> {
  this.inFlight = true;
  try { return await this.hooks.step(direction.dx, direction.dy); }
  catch { return false; }
  finally { this.inFlight = false; }
 }

 /** For accessibility clicks and scene controls that request a single step. */
 async tap(dx: number, dy: number): Promise<boolean> {
  this.cancel();
  if (!this.allowed() || this.inFlight || this.hooks.busy()) return false;
  return this.perform({ dx, dy });
 }

 /** Capture guarantees a release even when the thumb leaves the button. */
 bindButton(button: HTMLButtonElement, dx: number, dy: number) {
  const signal = this.events.signal;
  button.style.touchAction = 'none';
  button.addEventListener('pointerdown', e => {
   if (e.button !== 0 || !this.allowed()) return;
   e.preventDefault();
   button.setPointerCapture(e.pointerId);
   this.hold(`pointer:${e.pointerId}`, { dx, dy });
  }, { signal });
  const release = (e: PointerEvent) => this.release(`pointer:${e.pointerId}`);
  button.addEventListener('pointerup', release, { signal });
  button.addEventListener('pointercancel', release, { signal });
  button.addEventListener('lostpointercapture', release, { signal });
  button.addEventListener('click', e => {
   // Pointer clicks already stepped on press. Keyboard activation has detail 0.
   if (!e.detail) void this.tap(dx, dy);
  }, { signal });
 }

 cancel() {
  this.held.clear(); this.epoch++;
  cancelAnimationFrame(this.frame); this.frame = 0;
 }
 destroy() { this.cancel(); this.events.abort(); }
}
