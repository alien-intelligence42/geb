import { gameStorage } from './browser-save-slots';
import { FARM_PROJECTS } from './farm-quests';
import type { Observation, Pack } from './types';

const STORAGE_KEY = 'geb.farm.projects.v1';
const HYDRATE_CONCURRENCY = 4;

export interface FarmProgressSnapshot {
 completed: Record<string, string[]>;
 restored: string[];
 selected: string;
 loading: boolean;
 total: number;
}

interface RunEvidence {
 id: string;
 pack: string;
 seq: number;
 actor: string;
 status: string;
 completed: string[];
 /** Credential insertion order is only a fallback for runs never used by this UI. */
 creationOrder: number;
 /** A later live response must survive an older failed hydration request. */
 liveRevision: number;
}

/** World decoration follows authenticated observations; local storage holds no completion proof. */
export class FarmProgress {
 private packs = new Map<string, Pack>();
 private runs = new Map<string, RunEvidence>();
 private choices = new Set<string>();
 private selected = 'first-stall';
 private loading = false;
 private hydration = 0;
 private liveRevision = 0;
 private focusedRun = '';
 private lastUsed = new Map<string, number>();

 constructor(private onChange: () => void) {
  try {
   const saved = JSON.parse(gameStorage.getItem(STORAGE_KEY) ?? 'null');
   if (Array.isArray(saved?.restored)) {
    for (const id of saved.restored) if (this.project(id)) this.choices.add(id);
   }
   if (this.project(saved?.selected)) this.selected = saved.selected;
   if (saved?.recent && typeof saved.recent === 'object') {
    for (const [id, value] of Object.entries(saved.recent)) {
     if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= Date.now() + 86400000) this.lastUsed.set(id, value);
    }
   }
  } catch { /* Cosmetics and resuming remain usable without browser storage. */ }
 }

 setPacks(packs: Pack[]) {
  this.packs = new Map(packs.filter(pack => Array.isArray(pack.stages) && pack.stages.length > 0).map(pack => [pack.id, pack]));
  this.onChange();
 }

 snapshot(): FarmProgressSnapshot {
  const completed = this.completed();
  return {
   completed,
   restored: FARM_PROJECTS.filter(project => this.choices.has(project.id) && this.ready(project.id, completed)).map(project => project.id),
   selected: this.selected,
   loading: this.loading,
   total: Object.values(completed).reduce((sum, stages) => sum + stages.length, 0),
  };
 }

 select(id: string) {
  if (!this.project(id) || this.selected === id) return;
  this.selected = id;
  this.save();
  this.onChange();
 }

 isReady(id: string) { return this.ready(id, this.completed()); }

 restore(id: string): boolean {
  if (!this.isReady(id) || this.choices.has(id)) return false;
  this.choices.add(id);
  this.save();
  this.onChange();
  return true;
 }

 /** Returns genuinely new stage IDs only for live, validated observations. */
 ingest(observation: Observation, replay = false): string[] {
  if (replay) return [];
  const before = new Set(Object.entries(this.completed()).flatMap(([pack, stages]) => stages.map(id => `${pack}\0${id}`)));
  this.accept(observation, true);
  return Object.entries(this.completed()).flatMap(([pack, stages]) => stages.filter(id => !before.has(`${pack}\0${id}`)));
 }

 resumeId(pack: string): string | undefined {
  const candidates = [...this.runs.values()].filter(run => run.pack === pack && this.packs.has(pack) && run.actor === 'human' && ['RUNNING', 'PAUSED'].includes(run.status));
  candidates.sort((a, b) => (this.lastUsed.get(b.id) ?? 0) - (this.lastUsed.get(a.id) ?? 0) || b.creationOrder - a.creationOrder || a.id.localeCompare(b.id));
  return candidates[0]?.id;
 }

 /** Read every owned run with bounded concurrency; historical successes are never emitted as new rewards. */
 async hydrate(credentials: Record<string, string>, read: (id: string, token: string) => Promise<Observation>): Promise<void> {
  const generation = ++this.hydration;
  const entries = Object.entries(credentials).filter(([id, token]) => id.length > 0 && typeof token === 'string' && token.length > 0);
  const owned = new Set(entries.map(([id]) => id));
  for (const id of this.runs.keys()) if (!owned.has(id)) this.runs.delete(id);
  this.loading = true;
  this.onChange();
  let cursor = 0;
  const worker = async () => {
   while (generation === this.hydration && cursor < entries.length) {
    const order = cursor++;
    const [id, token] = entries[order];
    const liveRevision = this.runs.get(id)?.liveRevision ?? 0;
    try {
     const observation = await read(id, token);
     if (generation !== this.hydration) return;
     if (observation?.run_id === id) this.accept(observation, false, order + 1);
    } catch (error) {
     if (generation !== this.hydration) return;
     const status = (error as { status?: number } | null)?.status;
     // Transport failures retain evidence already verified in this tab. Explicitly
     // invalid credentials remove it, unless a newer live response has arrived.
     if ([401, 403, 404].includes(status ?? 0) && (this.runs.get(id)?.liveRevision ?? 0) === liveRevision && this.runs.delete(id)) this.onChange();
    }
   }
  };
  await Promise.all(Array.from({ length: Math.min(HYDRATE_CONCURRENCY, entries.length) }, worker));
  if (generation !== this.hydration) return;
  this.loading = false;
  this.onChange();
 }

 private project(id: unknown) { return typeof id === 'string' ? FARM_PROJECTS.find(project => project.id === id) : undefined; }

 private completed(): Record<string, string[]> {
  const output: Record<string, string[]> = {};
  for (const [pack, metadata] of this.packs) {
   const known = new Set([...this.runs.values()].filter(run => run.pack === pack).flatMap(run => run.completed));
   output[pack] = (metadata.stages ?? []).map(stage => stage.id).filter(id => known.has(id));
  }
  return output;
 }

 private ready(id: string, completed: Record<string, string[]>): boolean {
  const project = this.project(id);
  return !!project?.requirements.length && project.requirements.every(requirement => {
   const stage = this.packs.get(requirement.pack)?.stages?.[requirement.stage - 1];
   return !!stage && !!completed[requirement.pack]?.includes(stage.id);
  });
 }

 private accept(observation: Observation, live: boolean, creationOrder = 0) {
  if (!observation || observation.task != null || observation.mode !== 'adventure' || typeof observation.run_id !== 'string' || !observation.run_id || !Number.isSafeInteger(observation.seq) || observation.seq < 0) return;
  const pack = this.packs.get(observation.world_view?.id);
  const order = observation.world_view?.quest_order;
  const done = observation.progress?.completed;
  if (!pack || !Array.isArray(order) || !Array.isArray(done) || !['human', 'agent'].includes(observation.actor)) return;
  const previous = this.runs.get(observation.run_id);
  if (previous && (previous.pack !== pack.id || previous.seq > observation.seq)) return;
  const completed = (pack.stages ?? []).map(stage => stage.id).filter(id => order.includes(id) && done.includes(id));
  // Equal sequence numbers cannot add successes or change authoritative state.
  const next: RunEvidence = previous?.seq === observation.seq ? previous : {
   id: observation.run_id,
   pack: pack.id,
   seq: observation.seq,
   actor: observation.actor,
   status: observation.status,
   completed,
   creationOrder: previous?.creationOrder || creationOrder,
   liveRevision: previous?.liveRevision ?? 0,
  };
  let changed = !previous || previous.actor !== next.actor || previous.status !== next.status || previous.completed.join('\0') !== next.completed.join('\0');
  if (!next.creationOrder && creationOrder) next.creationOrder = creationOrder;
  if (live) {
   next.liveRevision = ++this.liveRevision;
   if (this.focusedRun !== next.id) {
    this.focusedRun = next.id;
    const latest = Math.max(0, ...this.lastUsed.values());
    this.lastUsed.set(next.id, Math.max(Date.now(), latest + 1));
    this.save();
    changed = true;
   }
  }
  this.runs.set(next.id, next);
  if (changed) this.onChange();
 }

 private save() {
  try {
   gameStorage.setItem(STORAGE_KEY, JSON.stringify({
    selected: this.selected,
    restored: FARM_PROJECTS.filter(project => this.choices.has(project.id)).map(project => project.id),
    recent: Object.fromEntries(this.lastUsed),
   }));
  } catch { /* Storage denial does not revoke verified progress in this tab. */ }
 }
}
