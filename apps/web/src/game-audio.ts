/** Original, browser-synthesized farm music. No recordings or network downloads. */
type Scene = 'farm' | 'room' | 'task';
type Voice = 'melody' | 'pluck' | 'bass';
interface Note { beat:number; pitch:number; duration:number; voice:Voice; level:number }
interface Preferences { enabled:boolean; volume:number; effects:boolean }
const STORAGE='geb.audio.v1', BEAT=60/120, LOOP_BEATS=48*4;
// Original D-major progression; a new voicing each bar supports the moving line.
const HARMONY=[
 [50,62,66,69,74],[55,62,67,71,74],[54,62,66,69,74],[45,61,64,69,73],
 [47,62,66,69,74],[55,62,67,71,74],[52,62,64,67,71],[45,61,64,69,73],
 [50,62,66,69,74],[55,62,67,71,74],[54,61,66,69,73],[47,62,66,69,74],
 [55,62,67,71,74],[45,61,64,69,73],[55,62,67,71,74],[50,62,66,69,74],
];
// Original four-bar phrases: a singing lead over an unbroken eighth-note harp.
// Short pairs lead into longer answers; only the lead breathes at a phrase end.
const THEME:number[][][]=[
 [[0,74,.82],[1,69,.38],[1.5,66,.38],[2,69,.82],[3,71,.38],[3.5,69,.38]],
 [[0,71,1.3],[1.5,69,.38],[2,67,.82],[3,74,.82]],
 [[0,69,.82],[1,66,.38],[1.5,64,.38],[2,66,.82],[3,69,.82]],
 [[0,64,.82],[1,69,.82],[2,73,1.5]],
 [[0,71,.82],[1,74,.38],[1.5,73,.38],[2,71,.82],[3,69,.82]],
 [[0,67,.82],[1,71,.82],[2,74,1.3],[3.5,71,.38]],
 [[0,76,.82],[1,74,.38],[1.5,71,.38],[2,67,.82],[3,64,.82]],
 [[0,69,1.3],[1.5,71,.38],[2,73,1.5]],
 [[0,74,.82],[1,69,.38],[1.5,66,.38],[2,69,.82],[3,74,.82]],
 [[0,71,.82],[1,74,.38],[1.5,76,.38],[2,74,.82],[3,71,.82]],
 [[0,73,1.3],[1.5,71,.38],[2,69,.82],[3,66,.82]],
 [[0,66,.82],[1,69,.38],[1.5,71,.38],[2,74,1.5]],
 [[0,71,.82],[1,67,.38],[1.5,69,.38],[2,71,.82],[3,74,.82]],
 [[0,73,.82],[1,69,.38],[1.5,71,.38],[2,73,.82],[3,76,.82]],
 [[0,74,.82],[1,71,.38],[1.5,69,.38],[2,67,.82],[3,71,.82]],
 [[0,69,.82],[1,66,.38],[1.5,74,2.1]],
];
const RESPONSE:number[][][]=[
 [[0,66,.82],[1,69,.82],[2,74,.38],[2.5,73,.38],[3,69,.82]],
 [[0,67,.82],[1,71,.82],[2,74,1.5]],
 [[0,69,.82],[1,66,.38],[1.5,64,.38],[2,62,.82],[3,66,.82]],
 [[0,64,.82],[1,69,.38],[1.5,71,.38],[2,73,1.5]],
 [[0,66,.82],[1,71,.82],[2,74,.82],[3,73,.38],[3.5,71,.38]],
 [[0,67,.82],[1,71,.38],[1.5,69,.38],[2,67,.82],[3,62,.82]],
 [[0,64,.82],[1,67,.82],[2,71,.38],[2.5,69,.38],[3,67,.82]],
 [[0,69,1.3],[1.5,64,.38],[2,61,1.5]],
 [[0,66,.82],[1,69,.38],[1.5,74,.38],[2,73,.82],[3,74,.82]],
 [[0,76,.82],[1,74,.38],[1.5,71,.38],[2,67,1.5]],
 [[0,69,.82],[1,73,.82],[2,71,.38],[2.5,69,.38],[3,66,.82]],
 [[0,71,.82],[1,69,.82],[2,66,1.5]],
 [[0,67,.82],[1,71,.38],[1.5,74,.38],[2,71,.82],[3,67,.82]],
 [[0,69,.82],[1,73,.82],[2,76,.38],[2.5,74,.38],[3,73,.82]],
 [[0,74,.82],[1,71,.38],[1.5,69,.38],[2,67,.82],[3,66,.38],[3.5,64,.38]],
 [[0,66,.82],[1,69,.38],[1.5,74,2.1]],
];
function compose():Note[]{
 const notes:Note[]=[];
 for(let bar=0;bar<48;bar++){
  const phrase=bar%16,section=Math.floor(bar/16),chord=HARMONY[phrase],base=bar*4;
  const tune=section===1?RESPONSE:THEME;
  for(const [index,[beat,pitch,duration]] of tune[phrase].entries()){
   notes.push({beat:base+beat,pitch,duration,voice:'melody',level:(section===1?.064:.072)*[1,.88,.94,.86][index%4]});
  }
  notes.push({beat:base+.015,pitch:chord[0],duration:1.6,voice:'bass',level:.025});
  const picking=section===1?[0,2,1,2,3,2,1,2]:section===2?[0,1,2,3,2,1,3,2]:[0,1,2,1,3,2,1,2];
  for(let step=0;step<8;step++){
   notes.push({beat:base+step*.5+.015,pitch:chord[1+picking[step]],duration:.34,voice:'pluck',level:.026*[1,.65,.82,.68,.9,.62,.8,.65][step]});
  }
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
 private leadWave:PeriodicWave|null=null;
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
  this.warmWave=ctx.createPeriodicWave(new Float32Array(6),new Float32Array([0,1,.28,.08,.025,.009]),{disableNormalization:true});
  this.leadWave=ctx.createPeriodicWave(new Float32Array(5),new Float32Array([0,1,.16,.035,.009]),{disableNormalization:true});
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
  const length=note.duration*BEAT,attack=note.voice==='bass'?.045:note.voice==='melody'?.025:.016,release=note.voice==='bass'?.18:.12;
  if(note.voice==='bass')oscillator.type='sine';else oscillator.setPeriodicWave(note.voice==='melody'?this.leadWave!:this.warmWave!);
  oscillator.frequency.value=440*2**((note.pitch-69)/12);
  envelope.gain.setValueAtTime(0,time);envelope.gain.linearRampToValueAtTime(note.level,time+attack);
  if(note.voice==='melody'){
   // A woodwind-like sustained line, distinct from the short harp underneath.
   envelope.gain.exponentialRampToValueAtTime(note.level*.62,time+Math.min(.11,length*.45));
   envelope.gain.linearRampToValueAtTime(note.level*.54,time+length);
  }else envelope.gain.exponentialRampToValueAtTime(note.level*(note.voice==='bass'?.12:.025),time+length);
  envelope.gain.linearRampToValueAtTime(0,time+length+release);
  const pan=ctx.createStereoPanner();pan.pan.value=note.voice==='pluck'?.22:note.voice==='melody'?-.1:0;
  oscillator.connect(envelope);envelope.connect(pan);pan.connect(this.input!);this.voices.add(oscillator);
  oscillator.onended=()=>{oscillator.disconnect();envelope.disconnect();pan.disconnect();this.voices.delete(oscillator);};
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
