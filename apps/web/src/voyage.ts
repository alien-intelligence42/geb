import './voyage.css';
import type { EchoTarget, EchoVoyage, EchoVoyageRoute } from './echo-hunt';
import { echoColors } from './field-notes';

const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export const voyageRoutes={
 steady:{title:'先等一拍，再点亮',beats:['保持不变','发生变化'],hint:'选一处。用两次动作，让它先安静、再变化。'},
 return:{title:'亮起，再回到原样',beats:['发生变化','还原出发时'],hint:'选一处。先让它变化，再把整小块恢复成出发时的样子。'},
} as const;

export function nextVoyageBeat(voyage:EchoVoyage){
 const route=voyage.route??'steady';
 return voyage.step===0?`第一拍：让圈里的画面${route==='steady'?'保持不变':'发生变化'}。`:`第二拍：${route==='steady'?'让同一小块画面发生变化。':'让同一小块完整回到出发时的样子。'}`;
}

function paperBoatScene(voyage:EchoVoyage,revealing:boolean){
 const step=voyage.status==='ready'||voyage.status==='complete'?2:voyage.status==='sailing'?voyage.step:0;
 const position=step===2?168:step===1?86:14;
 const color=echoColors[voyage.color]??'#ffdc00';
 return `<div class="voyage-scene ${revealing?'is-arriving':''}" data-voyage-step="${step}" style="--boat-x:${position}px;--boat-from:${Math.max(14,position-65)}px;--voyage-light:${color}"><svg viewBox="0 0 240 100" aria-label="${step===2?'纸船已抵达灯下':step===1?'纸船正穿过雾湖':'一只纸船停在雾里'}" role="img"><defs><linearGradient id="voyage-lake" x2="0" y2="1"><stop stop-color="#405f63"/><stop offset="1" stop-color="#234a51"/></linearGradient></defs><path fill="url(#voyage-lake)" d="M0 0h240v100H0z"/><circle cx="176" cy="20" r="9" fill="#e8dfaa" opacity=".6"/><path fill="#aac7b2" opacity=".15" d="M0 34h104v8H0zM122 30h118v7H122zM44 49h134v5H44z"/><g class="voyage-fog" fill="#deead2" opacity=".15"><path d="M-20 23h110v6H-20zM92 40h170v7H92zM8 58h128v4H8z"/></g><path fill="#b9d6c4" opacity=".23" d="M14 78h30v2H14zM89 68h39v2H89zM157 86h49v2H157zM34 91h54v1H34z"/><path fill="#6b7560" d="M213 64h27v36h-27z"/><path fill="#9a9470" d="M208 64h32v5h-32z"/><path fill="#9c8355" d="M221 29h3v37h-3z"/><path fill="#dfc58d" d="M216 29h13v3h-13z"/><path fill="${step===2?color:'#8d9877'}" d="M218 33h9v12h-9z"/><g class="voyage-boat"><ellipse cx="25" cy="79" rx="23" ry="3" fill="#d5dfb7" opacity=".16"/><path fill="#eedbb1" d="m2 66 22 12 25-12z"/><path fill="#cbb887" d="m2 66 22 12-9-12z"/><path fill="#fff0cb" d="m14 64 12-24 13 24z"/><path fill="#d0bc91" d="m26 40 1 24h12z"/><path fill="${color}" d="M23 62h6v6h-6z"/></g></svg><span>${voyage.status==='complete'?'信已送到':step===2?'灯号齐了 · 纸船靠岸':step===1?'纸船向你靠近了一点':'雾里，有一封信在等'}</span></div>`;
}

