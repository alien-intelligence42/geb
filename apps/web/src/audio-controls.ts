import { localizeHTML, translateText } from './i18n';
import type { GameAudio } from './game-audio';
import './audio-controls.css';

const musicIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M9 17V5l11-2v12M9 8l11-2"/><ellipse cx="6" cy="18" rx="3" ry="2"/><ellipse cx="17" cy="16" rx="3" ry="2"/><path class="audio-slash" d="m3 3 18 18"/></svg>';
export function mountAudioControls(audio:GameAudio){
 const farm=document.createElement('button');farm.className='farm-audio-toggle';farm.innerHTML=localizeHTML(musicIcon);farm.type='button';
 document.querySelector('.farm-viewport')!.append(farm);
 const indoor=document.querySelector<HTMLButtonElement>('#sound-toggle')!;indoor.innerHTML=localizeHTML(musicIcon);indoor.removeAttribute('aria-pressed');
 const panel=document.createElement('section');panel.id='audio-panel';panel.setAttribute('popover','auto');panel.setAttribute('role','dialog');panel.setAttribute('aria-label',translateText('声音设置'));
 panel.innerHTML=localizeHTML('<header><div><small>晨光出发</small><strong>声音设置</strong></div><button type="button" data-audio-close aria-label="关闭声音设置">×</button></header><label class="audio-option"><span>背景音乐</span><input type="checkbox" id="music-enabled"></label><label class="audio-volume" for="music-volume"><span>音乐音量</span><output id="music-volume-value">30%</output></label><input type="range" id="music-volume" min="0" max="100" step="1" value="30"><label class="audio-option"><span>操作音效</span><input type="checkbox" id="effects-enabled"></label><p data-audio-status>开始操作后，音乐会轻轻响起。</p>');
 document.body.append(panel);
 const triggers=[farm,indoor],music=panel.querySelector<HTMLInputElement>('#music-enabled')!,volume=panel.querySelector<HTMLInputElement>('#music-volume')!,effects=panel.querySelector<HTMLInputElement>('#effects-enabled')!;
 let lastTrigger:HTMLButtonElement=farm;
 const close=()=>{panel.hidePopover();lastTrigger.focus({preventScroll:true});};
 function sync(){
  const state=audio.state,open=panel.matches(':popover-open');
  music.checked=state.enabled;effects.checked=state.effects;volume.value=String(Math.round(state.volume*100));
  volume.setAttribute('aria-valuetext',`${Math.round(state.volume*100)}%`);
  panel.querySelector('output')!.textContent=translateText(`${Math.round(state.volume*100)}%`);
  panel.querySelector('[data-audio-status]')!.textContent=translateText(!state.available?'此浏览器暂不支持声音。':!state.enabled?'背景音乐已关闭。':state.volume===0?'音乐音量为零。':state.playing?'轻声伴着你，慢慢探索。':'开始操作后，音乐会轻轻响起。');
  for(const trigger of triggers){trigger.dataset.muted=String(!state.enabled||state.volume===0);trigger.setAttribute('aria-expanded',String(open&&lastTrigger===trigger));trigger.setAttribute('aria-label',translateText(`声音设置 · 音乐${state.enabled&&state.volume>0?'开启':'关闭'}`));trigger.title=translateText(trigger.getAttribute('aria-label')!);}
 }
 for(const trigger of triggers){
  trigger.dataset.audioOpen='';trigger.setAttribute('aria-haspopup','dialog');trigger.setAttribute('aria-controls',panel.id);
  // A native invoker is excluded from light-dismiss, so a second click closes.
  trigger.setAttribute('popovertarget',panel.id);
  trigger.onclick=()=>{lastTrigger=trigger;};
 }
 panel.querySelector<HTMLButtonElement>('[data-audio-close]')!.onclick=close;
 music.onchange=()=>audio.setEnabled(music.checked);effects.onchange=()=>audio.setEffects(effects.checked);volume.oninput=()=>audio.setVolume(Number(volume.value)/100);
 panel.addEventListener('keydown',event=>{event.stopPropagation();if(event.key==='Escape'){event.preventDefault();close();}});
 panel.addEventListener('toggle',()=>{
  if(panel.matches(':popover-open')){
   const r=lastTrigger.getBoundingClientRect(),p=panel.getBoundingClientRect();
   panel.style.left=`${Math.max(8,Math.min(innerWidth-p.width-8,r.right-p.width))}px`;
   panel.style.top=`${Math.max(8,Math.min(innerHeight-p.height-8,r.bottom+8+p.height<=innerHeight?r.bottom+8:r.top-p.height-8))}px`;
   music.focus({preventScroll:true});
  }
  sync();
 });audio.addEventListener('change',sync);
 window.addEventListener('resize',()=>{if(panel.matches(':popover-open'))panel.hidePopover();});sync();
}
