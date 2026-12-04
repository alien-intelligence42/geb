import { translateText, localizeHTML } from './i18n';
import './lake-menu.css';

export interface LakeMenuHooks {
 pause:()=>Promise<void>;
 resume:()=>void;
}

/** A modal owns the pause until input already sent to the server has settled. */
export class LakeMenu {
 private readonly button=document.createElement('button');
 private readonly dialog=document.createElement('dialog');
 private readonly events=new AbortController();
 private readonly moved:{node:HTMLElement;placeholder:Comment}[]=[];
 private readonly body:HTMLFieldSetElement;
 private readonly status:HTMLElement;
 private readonly closeButton:HTMLButtonElement;
 private readonly continueButton:HTMLButtonElement;
 private readonly latest:HTMLElement;
 private readonly history:HTMLOListElement;
 private readonly count:HTMLElement;
 private readonly empty:HTMLElement;
 private messages:string[]=[];
 private active=false;
 private ready=false;
 private destroyed=false;
 private closeRequested=false;
 private backdropPressed=false;
 private pending:Promise<void>|null=null;
 private generation=0;

 constructor(root:HTMLElement,private readonly viewport:HTMLElement,private readonly hooks:LakeMenuHooks){
  this.button.id='lake-menu-open';this.button.type='button';this.button.textContent=translateText('菜单');
  this.button.setAttribute('aria-haspopup','dialog');this.button.setAttribute('aria-controls','lake-menu');this.button.setAttribute('aria-expanded','false');
  this.dialog.id='lake-menu';this.dialog.tabIndex=-1;
  this.dialog.setAttribute('aria-labelledby','lake-menu-title');
  this.dialog.innerHTML=localizeHTML(`<header class="lake-menu-header"><div><h2 id="lake-menu-title">雾港</h2><p id="lake-menu-status" role="status">游戏已暂停</p></div><button id="lake-menu-close" type="button" aria-label="关闭菜单">×</button></header>
   <div class="lake-menu-scroll"><button id="lake-menu-continue" type="button">继续探索 <span aria-hidden="true">↗</span></button><fieldset class="lake-menu-body" aria-label="游戏菜单"></fieldset></div>`);
  this.body=this.dialog.querySelector('fieldset')!;
  this.status=this.dialog.querySelector('#lake-menu-status')!;
  this.closeButton=this.dialog.querySelector('#lake-menu-close')!;
  this.continueButton=this.dialog.querySelector('#lake-menu-continue')!;

  const viewControls=root.querySelector<HTMLElement>('.world-view-controls');
  const settings=root.querySelector<HTMLElement>('.world-pause-settings');
  if(viewControls||settings){
   const group=this.group('视角');
   if(viewControls)this.move(viewControls,group);
   if(settings)this.move(settings,group);
  }
  const actions=root.querySelector<HTMLElement>('.lake-header-actions');
  if(actions)this.move(actions,this.group('游戏'));
  const reference=root.querySelector<HTMLElement>('#lake-reference');
  if(reference)this.move(reference,this.body);

  const records=document.createElement('details');records.id='lake-menu-records';
  records.innerHTML=localizeHTML('<summary>通讯记录 <span data-record-count>0</span></summary><div class="lake-menu-transmissions"><p class="lake-menu-empty">尚无新的通讯。</p><ol></ol></div>');
  this.history=records.querySelector('ol')!;
  this.count=records.querySelector('[data-record-count]')!;
  this.empty=records.querySelector('.lake-menu-empty')!;
  this.latest=root.querySelector<HTMLElement>('#corridor-notice')??document.createElement('p');
  this.latest.id='corridor-notice';this.latest.classList.add('corridor-notice');
  this.latest.setAttribute('role','status');
  if(this.latest.parentNode)this.move(this.latest,records.querySelector('div')!);
  else records.querySelector('div')!.append(this.latest);
  this.body.append(records);
  this.record(this.latest.textContent??'');
  viewport.append(this.button,this.dialog);

  const signal=this.events.signal;
  this.button.addEventListener('click',()=>{void this.openMenu();},{signal});
  this.dialog.addEventListener('cancel',event=>{event.preventDefault();this.closeMenu();},{signal});
  this.dialog.addEventListener('close',()=>{
   // close events are queued; an old event must not close a newly opened menu.
   if(!this.dialog.open&&this.active){
    if(!this.ready){this.dialog.showModal();this.closeRequested=true;}
    else this.finishClose();
   }
  },{signal});
  this.dialog.addEventListener('pointerdown',event=>{
   this.backdropPressed=event.target===this.dialog&&this.outside(event);
  },{signal});
  this.dialog.addEventListener('click',event=>this.captureClick(event),{capture:true,signal});
  // Keys used to read the menu must never become movement or interaction input.
  for(const type of ['keydown','keyup'])this.dialog.addEventListener(type,event=>event.stopPropagation(),{signal});
 }

