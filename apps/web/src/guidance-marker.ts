import { translateText } from './i18n';
import * as THREE from 'three';
import './guidance-marker.css';

/** A bearing to a place, never a puzzle answer or a navigable water route. */
export interface GuidanceTarget { x:number;y:number;label:string;height?:number;waypoint?:boolean }
type Rect={left:number;top:number;right:number;bottom:number};
type Point={x:number;y:number};
const WIDTH=176,HEIGHT=30,GAP=10;
const obstacles='#lake-guide,.world-view-controls,.world-view-tooltip,.world-view-status,#optics-controls,#ferry-helm,.ferry-chart-overlay,.world-touch-controls>div,.world-touch-controls>button,[data-guidance-obstacle]';
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));

export class GuidanceMarker {
 private element=document.createElement('div');
 private glyph=document.createElement('span');
 private label=document.createElement('span');
 private distance=document.createElement('span');
 private note=document.createElement('span');
 private target:GuidanceTarget|null=null;
 private point=new THREE.Vector3();
 private projected=new THREE.Vector3();
 private relative=new THREE.Vector3();
 private direction=new THREE.Vector3();
 private raycaster=new THREE.Raycaster();
 private blocked=false;
 private checkedAt=-Infinity;
 private measuredAt=-Infinity;
 private width=0;
 private height=0;
 private offsetX=0;
 private offsetY=0;
 private canvas:HTMLCanvasElement|null;
 private reserved:Rect[]=[];
 private resize:ResizeObserver;

 constructor(private viewport:HTMLElement){
  this.canvas=viewport.querySelector('canvas');
  this.element.className='world-guidance';this.element.hidden=true;
  // The mission panel provides the accessible objective. A rapidly changing
  // bearing and distance should not announce on every camera frame.
  this.element.setAttribute('aria-hidden','true');
  this.glyph.className='world-guidance-glyph';
  const copy=document.createElement('span');copy.className='world-guidance-copy';
  this.label.className='world-guidance-label';this.distance.className='world-guidance-distance';this.note.className='world-guidance-note';
  copy.append(this.label,this.distance,this.note);this.element.append(this.glyph,copy);viewport.append(this.element);
  this.resize=new ResizeObserver(()=>{this.measuredAt=-Infinity;});this.resize.observe(viewport);
  if(this.canvas)this.resize.observe(this.canvas);
 }

 set(target:GuidanceTarget|null){
  if(target&&(!Number.isFinite(target.x)||!Number.isFinite(target.y)))target=null;
  if(target?.x!==this.target?.x||target?.y!==this.target?.y||target?.height!==this.target?.height)this.checkedAt=-Infinity;
  this.target=target?{...target}:null;
  if(!target)this.hide();
  else if(this.label.textContent!==target.label)this.label.textContent=translateText(target.label);
 }
 hide(){this.element.hidden=true;}

