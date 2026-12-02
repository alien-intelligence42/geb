type Surface='ground'|'stone';
type Feedback='turn'|'power'|'light'|'step'|'hitch'|'impact';
type Voice={source:AudioScheduledSourceNode;gain:GainNode};

/** Real CC0 footsteps and local feedback, loaded only after an explicit opt-in. */
export class LakeAudio {
 private context:AudioContext|null=null;
 private master:GainNode|null=null;
 private engine:{oscillator:OscillatorNode;gain:GainNode;filter:BiquadFilterNode}|null=null;
 private voices=new Set<Voice>();
 private samples:Record<Surface,(AudioBuffer|null)[]>={ground:[null,null,null],stone:[null,null,null]};
 private previousSample:Record<Surface,number>={ground:-1,stone:-1};
 private loading:AbortController|null=null;
 private generation=0;
 private destroyed=false;
 enabled=false;
 async toggle(){
  if(this.destroyed)return false;
  this.enabled=!this.enabled;
  const generation=++this.generation;
  if(!this.enabled){this.loading?.abort();this.loading=null;this.silence();return false;}
  try{
   const ctx=this.context??=new AudioContext();
   if(!this.master){this.master=ctx.createGain();this.master.gain.value=0;this.master.connect(ctx.destination);}
   await ctx.resume();
   if(!this.active(ctx,generation))return this.enabled;
   this.master.gain.setValueAtTime(1,ctx.currentTime);
   this.play('power');void this.loadFootsteps(ctx,generation);
  }catch{
   if(generation===this.generation){this.enabled=false;this.silence();}
  }
  return this.enabled;
 }
 private active(ctx:AudioContext,generation:number){return !this.destroyed&&this.enabled&&this.context===ctx&&this.generation===generation;}
 private async loadFootsteps(ctx:AudioContext,generation:number){
  const controller=new AbortController();this.loading?.abort();this.loading=controller;
  try{
   await Promise.all((['ground','stone'] as const).flatMap(surface=>this.samples[surface].map(async(buffer,index)=>{
    if(buffer||!this.active(ctx,generation))return;
    const name=surface==='ground'?'grass':'stone';
    try{
     const response=await fetch(`/assets/lake/audio/footstep-${name}-0${index+1}.mp3`,{signal:controller.signal});
     if(!response.ok)return;
     const bytes=await response.arrayBuffer();
     if(!this.active(ctx,generation)||controller.signal.aborted)return;
     const decoded=await ctx.decodeAudioData(bytes);
     // Decoding cannot be aborted; an old result must never revive a closed session.
     if(this.active(ctx,generation)&&!controller.signal.aborted)this.samples[surface][index]=decoded;
    }catch{ /* Keep the synthesized step when a file or decoder is unavailable. */ }
   })));
  }finally{if(this.loading===controller)this.loading=null;}
 }
 private track(source:AudioScheduledSourceNode,gain:GainNode){
  const voice={source,gain};this.voices.add(voice);
  source.connect(gain);gain.connect(this.master!);
  source.onended=()=>{this.voices.delete(voice);source.disconnect();gain.disconnect();};
 }
 private silence(){
  if(this.master&&this.context){this.master.gain.cancelScheduledValues(this.context.currentTime);this.master.gain.setValueAtTime(0,this.context.currentTime);}
  for(const {source,gain} of this.voices){source.onended=null;try{source.stop();}catch{}source.disconnect();gain.disconnect();}
  this.voices.clear();
  if(this.engine){try{this.engine.oscillator.stop();}catch{}this.engine.oscillator.disconnect();this.engine.filter.disconnect();this.engine.gain.disconnect();this.engine=null;}
 }
 setBoat(speed:number,aboard:boolean){
  const ctx=this.context;if(!ctx||this.destroyed)return;
  if(!this.engine&&this.enabled&&aboard){
   const oscillator=ctx.createOscillator(),gain=ctx.createGain(),filter=ctx.createBiquadFilter();
   oscillator.type='sawtooth';filter.type='lowpass';filter.frequency.value=180;gain.gain.value=0;
   oscillator.connect(filter);filter.connect(gain);gain.connect(this.master!);oscillator.start();this.engine={oscillator,gain,filter};
  }
  if(this.engine){this.engine.oscillator.frequency.setTargetAtTime(29+Math.min(speed,1.6)*34,ctx.currentTime,.18);this.engine.gain.gain.setTargetAtTime(this.enabled&&aboard?.018:0,ctx.currentTime,.12);}
 }
 play(kind:Feedback,surface:Surface='ground'){
  const ctx=this.context;if(!this.enabled||this.destroyed||!ctx||ctx.state!=='running')return;
  if(kind==='step'){
   const ready=this.samples[surface].flatMap((buffer,index)=>buffer?[{buffer,index}]:[]);
   const choices=ready.filter(sample=>sample.index!==this.previousSample[surface]);
   const sample=(choices.length?choices:ready)[Math.floor(Math.random()*(choices.length||ready.length))];
   if(sample){
    this.previousSample[surface]=sample.index;
    const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=sample.buffer;
    source.playbackRate.value=.97+Math.random()*.06;gain.gain.value=surface==='stone'?.10:.12;
    this.track(source,gain);source.start();return;
   }
  }
  const notes=kind==='light'?[392,523.25,783.99]:kind==='turn'?[180,260]:kind==='power'?[110,220]:kind==='hitch'?[140,105]:kind==='impact'?[48]:[75];
  notes.forEach((frequency,i)=>{
   const at=ctx.currentTime+i*(kind==='light'?.17:.035),duration=kind==='light'?1.1:kind==='power'?.35:.075;
   const oscillator=ctx.createOscillator(),gain=ctx.createGain();
   oscillator.type=kind==='turn'||kind==='step'?'triangle':'sine';
   oscillator.frequency.setValueAtTime(frequency,at);
   oscillator.frequency.exponentialRampToValueAtTime(frequency*(kind==='turn'?.65:1),at+duration);
   gain.gain.setValueAtTime(0,at);gain.gain.linearRampToValueAtTime(kind==='step'?.012:.035,at+.008);
   gain.gain.exponentialRampToValueAtTime(.0001,at+duration);
   this.track(oscillator,gain);oscillator.start(at);oscillator.stop(at+duration+.02);
  });
 }
 destroy(){
  this.destroyed=true;this.enabled=false;this.generation++;this.loading?.abort();this.loading=null;this.silence();
  this.master?.disconnect();this.master=null;
  const ctx=this.context;this.context=null;void ctx?.close().catch(()=>{});
  this.samples={ground:[null,null,null],stone:[null,null,null]};
 }
}
