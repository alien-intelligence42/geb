import { gameStorage, gameStorageKey } from './browser-save-slots';
import { FARM_PROJECTS, FARM_QUESTS } from './farm-quests';
import type { FarmProgress } from './farm-progress';
import type { Pack, Position } from './types';

const STORAGE_KEY = 'geb.farm.rewards.v1';

export interface FarmReward {
 id: string;
 pack: string;
 stage: number;
 title: string;
 item: string;
 resident: string;
 coins: number;
 xp: number;
 projectId?: string;
 projectTitle?: string;
}

export interface FarmDecoration {
 id: string;
 name: string;
 price: number;
 description: string;
 /** Foot-center anchor in farm pixels; decorations stay clear of the roads. */
 position: Position;
}

export const FARM_DECORATIONS: readonly FarmDecoration[] = [
 { id: 'flowerbox', name: '春日花箱', price: 25, description: '把一箱春花摆在井旁，第一次帮忙就能换到。', position: { x: 432, y: 358 } },
 { id: 'bench', name: '树荫长椅', price: 75, description: '在树荫下添一张长椅，给忙碌的村民留个歇脚处。', position: { x: 432, y: 326 } },
 { id: 'lamps', name: '暖光路灯', price: 150, description: '在井旁点起一盏暖灯，让回家的路多一点光。', position: { x: 555, y: 330 } },
];

export interface FarmRewardsSnapshot {
 gifts: FarmReward[];
 earnedCoins: number;
 coins: number;
 xp: number;
 level: number;
 purchased: string[];
 placed: string[];
 loading: boolean;
}

/** Metadata is useful before a task starts; owning a reward still requires proof. */
export function farmStageReward(pack: Pack | undefined, stageId: string): FarmReward | undefined {
 if (!pack || !Object.hasOwn(FARM_QUESTS, pack.id)) return;
 const index = pack.stages?.findIndex(stage => stage.id === stageId) ?? -1;
 const stage = pack.stages?.[index], quest = FARM_QUESTS[pack.id], item = quest.outcomes[index];
 if (!stage || !item) return;
 const project = FARM_PROJECTS.find(project => project.requirements.some(requirement => requirement.pack === pack.id && requirement.stage === index + 1));
 return {
  id: stage.id, pack: pack.id, stage: index + 1, title: stage.title, item,
  resident: quest.resident, coins: 25, xp: 100,
  ...(project ? { projectId: project.id, projectTitle: project.title } : {}),
 };
}

/** First-clear earnings come from validated stages; storage holds cosmetic choices only. */
export class FarmRewards {
 private purchases: string[] = [];
 private placed = new Set<string>();
 private lastStorage: string | null | undefined;
 private onStorage = (event: StorageEvent) => {
  if (event.key !== null && event.key !== gameStorageKey(STORAGE_KEY)) return;
  this.read();
  this.onChange();
 };

 constructor(private progress: FarmProgress, private getPacks: () => Pack[], private onChange: () => void) {
  this.read();
  if (typeof window !== 'undefined') window.addEventListener('storage', this.onStorage);
 }

 snapshot(): FarmRewardsSnapshot {
  const state = this.progress.snapshot(), gifts: FarmReward[] = [], seen = new Set<string>();
  for (const pack of this.getPacks()) {
   for (const id of state.completed[pack.id] ?? []) {
    const key = `${pack.id}\0${id}`, reward = farmStageReward(pack, id);
    if (!reward || seen.has(key)) continue;
    seen.add(key);
    gifts.push(reward);
   }
  }
  const earnedCoins = gifts.reduce((sum, reward) => sum + reward.coins, 0);
  const xp = gifts.reduce((sum, reward) => sum + reward.xp, 0);
  let coins = earnedCoins;
  const purchased: string[] = [];
  for (const id of this.purchases) {
   const item = FARM_DECORATIONS.find(item => item.id === id);
   if (!item || purchased.includes(id) || item.price > coins) continue;
   coins -= item.price;
   purchased.push(id);
  }
  return {
   gifts, earnedCoins, coins, xp, level: 1 + Math.floor(xp / 300), purchased,
   placed: purchased.filter(id => this.placed.has(id)), loading: state.loading,
  };
 }

 buy(id: string): boolean {
  // Read a newer tab's cosmetic choices immediately before checking the balance.
  this.read();
  const state = this.snapshot(), item = FARM_DECORATIONS.find(item => item.id === id);
  if (!item || state.loading || state.purchased.includes(id) || state.coins < item.price) return false;
  this.purchases = [...state.purchased, id];
  this.placed = new Set([...state.placed, id]);
  this.save();
  this.onChange();
  return true;
 }

 toggle(id: string): boolean {
  this.read();
  const state = this.snapshot();
  if (state.loading || !state.purchased.includes(id)) return false;
  if (this.placed.has(id)) this.placed.delete(id); else this.placed.add(id);
  this.save();
  this.onChange();
  return true;
 }

 destroy() {
  if (typeof window !== 'undefined') window.removeEventListener('storage', this.onStorage);
 }

 private read() {
  let raw: string | null;
  try { raw = gameStorage.getItem(STORAGE_KEY); } catch { return; }
  if (raw === this.lastStorage) return;
  this.lastStorage = raw;
  let saved: { purchased?: unknown; placed?: unknown } | null = null;
  try { saved = JSON.parse(raw ?? 'null'); } catch { /* Ignore damaged cosmetic saves. */ }
  const valid = (value: unknown): value is string => typeof value === 'string' && FARM_DECORATIONS.some(item => item.id === value);
  this.purchases = Array.isArray(saved?.purchased) ? [...new Set(saved.purchased.filter(valid))] : [];
  this.placed = new Set(Array.isArray(saved?.placed) ? saved.placed.filter(valid) : []);
 }

 private save() {
  const raw = JSON.stringify({ purchased: this.purchases, placed: this.purchases.filter(id => this.placed.has(id)) });
  try { gameStorage.setItem(STORAGE_KEY, raw); this.lastStorage = raw; }
  catch { /* Unavailable storage still permits cosmetic changes in the current tab. */ }
 }
}
