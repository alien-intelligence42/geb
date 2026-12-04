import { currentSaveId, gameStorage } from '../browser-save-slots';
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
// Unsent input belongs to a run. Leaving a workbench, visiting another house,
// or refreshing must not replace the player's draft with an empty form.
const storageKey='geb.bench.drafts.v1';
const browserDrafts=typeof __GEB_BROWSER__!=='undefined'&&__GEB_BROWSER__;
const draftStorage=()=>browserDrafts?gameStorage:sessionStorage;
const drafts = new Map<string, Map<string,string>>();
let activeScope='';
try{
  const saved=JSON.parse(draftStorage().getItem(storageKey)??(!browserDrafts||currentSaveId==='default'?sessionStorage.getItem(storageKey):null)??'null');
  if(saved&&typeof saved==='object')for(const [run,entries] of Object.entries(saved)){
    if(!run.startsWith('live:')||!Array.isArray(entries))continue;
    drafts.set(run,new Map(entries.filter((entry:unknown):entry is [string,string]=>Array.isArray(entry)&&entry.length===2&&typeof entry[0]==='string'&&typeof entry[1]==='string')));
  }
}catch{/* In-memory drafts remain available when storage is disabled. */}
const current=()=>{let values=drafts.get(activeScope);if(!values){values=new Map();drafts.set(activeScope,values);}return values;};
const save=()=>{if(!activeScope.startsWith('live:'))return;try{draftStorage().setItem(storageKey,JSON.stringify(Object.fromEntries([...drafts].filter(([scope])=>scope.startsWith('live:')).map(([scope,values])=>[scope,[...values]]))));}catch{/* A full browser store must not prevent editing. */}};
export const setBenchRun=(run:string,readOnly=false)=>{activeScope=`${readOnly?'view':'live'}:${run}`;};
export const draft = (c: Challenge, key: string, fallback = '') => current().get(`${c.id}:${key}`) ?? fallback;
export const hasDraft = (c: Challenge, key: string) => current().has(`${c.id}:${key}`);
export const setDraft = (c: Challenge, key: string, value: string) => { current().set(`${c.id}:${key}`, value);save(); };
export const clearDraft = (c: Challenge, key: string) => { current().delete(`${c.id}:${key}`);save(); };
export const resetBenchDrafts = () => {activeScope='';};
export const $in = <T extends HTMLElement = HTMLElement>(root: HTMLElement, selector: string) => root.querySelector<T>(selector);
export const status = (s: string) => `<span class="status status-${s}">${({ pass: '通过', fail: '失败', error: '出错', timeout: '超时' } as Record<string, string>)[s] ?? s}</span>`;
