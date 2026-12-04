import { translateText } from './i18n';
import * as THREE from 'three';
import type { FerryNavigation, FerryState } from './ferry-types';
import type { Position } from './types';
import {createLakeMaterial,isSharedLakeTexture} from './lake-materials';

type Pose=Position&{heading:number};
const WATER=-.24;
function metal(color:string){return createLakeMaterial('metal',{color:new THREE.Color(color).lerp(new THREE.Color('#ffffff'),.12),metalness:.35,roughness:.72});}
function mesh(parent:THREE.Object3D,geometry:THREE.BufferGeometry,material:THREE.Material,x=0,y=0,z=0){
 const result=new THREE.Mesh(geometry,material);result.position.set(x,y,z);result.receiveShadow=true;parent.add(result);return result;
}
function box(parent:THREE.Object3D,size:[number,number,number],material:THREE.Material,x=0,y=0,z=0){return mesh(parent,new THREE.BoxGeometry(...size),material,x,y,z);}
function rod(parent:THREE.Object3D,a:THREE.Vector3,b:THREE.Vector3,r:number,material:THREE.Material){
 const delta=b.clone().sub(a),result=mesh(parent,new THREE.CylinderGeometry(r,r,delta.length(),8),material);
 result.position.copy(a).add(b).multiplyScalar(.5);result.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize());return result;
}
function label(parent:THREE.Object3D,text:string,width:number,height:number,x:number,y:number,z:number){
 const canvas=document.createElement('canvas');canvas.width=512;canvas.height=128;const ctx=canvas.getContext('2d')!;
 ctx.fillStyle='#2d4545';ctx.fillRect(0,0,512,128);ctx.fillStyle='#e8dec0';ctx.font='600 52px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(translateText(text),256,64,490);
 const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;
 return mesh(parent,new THREE.PlaneGeometry(width,height),new THREE.MeshStandardMaterial({map,roughness:.8,emissiveMap:map,emissive:'#ffffff',emissiveIntensity:.12}),x,y,z);
}
function glow(parent:THREE.Object3D,color:string,size:number,x:number,y:number,z:number){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=64;const ctx=canvas.getContext('2d')!,gradient=ctx.createRadialGradient(32,32,1,32,32,32);
 gradient.addColorStop(0,'#ffffffff');gradient.addColorStop(.12,'#ffffffbb');gradient.addColorStop(.45,'#ffffff25');gradient.addColorStop(1,'#ffffff00');ctx.fillStyle=gradient;ctx.fillRect(0,0,64,64);
 const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;
 const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map,color,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,fog:false}));sprite.position.set(x,y,z);sprite.scale.setScalar(size);sprite.raycast=()=>{};parent.add(sprite);return sprite;
}
function speedometer(parent:THREE.Object3D){
 // Mount on the console's local top face so the tilted housing cannot bury
 // the dial. The full panel stays inside that face, beside the wheel.
 const panel=new THREE.Group();panel.position.set(-.026,.021,-.018);panel.rotation.x=-Math.PI/2;parent.add(panel);
 const canvas=document.createElement('canvas');canvas.width=192;canvas.height=128;const ctx=canvas.getContext('2d')!;
 ctx.fillStyle='#c3c7b6';ctx.fillRect(0,0,192,128);ctx.fillStyle='#263b3d';ctx.beginPath();ctx.arc(66,64,52,0,Math.PI*2);ctx.fill();
 ctx.strokeStyle='#a9b0a0';ctx.lineWidth=3;ctx.stroke();ctx.strokeStyle='#d9dec8';ctx.fillStyle='#e2e2cb';ctx.font='13px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
 for(let tick=0;tick<=16;tick++){
  const angle=Math.PI*(.75+tick/16*1.5),length=tick%4===0?10:5;
  ctx.beginPath();ctx.moveTo(66+Math.cos(angle)*(45-length),64+Math.sin(angle)*(45-length));ctx.lineTo(66+Math.cos(angle)*45,64+Math.sin(angle)*45);ctx.stroke();
  if(tick%4===0)ctx.fillText(translateText(String(tick/2)),66+Math.cos(angle)*28,64+Math.sin(angle)*28);
 }
 ctx.font='12px sans-serif';ctx.fillText(translateText('节'),66,91);ctx.fillStyle='#3b5050';ctx.font='600 15px sans-serif';ctx.fillText(translateText('艇速'),151,48);ctx.font='10px sans-serif';ctx.fillText(translateText('KNOTS'),151,70);
 ctx.fillStyle='#54816b';ctx.beginPath();ctx.arc(151,91,5,0,Math.PI*2);ctx.fill();
 const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;
 mesh(panel,new THREE.PlaneGeometry(.115,.077),new THREE.MeshStandardMaterial({map,roughness:.66,metalness:.1,emissiveMap:map,emissive:'#ffffff',emissiveIntensity:.10}));
 const needle=new THREE.Group();needle.name='boat-speed-needle';needle.position.set((66/192-.5)*.115,0,.0015);panel.add(needle);
 box(needle,[.0018,.024,.001],new THREE.MeshBasicMaterial({color:'#edc17c'}),0,.010,0);
 mesh(panel,new THREE.CircleGeometry(.003,12),new THREE.MeshBasicMaterial({color:'#c7cfba'}),needle.position.x,0,.003);
 needle.rotation.z=Math.PI*.75;
}
function dispose(group:THREE.Object3D){
 const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>(),textures=new Set<THREE.Texture>();
 group.traverse(o=>{
  if(o instanceof THREE.Mesh){geometries.add(o.geometry);if(o instanceof THREE.InstancedMesh)o.dispose();}
  if(o instanceof THREE.Mesh||o instanceof THREE.Sprite)for(const m of Array.isArray(o.material)?o.material:[o.material]){materials.add(m);for(const value of Object.values(m))if(value instanceof THREE.Texture)textures.add(value);}
 });
 geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());textures.forEach(t=>{if(!isSharedLakeTexture(t))t.dispose();});group.removeFromParent();group.clear();
}

