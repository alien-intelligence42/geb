import { translateText } from './i18n';
import * as THREE from 'three';
import type { Entity, OpticsState } from './types';
import {createLakeMaterial,isSharedLakeTexture} from './lake-materials';

const HEIGHT=.69;
const MIRRORS=[[4,4],[4,1],[1,1]] as const;
const NORMALS=[[1,-1],[1,1],[-1,1],[-1,-1]] as const;
const BEAM='#f4d990', BRASS='#a78951', STEEL='#53656a';
export const isOpticsEntity=(e:Entity)=>['light_source','mirror','light_receiver'].includes(e.kind);

function material(color:string,metalness=.4,roughness=.65){
 return createLakeMaterial('metal',{color:new THREE.Color(color).lerp(new THREE.Color('#ffffff'),.14),metalness,roughness});
}
function addMesh(parent:THREE.Object3D,geometry:THREE.BufferGeometry,mat:THREE.Material,x=0,y=0,z=0){
 const m=new THREE.Mesh(geometry,mat);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;parent.add(m);return m;
}
function box(parent:THREE.Object3D,size:[number,number,number],mat:THREE.Material,x=0,y=0,z=0){return addMesh(parent,new THREE.BoxGeometry(...size),mat,x,y,z);}
function cylinder(parent:THREE.Object3D,r:number,h:number,mat:THREE.Material,x=0,y=0,z=0){return addMesh(parent,new THREE.CylinderGeometry(r,r,h,20),mat,x,y,z);}
function sign(parent:THREE.Object3D,text:string,width:number,height:number,x:number,y:number,z:number,reverse=false,color='#ede5cb'){
 const canvas=document.createElement('canvas');canvas.width=512;canvas.height=128;
 const ctx=canvas.getContext('2d')!;ctx.fillStyle='#203339';ctx.fillRect(0,0,512,128);
 ctx.strokeStyle='#8c967e';ctx.lineWidth=3;ctx.strokeRect(6,6,500,116);
 ctx.fillStyle=color;ctx.font='600 55px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(translateText(text),256,66,480);
 const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
 const result=addMesh(parent,new THREE.PlaneGeometry(width,height),new THREE.MeshStandardMaterial({map:texture,roughness:.85,emissiveMap:texture,emissive:'#ffffff',emissiveIntensity:.12}),x,y,z);
 if(reverse)result.rotation.y=Math.PI;return result;
}
function clear(root:THREE.Object3D){
 const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>(),textures=new Set<THREE.Texture>();
 root.traverse(o=>{if(o instanceof THREE.Mesh){geometries.add(o.geometry);for(const m of Array.isArray(o.material)?o.material:[o.material]){materials.add(m);for(const value of Object.values(m))if(value instanceof THREE.Texture)textures.add(value);}}});
 geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());textures.forEach(t=>{if(!isSharedLakeTexture(t))t.dispose();});root.clear();
}
function ghost(o:THREE.Object3D){o.traverse(child=>{child.raycast=()=>{};});}

/** The renderer receives complete ray segments from Rust. It never solves or awards a puzzle. */
export class OpticsScene {
 readonly group=new THREE.Group();
 private beamGroup=new THREE.Group();
 private mirrorHeads:THREE.Group[]=[];
 private angles:number[]=[];
 private mirrorIndicators:THREE.MeshStandardMaterial[]=[];
 private sourceIndicator=new THREE.MeshStandardMaterial({color:'#453a25',emissive:BEAM,emissiveIntensity:0});
 private sourceLever:THREE.Group;
 private receiverGlass=new THREE.MeshStandardMaterial({color:'#324d52',metalness:.2,roughness:.25,emissive:BEAM,emissiveIntensity:0});
 private receiverLight=new THREE.PointLight('#ffd59a',0,5,2);
 private sourceLight=new THREE.PointLight('#f8db99',0,2,2);
 private lakeGlow:THREE.Group;
 private state:OpticsState|null=null;
 private signature='';
 private rays:{line:THREE.Line3;materials:THREE.MeshBasicMaterial[]}[]=[];
 private nearest=new THREE.Vector3();

 constructor(){
  this.group.name='dock-optics';
  this.sourceLever=this.createSource();
  MIRRORS.forEach(([x,z],i)=>this.createMirror(x,z,i));
  this.lakeGlow=this.createReceiver();
  this.group.add(this.beamGroup);
  this.createPierDetails();
 }

