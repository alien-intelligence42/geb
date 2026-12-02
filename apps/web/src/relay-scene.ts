import * as THREE from 'three';
import type { Entity } from './types';
import type { NativePreview } from './native-preview';
import { echoColors } from './field-notes';

export const RELAY_BRIDGES=[[[6,9],[7,9]],[[9,4],[10,4]]] as const;
const EDGES=[
 {name:'north',dx:0,dz:-1}, {name:'east',dx:1,dz:0},
 {name:'south',dx:0,dz:1}, {name:'west',dx:-1,dz:0},
] as const;

/** Guard only a real water/blocked boundary, including corners and landings. */
export function bridgeBoundaryEdges(tiles:readonly (readonly number[])[],x:number,z:number){
 return tiles[z]?.[x]===3?EDGES.filter(edge=>tiles[z+edge.dz]?.[x+edge.dx]!==3):[];
}

type Indicator={material:THREE.MeshStandardMaterial;base:number};
type BridgeLamp={group:THREE.Group;indicator:THREE.MeshStandardMaterial};
type PreviewBinding={model:THREE.Group;screen:THREE.Mesh<THREE.PlaneGeometry,THREE.MeshBasicMaterial>;fallback:THREE.Object3D[]};
type PreviewTexture={signature:string;texture:THREE.DataTexture;preview:NativePreview};
const nativePalette=echoColors.map(hex=>{
 const value=Number.parseInt(hex.slice(1),16);return [value>>>16,(value>>>8)&255,value&255];
});

/** Small physical lamp fittings and presentation only; no game state changes. */
export class RelayScene {
 readonly group=new THREE.Group();
 private gates=new Map<number,Indicator[]>();
 private previewBindings=new Map<number,PreviewBinding>();
 private previewTextures=new Map<number,PreviewTexture>();
 private lamps:BridgeLamp[][]=[];
 private recovered=new Set<number>();
 private shown=new Set<number>();
 private pulses=new Map<number,number>();
 private runId='';
 private geometry=new THREE.CylinderGeometry(.052,.052,.025,10);
 private glassGeometry=new THREE.CylinderGeometry(.037,.037,.017,12);
 private housing=new THREE.MeshStandardMaterial({color:'#536762',metalness:.55,roughness:.58});

 constructor(){
  this.group.name='relay-bridge-lamps';
  this.group.userData.recoveryPresenting=[];
  for(let bridge=0;bridge<RELAY_BRIDGES.length;bridge++){
   const lamps:BridgeLamp[]=[];
   for(let index=0;index<4;index++){
    const group=new THREE.Group();group.name=`bridge-${bridge}-lamp-${index}`;group.visible=false;
    const casing=new THREE.Mesh(this.geometry,this.housing);
    const indicator=new THREE.MeshStandardMaterial({color:'#e3d6ad',emissive:'#efcf8d',emissiveIntensity:.65,roughness:.28,metalness:0});
    const glass=new THREE.Mesh(this.glassGeometry,indicator);glass.position.y=.019;
    group.add(casing,glass);this.group.add(group);lamps.push({group,indicator});
   }
   this.lamps.push(lamps);
  }
  // These tiny caps sit on existing rails and never intercept interaction rays.
  this.group.traverse(object=>{object.raycast=()=>{};});
 }

 clearGateReferences(){
  this.gates.clear();
  // Detach borrowed textures before the parent disposes its model materials.
  // The same cached frame can then be attached to rebuilt relay geometry.
  for(const binding of this.previewBindings.values())binding.screen.material.map=null;
  this.previewBindings.clear();
 }

 setNativePreviews(frames:ReadonlyMap<number,NativePreview>){
  const keep=new Set<number>();
  for(const [index,preview] of frames){
   if(!Number.isInteger(index)||index<0||index>2||preview.frame.length!==64||preview.frame.some(row=>row.length!==64||row.some(value=>!Number.isInteger(value)||value<0||value>=nativePalette.length)))continue;
   keep.add(index);
   const signature=`${preview.gameId}:${preview.source}:${preview.actions}:${preview.frame.map(row=>row.join(',')).join(';')}`;
   const previous=this.previewTextures.get(index);if(previous?.signature===signature)continue;
   const pixels=new Uint8Array(64*64*4);
   for(let y=0;y<64;y++)for(let x=0;x<64;x++){
    // DataTexture rows start at the bottom; native frame row zero is the top.
    const color=nativePalette[preview.frame[63-y][x]],offset=(y*64+x)*4;
    pixels.set(color,offset);pixels[offset+3]=255;
   }
   const texture=new THREE.DataTexture(pixels,64,64,THREE.RGBAFormat);
   texture.name=`native-${preview.gameId}-${preview.source}-${preview.actions}`;
   texture.colorSpace=THREE.SRGBColorSpace;texture.magFilter=texture.minFilter=THREE.NearestFilter;
   texture.generateMipmaps=false;texture.needsUpdate=true;
   this.previewTextures.set(index,{signature,texture,preview});this.applyPreview(index);
   previous?.texture.dispose();
  }
  for(const [index,cached] of this.previewTextures){
   if(keep.has(index))continue;
   this.previewTextures.delete(index);this.applyPreview(index);cached.texture.dispose();
  }
 }