function hull(radius:number,rescue:boolean){
 const group=new THREE.Group(),scale=radius/.45,steel=metal(rescue?'#647b72':'#355b5e'),rail=metal('#a4a18a'),timber=createLakeMaterial('wood',{color:'#e7dfca',roughness:.86},[.15,.6]);
 const outline=[[-.018,-.44],[-.17,-.28],[-.22,.12],[-.17,.38],[.17,.38],[.22,.12],[.17,-.28],[.018,-.44]];
 const positions:number[]=[],uv:number[]=[];
 const perimeter=outline.reduce((length,a,i)=>{const b=outline[(i+1)%outline.length];return length+Math.hypot(b[0]-a[0],b[1]-a[1]);},0);
 let distance=0;
 for(let i=0;i<outline.length;i++){
  const a=outline[i],b=outline[(i+1)%outline.length];
  positions.push(a[0],-.065,a[1],a[0]*.65,-.32,a[1]*.88,b[0]*.65,-.32,b[1]*.88,a[0],-.065,a[1],b[0]*.65,-.32,b[1]*.88,b[0],-.065,b[1]);
  const u=distance/perimeter;distance+=Math.hypot(b[0]-a[0],b[1]-a[1]);const v=distance/perimeter;
  uv.push(u,1,u,0,v,0,u,1,v,0,v,1);
  rod(group,new THREE.Vector3(a[0],-.06,a[1]),new THREE.Vector3(b[0],-.06,b[1]),.012,rail);
 }
 const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geometry.computeVertexNormals();
 const paint=steel.clone();paint.side=THREE.DoubleSide;mesh(group,geometry,paint);
 box(group,[.29,.025,.55],createLakeMaterial('wood',{color:'#ded9c9',roughness:.89},[.38,.55]),0,-.185,.035);
 for(const z of [-.17,.19]){
  const seat=box(group,[.33,.04,.07],timber,0,-.055,z),uv=seat.geometry.getAttribute('uv');
  for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getY(i),uv.getX(i));uv.needsUpdate=true;
 }
 if(!rescue){
  box(group,[.19,.16,.13],steel,.015,.025,-.13);
  // Frequently handled controls retain their dark coating; only their fine
  // roughness comes from the scan, unlike the exposed weathered hull rails.
  const controls=createLakeMaterial('metal',{map:null,color:'#3f4c49',roughness:.62,metalness:.35,normalScale:new THREE.Vector2(.08,.08)});
  const console=box(group,[.17,.035,.14],controls,-.005,.153,-.20);console.rotation.x=.5;
  const axle=new THREE.Group();axle.position.set(.047,.184,-.17);axle.rotation.x=-.4;group.add(axle);
  const wheel=new THREE.Group();wheel.name='helm-wheel';axle.add(wheel);
  mesh(wheel,new THREE.TorusGeometry(.037,.004,8,28),controls);
  for(const angle of [0,Math.PI*2/3,Math.PI*4/3]){
   const spoke=box(wheel,[.0035,.033,.0035],rail,-Math.sin(angle)*.017,Math.cos(angle)*.017,0);spoke.rotation.z=angle;
  }
  mesh(wheel,new THREE.CylinderGeometry(.008,.008,.008,12),rail).rotation.x=Math.PI/2;
  rod(group,new THREE.Vector3(.047,.13,-.15),new THREE.Vector3(.047,.184,-.17),.006,controls);
  speedometer(console);
  // A separate throttle grip and low rubber tread stay below the sight line.
  box(group,[.030,.018,.065],controls,.115,.045,.018);
  rod(group,new THREE.Vector3(.115,.052,.018),new THREE.Vector3(.115,.103,.006),.004,rail);
  box(group,[.038,.012,.013],controls,.115,.103,.006);
  const rubber=new THREE.MeshStandardMaterial({color:'#303b37',roughness:.96});
  box(group,[.16,.008,.18],rubber,.015,-.167,.075);
  const treads=new THREE.InstancedMesh(new THREE.BoxGeometry(.135,.002,.004),rubber,9),matrix=new THREE.Matrix4();
  for(let i=0;i<9;i++){matrix.makeTranslation(.015,-.162,.010+i*.016);treads.setMatrixAt(i,matrix);}treads.receiveShadow=true;group.add(treads);
  box(group,[.10,.16,.08],metal('#2c3c39'),0,-.035,.36);
  const lamp=new THREE.MeshStandardMaterial({color:'#e7c783',emissive:'#e7c783',emissiveIntensity:1.5});mesh(group,new THREE.SphereGeometry(.018,10,8),lamp,0,.02,-.35);
 }else{
  box(group,[.22,.17,.19],createLakeMaterial('wood',{color:'#e1d4b6',roughness:.88}),0,-.015,.06);
  box(group,[.19,.018,.16],timber,0,.08,.06);
  label(group,'测绘队',.20,.065,0,.015,.162);
  rod(group,new THREE.Vector3(.10,-.04,.25),new THREE.Vector3(.10,.69,.25),.009,rail);
  rod(group,new THREE.Vector3(.10,.69,.25),new THREE.Vector3(.27,.78,.22),.007,rail);
  for(const y of [.33,.47,.61])rod(group,new THREE.Vector3(.025,y,.25),new THREE.Vector3(.18,y,.25),.005,rail);
  const lamp=new THREE.MeshStandardMaterial({color:'#d88b60',emissive:'#e48456',emissiveIntensity:2});mesh(group,new THREE.SphereGeometry(.027,10,8),lamp,.10,.71,.25).name='distress-lamp';
  glow(group,'#e89a68',.55,.10,.71,.25).name='distress-glow';
 }
 group.scale.setScalar(scale);return group;
}

