// Contracts and unsent-input storage shared by the workbench and its surfaces.
import type { Challenge, Observation } from '../types';
export { esc, latex, rich } from './text';

export interface RawSenders { act(name: string, args?: Record<string, unknown>): Promise<boolean>; submit(answer: unknown): Promise<boolean> }
export interface BenchCtx {
  readOnly: boolean;
  busy: boolean;
  observation: Observation;
  /** The level as of the most recent observation; `null` once it has closed. */
  latest(): Challenge | null;
  /** Send a task action. Resolves false when the core rejected it. Actions
   *  requested while another is in flight wait their turn. */
  act(name: string, args?: Record<string, unknown>): Promise<boolean>;
  submit(answer: unknown): Promise<boolean>;
  /** Run several actions as one uninterrupted turn, using the unqueued senders. */
  sequence<T>(job: (raw: RawSenders) => Promise<T>): Promise<T>;
  toast(message: string): void;
  redraw(): void;
}
export interface Bench {
  body(c: Challenge, ctx: BenchCtx): string;
  mount(root: HTMLElement, c: Challenge, ctx: BenchCtx): void;
  /** The submission built from the surface. Throw an Error to block with a message. */
  answer?(root: HTMLElement, c: Challenge): unknown;
  /** Actions that must land before the submission, such as saving edited files. */
  before?(root: HTMLElement, c: Challenge, ctx: BenchCtx): Promise<boolean>;
  submitLabel?(c: Challenge): string;
  /** Environments that finish by themselves or with their own buttons. */
  noSubmit?: boolean;
}
// Unsent input survives the re-render that follows every observation.
const drafts = new Map<string, string>();
export const draft = (c: Challenge, key: string, fallback = '') => drafts.get(`${c.id}:${key}`) ?? fallback;
export const hasDraft = (c: Challenge, key: string) => drafts.has(`${c.id}:${key}`);
export const setDraft = (c: Challenge, key: string, value: string) => { drafts.set(`${c.id}:${key}`, value); };
export const clearDraft = (c: Challenge, key: string) => { drafts.delete(`${c.id}:${key}`); };
export const resetBenchDrafts = () => drafts.clear();
export const $in = <T extends HTMLElement = HTMLElement>(root: HTMLElement, selector: string) => root.querySelector<T>(selector);
export const status = (s: string) => `<span class="status status-${s}">${({ pass: '通过', fail: '失败', error: '出错', timeout: '超时' } as Record<string, string>)[s] ?? s}</span>`;
