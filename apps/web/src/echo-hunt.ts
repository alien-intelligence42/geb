import { companionName } from './i18n';
import './echo-hunt.css';
import { echoColors } from './field-notes';

export type EchoExpectation='change'|'still';
export type EchoSlot='change'|'still'|'wander';
export interface EchoTarget {x:number;y:number}
export interface EchoPending extends EchoTarget {run_id:string;observation_seq:number;expectation:EchoExpectation}
export interface EchoResult extends EchoTarget {run_id:string;seq:number;expectation:EchoExpectation;changed_pixels:number;matched:boolean;cancelled:boolean;new_catch:EchoSlot|null;color:number}
export type EchoVoyageRoute='steady'|'return';
export interface EchoVoyage {status:'idle'|'sailing'|'failed'|'ready'|'complete';route:EchoVoyageRoute|null;run_id:string|null;step:0|1|2;x:number;y:number;color:number;ending:'harbor'|'faraway'|null;attempts:number;last_message:string}
export const emptyVoyage=():EchoVoyage=>({status:'idle',route:null,run_id:null,step:0,x:0,y:0,color:11,ending:null,attempts:0,last_message:''});
export interface EchoHunt {pending:EchoPending|null;last_result:EchoResult|null;catches:{slot:EchoSlot;game_id:string;x:number;y:number;color:number}[];streak:number;best_streak:number;companion:boolean;name:string;voyage?:EchoVoyage}
export const emptyHunt=():EchoHunt=>({pending:null,last_result:null,catches:[],streak:0,best_streak:0,companion:false,name:'小满'});
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const slots:[EchoSlot,string,string][]=[['change','跃光','猜中一次变化'],['still','静光','猜中一次不变'],['wander','远光','另一处的变化']];

export function echoSpirit(color=11,mood:'sleepy'|'watching'|'happy'|'surprised'='sleepy'){
 const fill=echoColors[color]??'#ffdc00';
 return `<svg viewBox="0 0 48 48" role="img" aria-label="${mood==='sleepy'?'睡着的灯灵':mood==='happy'?'开心的灯灵':mood==='surprised'?'惊讶的灯灵':'正在等待的灯灵'}" shape-rendering="crispEdges"><path fill="#fff3c1" opacity=".45" d="M3 19h9v13H6v-5H3zM36 19h9v8h-3v5h-6z"/><path fill="#6e6549" d="M16 10h16v4h6v22h-6v5H16v-5h-6V14h6z"/><path fill="#f5dfa4" d="M17 11h14v4h6v20h-6v5H17v-5h-6V15h6z"/><path fill="#fff8d9" d="M17 14h13v3H17zM13 18h3v9h-3z" opacity=".7"/><path fill="#334b3a" d="${mood==='sleepy'?'M17 25h5v2h-5zM28 25h5v2h-5z':mood==='happy'?'M17 23h5v2h-2v-1h-3zM28 23h5v2h-3v-1h-2z':'M18 22h3v5h-3zM28 22h3v5h-3z'}"/><path fill="#74552d" d="${mood==='surprised'?'M23 29h4v4h-4z':mood==='happy'?'M22 29h6v2h-6zM24 31h2v1h-2z':'M23 30h3v1h-3z'}"/><path fill="#dda380" opacity=".7" d="M15 29h5v2h-5zM30 29h5v2h-5z"/><path fill="${fill}" d="M21 34h8v4h-8z"/><path fill="#95af71" d="M11 5h8v4h4v5h-6V11h-6zM30 3h8v7h-4v4h-6V8h2z"/><path fill="#cfdf9f" d="M13 6h4v3h-4zM33 5h3v4h-3z"/></svg>`;
}

export function resultText(result:EchoResult){
 if(result.cancelled)return '这次追光已撤回。瓶里的光还在，随时再试。';
 if(!result.matched)return result.changed_pixels?'没猜中！这小块其实动了。看看它前后有什么不同，再试一手。':'没猜中！这小块安安静静的。换个动作，或者换个地方试试。';
 if(result.new_catch)return `捉到了${slots.find(([slot])=>slot===result.new_catch)![1]}！它愿意跟你一起回湖边。`;
 return '猜中了！这束光已经住进瓶里，试试还没去过的地方。';
}