function shoal(parent:THREE.Object3D,rock:FerryNavigation['rocks'][number]){
 const positions:number[]=[],colors:number[]=[],uv:number[]=[],indices:number[]=[],color=new THREE.Color(),segments=48,rings=8;
 const levels=[1,.88,.74,.60,.46,.32,.18,.075],wet=new THREE.Color('#737a76'),dry=new THREE.Color('#dce0d9');
 const height=rock.id.includes('west')?1.35:rock.id.includes('east')?.48:.85;
 const vertex=(x:number,z:number,radius:number)=>{
  const nx=(x-rock.x)/rock.r,nz=(z-rock.y)/rock.r,falloff=Math.pow(Math.max(0,1-radius/rock.r),.38);
  const mass=.62*Math.exp(-((nx+.27)**2+(nz-.12)**2)*3.5)+.43*Math.exp(-((nx-.32)**2+(nz+.23)**2)*7.5);
  const strata=Math.floor((1-radius/rock.r)*5)*.026;
  const fracture=Math.sin(nx*8+nz*3+rock.x)*Math.cos(nz*7-nx*2)*.055;
  const y=WATER+.032+falloff*(.06+height*Math.max(.07,mass+fracture)+strata);
  positions.push(x,y,z);uv.push(x-rock.x,z-rock.y);
  color.copy(wet).lerp(dry,THREE.MathUtils.smoothstep(y-WATER,.05,.38));color.multiplyScalar(.96+.04*Math.sin(y*34));colors.push(color.r,color.g,color.b);
 };
 for(let ring=0;ring<rings;ring++)for(let i=0;i<segments;i++){
  const angle=i/segments*Math.PI*2,radius=rock.r*levels[ring]*(ring?1+Math.sin(angle*3+ring*.7+rock.x)*.035:1);
  vertex(rock.x+Math.cos(angle)*radius,rock.y+Math.sin(angle)*radius,radius);
 }
 vertex(rock.x,rock.y,0);const center=rings*segments;
 for(let ring=0;ring<rings;ring++)for(let i=0;i<segments;i++){
  const a=ring*segments+i,b=ring*segments+(i+1)%segments;
  if(ring===rings-1)indices.push(a,center,b);
  else {const c=(ring+1)*segments+(i+1)%segments,d=(ring+1)*segments+i;indices.push(a,c,b,a,d,c);}
 }
 const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geometry.setIndex(indices);geometry.computeVertexNormals();
 const island=mesh(parent,geometry,createLakeMaterial('rock',{vertexColors:true,roughness:.94}));island.castShadow=true;island.name=rock.id;
 // The continuous wet rim marks the exact circular no-go area, including low shoals.
 const foam=mesh(parent,new THREE.RingGeometry(rock.r-.06,rock.r,64),new THREE.MeshBasicMaterial({color:'#bbc9c2',transparent:true,opacity:.24,depthWrite:false}),rock.x,WATER+.034,rock.y);foam.rotation.x=-Math.PI/2;foam.raycast=()=>{};
}