 private applyPreview(index:number){
  const binding=this.previewBindings.get(index);if(!binding)return;
  const cached=this.previewTextures.get(index),material=binding.screen.material;
  const hadMap=!!material.map;material.map=cached?.texture??null;
  if(hadMap!==!!material.map)material.needsUpdate=true;
  binding.screen.visible=!!cached;binding.fallback.forEach(object=>{object.visible=!cached;});
  if(cached){const {gameId,source,actions}=cached.preview;binding.model.userData.nativePreview={gameId,source,actions,width:64,height:64};}
  else delete binding.model.userData.nativePreview;
 }

 attachGate(entity:Entity,model:THREE.Group){
  const index=Number(entity.id.split('-').at(-1));if(!Number.isInteger(index)||index<0||index>2)return;
  const indicators:Indicator[]=[],seen=new Set<THREE.MeshStandardMaterial>();
  model.traverse(object=>{
   if(!(object instanceof THREE.Mesh)||!object.userData.recoveryIndicator)return;
   for(const material of Array.isArray(object.material)?object.material:[object.material]){
    if(material instanceof THREE.MeshStandardMaterial&&!seen.has(material)){
     seen.add(material);indicators.push({material,base:material.emissiveIntensity});
    }
   }
  });
  this.gates.set(index,indicators);
  const screen=model.getObjectByName('relay-native-preview');
  if(model.userData.relay?.state!=='locked'&&screen instanceof THREE.Mesh&&screen.material instanceof THREE.MeshBasicMaterial){
   const fallback:THREE.Object3D[]=[];model.traverse(object=>{if(object.userData.nativePreviewFallback)fallback.push(object);});
   this.previewBindings.set(index,{model,screen:screen as PreviewBinding['screen'],fallback});this.applyPreview(index);
  }
 }

 set(runId:string,entities:readonly Entity[],tiles:readonly (readonly number[])[]){
  if(runId!==this.runId){this.runId=runId;this.shown.clear();this.pulses.clear();}
  this.recovered=new Set(entities.filter(entity=>entity.kind==='gate'&&entity.completed).map(entity=>Number(entity.id.split('-').at(-1))));
  const geometry:{index:number;traversable:boolean;lamps:{x:number;z:number;edge:string}[]}[]=[];
  RELAY_BRIDGES.forEach((cells,index)=>{
   const traversable=cells.every(([x,z])=>tiles[z]?.[x]===3),positions:{x:number;z:number;edge:string}[]=[];
   if(traversable){
    for(const [x,z] of cells){
     const edges=bridgeBoundaryEdges(tiles,x,z);
     const side=edges.find(edge=>edge.name===(index===0?'south':'north'))??edges[0];
     if(!side)continue;
     for(const offset of [-.3,.3])positions.push({x:x+side.dx*.45-side.dz*offset,z:z+side.dz*.45+side.dx*offset,edge:side.name});
    }
    positions.sort((a,b)=>a.x-b.x||a.z-b.z);
   }
   this.lamps[index].forEach((lamp,i)=>{
    const position=positions[i];lamp.group.visible=!!position;
    if(position)lamp.group.position.set(position.x,.17,position.z);
    lamp.indicator.emissiveIntensity=this.recovered.has(index)?.65:0;
   });
   geometry.push({index,traversable,lamps:positions});
  });
  // Metadata describes the actual render geometry, not an alternate state API.
  this.group.userData.bridges=geometry;
  for(const index of this.pulses.keys())if(!this.recovered.has(index))this.pulses.delete(index);
 }

 presentRecovery(index:number,reduced:boolean){
  if(!Number.isInteger(index)||index<0||index>2||!this.recovered.has(index)||this.shown.has(index))return;
  this.shown.add(index);
  // Saved progress is always steady. Reduced motion uses that same clear state.
  if(!reduced)this.pulses.set(index,0);
  this.group.userData.recoveryPresenting=[...this.pulses.keys()];
 }

 update(dt:number,reduced:boolean){
  for(const indicators of this.gates.values())for(const indicator of indicators)indicator.material.emissiveIntensity=indicator.base;
  this.lamps.forEach((lamps,index)=>lamps.forEach(lamp=>{lamp.indicator.emissiveIntensity=this.recovered.has(index)?.65:0;}));
  if(reduced)this.pulses.clear();
  for(const [index,elapsed] of this.pulses){
   const time=elapsed+Math.min(dt,.1);
   if(time>=2.5){this.pulses.delete(index);continue;}
   this.pulses.set(index,time);
   const envelope=(start:number,duration:number)=>{
    const progress=(time-start)/duration;return progress>0&&progress<1?Math.sin(progress*Math.PI)**2:0;
   };
   const pulse=envelope(0,1.25);
   for(const indicator of this.gates.get(index)??[])indicator.material.emissiveIntensity=indicator.base+pulse*2.2;
   // There are exactly two bridges. The third native signal pulses its station.
   this.lamps[index]?.forEach((lamp,i)=>{if(lamp.group.visible)lamp.indicator.emissiveIntensity=.65+envelope(.32+i*.27,1.1)*2.8;});
  }
  this.group.userData.recoveryPresenting=[...this.pulses.keys()];
 }

 dispose(){
  this.clearGateReferences();this.pulses.clear();this.recovered.clear();this.shown.clear();
  this.previewTextures.forEach(cached=>cached.texture.dispose());this.previewTextures.clear();
  this.geometry.dispose();this.glassGeometry.dispose();this.housing.dispose();
  this.lamps.flat().forEach(lamp=>lamp.indicator.dispose());this.lamps=[];
  this.group.clear();this.group.removeFromParent();
  // Gate materials and shared photography remain owned by the parent scene.
 }
}
