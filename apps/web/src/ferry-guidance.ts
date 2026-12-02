import type {Position} from './types';
import type {FerryNavigation,FerryState} from './ferry-types';

export interface FerryGuidance {
 id:string;step:3|4|5|6;title:string;detail:string;control:string;
 target:Position|null;label:string;
 action:'approach'|'board'|'attach'|'moor'|'chart'|'explore';actionLabel:string;
}

/** Explain the current goal and controls; the player still chooses the course. */
export function ferryGuidance(f:FerryState,n:FerryNavigation):FerryGuidance {
 const speed=Math.hypot(f.boat.vx,f.boat.vy);
 const berthDistance=Math.hypot(f.boat.x-n.berth.x,f.boat.y-n.berth.y);
 const approachingBerth=(f.boat.x-n.berth.x)*f.boat.vx+(f.boat.y-n.berth.y)*f.boat.vy<-.01;
 const skiffDistance=Math.hypot(f.boat.x-f.skiff.x,f.boat.y-f.skiff.y);
 const berth={x:n.berth.x,y:n.berth.y},skiff={x:f.skiff.x,y:f.skiff.y};
 const slow='松开加油，按 S / ↓ 减速至 2.6 节以下。';
 const sailing='W / ↑ 加油 · ← / → 转舵 · S / ↓ 减速';
 if(!f.aboard){
  if(f.skiff.recovered)return {id:'complete',step:6,title:'这一次，把船带回来了',detail:'勘测艇已经安全停泊，航迹也保存了。可以再出航看看，或留在湖边继续探索。',control:f.can_board?'E 再次登船':'走近码头即可再次登船',target:null,label:'码头',action:f.can_board?'board':'approach',actionLabel:f.can_board?'再出航看看':'走到码头再出航'};
  return {id:f.can_board?'board':'approach',step:3,title:f.can_board?'登船，去接回勘测艇':'走到码头，登上小艇',detail:'一艘勘测艇失去了动力，红灯还在闪。开小艇找到它，用拖缆把它带回码头。',control:f.can_board?'E 登船':'点击地面走近码头',target:berth,label:'码头',action:f.can_board?'board':'approach',actionLabel:f.can_board?'登船 · E':'走到码头'};
 }
 if(f.skiff.recovered){
  if(berthDistance<=3&&approachingBerth&&speed>.45)return {id:'free-brake',step:6,title:'回港前先减速',detail:slow,control:'松开加油 · S / ↓ 减速',target:berth,label:'码头',action:'chart',actionLabel:'查看航图'};
  return {id:'free-sailing',step:6,title:'沿着自己的航线，再走一程',detail:'勘测艇已经安全停泊。继续自由航行，回到码头后可以随时靠泊。',control:f.can_moor?'W / ↑ 继续航行 · E 靠泊下船':sailing,target:berth,label:'码头',action:f.can_moor?'moor':'chart',actionLabel:f.can_moor?'靠泊下船 · E':'查看航图'};
 }
 if(f.skiff.attached){
  if(f.can_moor)return {id:'moor',step:5,title:'到家了，系好两艘船',detail:'勘测艇已进入泊位。按 E 靠泊，把它安全留在码头旁。',control:'E 靠泊',target:berth,label:'码头',action:'moor',actionLabel:'系好两艘船 · E'};
  if(berthDistance<=3&&speed>.45)return {id:'return-brake',step:5,title:'接近码头，先减速',detail:slow+'拖着小艇时，要给船尾留出空间。',control:'松开加油 · S / ↓ 减速',target:berth,label:'码头',action:'chart',actionLabel:'查看航图'};
  if(berthDistance<=n.berth.r)return {id:'tow-close',step:5,title:'让勘测艇跟近码头',detail:'拖带的小艇还没有进入泊位。低速靠近，等 E 靠泊提示出现。',control:'低速靠近 · S / ↓ 减速',target:berth,label:'码头',action:'chart',actionLabel:'查看航图'};
  return {id:'return',step:5,title:'拖缆已接好，返航',detail:'把勘测艇带回码头。留意身后的小艇，转弯时给拖缆和船尾留出空间。',control:sailing,target:berth,label:'码头',action:'chart',actionLabel:'查看航图'};
 }
 if(f.can_attach)return {id:'attach',step:4,title:'速度合适，系上拖缆',detail:'勘测艇就在船边。按 E 接好拖缆，再把它带回码头。',control:'E 系上拖缆',target:skiff,label:'勘测艇',action:'attach',actionLabel:'系上拖缆 · E'};
 if(skiffDistance<=3&&speed>.45)return {id:'target-brake',step:4,title:'接近勘测艇，先减速',detail:slow,control:'松开加油 · S / ↓ 减速',target:skiff,label:'勘测艇',action:'chart',actionLabel:'查看航图'};
 if(skiffDistance<=3)return {id:'target-close',step:4,title:'慢慢靠近勘测艇',detail:'靠近到拖缆够得到的位置，等 E 系缆提示出现。',control:'低速靠近 · S / ↓ 减速',target:skiff,label:'勘测艇',action:'chart',actionLabel:'查看航图'};
 if(f.distance<2&&berthDistance<3)return {id:'depart',step:4,title:'W 加油离港',detail:'找到闪红灯的勘测艇，把它带回码头。航图会标出你和目标的位置。',control:'按住 W / ↑ 加油 · A / D 或 ← / → 转舵',target:skiff,label:'勘测艇',action:'chart',actionLabel:'查看航图'};
 return {id:'outbound',step:4,title:'驶向勘测艇的红灯',detail:'接近后先减速，等 E 系缆提示出现。航图会标出你和目标的位置。',control:sailing,target:skiff,label:'勘测艇',action:'chart',actionLabel:'查看航图'};
}
