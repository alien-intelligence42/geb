import type {Position} from './types';
export interface FerryState {
 phase:'moored'|'outbound'|'towing'|'returned';aboard:boolean;
 boat:Position&{heading:number;vx:number;vy:number;turn_rate:number};
 skiff:Position&{heading:number;vx:number;vy:number;attached:boolean;recovered:boolean};
 current:Position;elapsed:number;distance:number;collisions:number;
 route:(Position&{leg:'outbound'|'towing'})[];
 can_board:boolean;can_attach:boolean;can_detach:boolean;can_moor:boolean;
}
export interface FerryNavigation {
 bounds:{min_x:number;max_x:number;min_y:number;max_y:number};
 rocks:{id:string;x:number;y:number;r:number}[];
 land:{id:string;min_x:number;max_x:number;min_y:number;max_y:number}[];
 buoys:{id:string;x:number;y:number;color:string}[];
 berth:Position&{heading:number;r:number};
 skiff_start:Position&{heading:number};
 physics:{boat_radius:number;skiff_radius:number;tow_length:number;max_speed:number;[key:string]:number};
}
