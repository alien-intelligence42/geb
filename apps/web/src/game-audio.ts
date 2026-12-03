/** Original, browser-synthesized farm music. No recordings or network downloads. */
type Scene = 'farm' | 'room' | 'task';
type Voice = 'melody' | 'pluck' | 'bass';
interface Note { beat:number; pitch:number; duration:number; voice:Voice; level:number }
interface Preferences { enabled:boolean; volume:number; effects:boolean }
const STORAGE='geb.audio.v1', BEAT=60/86, LOOP_BEATS=32*4;
const HARMONY=[
 [48,60,64,67],[45,57,60,64],[41,57,60,65],[43,55,59,62],
 [40,55,59,64],[45,57,60,64],[38,57,62,65],[43,55,59,62],
 [48,60,64,67],[40,55,59,64],[41,57,60,65],[43,55,59,62],
 [45,57,60,64],[41,57,60,65],[43,55,59,62],[48,60,64,67],
];
// Each phrase is [beat, MIDI pitch, length in beats]. Rests leave room to explore.
const MELODY:number[][][]=[
 [[0,76,.8],[1,79,.45],[1.5,81,.4],[2,79,.8],[3,74,.7]],
 [[0,76,1.3],[1.5,72,.4],[2.5,74,.4],[3,76,.8]],
 [[.5,77,.8],[1.5,76,.4],[2,72,.8],[3,69,.7]],
 [[0,71,.8],[1,74,.8],[2.5,72,.4],[3,71,.8]],
 [[0,71,.8],[1,76,.8],[2,79,1.5]],
 [[.5,81,.8],[1.5,79,.4],[2,76,.8],[3,72,.8]],
 [[0,74,.8],[1,77,.45],[1.5,76,.4],[2,74,1.5]],
 [[0,71,.8],[1,69,.6],[2,67,1.5]],
 [[0,72,1.3],[1.5,76,.4],[2,79,.8],[3,76,.8]],
 [[.5,74,.8],[1.5,71,.4],[2,67,1.4]],
 [[0,69,.8],[1,72,.8],[2,77,.45],[2.5,76,.4],[3,72,.8]],
 [[0,74,1.2],[1.5,79,.4],[2,77,.8],[3,74,.8]],
 [[.5,76,.8],[1.5,72,.4],[2,69,1.4]],
 [[0,72,.8],[1,69,.8],[2,65,1.5]],
 [[0,67,.8],[1,71,.8],[2,74,.8],[3,71,.6]],
 [[0,72,2.5]],
];
function compose():Note[]{
 const notes:Note[]=[];
 for(let bar=0;bar<32;bar++){
  const phrase=(bar+(bar>=16?8:0))%16,chord=HARMONY[phrase],base=bar*4;
  for(const [beat,pitch,duration] of MELODY[phrase])notes.push({beat:base+beat,pitch:pitch-(bar>=16&&bar<24?12:0),duration,voice:'melody',level:bar>=16?.16:.19});
  for(const [beat,pitch] of [[0,chord[0]],[2,chord[0]+7]])notes.push({beat:base+beat,pitch,duration:1.5,voice:'bass',level:.105});
  for(let step=0;step<4;step++)notes.push({beat:base+step+.5,pitch:chord[1+[0,1,2,1][step]],duration:.9,voice:'pluck',level:.075});
 }
 return notes.sort((a,b)=>a.beat-b.beat);
}
const SCORE=compose();