export class FerryScene {
 readonly group=new THREE.Group();
 private boat:THREE.Group;
 private skiff:THREE.Group;
 private rope:THREE.Mesh;
 private homeGlow:THREE.Sprite;
 private distressGlow:THREE.Sprite;
 private distressLamp:THREE.Mesh;
 private helmWheel:THREE.Object3D;
 private speedNeedle:THREE.Object3D;
 private buoyGroups:{group:THREE.Group;x:number;y:number}[]=[];
 private wakes:THREE.Mesh[]=[];
 private state:FerryState|null=null;
 private skiffAt:Pose|null=null;

 constructor(readonly navigation:FerryNavigation){
  this.group.name='ferry-bay';
  for(const rock of navigation.rocks)shoal(this.group,rock);
  // These light floating boundary stakes sit outside the navigable area. The
  // continuous line reads as a shallow-water limit, rather than invisible open water.
  const boundary:{x:number;y:number}[]=[],b=navigation.bounds;
  for(let x=b.min_x;x<=b.max_x;x+=4){boundary.push({x,y:b.min_y-.12},{x,y:b.max_y+.12});}
  for(let y=b.min_y+4;y<b.max_y;y+=4){boundary.push({x:b.min_x-.12,y},{x:b.max_x+.12,y});}
  const stakeMaterial=metal('#71847b'),stripeMaterial=metal('#bba47a');
  for(const p of boundary){
   if(navigation.land.some(l=>p.x>=l.min_x-.2&&p.x<=l.max_x+.2&&p.y>=l.min_y-.2&&p.y<=l.max_y+.2))continue;
   const marker=new THREE.Group();marker.position.set(p.x,0,p.y);this.group.add(marker);
   mesh(marker,new THREE.CylinderGeometry(.025,.045,.42,8),stakeMaterial,0,WATER+.21,0);
   mesh(marker,new THREE.CylinderGeometry(.030,.030,.08,8),stripeMaterial,0,WATER+.32,0);
   marker.traverse(o=>{o.raycast=()=>{};});
  }
  for(const buoy of navigation.buoys){
   const group=new THREE.Group();group.position.set(buoy.x,0,buoy.y);this.group.add(group);this.buoyGroups.push({group,x:buoy.x,y:buoy.y});
   mesh(group,new THREE.CylinderGeometry(.045,.085,.13,12),metal('#647971'),0,WATER+.065,0);
   rod(group,new THREE.Vector3(0,WATER+.10,0),new THREE.Vector3(0,.29,0),.012,metal('#8b9a87'));
   const lamp=new THREE.MeshStandardMaterial({color:buoy.color,emissive:buoy.color,emissiveIntensity:1.2});mesh(group,new THREE.SphereGeometry(.027,8,6),lamp,0,.31,0);glow(group,buoy.color,.30,0,.31,0);
   group.traverse(o=>{o.raycast=()=>{};});
  }
  this.boat=hull(navigation.physics.boat_radius,false);this.boat.userData.hit={kind:'entity',id:'ferry-boat',name:'渡口工作艇'};this.group.add(this.boat);
  this.helmWheel=this.boat.getObjectByName('helm-wheel')!;this.speedNeedle=this.boat.getObjectByName('boat-speed-needle')!;
  this.skiff=hull(navigation.physics.skiff_radius,true);this.skiff.userData.hit={kind:'entity',id:'survey-skiff',name:'失联的测绘艇'};this.group.add(this.skiff);
  this.distressGlow=this.skiff.getObjectByName('distress-glow') as THREE.Sprite;this.distressLamp=this.skiff.getObjectByName('distress-lamp') as THREE.Mesh;
  this.rope=mesh(this.group,new THREE.CylinderGeometry(.007,.007,1,8),new THREE.MeshStandardMaterial({color:'#c6b58a',roughness:.9}));this.rope.raycast=()=>{};
  this.homeGlow=glow(this.group,'#f3d395',.65,1,1.38,3);
  for(let i=0;i<6;i++){
   const wake=mesh(this.group,new THREE.RingGeometry(.24,.27,24,1,Math.PI*.08,Math.PI*.84),new THREE.MeshBasicMaterial({color:'#b1c6bf',transparent:true,opacity:0,depthWrite:false}));wake.rotation.x=-Math.PI/2;wake.raycast=()=>{};this.wakes.push(wake);
  }
 }
 set(state:FerryState,homeLit:boolean){
  this.state=state;this.homeGlow.visible=homeLit;
  const color=state.skiff.recovered?'#e3c58d':'#e89a68';this.distressGlow.material.color.set(color);
  (this.distressLamp.material as THREE.MeshStandardMaterial).color.set(color);(this.distressLamp.material as THREE.MeshStandardMaterial).emissive.set(color);
  if(!this.skiffAt||Math.hypot(state.skiff.x-this.skiffAt.x,state.skiff.y-this.skiffAt.y)>4)this.skiffAt={...state.skiff};
 }
 update(dt:number,t:number,reduced:boolean,pilot?:Pose){
  const state=this.state;if(!state||!this.skiffAt)return;
  const boat=pilot??state.boat;
  this.boat.position.set(boat.x,reduced?0:Math.sin(t/800)*.008,boat.y);this.boat.rotation.set(0,-boat.heading,reduced?0:Math.sin(t/1100)*.012);
  const blend=reduced?1:Math.min(1,dt*12);
  const speed=Math.hypot(state.boat.vx,state.boat.vy),authority=.22+.78*Math.min(1,speed/.65);
  const steering=THREE.MathUtils.clamp(state.boat.turn_rate/((state.skiff.attached?.68:1.1)*authority),-1,1);
  const controlBlend=reduced?1:1-Math.exp(-dt*14);
  this.helmWheel.rotation.z+=(-steering*1.1-this.helmWheel.rotation.z)*controlBlend;
  const needle=(.75-1.5*THREE.MathUtils.clamp(speed*5.8315/8,0,1))*Math.PI;
  this.speedNeedle.rotation.z+=(needle-this.speedNeedle.rotation.z)*controlBlend;
  this.skiffAt.x+=(state.skiff.x-this.skiffAt.x)*blend;this.skiffAt.y+=(state.skiff.y-this.skiffAt.y)*blend;
  this.skiffAt.heading+=Math.atan2(Math.sin(state.skiff.heading-this.skiffAt.heading),Math.cos(state.skiff.heading-this.skiffAt.heading))*blend;
  this.skiff.position.set(this.skiffAt.x,reduced?0:Math.sin(t/950+1)*.012,this.skiffAt.y);this.skiff.rotation.set(0,-this.skiffAt.heading,reduced?0:Math.sin(t/1250)*.025);
  this.skiff.userData.hit.name=state.skiff.recovered?'带回家的测绘艇':'失联的测绘艇';
  const pulse=reduced||state.skiff.recovered?1:.28+.72*THREE.MathUtils.smoothstep(.5+.5*Math.sin(t/420),.2,.8);
  this.distressGlow.material.opacity=pulse;(this.distressLamp.material as THREE.MeshStandardMaterial).emissiveIntensity=pulse*2;
  this.rope.visible=state.skiff.attached;
  if(this.rope.visible){
   const from=new THREE.Vector3(boat.x-Math.sin(boat.heading)*.36,-.07,boat.y+Math.cos(boat.heading)*.36);
   const to=new THREE.Vector3(this.skiffAt.x+Math.sin(this.skiffAt.heading)*.32,-.06,this.skiffAt.y-Math.cos(this.skiffAt.heading)*.32),delta=to.clone().sub(from);
   this.rope.position.copy(from).add(to).multiplyScalar(.5);this.rope.scale.y=delta.length();this.rope.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize());
  }
  this.buoyGroups.forEach(({group,x,y},i)=>{
   const dx=x-boat.x,dz=y-boat.y,distance=Math.hypot(dx,dz),push=Math.max(0,.48-distance)*.55;
   group.position.set(x+(distance?dx/distance*push:push),reduced?0:Math.sin(t/1100+i)*.012,y+(distance?dz/distance*push:0));
   group.rotation.z=reduced?0:Math.sin(t/1500+i)*.04;
  });
  this.wakes.forEach((wake,i)=>{
   const age=((t/1600+i/this.wakes.length)%1),distance=.42+age*1.5;
   wake.position.set(boat.x-Math.sin(boat.heading)*distance,WATER+.008,boat.y+Math.cos(boat.heading)*distance);wake.rotation.z=-boat.heading;
   wake.scale.setScalar(.35+age*1.2);(wake.material as THREE.MeshBasicMaterial).opacity=reduced?0:Math.min(.17,speed*.17)*(1-age);
  });
 }
 dispose(){dispose(this.group);}
}
