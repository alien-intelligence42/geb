import './farm-rewards.css';
import { FARM_DECORATIONS, type FarmReward, type FarmRewards } from './farm-rewards';
import { rewardSprite, decorationSprite } from './farm-reward-art';

const esc=(value:unknown)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export type RewardTab='gifts'|'decorations';

export function farmRewardResult(reward:FarmReward,firstClear:boolean,balance:number,metric:string,hasNext:boolean){
 return `<section class="bench-result farm-reward-card" data-first-clear="${firstClear}" aria-label="通关奖励">
  <header class="reward-heading"><span>${firstClear?'✦ 首次完成这份委托':'✓ 再次通过这份委托'}</span><h2>${firstClear?'辛苦啦，这是你的谢礼！':'又一次，做得很好。'}</h2><p>${esc(reward.resident)} · ${esc(reward.title)}</p></header>
  <div class="reward-body"><div class="reward-present ${firstClear?'is-new':''}"><img src="${rewardSprite(reward.pack,reward.stage)}" width="112" height="112" alt="${esc(reward.item)}"><span>${firstClear?'NEW':'已收藏'}</span></div>
   <div class="farm-result-outcome"><h3>${esc(reward.item)}</h3><p>${firstClear?'专属谢礼已放进农场背包。':'首通奖励已领取，这次练习不会重复发放。'}</p></div>
   ${firstClear?`<div class="reward-grants"><div><span class="reward-coin" aria-hidden="true">G</span><strong>+${reward.coins}</strong><span>金币</span></div><div><span class="reward-star" aria-hidden="true">✦</span><strong>+${reward.xp}</strong><span>XP</span></div></div>`:''}
   <p class="reward-purpose">${reward.projectTitle?`这件谢礼可用于「${esc(reward.projectTitle)}」。`:'这件谢礼会留在收藏里，屋旁也添了新的布置。'}<br>金币可以换农场里的花箱、长椅和路灯。</p>
   <details class="reward-verdict"><summary>评测结果 · 通过</summary><p class="bench-metric">${esc(metric)}</p><small>游戏奖励与 Benchmark 评测分开记录。</small></details>
  </div><footer class="reward-actions"><p>已自动保存 · 农场余额 <b>${balance}</b> 金币</p><button type="button" class="button primary full" data-farm-result-home autofocus>带回农场</button><div><button type="button" class="button" data-farm-result-bag>查看背包</button>${hasNext?'<button type="button" class="button" data-farm-result-next>继续委托</button>':'<button type="button" class="button" data-close>回到地图</button>'}</div>${hasNext?'<button type="button" class="text-button" data-close>回到地图</button>':''}</footer>
 </section>`;
}

export function farmBagMarkup(rewards:FarmRewards,tab:RewardTab){
 const state=rewards.snapshot();
 return `<section class="farm-bag" data-coins="${state.coins}" data-gifts="${state.gifts.length}" aria-label="农场背包">
  <header class="bag-heading"><div><small>田野之间 · 一点一滴的收获</small><h2>农场背包</h2></div><button type="button" class="bag-close" data-close aria-label="关闭背包">×</button></header>
  <div class="bag-wallet"><div><span class="reward-coin" aria-hidden="true">G</span><strong data-reward-balance>${state.coins}</strong><span>金币</span></div><div><b>Lv. ${state.level}</b><span>${state.xp} XP</span></div><small>${state.loading?'正在找回通关奖励…':`已收集 ${state.gifts.length} / 30 份谢礼`}</small></div>
  <nav class="bag-tabs" aria-label="背包分类"><button type="button" data-reward-tab="gifts" aria-pressed="${tab==='gifts'}">我的谢礼 <b>${state.gifts.length}</b></button><button type="button" data-reward-tab="decorations" aria-pressed="${tab==='decorations'}">农场布置 <b>${state.purchased.length}</b></button></nav>
  <div class="bag-content" tabindex="0" aria-label="${tab==='gifts'?'已获得的谢礼':'可购买的农场布置'}">
   ${tab==='gifts'?state.gifts.length?`<div class="bag-gifts">${state.gifts.map(gift=>`<article data-reward-item="${esc(gift.id)}"><img src="${rewardSprite(gift.pack,gift.stage)}" alt="" width="64" height="64"><div><h3>${esc(gift.item)}</h3><p>${esc(gift.resident)}的第 ${gift.stage} 份谢礼</p><small>${esc(gift.title)}</small>${gift.projectId?`<button type="button" data-reward-project="${esc(gift.projectId)}">查看共建用途</button>`:'<span class="bag-keepsake">已珍藏 · 屋旁添了新布置</span>'}</div></article>`).join('')}</div>`:`<div class="bag-empty"><img src="${rewardSprite('gsm8k',1)}" width="96" height="96" alt="木招牌"><h3>第一份谢礼，等你带回来</h3><p>每关首次通过，获得一件专属谢礼、<br>25 金币和 100 XP。</p><button type="button" class="button primary" data-reward-project="first-stall">看看村民需要什么</button></div>`:
   `<p class="bag-intro">用攒下的金币，给水井旁添点喜欢的东西。买下后可以随时摆放、收起。</p><div class="bag-decorations">${FARM_DECORATIONS.map(item=>{
    const owned=state.purchased.includes(item.id),placed=state.placed.includes(item.id),short=Math.max(0,item.price-state.coins);
    return `<article data-decoration="${item.id}"><img src="${decorationSprite(item.id)}" width="80" height="80" alt="${esc(item.name)}"><div><h3>${esc(item.name)}</h3><p>${esc(item.description)}</p><small>${owned?'永久拥有':`${item.price} 金币`}</small></div><div class="decoration-actions">${owned?`<button type="button" data-toggle-decoration="${item.id}" aria-pressed="${placed}" ${state.loading?'disabled':''}>${placed?'已布置 · 收起':'布置到农场'}</button>${placed?`<button type="button" data-view-decoration="${item.id}">去看看</button>`:''}`:`<button type="button" data-buy-decoration="${item.id}" ${state.loading||short?'disabled':''}>${state.loading?'找回奖励中…':short?`还差 ${short} 金币`:`${item.price} 金币 · 买下`}</button>`}</div></article>`;
   }).join('')}</div>`}
  </div><footer class="bag-footer"><span>首通奖励自动入袋，换小屋和刷新都保留。</span><button type="button" data-reward-home>回到农场</button></footer>
 </section>`;
}