export function voyageMarkup(voyage:EchoVoyage,options:{route:EchoVoyageRoute;target:EchoTarget|null;disabled:boolean;busy:boolean;blockedByHunt:boolean;notice:string;revealing:boolean;readonly:boolean}){
 const {route,target,disabled,busy,blockedByHunt,notice,revealing,readonly}=options;
 const sailing=voyage.status==='sailing',ready=voyage.status==='ready',complete=voyage.status==='complete';
 const beats=voyageRoutes[sailing? voyage.route??route:route].beats;
 const message=notice|| (readonly?'这只是已发生的画面。回到此刻，再给纸船发送灯号。':blockedByHunt?'先撤回追光预判，再和纸船约好两拍灯号。':voyage.last_message||'艾琳：雾里那只纸船迷了路。给它两拍说好的灯号，它就能认出这里。');
 return `<section class="voyage-panel ${sailing?'is-sailing':''} ${ready?'is-ready':''}" id="voyage-panel" aria-label="雾湖来信"><header><span>湖畔短篇 · 雾湖来信</span><h3>${ready?'纸船到了，信里写了什么？':complete?'我们给了它一个去处':'用两拍灯号，把它带回来'}</h3></header>${paperBoatScene(voyage,revealing)}${!ready&&!complete?`<ol class="voyage-beats" aria-label="两拍灯号">${beats.map((beat,i)=>`<li class="${voyage.step>i&&sailing?'done':sailing&&voyage.step===i?'next':''}"><i>${voyage.step>i&&sailing?'✓':i+1}</i><span>${beat}</span></li>`).join('')}</ol>`:''}<p id="voyage-message" class="voyage-message">${esc(message)}</p>${sailing?`<div class="voyage-next"><b>${nextVoyageBeat(voyage)}</b><span>${voyage.step===1?(voyage.route==='return'?'可切到「上一步」看看出发时的样子，再回「此刻」操作。':'换个动作，让同一小块画面发生变化。'):'用原来的操作试一手。捕光圈会留在同一处。'}</span></div><button class="voyage-cancel" id="voyage-cancel" ${disabled?'disabled':''}>取消本次灯号，从第一拍重来</button>`:ready?`<p class="voyage-ready-note">把这盏灯带回岸边，拆开来信。接下来由你决定，它留在港湾还是继续远行。</p><button class="button compact full" id="voyage-return" ${busy?'disabled':''}>带灯回岸边</button>`:complete?`<p class="voyage-ending-note">${voyage.ending==='harbor'?'灯留在了湖边，晚归的人多了一处可以认出的光。':'你送它去了更远的地方。湖上留下了一条慢慢散开的光路。'}</p><button class="button compact full" id="voyage-return" ${busy?'disabled':''}>回岸边看看</button>`:`<div class="voyage-routes" aria-label="选择两拍灯号">${(['steady','return'] as const).map(value=>`<button data-voyage-route="${value}" aria-pressed="${route===value}" ${disabled||blockedByHunt?'disabled':''}><b>${voyageRoutes[value].title}</b><span>${voyageRoutes[value].hint}</span></button>`).join('')}</div><div class="voyage-prepare"><button class="button compact" id="voyage-aim" ${disabled||blockedByHunt?'disabled':''}>${target?'换一处灯号':'圈一处当灯号'}</button><button class="button compact" id="voyage-start" ${disabled||blockedByHunt||!target?'disabled':''}>${voyage.status==='failed'?'再发一次灯号':'就用这两拍'}</button></div><small class="voyage-safety-net">还没想好？先不开始灯号，自由试一个动作，再用「上一步 / 变化」看看哪里响应了。取消或猜错后，两拍都要重来；已捉到的光会留下。</small>`}</section>`;
}

export function voyageQuickMarkup(voyage:EchoVoyage,options:{route:EchoVoyageRoute;target:EchoTarget|null;disabled:boolean;busy:boolean;blockedByHunt:boolean}){
 const {route,target,disabled,busy,blockedByHunt}=options;
 if(voyage.status==='complete')return '';
 return `<div class="voyage-quick" aria-label="画面旁的两拍灯号"><strong>${voyage.status==='ready'?'纸船靠岸了。带灯回去拆信。':voyage.status==='sailing'?nextVoyageBeat(voyage):'雾里纸船，在等你的两拍灯号'}</strong>${voyage.status==='sailing'?`<div class="voyage-quick-progress"><span>${voyage.step} / 2 拍已回应 · 继续操作装置</span><button data-voyage-quick="cancel" ${disabled?'disabled':''}>取消本次</button></div>`:voyage.status==='ready'?`<button class="button compact full" data-voyage-quick="shore" ${busy?'disabled':''}>带灯回岸边</button>`:`<div class="voyage-quick-routes">${(['steady','return'] as const).map(value=>`<button data-voyage-quick="${value}" aria-pressed="${route===value}" ${disabled||blockedByHunt?'disabled':''}>${value==='steady'?'不变 → 变化':'变化 → 还原'}</button>`).join('')}</div><div class="voyage-quick-actions"><button data-voyage-quick="aim" ${disabled||blockedByHunt?'disabled':''}>${target?'换灯号位置':'圈灯号位置'}</button><button data-voyage-quick="start" ${disabled||blockedByHunt||!target?'disabled':''}>${voyage.status==='failed'?'重新出发':'开始两拍'}</button></div>`}</div>`;
}