 update(camera:THREE.PerspectiveCamera,roots:THREE.Object3D[],time:number,aboard:boolean){
  const target=this.target;
  if(!target){this.hide();return;}
  if(time-this.measuredAt>250)this.measure(time);
  if(this.width<64||this.height<64){this.hide();return;}
  this.point.set(target.x,target.height??.65,target.y);
  this.relative.copy(this.point).applyMatrix4(camera.matrixWorldInverse);
  this.projected.copy(this.point).project(camera);
  const distance=Math.hypot(target.x-camera.position.x,target.y-camera.position.z);
  const facing=this.relative.z<-.035;
  const onscreen=facing&&Math.abs(this.projected.x)<.94&&Math.abs(this.projected.y)<.9;
  // Ray casting at six Hz is sufficient for this advisory label. It stays
  // independent of interaction picking and does not rebuild any scene mesh.
  if(onscreen&&time-this.checkedAt>160){
   this.checkedAt=time;
   this.direction.copy(this.point).sub(camera.position);
   const length=this.direction.length();
   this.raycaster.set(camera.position,this.direction.normalize());
   this.raycaster.near=.12;this.raycaster.far=Math.max(.12,length-.42);
   roots.forEach(root=>root.updateMatrixWorld(true));
   this.blocked=length>.54&&this.raycaster.intersectObjects(roots,true).some(hit=>{
    for(let object:THREE.Object3D|null=hit.object;object;object=object.parent)if(!object.visible||object.userData.guidanceOccluder===false)return false;
    return true;
   });
  }
  let edge=!onscreen||this.blocked;
  const state=onscreen&&this.blocked?'occluded':edge?'edge':'visible';
  if(this.element.dataset.state!==state)this.element.dataset.state=state;
  const metres=`${Math.max(0,Math.round(distance*3))} 米`;
  if(this.distance.textContent!==metres)this.distance.textContent=translateText(metres);
  const bearing=target.waypoint?'路标方位':'目标方位';
  const note=aboard?'目的地方位，注意绕礁':state==='occluded'?`${bearing} · 被遮挡`:!facing?`${bearing} · 在身后`:edge?bearing:target.waypoint?'下一路标':'目标位置';
  if(this.note.textContent!==note)this.note.textContent=translateText(note);
  // Projecting points behind a camera reverses the screen coordinates. Use
  // camera-space bearing instead so turning left/right always makes sense.
  let dx=this.relative.x/(Math.max(.1,Math.abs(this.relative.z))*camera.aspect),dy=-this.relative.y/Math.max(.1,Math.abs(this.relative.z));
  if(!facing){dx=this.relative.x<-.01?-1:1;dy=.15;}
  if(Math.hypot(dx,dy)<.025){dx=0;dy=-1;}
  const arrowAngle=Math.atan2(dy,dx)*180/Math.PI+90;
  this.glyph.style.setProperty('--guidance-angle',`${arrowAngle.toFixed(1)}deg`);
  // The guide owns the explanation. Every scene marker is just a bearing,
  // name and distance; even a short scene row can keep its horizon clear.
  let compact=this.width<WIDTH+GAP*2?'arrow':'bearing';
  if(compact==='arrow'){edge=true;this.element.dataset.state=state==='occluded'?state:'edge';}
  const markerWidth=compact==='arrow'?28:WIDTH,markerHeight=compact==='arrow'?28:HEIGHT;
  const locate=(width:number,height:number,atEdge:boolean)=>{
   const bounds={left:width/2+GAP,right:this.width-width/2-GAP,top:height/2+GAP,bottom:this.height-height/2-GAP};
   let desired:Point;
   if(atEdge){
    const scale=Math.min((this.width/2-width/2-GAP)/Math.max(.001,Math.abs(dx)),(this.height/2-height/2-GAP)/Math.max(.001,Math.abs(dy)));
    desired={x:this.width/2+dx*scale,y:this.height/2+dy*scale};
   }else desired={x:(this.projected.x+1)*this.width/2,y:(1-this.projected.y)*this.height/2-height/2-20};
   desired={x:clamp(desired.x,bounds.left,bounds.right),y:clamp(desired.y,bounds.top,bounds.bottom)};
   return this.place(desired,atEdge,bounds,width,height);
  };
  let placed=locate(markerWidth,markerHeight,edge);
  const projectedLabel={x:(this.projected.x+1)*this.width/2,y:(1-this.projected.y)*this.height/2-markerHeight/2-20};
  // If an overlapping chart pushes an in-view label far from its object,
  // move it to the scene edge instead of implying a false object position.
  if(!edge&&Math.hypot(placed.point.x-projectedLabel.x,placed.point.y-projectedLabel.y)>84){
   edge=true;placed=locate(markerWidth,markerHeight,true);this.element.dataset.state='edge';
   this.note.textContent=translateText(aboard?'目的地方位，注意绕礁':bearing);
  }
  // A phone with a chart and interaction bar open can leave very little room.
  // Keep a small bearing instead of covering an action button or the reticle.
  if(placed.overlap>0){compact='arrow';placed=locate(28,28,true);this.element.dataset.state=state==='occluded'?state:'edge';}
  if(placed.overlap>0){this.hide();return;}
  this.element.dataset.size=compact;
  this.element.style.left=`${(this.offsetX+placed.point.x).toFixed(1)}px`;this.element.style.top=`${(this.offsetY+placed.point.y).toFixed(1)}px`;
  this.element.hidden=false;
 }

