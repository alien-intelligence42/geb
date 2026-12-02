export interface CampLife { improvements:boolean[]; day:number; phase:"morning"|"afternoon"|"evening"; garden:{planted:boolean;watered:boolean;growth:number}; flowers:number; gifted:boolean; objective:string }
export interface Position { x: number; y: number }
export interface OpticsState {
 powered:boolean; mirrors:[number,number,number]; restored:boolean; lit:boolean;
 segments:{from:Position;to:Position}[]; hit:string|null; aligned:number; turns:number;
}
export interface LakeVoyage { status:'idle'|'sailing'|'failed'|'ready'|'complete'; step:number; color:number; ending:'harbor'|'faraway'|null; celebrate_until:number }
export interface LakeCompanion { name:string; colors:number[]; playful_until:number }
export interface Entity { id: string; name: string; kind: string; position: Position; challenge_id: string | null; completed: boolean; locked?: boolean }
export interface Challenge { id: string; title: string; pack: string; kind: string; prompt: string; data: any; state: any; attempts: number; evaluation_label: string; hint_level: number }
export interface Observation {
 evaluation_label: string; task: { id: string; title: string; pack: string; provenance: { source_url: string; upstream_version: string; license: string; split: string; origin: string }; task_sha256: string } | null;
 protocol_version: string; run_id: string; seq: number; status: string; actor: string; mode: string; message: string;
 world_view: { id: string; name: string; width: number; height: number; tiles: number[][]; player: Position; walk_position?: Position | null; facing: string; entities: Entity[]; camp?: CampLife; optics?:OpticsState; ferry?:FerryState; navigation?:FerryNavigation; companion?:LakeCompanion; voyage?:LakeVoyage; field_notes?:{palette:number[]}[]; quest_order?: string[]; area?: string; version?: string };
 challenge: Challenge | null; available_actions: string[];
 progress: { quest_started: boolean; completed: string[]; inventory: string[]; xp: number; coins: number; portal_open: boolean; assisted: boolean };
 remaining_budget: { actions: number; max_actions: number; submissions: number; max_submissions: number; tool_calls: number; max_tools: number; max_seconds: number };
}
export interface Action { type: string; params: Record<string, unknown> }
export type WorldScene = Pick<Observation,'run_id'|'actor'|'world_view'> & {progress:Pick<Observation['progress'],'inventory'|'completed'|'quest_started'|'portal_open'>};
export interface GameEvent { kind: string; message: string; data: any }
export interface Frame { seq: number; timestamp_ms: number; action: Action | null; events: GameEvent[]; observation: Observation }
export interface Pack { interactive_ready?: boolean; interactive_tasks?: number; id: string; name: string; zone: string; subtitle: string; color: string; pack_version: string; runner_status: string; imported_tasks: number; playable_tasks?: number; catalog_only_tasks?: number; requirement: string; native_ready: boolean; challenge_title: string; upstream_url: string; evaluation_label?: string; protocol?: { real: string; differs: string; tiers: string[] }; stages?: { id: string; title: string; tier: string; origin: string }[] }

export interface ImportedTask { id: string; pack: string; title: string; kind: string; upstream_task_id: string; evaluation_label: string; task_sha256: string; playable?: boolean; availability?: string; availability_reason?: string | null; provenance: { source_url: string; upstream_version: string; license: string; split: string; origin: string } }
export interface TaskSource { pack: string; status: 'complete' | 'native' | 'blocked' | 'failed' | 'partial'; imported: number; playable: number; reason?: string; source_url: string }
export interface TaskPage { tasks: ImportedTask[]; total: number; catalog_total: number; offset: number; limit: number; worker_ready: boolean; import_errors: number; splits: {split:string; count:number}[]; sources?: TaskSource[] }
export interface TaskDetail { task: ImportedTask; prompt: string; public_data: unknown }
import type {FerryNavigation,FerryState} from './ferry-types';