export function huntMarkup(hunt:EchoHunt,options:{disabled:boolean;aiming:boolean;target:EchoTarget|null;pending:EchoPending|null;result:EchoResult|null;notice:string;hasComparison:boolean;celebrating:boolean}){
 const {disabled,aiming,target,pending,result,notice,hasComparison,celebrating}=options;
 const color=hunt.catches.at(-1)?.color??11;
 const mood=pending?'watching':result&&!result.cancelled?(result.matched?'happy':'surprised'):hunt.companion?'happy':'sleepy';
 const heading=hunt.companion?`${companionName(hunt.name)}，一起再试一手`:`帮${companionName(hunt.name)}找回三束光`;
 const prompt=pending?`圈里的这块${pending.expectation==='change'?'会变化':'会保持原样'}？试一个动作，马上揭晓。`:aiming?'点画面里的一个地方，把捕光圈放过去。':target?'圈好了。你猜，下一步这里会怎样？':hasComparison?'哪里刚刚动过？把捕光圈放在那里，试着猜中它的下一次回应。':`先试一个动作，看看哪里动了。捉齐三束光，${companionName(hunt.name)}就会陪你回家。`;
 return `<section class="echo-hunt ${pending?'is-waiting':''} ${celebrating?'is-revealing':''}" aria-label="追光捉萤"><div class="echo-hunt-heading"><div><span>湖畔奇遇 · 追光捉萤</span><h3>${esc(heading)}</h3></div><div id="echo-spirit" class="echo-spirit ${mood}">${echoSpirit(color,mood)}</div></div><div class="echo-jars" aria-label="已经捕捉的三束光">${slots.map(([slot,title,hint])=>{const caught=hunt.catches.find(c=>c.slot===slot);return `<div data-echo-slot="${slot}" class="echo-jar ${caught?'caught':''}" style="--echo-color:${caught?echoColors[caught.color]??'#ffdc00':'#c3b68b'}"><span class="echo-bottle" aria-hidden="true"><i></i></span><b>${title}</b><small>${caught?'已入瓶':hint}</small></div>`;}).join('')}</div><p class="echo-prompt" id="echo-prompt">${esc(prompt)}</p>${hunt.companion?`<p class="echo-friend-reward">${esc(companionName(hunt.name))}醒来了！收起透镜，就能带它在湖边散步。</p>`:''}<div class="echo-hunt-controls">${pending?`<div class="echo-pending"><span class="echo-pending-dot"></span>预判已锁定 · 等待你的下一步<button id="echo-cancel" class="text-button" ${disabled?'disabled':''}>撤回</button></div>`:`<div class="echo-aim-controls"><button class="button compact" id="echo-aim" aria-pressed="${aiming}" ${disabled?'disabled':''}>${aiming?'先不圈了':target?'换个地方':'圈一个地方'}</button>${hasComparison?`<button class="echo-suggest" id="echo-suggest" ${disabled?'disabled':''}>圈住刚才变化的地方</button>`:''}</div><div class="echo-predictions"><button data-echo-predict="change" ${disabled||!target?'disabled':''}><span class="echo-predict-symbol">✦</span><b>会变化</b></button><button data-echo-predict="still" ${disabled||!target?'disabled':''}><span class="echo-predict-symbol">○</span><b>保持原样</b></button></div>`}</div><p id="echo-status" class="echo-result ${result?.matched?'matched':result&&!result.cancelled?'missed':''}" role="status">${esc(notice|| (result?resultText(result):'猜错也没关系，已经捉到的光会一直留下。'))}</p>${result&&!result.cancelled?'<div class="echo-result-pair"><figure><canvas id="echo-before" width="8" height="8" aria-label="捕光区域之前"></canvas><figcaption>刚才</figcaption></figure><span aria-hidden="true">→</span><figure><canvas id="echo-after" width="8" height="8" aria-label="捕光区域之后"></canvas><figcaption>回应</figcaption></figure></div>':''}${hunt.streak>1?`<span class="echo-streak">连续猜中 ${hunt.streak} 次</span>`:''}${celebrating?'<span class="echo-flying-spark spark-one"></span><span class="echo-flying-spark spark-two"></span><span class="echo-flying-spark spark-three"></span>':''}</section>`;
}

export function strongestChange(before:number[][],after:number[][]):EchoTarget|null{
 let maximum=0,target:EchoTarget|null=null;
 for(let y=0;y<64;y+=8)for(let x=0;x<64;x+=8){
  let changed=0;for(let yy=y;yy<y+8;yy++)for(let xx=x;xx<x+8;xx++)if(before[yy][xx]!==after[yy][xx])changed++;
  if(changed>maximum){maximum=changed;target={x,y};}
 }
 return target;
}

export function paintEchoCrop(canvas:HTMLCanvasElement,grid:number[][],target:EchoTarget){
 canvas.width=8;canvas.height=8;const context=canvas.getContext('2d')!;
 for(let y=0;y<8;y++)for(let x=0;x<8;x++){context.fillStyle=echoColors[grid[target.y+y]?.[target.x+x]??5];context.fillRect(x,y,1,1);}
}
