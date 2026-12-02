import { isWalkInputTarget } from './walk-input';

export type HelmAction={type:'helm';throttle:number;steer:number;dt_ms:number};

/** Fixed-duration helm samples; the server advances inertia even at neutral.
 * Input is cleared on focus loss, pause, and interactions. No absolute poses
 * or client-authored completion flags are sent to the server.
 */
export class FerryInput {
 private keys=new Set<string>();
 private touches=new Map<number,{throttle:number;steer:number}>();
 private events=new AbortController();
 private frame=0;
 private last=0;
 private elapsed=0;
 private throttleSum=0;
 private steerSum=0;
 private pending:HelmAction[]=[];
 private inFlight:Promise<boolean>|null=null;
 private destroyed=false;
 private held=false;
 private failed=false;
 private unfocused=false;
 constructor(private hooks:{enabled:()=>boolean;send:(action:HelmAction)=>Promise<boolean>}) {
  const signal=this.events.signal;
  window.addEventListener('keydown',e=>{
   if(e.repeat)return;
   const key=e.key.toLowerCase();
   if(!this.hooks.enabled()||this.held||isWalkInputTarget(e.target)||e.ctrlKey||e.metaKey||e.altKey||!['w','a','s','d','arrowup','arrowleft','arrowdown','arrowright'].includes(key))return;
   e.preventDefault();this.failed=false;this.keys.add(key);
  },{signal});
  window.addEventListener('keyup',e=>{this.keys.delete(e.key.toLowerCase());},{signal});
  window.addEventListener('blur',()=>{this.unfocused=true;this.clear();},{signal});
  window.addEventListener('focus',()=>{this.unfocused=false;this.last=performance.now();},{signal});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)this.clear();},{signal});
  this.frame=requestAnimationFrame(t=>this.tick(t));
 }
 bindButton(button:HTMLButtonElement,dx:number,dy:number) {
  const signal=this.events.signal;
  button.addEventListener('pointerdown',e=>{
   if(!this.hooks.enabled()||this.held)return;
   e.preventDefault();this.failed=false;button.setPointerCapture(e.pointerId);
   this.touches.set(e.pointerId,{throttle:-dy,steer:dx});
  },{signal});
  for(const event of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(event,e=>{this.touches.delete((e as PointerEvent).pointerId);},{signal});
  button.addEventListener('click',e=>{
   if(e.detail!==0||!this.hooks.enabled()||this.held)return;
   this.pending.push({type:'helm',throttle:-dy,steer:dx,dt_ms:100});void this.pump();
  },{signal});
 }
 private clear(){this.keys.clear();this.touches.clear();}
 private seal(){
  if(this.elapsed>=50){this.pending.push({type:'helm',throttle:this.throttleSum/this.elapsed,steer:this.steerSum/this.elapsed,dt_ms:Math.round(this.elapsed)});}
  this.elapsed=this.throttleSum=this.steerSum=0;
 }
 private tick(now:number){
  if(this.destroyed)return;
  const dt=this.last?Math.min(50,now-this.last):0;this.last=now;
  if(this.hooks.enabled()&&!this.held&&!this.failed&&!this.unfocused&&!document.hidden){
   const has=(...keys:string[])=>keys.some(k=>this.keys.has(k));
   let throttle=Number(has('w','arrowup'))-Number(has('s','arrowdown'));
   let steer=Number(has('d','arrowright'))-Number(has('a','arrowleft'));
   for(const touch of this.touches.values()){throttle+=touch.throttle;steer+=touch.steer;}
   if(this.pending.reduce((sum,a)=>sum+a.dt_ms,0)+this.elapsed<400){
    this.elapsed+=dt;this.throttleSum+=Math.max(-1,Math.min(1,throttle))*dt;this.steerSum+=Math.max(-1,Math.min(1,steer))*dt;
    if(this.elapsed>=100){this.seal();void this.pump();}
   }
  }else{this.clear();this.elapsed=this.throttleSum=this.steerSum=0;}
  this.frame=requestAnimationFrame(t=>this.tick(t));
 }
 private async pump():Promise<boolean>{
  if(this.inFlight)return this.inFlight;
  this.inFlight=(async()=>{
   while(this.pending.length&&!this.destroyed){
    if(!await this.hooks.send(this.pending.shift()!)){this.pending=[];this.clear();this.failed=true;return false;}
   }
   return true;
  })();
  try{return await this.inFlight;}finally{this.inFlight=null;}
 }
 async flush():Promise<boolean>{this.held=true;this.clear();this.seal();return this.pump();}
 resume(){this.held=false;this.failed=false;this.last=performance.now();}
 destroy(){this.destroyed=true;this.clear();this.pending=[];cancelAnimationFrame(this.frame);this.events.abort();}
}