 private entityGroup(id:string,name:string,x:number,z:number){
  const group=new THREE.Group();group.position.set(x,0,z);group.userData.hit={kind:'entity',id,name};this.group.add(group);return group;
 }
 private createSource(){
  const group=this.entityGroup('lamp-source','渡口探照灯 · 电源',1,4),body=material('#30474b'),trim=material(BRASS,.65,.4),dark=material('#17282b');
  box(group,[.78,.075,.68],createLakeMaterial('concrete',{color:'#dfdfd4',roughness:.92}),0,.04,0);
  for(const x of [-.25,.25])for(const z of [-.2,.2])cylinder(group,.035,.19,trim,x,.15,z);
  box(group,[.56,.29,.4],body,0,.36,0);
  for(const z of [-.1,0,.1])box(group,[.006,.13,.04],dark,-.285,.37,z);
  box(group,[.34,.16,.30],body,0,.6,0);
  const barrel=cylinder(group,.125,.32,trim,.24,HEIGHT,0);barrel.rotation.z=Math.PI/2;
  const lens=cylinder(group,.103,.018,this.sourceIndicator,.407,HEIGHT,0);lens.rotation.z=Math.PI/2;
  for(const z of [-.16,.16])box(group,[.06,.12,.035],trim,0,.78,z);
  box(group,[.06,.035,.35],trim,0,.84,0);
  sign(group,'电源 / LIGHT',.45,.11,0,.38,.207);
  const lever=new THREE.Group();lever.position.set(-.16,.57,.19);group.add(lever);
  cylinder(lever,.013,.16,trim,0,.08,0);cylinder(lever,.03,.06,material('#b86e43'),0,.17,0);
  this.sourceLight.position.set(.45,HEIGHT,0);group.add(this.sourceLight);
  return lever;
 }
 private createMirror(x:number,z:number,index:number){
  const group=this.entityGroup(`mirror-${index}`,`转镜 ${String(index+1).padStart(2,'0')}`,x,z),steel=material(STEEL),brass=material(BRASS,.6,.4),dark=new THREE.MeshStandardMaterial({color:'#1a292d',metalness:0,roughness:.96});
  // The whole occupied cell reads as a substantial pedestal instead of a thin invisible blocker.
  box(group,[.78,.065,.78],createLakeMaterial('concrete',{color:'#e4e3d8',roughness:.94}),0,.035,0);
  for(const dx of [-.32,.32])for(const dz of [-.32,.32])cylinder(group,.025,.012,brass,dx,.074,dz);
  cylinder(group,.23,.08,dark,0,.11,0);cylinder(group,.18,.07,brass,0,.175,0);
  cylinder(group,.055,.29,steel,0,.32,0);
  const number=String(index+1).padStart(2,'0');
  sign(group,number,.19,.10,0,.19,.236);sign(group,number,.19,.10,0,.19,-.236,true);
  const head=new THREE.Group();head.position.y=HEIGHT;group.add(head);this.mirrorHeads.push(head);
  box(head,[.60,.47,.05],dark);
  // The pale face and the black back remain visibly different at every rotation.
  const faceTexture=document.createElement('canvas');faceTexture.width=faceTexture.height=256;
  const ctx=faceTexture.getContext('2d')!,reflection=ctx.createLinearGradient(0,0,190,256);
  reflection.addColorStop(0,'#547e85');reflection.addColorStop(.35,'#d1e6e5');reflection.addColorStop(.5,'#eff5df');reflection.addColorStop(.53,'#80adb6');reflection.addColorStop(1,'#315962');
  ctx.fillStyle=reflection;ctx.fillRect(0,0,256,256);ctx.fillStyle='#eff7ec77';ctx.beginPath();ctx.moveTo(160,0);ctx.lineTo(210,0);ctx.lineTo(70,256);ctx.lineTo(20,256);ctx.fill();
  const texture=new THREE.CanvasTexture(faceTexture);texture.colorSpace=THREE.SRGBColorSpace;
  addMesh(head,new THREE.PlaneGeometry(.52,.39),new THREE.MeshStandardMaterial({map:texture,roughness:.15,metalness:.45,emissive:'#8db9be',emissiveIntensity:.11}),0,0,.028);
  sign(head,'背面 · 不反光',.48,.115,0,0,-.029,true,'#c2a776');
  for(const dx of [-.30,.30])box(head,[.028,.49,.075],brass,dx,0,0);
  for(const dy of [-.235,.235])box(head,[.62,.025,.075],brass,0,dy,0);
  // A visible axle and handwheel invite rotation; the head rotates around the vertical axis.
  box(head,[.74,.035,.04],steel,0,-.06,0);
  const wheel=addMesh(head,new THREE.TorusGeometry(.10,.014,6,20),brass,.39,-.06,0);wheel.rotation.y=Math.PI/2;
  for(const angle of [0,Math.PI/3,Math.PI*2/3]){const spoke=box(head,[.018,.18,.012],brass,.39,-.06,0);spoke.rotation.x=angle;}
  for(const angle of [0,Math.PI/2,Math.PI,Math.PI*1.5]){
   const tick=box(group,[.018,.006,.07],brass,Math.sin(angle)*.29,.074,Math.cos(angle)*.29);tick.rotation.y=angle;
  }
  const indicator=new THREE.MeshStandardMaterial({color:'#60736d',emissive:'#b9ead9',emissiveIntensity:0});this.mirrorIndicators.push(indicator);
  cylinder(group,.023,.012,indicator,.29,.078,.29);
 }
 private createReceiver(){
  const group=this.entityGroup('dock-lamp','渡口灯 · 感光器',1,3),steel=material('#314950'),brass=material(BRASS),stone=createLakeMaterial('concrete',{color:'#dedfd4',roughness:.92});
  box(group,[.7,.10,.7],stone,0,.05,0);box(group,[.26,.62,.28],steel,0,.40,0);
  const ring=addMesh(group,new THREE.TorusGeometry(.13,.025,8,28),brass,0,HEIGHT,-.16);
  const receptor=addMesh(group,new THREE.CircleGeometry(.11,24),this.receiverGlass,0,HEIGHT,-.163);receptor.rotation.y=Math.PI;
  for(const dx of [-.17,.17])box(group,[.027,1.04,.027],brass,dx,.68,0);
  cylinder(group,.18,.06,brass,0,1.20,0);
  cylinder(group,.13,.25,this.receiverGlass,0,1.36,0);
  for(let y=1.25;y<1.49;y+=.045)cylinder(group,.137,.012,brass,0,y,0);
  for(const angle of [0,Math.PI/2,Math.PI,Math.PI*1.5])box(group,[.015,.28,.015],brass,Math.cos(angle)*.155,1.36,Math.sin(angle)*.155);
  const roof=addMesh(group,new THREE.ConeGeometry(.23,.15,12),steel,0,1.58,0);
  sign(group,'渡口 / PIER',.43,.12,0,.27,.148);
  this.receiverLight.position.set(0,1.38,0);group.add(this.receiverLight);
  const glow=new THREE.Group();group.add(glow);
  const beam=addMesh(glow,new THREE.ConeGeometry(.38,7,32,1,true),new THREE.MeshBasicMaterial({color:'#f8d395',transparent:true,opacity:.055,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide}),-3.5,1.36,0);
  beam.rotation.z=-Math.PI/2;beam.castShadow=false;beam.receiveShadow=false;
  ghost(glow);glow.visible=false;
  return glow;
 }
 private createPierDetails(){
  const steel=material('#465e64'),brass=material('#bc9959'),dark=material('#24373c');
  // Low perimeter rails explain the edges, leaving the approach and new lookout open.
  for(const x of [1,2,3,4,5]){
   cylinder(this.group,.025,.34,steel,x,.17,.54);
   box(this.group,[1,.035,.035],steel,x,.32,.54);
  }
  for(const z of [1,4]){
   cylinder(this.group,.025,.34,steel,.54,.17,z);
   box(this.group,[.035,.035,.9],steel,.54,.32,z);
  }
  // The approach sign faces arrivals from camp; no controls are hidden in it.
  const signGroup=new THREE.Group();signGroup.position.set(5.30,0,4.65);this.group.add(signGroup);
  cylinder(signGroup,.025,.67,steel,0,.33,0);sign(signGroup,'渡口灯站 ↑',.58,.15,0,.65,.02);
  for(const z of [4.65,5.15,5.65]){
   const strip=box(this.group,[.11,.006,.07],brass,5.25,.013,z);strip.rotation.y=-Math.PI/4;
  }
  // A cable and four quarter-turn marks ground the equipment in a working pier.
  box(this.group,[.028,.012,.58],dark,1,.012,4.33);
 }
 set(state:OpticsState,entities:Entity[]){
  this.group.visible=true;
  for(const child of this.group.children){const id=child.userData.hit?.id;const entity=id?entities.find(e=>e.id===id):null;if(entity)child.userData.hit.name=entity.name;}
  this.state=state;
  state.mirrors.forEach((orientation,i)=>{const [x,z]=NORMALS[orientation]??NORMALS[0],target=Math.atan2(x,z);this.angles[i]=target;if(!this.signature)this.mirrorHeads[i].rotation.y=target;});
  const signature=JSON.stringify([state.powered,state.mirrors,state.segments,state.hit,state.lit]);
  if(signature===this.signature)return false;
  this.signature=signature;
  this.sourceIndicator.color.set(state.powered?BEAM:'#453a25');this.sourceIndicator.emissiveIntensity=state.powered?2:0;
  this.sourceLight.intensity=state.powered?.55:0;
  this.sourceLever.rotation.z=state.powered?-.55:.55;
  this.receiverGlass.color.set(state.lit?'#ffe8b5':'#324d52');this.receiverGlass.emissiveIntensity=state.lit?2.6:0;
  this.lakeGlow.visible=state.lit;
  this.mirrorIndicators.forEach((m,i)=>{const [x,y]=MIRRORS[i],reached=state.segments.some(s=>s.to.x===x&&s.to.y===y);m.emissiveIntensity=reached?state.hit===`mirror-${i}`?.35:1.8:0;m.emissive.set(state.hit===`mirror-${i}`?'#d78d4b':'#b9ead9');});
  clear(this.beamGroup);
  this.rays=[];
  for(const segment of state.segments){
   const start=new THREE.Vector3(segment.from.x,HEIGHT,segment.from.y),end=new THREE.Vector3(segment.to.x,HEIGHT,segment.to.y),delta=end.clone().sub(start),length=delta.length();if(!length)continue;
   const ray={line:new THREE.Line3(start,end),materials:[] as THREE.MeshBasicMaterial[]};this.rays.push(ray);
   // Keep the halo above the camera, so walking beneath a ray cannot fill the view with it.
   for(const [radius,opacity] of [[.006,.92],[.020,.10],[.038,.025]]){
    const mat=new THREE.MeshBasicMaterial({color:BEAM,transparent:true,opacity,depthWrite:false,blending:THREE.AdditiveBlending});
    mat.userData.baseOpacity=opacity;ray.materials.push(mat);
    const beam=addMesh(this.beamGroup,new THREE.CylinderGeometry(radius,radius,length,10,1,true),mat);
    beam.position.copy(start).add(end).multiplyScalar(.5);beam.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize());beam.castShadow=false;beam.receiveShadow=false;
   }
   const spot=addMesh(this.beamGroup,new THREE.SphereGeometry(.045,10,8),new THREE.MeshBasicMaterial({color:'#fff4c9',transparent:true,opacity:.9}),end.x,HEIGHT,end.z);spot.castShadow=false;
   const footGlow=addMesh(this.beamGroup,new THREE.PlaneGeometry(.12,length),new THREE.MeshBasicMaterial({color:BEAM,transparent:true,opacity:.05,depthWrite:false,blending:THREE.AdditiveBlending}));
   footGlow.rotation.x=-Math.PI/2;footGlow.rotation.z=Math.atan2(delta.x,delta.z);footGlow.position.copy(start).add(end).multiplyScalar(.5);footGlow.position.y=.011;footGlow.castShadow=false;
  }
  ghost(this.beamGroup);
  return true;
 }
 update(dt:number,reduced:boolean,camera?:THREE.Vector3){
  if(!this.state)return false;
  let moving=false,geometryChanged=false;
  this.mirrorHeads.forEach((head,i)=>{const delta=Math.atan2(Math.sin(this.angles[i]-head.rotation.y),Math.cos(this.angles[i]-head.rotation.y));if(Math.abs(delta)>1e-7)geometryChanged=true;head.rotation.y+=reduced||Math.abs(delta)<.001?delta:delta*Math.min(1,dt*18);if(Math.abs(delta)>.04)moving=true;});
  // New rays appear when the mirror has reached its new angle, not through a moving plate.
  this.beamGroup.visible=!moving;
  if(camera)for(const ray of this.rays){
   ray.line.closestPointToPoint(camera,true,this.nearest);
   const visibility=THREE.MathUtils.smoothstep(camera.distanceTo(this.nearest),.06,.25);
   for(const mat of ray.materials)mat.opacity=mat.userData.baseOpacity*visibility;
  }
  const target=this.state.lit?4.5:0;this.receiverLight.intensity+=reduced?target-this.receiverLight.intensity:(target-this.receiverLight.intensity)*Math.min(1,dt*8);
  return geometryChanged;
 }
 dispose(){clear(this.group);this.group.removeFromParent();}
}