export class GameAudio extends EventTarget {
 private preferences:Preferences={enabled:true,volume:.3,effects:true};
 private context:AudioContext|null=null;
 private music:GainNode|null=null;
 private cues:GainNode|null=null;
 private tone:BiquadFilterNode|null=null;
 private input:GainNode|null=null;
 private voices=new Set<OscillatorNode>();
 private timer:number|undefined;
 private cursor=0;
 private loopStart:number|null=null;
 private unlocked=false;
 private scene:Scene='farm';
 constructor(){
  super();
  try{const p=JSON.parse(localStorage.getItem(STORAGE)??'null');if(p){
   if(typeof p.enabled==='boolean')this.preferences.enabled=p.enabled;
   if(typeof p.effects==='boolean')this.preferences.effects=p.effects;
   if(typeof p.volume==='number'&&Number.isFinite(p.volume))this.preferences.volume=Math.min(1,Math.max(0,p.volume));
  }}catch{/* Audio preferences never prevent the game from starting. */}
  const gesture=(event:Event)=>{if(event.isTrusted&&(!('key' in event)||!['Shift','Control','Alt','Meta','Escape'].includes(String(event.key))))this.unlock();};
  window.addEventListener('pointerdown',gesture,{capture:true,passive:true});
  window.addEventListener('keydown',gesture,{capture:true});
  document.addEventListener('visibilitychange',()=>this.sync());
  window.addEventListener('pagehide',()=>{this.stopTimer();void this.context?.suspend().catch(()=>{});});
  window.addEventListener('pageshow',()=>this.sync());
  window.addEventListener('storage',event=>{if(event.key!==STORAGE||!event.newValue)return;try{
   const p=JSON.parse(event.newValue);if(typeof p.enabled==='boolean'&&typeof p.effects==='boolean'&&typeof p.volume==='number'&&Number.isFinite(p.volume)){
    this.preferences={enabled:p.enabled,effects:p.effects,volume:Math.min(1,Math.max(0,p.volume))};this.sync();
   }
  }catch{}});
 }
 get state(){return {...this.preferences,available:typeof AudioContext!=='undefined',playing:!!this.context&&this.context.state==='running'&&!document.hidden&&this.preferences.enabled&&this.preferences.volume>0,unlocked:this.unlocked};}
 setEnabled(enabled:boolean){this.preferences.enabled=enabled;this.save();if(enabled)this.unlock();this.sync();}
 setEffects(effects:boolean){this.preferences.effects=effects;this.save();if(effects)this.unlock();this.sync();}
 setVolume(volume:number){if(!Number.isFinite(volume))return;this.preferences.volume=Math.min(1,Math.max(0,volume));this.save();this.sync();}
 setScene(scene:Scene){if(scene===this.scene)return;this.scene=scene;this.mix();}
 private save(){try{localStorage.setItem(STORAGE,JSON.stringify(this.preferences));}catch{}}
 private changed(){this.dispatchEvent(new Event('change'));}
 private unlock(){
  if(document.hidden||(!this.preferences.enabled&&!this.preferences.effects)||typeof AudioContext==='undefined')return;
  try{
   if(!this.context||this.context.state==='closed')this.createContext();
   // resume() is called directly during the gesture, including on iOS.
   const context=this.context!;
   if(context.state==='running'){this.unlocked=true;this.sync();}
   else void context.resume().then(()=>{this.unlocked=context.state==='running';this.sync();}).catch(()=>this.changed());
  }catch{this.changed();}
 }
 private createContext(){
  const ctx=this.context=new AudioContext();
  this.input=ctx.createGain();this.tone=ctx.createBiquadFilter();this.tone.type='lowpass';this.tone.Q.value=.4;
  this.music=ctx.createGain();this.music.gain.value=0;
  this.input.connect(this.tone);this.tone.connect(this.music);this.music.connect(ctx.destination);
  const delay=ctx.createDelay(1),wet=ctx.createGain(),feedback=ctx.createGain();
  delay.delayTime.value=BEAT*.75;wet.gain.value=.12;feedback.gain.value=.16;
  this.tone.connect(delay);delay.connect(wet);wet.connect(this.music);delay.connect(feedback);feedback.connect(delay);
  this.cues=ctx.createGain();this.cues.gain.value=.2;this.cues.connect(ctx.destination);
  ctx.onstatechange=()=>{if(ctx.state==='running'&&!document.hidden&&this.preferences.enabled&&this.preferences.volume>0)this.startMusic();else this.stopTimer();this.changed();};
 }
 private mix(){
  const ctx=this.context;if(!ctx||!this.music||!this.tone||!this.cues)return;
  const level=this.preferences.enabled?this.preferences.volume*.65*({farm:1,room:.8,task:.5}[this.scene]):0;
  this.music.gain.cancelScheduledValues(ctx.currentTime);
  this.music.gain.setTargetAtTime(level,ctx.currentTime,.045);
  this.tone.frequency.setTargetAtTime({farm:4200,room:3200,task:2300}[this.scene],ctx.currentTime,.15);
  this.cues.gain.setTargetAtTime(this.preferences.effects?.2:0,ctx.currentTime,.02);
 }
 private sync(){
  this.mix();const ctx=this.context;
  if(!ctx){this.changed();return;}
  if(document.hidden||(!this.preferences.enabled&&!this.preferences.effects)){
   this.stopTimer();void ctx.suspend().then(()=>{if(!document.hidden&&this.unlocked&&(this.preferences.enabled||this.preferences.effects))this.sync();}).catch(()=>{});
  }else if(this.unlocked&&ctx.state==='suspended'){
   void ctx.resume().then(()=>{if(document.hidden){this.sync();return;}if(this.preferences.enabled&&this.preferences.volume>0)this.startMusic();this.changed();}).catch(()=>{});
  }
  if(!this.preferences.enabled||this.preferences.volume===0){
   this.stopTimer();this.loopStart=null;this.cursor=0;
   for(const oscillator of this.voices){try{oscillator.stop(ctx.currentTime+.12);}catch{}}
  }else if(ctx.state==='running'&&!document.hidden)this.startMusic();
  this.changed();
 }
 private startMusic(){
  if(this.timer!==undefined||!this.context)return;
  if(this.loopStart===null){this.loopStart=this.context.currentTime+.08;this.cursor=0;}
  this.pump();this.timer=window.setInterval(()=>this.pump(),50);
 }
 private stopTimer(){if(this.timer!==undefined)clearInterval(this.timer);this.timer=undefined;}
 private pump(){
  const ctx=this.context;if(!ctx||ctx.state!=='running'||document.hidden||this.loopStart===null)return;
  if(this.loopStart+SCORE[this.cursor].beat*BEAT<ctx.currentTime-1){this.loopStart=ctx.currentTime+.08;this.cursor=0;}
  while(this.loopStart+SCORE[this.cursor].beat*BEAT<ctx.currentTime+.18){
   const note=SCORE[this.cursor];this.note(note,this.loopStart+note.beat*BEAT);
   if(++this.cursor===SCORE.length){this.cursor=0;this.loopStart+=LOOP_BEATS*BEAT;}
  }
 }
 private note(note:Note,time:number){
  const ctx=this.context!,oscillator=ctx.createOscillator(),envelope=ctx.createGain();
  const length=note.duration*BEAT,attack=note.voice==='bass'?.035:.012;
  oscillator.type=note.voice==='melody'?'triangle':'sine';
  oscillator.frequency.value=440*2**((note.pitch-69)/12);
  envelope.gain.setValueAtTime(0,time);envelope.gain.linearRampToValueAtTime(note.level,time+attack);
  envelope.gain.exponentialRampToValueAtTime(note.level*(note.voice==='pluck'?.08:.35),time+Math.max(attack+.01,length*.8));
  envelope.gain.linearRampToValueAtTime(0,time+length+.12);
  oscillator.connect(envelope);envelope.connect(this.input!);this.voices.add(oscillator);
  oscillator.onended=()=>{oscillator.disconnect();envelope.disconnect();this.voices.delete(oscillator);};
  oscillator.start(time);oscillator.stop(time+length+.14);
 }
 cue(success=true){
  const ctx=this.context;if(!ctx||ctx.state!=='running'||!this.preferences.effects||document.hidden)return;
  const oscillator=ctx.createOscillator(),envelope=ctx.createGain(),time=ctx.currentTime;
  oscillator.type='sine';oscillator.frequency.setValueAtTime(success?523:220,time);oscillator.frequency.setValueAtTime(success?784:180,time+.1);
  envelope.gain.setValueAtTime(0,time);envelope.gain.linearRampToValueAtTime(.18,time+.012);envelope.gain.exponentialRampToValueAtTime(.001,time+.3);
  oscillator.connect(envelope);envelope.connect(this.cues!);oscillator.onended=()=>{oscillator.disconnect();envelope.disconnect();};oscillator.start();oscillator.stop(time+.32);
 }
}