 get open(){return this.active;}

 openMenu():Promise<void>{
  if(this.destroyed||!this.dialog.isConnected)return Promise.resolve();
  if(this.active)return this.pending??Promise.resolve();
  this.ready=false;this.closeRequested=false;this.backdropPressed=false;
  this.setReady(false);this.status.textContent=translateText('正在停下动作…');
  // The modal must exist before pointerlockchange can show the legacy pause UI.
  this.dialog.showModal();this.active=true;
  this.button.setAttribute('aria-expanded','true');
  if(document.pointerLockElement)document.exitPointerLock();
  const generation=++this.generation;
  let pause:Promise<void>;
  try{pause=this.hooks.pause();}catch(error){pause=Promise.reject(error);}
  let failed=false;
  this.pending=Promise.resolve(pause).catch(()=>{failed=true;}).then(()=>{
   if(this.destroyed||generation!==this.generation)return;
   this.pending=null;this.ready=true;this.setReady(true);
   this.status.textContent=translateText(failed?'暂停未完成，请关闭菜单后重试。':'游戏已暂停');
   if(this.closeRequested)this.closeMenu();
   else this.continueButton.focus({preventScroll:true});
  });
  return this.pending;
 }

 /** Synchronous once ready, so fullscreen and pointer lock retain user activation. */
 closeMenu():void{
  if(!this.active||this.destroyed)return;
  if(!this.ready){this.closeRequested=true;return;}
  this.dialog.close();this.finishClose();
 }

 record(message:string):void{
  const text=message.trim();if(!text||this.destroyed)return;
  if(this.messages.at(-1)!==text){
   this.messages=this.messages.filter(entry=>entry!==text);
   this.messages.push(text);this.messages=this.messages.slice(-20);
   this.history.replaceChildren(...this.messages.slice(0,-1).map(entry=>{
    const item=document.createElement('li');item.textContent=translateText(entry);return item;
   }));
  }
  this.latest.textContent=translateText(text);this.count.textContent=translateText(String(this.messages.length));this.empty.hidden=true;
 }

 destroy():void{
  if(this.destroyed)return;
  this.destroyed=true;this.active=false;this.generation++;this.pending=null;
  this.events.abort();if(this.dialog.open)this.dialog.close();
  this.body.disabled=false;
  for(const {node,placeholder} of this.moved){
   if(this.dialog.contains(node)&&placeholder.parentNode)placeholder.replaceWith(node);
   else placeholder.remove();
  }
  this.button.remove();this.dialog.remove();
  // The owner tears down input and rendering; destroying a menu never resumes it.
 }

 private group(title:string):HTMLElement{
  const group=document.createElement('section');group.className='lake-menu-group';
  const heading=document.createElement('h3');heading.textContent=translateText(title);group.append(heading);this.body.append(group);return group;
 }

 private move(node:HTMLElement,destination:HTMLElement):void{
  const placeholder=document.createComment(`lake-menu: ${node.id||node.className}`);
  node.before(placeholder);this.moved.push({node,placeholder});destination.append(node);
 }

 private setReady(ready:boolean):void{
  this.dialog.dataset.ready=String(ready);this.dialog.setAttribute('aria-busy',String(!ready));
  this.body.disabled=!ready;this.closeButton.disabled=!ready;this.continueButton.disabled=!ready;
 }

 private finishClose():void{
  if(!this.active)return;
  this.active=false;this.closeRequested=false;this.button.setAttribute('aria-expanded','false');
  this.viewport.querySelector<HTMLCanvasElement>('canvas')?.focus({preventScroll:true});
  this.hooks.resume();
 }

 private outside(event:MouseEvent):boolean{
  const rect=this.dialog.getBoundingClientRect();
  return event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom;
 }

 private captureClick(event:MouseEvent):void{
  if(event.target===this.dialog&&this.backdropPressed&&this.outside(event)){
   this.backdropPressed=false;event.preventDefault();this.closeMenu();return;
  }
  this.backdropPressed=false;
  if(!this.ready){event.preventDefault();event.stopImmediatePropagation();return;}
  if(!(event.target instanceof Element))return;
  const action=event.target.closest<HTMLElement>('button,a[href],[role="button"],input[type="button"],input[type="submit"]');
  if(!action||action.matches(':disabled,[aria-disabled="true"]'))return;
  if(action===this.closeButton||action===this.continueButton){event.preventDefault();this.closeMenu();return;}
  if(event.target.closest('summary'))return;
  if(action.closest('.world-view-controls,#lake-reference')||action.id==='lake-explore'||action.id==='corridor-close'){
   this.closeMenu();
   // Do not await, cancel, or re-dispatch: the existing handler runs in this click.
  }
 }
}
