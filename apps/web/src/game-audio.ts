/** Original, browser-synthesized farm music. No recordings or network downloads. */
type Scene = 'farm' | 'room' | 'task';
type Voice = 'melody' | 'pluck' | 'bass';
interface Note { beat:number; pitch:number; duration:number; voice:Voice; level:number }
interface Preferences { enabled:boolean; volume:number; effects:boolean }
const STORAGE='geb.audio.v1', BEAT=60/108, LOOP_BEATS=48*4;
// C major, with open sixths and gently moving bass. One harmony spans two bars.
const HARMONY=[
 [48,60,64,67],[53,60,65,69],[52,60,64,67],[55,62,67,69],
 [45,60,64,69],[53,60,65,69],[55,62,67,69],[48,60,64,67],
];
// Original two-bar questions and answers: pentatonic, mostly G4–E5.
// The rests are part of the tune, including a breath after every fourth bar.
const THEME:number[][][]=[
 [[.35,67,.65],[1.55,72,.85],[3,76,.6]],
 [[.2,74,.85],[1.65,72,1.25]],
 [[.4,69,.8],[1.8,72,.65],[3.15,74,.55]],
 [[.15,72,1.5]],
 [[.35,67,.65],[1.6,72,.8],[3.05,76,.65]],
 [[.25,74,.8],[1.65,72,1.2]],
 [[.4,69,.7],[1.7,74,.85]],
 [[.15,67,1.5]],
 [[.35,69,.8],[1.8,72,.7],[3.1,76,.6]],
 [[.2,72,1.1],[2,69,.9]],
 [[.4,69,.65],[1.65,72,.8],[3.05,74,.6]],
 [[.15,72,1.5]],
 [[.35,74,.8],[1.8,69,.75],[3.15,67,.55]],
 [[.3,69,.75],[1.7,74,1.1]],
 [[.35,76,.75],[1.7,74,.65],[2.9,72,.7]],
 [[.2,72,1.6]],
];
const RESPONSE:number[][][]=[
 [[.45,64,.8],[1.9,67,1.1]],
 [[.3,72,.8],[1.85,67,1.1]],
 [[.4,69,.75],[1.9,72,.95]],
 [[.2,69,1.5]],
 [[.45,64,.7],[1.75,67,.7],[3.1,72,.65]],
 [[.3,67,1.4]],
 [[.4,69,.8],[1.9,74,.95]],
 [[.2,67,1.4]],
 [[.4,64,.8],[1.9,69,.9]],
 [[.3,72,.8],[1.8,69,1.1]],
 [[.45,69,.8],[1.9,72,1]],
 [[.2,69,1.4]],
 [[.4,67,.8],[1.9,69,.75],[3.1,74,.55]],
 [[.3,69,1.4]],
 [[.4,67,.85],[1.9,64,.85]],
 [[.2,60,1.7]],
];
function compose():Note[]{
 const notes:Note[]=[];
 for(let bar=0;bar<48;bar++){
  const phrase=bar%16,section=Math.floor(bar/16),chord=HARMONY[Math.floor(phrase/2)],base=bar*4;
  const tune=section===1||(section===2&&phrase>=8)?RESPONSE:THEME;
  const breath=phrase%4===3;
  for(const [index,[beat,pitch,duration]] of tune[phrase].entries()){
   notes.push({beat:base+beat,pitch,duration,voice:'melody',level:(section===1?.105:.125)*(index===0?1:.88)});
  }
  // A soft root every two bars; no steady root/fifth marching bass.
  if(bar%2===0)notes.push({beat:base+.04,pitch:chord[0],duration:2.2,voice:'bass',level:.036});
  notes.push({beat:base+.1,pitch:chord[1+(bar%2)],duration:1.05,voice:'pluck',level:.038});
  if(!breath)notes.push({beat:base+2.35,pitch:chord[3],duration:.85,voice:'pluck',level:.031});
  // A quiet pickup carries each phrase forward into its resting bar.
  if(phrase%4===2)notes.push({beat:base+3.5,pitch:chord[2],duration:.38,voice:'pluck',level:.022});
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
 private warmWave:PeriodicWave|null=null;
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
  this.warmWave=ctx.createPeriodicWave(new Float32Array(5),new Float32Array([0,1,.12,.025,.006]),{disableNormalization:true});
  this.music=ctx.createGain();this.music.gain.value=0;
  this.input.connect(this.tone);this.tone.connect(this.music);this.music.connect(ctx.destination);
  // A small, diffuse room instead of audible rhythmic echoes.
  const room=ctx.createConvolver(),wet=ctx.createGain(),impulse=ctx.createBuffer(2,Math.ceil(ctx.sampleRate*.7),ctx.sampleRate);
  let seed=73;
  for(let channel=0;channel<2;channel++){
   const samples=impulse.getChannelData(channel);let smooth=0;
   for(let i=0;i<samples.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    smooth=smooth*.7+(seed/0x100000000*2-1)*.3;
    const t=i/ctx.sampleRate;
    samples[i]=smooth*Math.min(1,t/.025)*Math.exp(-8*t);
   }
  }
  room.buffer=impulse;wet.gain.value=.085;
  this.tone.connect(room);room.connect(wet);wet.connect(this.music);
  this.cues=ctx.createGain();this.cues.gain.value=.2;this.cues.connect(ctx.destination);
  ctx.onstatechange=()=>{if(ctx.state==='running'&&!document.hidden&&this.preferences.enabled&&this.preferences.volume>0)this.startMusic();else this.stopTimer();this.changed();};
 }
 private mix(){
  const ctx=this.context;if(!ctx||!this.music||!this.tone||!this.cues)return;
  const level=this.preferences.enabled?this.preferences.volume*.55*({farm:1,room:.8,task:.5}[this.scene]):0;
  this.music.gain.cancelScheduledValues(ctx.currentTime);
  this.music.gain.setTargetAtTime(level,ctx.currentTime,.045);
  this.tone.frequency.setTargetAtTime({farm:2400,room:2100,task:1800}[this.scene],ctx.currentTime,.15);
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
  const length=note.duration*BEAT,attack=note.voice==='bass'?.085:note.voice==='melody'?.038:.028,release=note.voice==='melody'?.32:.25;
  if(note.voice==='bass')oscillator.type='sine';else oscillator.setPeriodicWave(this.warmWave!);
  oscillator.frequency.value=440*2**((note.pitch-69)/12);
  envelope.gain.setValueAtTime(0,time);envelope.gain.linearRampToValueAtTime(note.level,time+attack);
  envelope.gain.exponentialRampToValueAtTime(note.level*(note.voice==='bass'?.12:.035),time+Math.max(attack+.01,length));
  envelope.gain.linearRampToValueAtTime(0,time+length+release);
  oscillator.connect(envelope);envelope.connect(this.input!);this.voices.add(oscillator);
  oscillator.onended=()=>{oscillator.disconnect();envelope.disconnect();this.voices.delete(oscillator);};
  oscillator.start(time);oscillator.stop(time+length+release+.02);
 }
 cue(success=true){
  const ctx=this.context;if(!ctx||ctx.state!=='running'||!this.preferences.effects||document.hidden)return;
  const oscillator=ctx.createOscillator(),envelope=ctx.createGain(),time=ctx.currentTime;
  oscillator.type='sine';oscillator.frequency.setValueAtTime(success?523:220,time);oscillator.frequency.setValueAtTime(success?784:180,time+.1);
  envelope.gain.setValueAtTime(0,time);envelope.gain.linearRampToValueAtTime(.18,time+.012);envelope.gain.exponentialRampToValueAtTime(.001,time+.3);
  oscillator.connect(envelope);envelope.connect(this.cues!);oscillator.onended=()=>{oscillator.disconnect();envelope.disconnect();};oscillator.start();oscillator.stop(time+.32);
 }
}