 private measure(time:number){
  this.measuredAt=time;
  const view=this.viewport.getBoundingClientRect(),scene=(this.canvas??this.viewport).getBoundingClientRect();
  this.width=scene.width;this.height=scene.height;
  // Absolute marker positions belong to the viewport's padding box, while
  // projection and avoidance belong only to the canvas inside its grid row.
  this.offsetX=scene.left-view.left-this.viewport.clientLeft+this.viewport.scrollLeft;
  this.offsetY=scene.top-view.top-this.viewport.clientTop+this.viewport.scrollTop;
  this.reserved=[];
  for(const element of this.viewport.querySelectorAll<HTMLElement>(obstacles)){
   const r=element.getBoundingClientRect();
   if(!r.width||!r.height||getComputedStyle(element).visibility==='hidden')continue;
   const reserved={left:r.left-scene.left-GAP,top:r.top-scene.top-GAP,right:r.right-scene.left+GAP,bottom:r.bottom-scene.top+GAP};
   if(reserved.right<=0||reserved.left>=this.width||reserved.bottom<=0||reserved.top>=this.height)continue;
   this.reserved.push({left:Math.max(0,reserved.left),top:Math.max(0,reserved.top),right:Math.min(this.width,reserved.right),bottom:Math.min(this.height,reserved.bottom)});
  }
  // Keep the aiming point and its immediate surroundings entirely clear.
  this.reserved.push({left:this.width/2-34,right:this.width/2+34,top:this.height/2-27,bottom:this.height/2+27});
 }

 private place(desired:Point,edge:boolean,bounds:Rect,width:number,height:number):{point:Point;overlap:number}{
  const candidates:Point[]=[desired];
  for(const r of this.reserved){
   candidates.push({x:desired.x,y:r.top-height/2},{x:desired.x,y:r.bottom+height/2},{x:r.left-width/2,y:desired.y},{x:r.right+width/2,y:desired.y});
  }
  for(let x=bounds.left;x<=bounds.right+1;x+=32)candidates.push({x,y:bounds.top},{x,y:bounds.bottom});
  for(let y=bounds.top;y<=bounds.bottom+1;y+=28)candidates.push({x:bounds.left,y},{x:bounds.right,y});
  let best=desired,bestScore=Infinity,bestOverlap=Infinity;
  for(const point of candidates){
   const p={x:clamp(point.x,bounds.left,bounds.right),y:clamp(point.y,bounds.top,bounds.bottom)};
   const rect={left:p.x-width/2,right:p.x+width/2,top:p.y-height/2,bottom:p.y+height/2};
   const overlap=this.reserved.reduce((sum,r)=>sum+Math.max(0,Math.min(rect.right,r.right)-Math.max(rect.left,r.left))*Math.max(0,Math.min(rect.bottom,r.bottom)-Math.max(rect.top,r.top)),0);
   const edgeDistance=Math.min(p.x-bounds.left,bounds.right-p.x,p.y-bounds.top,bounds.bottom-p.y);
   const score=overlap*10000+Math.hypot(p.x-desired.x,p.y-desired.y)+(edge?edgeDistance*2:0);
   if(score<bestScore){bestScore=score;best=p;bestOverlap=overlap;}
  }
  return {point:best,overlap:bestOverlap};
 }
 destroy(){this.resize.disconnect();this.element.remove();}
}
