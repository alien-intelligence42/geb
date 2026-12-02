import * as THREE from 'three';
import { createLakeMaterial } from './lake-materials';

const BRIDGES=new Set(['6,9','7,9','9,4','10,4']);
const METRES_PER_UNIT=3;
// One complete photograph covers this much surface. UVs use physical scale
// across the whole mesh rather than restarting on every authoritative tile.
const TEXTURE_METRES={concrete:3,ground:1.3,rock:3};
function noise(x:number,z:number){return (Math.sin(x*12.9898+z*78.233)*43758.5453)%1;}
function random(x:number,z:number,seed=0){const n=Math.sin(x*127.1+z*311.7+seed*74.7)*43758.5453;return n-Math.floor(n);}
function field(x:number,z:number,seed=0){
 const ix=Math.floor(x),iz=Math.floor(z),fx=x-ix,fz=z-iz,u=fx*fx*(3-2*fx),v=fz*fz*(3-2*fz);
 return THREE.MathUtils.lerp(THREE.MathUtils.lerp(random(ix,iz,seed),random(ix+1,iz,seed),u),THREE.MathUtils.lerp(random(ix,iz+1,seed),random(ix+1,iz+1,seed),u),v);
}
function segmentDistance(x:number,z:number,ax:number,az:number,bx:number,bz:number){
 const dx=bx-ax,dz=bz-az,t=THREE.MathUtils.clamp(((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz||1),0,1);
 return Math.hypot(x-ax-dx*t,z-az-dz*t);
}
const CAMP_PATHS=[[[2,9],[2.15,7.35],[3.25,7],[4.85,7],[5,6]],[[2.1,9],[3.2,9.2],[4.1,9.3]],[[2.15,7.35],[2.05,7.05]]] as const;
const CAMP_FIXTURES=[[2,10],[3,8],[5,8],[3,6],[4,6],[2,6]] as const;
function pathDistance(x:number,z:number){
 let distance=Infinity;
 for(const path of CAMP_PATHS)for(let i=1;i<path.length;i++){const a=path[i-1],b=path[i];distance=Math.min(distance,segmentDistance(x,z,a[0],a[1],b[0],b[1]));}
 return distance;
}
function geometry(vertices:number[],colors:number[],uvs:number[]){
 const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
 geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));geometry.computeVertexNormals();return geometry;
}
function pineTexture(variant:number){
 const canvas=document.createElement('canvas');canvas.width=128;canvas.height=256;const ctx=canvas.getContext('2d')!;
 const trunkX=(y:number)=>64+Math.sin(y*.013+variant)*((variant===1)?7:3);
 ctx.lineCap='round';ctx.strokeStyle='#746e5e';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(trunkX(253),253);ctx.lineTo(trunkX(18),18);ctx.stroke();
 if(variant===2){
  // A few irregular broadleaf crowns break up the evergreen silhouette.
  for(let branch=0;branch<18;branch++){
   const y=35+random(branch,0,6)*146,x=30+random(branch,1,6)*68;
   ctx.strokeStyle='#676b59';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(trunkX(y+30),y+30);ctx.lineTo(x,y);ctx.stroke();
   for(let leaf=0;leaf<58;leaf++){
    const a=random(branch,leaf,8)*Math.PI*2,r=Math.sqrt(random(branch,leaf,9))*21;
    const light=95+random(branch,leaf,10)*46;ctx.fillStyle=`rgb(${light*.85},${light},${light*.83})`;
    ctx.beginPath();ctx.ellipse(x+Math.cos(a)*r,y+Math.sin(a)*r*.85,2+random(leaf,branch,2)*3.5,2+random(leaf,branch,3)*4,random(leaf,branch),0,Math.PI*2);ctx.fill();
   }
  }
 }else for(let level=0;level<23;level++){
  const y=20+level*(variant===1?8:9),t=(y-20)/205;
  const width=(variant===1?Math.sin(t*Math.PI*.92)*35+t*10:4+Math.pow(t,.8)*42)*(0.78+random(level,variant,3)*.35);
  for(const side of [-1,1]){
   if(variant===1&&level>11&&random(level,side,9)<.17)continue;
   const begin=trunkX(y),end=begin+side*width*(.7+random(level,side,1)*.4),drop=5+random(level,side,7)*9;
   ctx.strokeStyle='#778a73';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(begin,y-3);ctx.lineTo(end,y+drop);ctx.stroke();
   for(let needle=0;needle<18;needle++){
    const f=needle/18,x=begin+(end-begin)*f,yy=y-3+f*(drop+3),green=106+random(level,needle,variant)*36;
    ctx.strokeStyle=`rgb(${green*.84},${green},${green*.86})`;ctx.lineWidth=2.1;
    ctx.beginPath();ctx.moveTo(x,yy);ctx.lineTo(x+side*(3+f*4),yy-4-random(needle,level)*7);ctx.stroke();
    ctx.beginPath();ctx.moveTo(x,yy);ctx.lineTo(x+side*4,yy+4);ctx.stroke();
   }
  }
 }
 const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=4;return texture;
}

function wornGroundMaterial(){
 const material=createLakeMaterial('ground',{color:'#ffffff',vertexColors:true,roughness:.97});
 material.onBeforeCompile=shader=>{
  shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nattribute float lakeWear; varying float vLakeWear;').replace('#include <begin_vertex>','#include <begin_vertex>\nvLakeWear=lakeWear;');
  // Keep the photograph's small-scale grain, but flatten its green plants
  // into earth colours where people have actually worn a walking route.
  shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying float vLakeWear;').replace('#include <map_fragment>',`#include <map_fragment>
   float earthGrain=dot(diffuseColor.rgb,vec3(0.299,0.587,0.114));
   vec3 wornEarth=vec3(0.19,0.151,0.108)*(0.72+earthGrain*1.25);
   diffuseColor.rgb=mix(diffuseColor.rgb,wornEarth,vLakeWear*0.88);`);
 };
 material.customProgramCacheKey=()=> 'lake-worn-ground-v1';return material;
}

/** Continuous flat ground uses the same tile boundary as the server. Only the bank descends below it. */
export function createLakeGround(tiles:number[][],opticalPier:boolean):THREE.Group {
 const group=new THREE.Group();group.name='lake-ground';
 const surfaces={concrete:{positions:[] as number[],colors:[] as number[],uvs:[] as number[]},ground:{positions:[] as number[],colors:[] as number[],uvs:[] as number[]}};
 const wear:number[]=[],shore:[number,number,number,number][]=[];
 const banks:number[]=[],bankColors:number[]=[],bankUvs:number[]=[];
 const heights=tiles.length,width=tiles[0]?.length??0;
 const land=(x:number,z:number)=>z>=0&&z<heights&&x>=0&&x<width&&tiles[z][x]!==2&&!BRIDGES.has(`${x},${z}`);
 for(let z=0;z<heights;z++)for(let x=0;x<width;x++)if(land(x,z))for(const [dx,dz] of [[0,-1],[1,0],[0,1],[-1,0]]){
  if(land(x+dx,z+dz)||BRIDGES.has(`${x+dx},${z+dz}`)&&tiles[z+dz]?.[x+dx]!==2)continue;
  shore.push([x+dx*.5-dz*.5,z+dz*.5+dx*.5,x+dx*.5+dz*.5,z+dz*.5-dx*.5]);
 }
 const shoreDistance=(x:number,z:number)=>{let distance=Infinity;for(const edge of shore)distance=Math.min(distance,segmentDistance(x,z,...edge));return distance;};
 const color=new THREE.Color(),bankColor=new THREE.Color();
 const shade=(x:number,z:number,pier:boolean)=>{
  color.set(pier?'#f5f3ed':'#e6e9db');
  const broad=(field(x*.78,z*.78,4)-.5)*.07;
  const wet=1-THREE.MathUtils.smoothstep(shoreDistance(x,z),.025,.26+field(x*3,z*3)*.08);
  color.offsetHSL(0,0,broad);color.multiplyScalar(1-wet*(pier?.20:.38));return color;
 };
 const vertex=(out:number[],outColors:number[],outUv:number[],x:number,y:number,z:number,c:THREE.Color,u:number,v:number)=>{out.push(x,y,z);outColors.push(c.r,c.g,c.b);outUv.push(u,v);};
 const top=(x:number,z:number,pier:boolean)=>{
  const kind=pier?'concrete':'ground',surface=surfaces[kind],scale=METRES_PER_UNIT/TEXTURE_METRES[kind];
  vertex(surface.positions,surface.colors,surface.uvs,x,0,z,shade(x,z,pier),x*scale,z*scale);
  if(!pier){
   const worn=x<5.5&&z>6.5?1-THREE.MathUtils.smoothstep(pathDistance(x,z),.13+field(x*3,z*3,8)*.06,.39+field(x*2,z*2,9)*.07):0;
   // Match the fixed camp fixtures' server clearance, and fade before the
   // water edge; a painted path must never suggest walking into either.
   const fixtureClearance=Math.min(...CAMP_FIXTURES.map(([px,pz])=>Math.hypot(x-px,z-pz)));
   wear.push(worn*THREE.MathUtils.smoothstep(fixtureClearance,.52,.72)*THREE.MathUtils.smoothstep(shoreDistance(x,z),.16,.3));
  }
 };
 for(let z=0;z<heights;z++)for(let x=0;x<width;x++){
  if(!land(x,z))continue;
  const pier=opticalPier&&((x<=5&&z<=4)||(x===5&&z<=6));
  // Quarter cells keep broad soil/path color changes continuous; no raised squares remain.
  for(let dz=-.5;dz<.5;dz+=.25)for(let dx=-.5;dx<.5;dx+=.25){
   const x0=x+dx,x1=x0+.25,z0=z+dz,z1=z0+.25;
   top(x0,z0,pier);top(x0,z1,pier);top(x1,z1,pier);top(x0,z0,pier);top(x1,z1,pier);top(x1,z0,pier);
  }
  for(const [dx,dz] of [[0,-1],[1,0],[0,1],[-1,0]]){
   if(land(x+dx,z+dz)||BRIDGES.has(`${x+dx},${z+dz}`)&&tiles[z+dz]?.[x+dx]!==2)continue;
   const tx=-dz*.5,tz=dx*.5,ax=x+dx*.5+tx,az=z+dz*.5+tz,bx=x+dx*.5-tx,bz=z+dz*.5-tz;
   const bank=(x:number,y:number,z:number)=>{
    bankColor.set(y<-.20?'#89968e':'#d3dbd1');bankColor.offsetHSL(0,0,noise(x,z)*.015);
    const scale=METRES_PER_UNIT/TEXTURE_METRES.rock;
    // Vertical banks need height in their UVs; x/z alone collapses a face
    // into a stretched strip. Their lower, submerged course stays darker.
    vertex(banks,bankColors,bankUvs,x,y,z,bankColor,(-dz*x+dx*z)*scale,y*scale);
   };
   // The visible edge is exact; the rough lower footing remains under lake level.
   bank(ax,0,az);bank(bx,-.22,bz);bank(bx,0,bz);bank(ax,0,az);bank(ax,-.22,az);bank(bx,-.22,bz);
   bank(ax,-.22,az);bank(bx+dx*.08,-.48,bz+dz*.08);bank(bx,-.22,bz);
   bank(ax,-.22,az);bank(ax+dx*.08,-.48,az+dz*.08);bank(bx+dx*.08,-.48,bz+dz*.08);
  }
 }
 for(const kind of ['concrete','ground'] as const){
  const surface=surfaces[kind];if(!surface.positions.length)continue;
  const material=kind==='ground'?wornGroundMaterial():createLakeMaterial(kind,{color:'#ffffff',vertexColors:true,roughness:.88});
  const meshGeometry=geometry(surface.positions,surface.colors,surface.uvs);
  if(kind==='ground')meshGeometry.setAttribute('lakeWear',new THREE.Float32BufferAttribute(wear,1));
  const floor=new THREE.Mesh(meshGeometry,material);floor.name=`lake-${kind}`;floor.receiveShadow=true;group.add(floor);
 }
 const edge=new THREE.Mesh(geometry(banks,bankColors,bankUvs),createLakeMaterial('rock',{color:'#ffffff',vertexColors:true,roughness:.94}));edge.name='lake-rock-bank';edge.receiveShadow=true;edge.castShadow=true;group.add(edge);
 addShoreLitter(group,land,shoreDistance);
 return group;
}

/** Surface litter is ankle-low and stays on the outer, unused edge of camp. */
function addShoreLitter(group:THREE.Group,land:(x:number,z:number)=>boolean,shoreDistance:(x:number,z:number)=>number){
 const spots:{x:number;z:number;seed:number}[]=[];
 for(let i=0;i<240;i++){
  const x=.56+random(i,1,21)*4.88,z=6.85+random(i,2,21)*3.58;
  if(!land(Math.round(x),Math.round(z))||shoreDistance(x,z)>.28||pathDistance(x,z)<.57)continue;
  if([[2,10],[3,8],[5,8]].some(([px,pz])=>Math.hypot(x-px,z-pz)<.85))continue;
  if(field(x*2,z*2,7)<.42)continue;
  spots.push({x,z,seed:i});
 }
 if(!spots.length)return;
 const blade=new THREE.BufferGeometry();blade.setAttribute('position',new THREE.Float32BufferAttribute([-.15,0,0,.15,0,0,.12,1,0,0,0,-.15,0,0,.15,-.1,.7,.06,-.12,0,-.1,.1,0,.12,-.24,.58,.07],3));blade.computeVertexNormals();
 const grass=new THREE.InstancedMesh(blade,new THREE.MeshStandardMaterial({color:'#9da78b',roughness:1,side:THREE.DoubleSide}),spots.length);
 const pebbles=new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1,0),createLakeMaterial('rock',{color:'#b9c2b5',roughness:1}),spots.length);
 grass.name='shore-grass-litter';pebbles.name='shore-flat-gravel';
 const dummy=new THREE.Object3D(),color=new THREE.Color();
 spots.forEach(({x,z,seed},i)=>{
  dummy.position.set(x,.003,z);dummy.rotation.set(0,random(seed,3,21)*Math.PI*2,0);dummy.scale.set(.06,.026+random(seed,4,21)*.025,.06);dummy.updateMatrix();grass.setMatrixAt(i,dummy.matrix);
  color.set('#cad0b2').offsetHSL(0,-.02,(random(seed,5,21)-.5)*.11);grass.setColorAt(i,color);
  dummy.position.set(x+.026,.004,z-.025);dummy.scale.set(.018+random(seed,6,21)*.02,.004+random(seed,7,21)*.004,.014+random(seed,8,21)*.02);dummy.rotation.y+=1.2;dummy.updateMatrix();pebbles.setMatrixAt(i,dummy.matrix);
 });
 grass.instanceMatrix.needsUpdate=true;pebbles.instanceMatrix.needsUpdate=true;
 grass.raycast=()=>{};pebbles.raycast=()=>{};group.add(grass,pebbles);
}

/** Low wooded banks frame the lake without suggesting an inaccessible factory level. */
export function createLakeBackdrop():THREE.Group {
 const group=new THREE.Group();group.name='lake-headlands';
 const trees:{x:number;y:number;z:number;height:number;radius:number;variant:number;turn:number;tint:number}[]=[];
 const buffers=Array.from({length:2},()=>({positions:[] as number[],colors:[] as number[],uvs:[] as number[],normals:[] as number[]}));
 const color=new THREE.Color(),normal=new THREE.Vector3();
 // Every rectangle is outside the authoritative bay [-24,9] x [-38,6].
 // Separate headlands leave the full navigable water open, including its edges.
 const regions=[
  {x0:-44,x1:-25,z0:-38,z1:5,seed:11,lobes:[[-35,-7,8.6,11,2.5],[-34,-27,9,11,3.6],[-31,-17,5.7,7,1.5]]},
  {x0:10,x1:35,z0:-38,z1:5,seed:29,lobes:[[18.5,-7,8,11,2.1],[25,-26,9.5,12,3.8],[17,-22,6.6,8,1.7]]},
  {x0:-44,x1:35,z0:-71,z1:-39.5,seed:47,lobes:[[-25,-49,17,9.2,3.7],[-2,-51,17,10.6,4.3],[22,-51,12,10.6,3.1],[1,-63,23,7.5,5.2]]},
 ];
 for(const region of regions){
  const height=(x:number,z:number)=>{
   let y=-.48;
   region.lobes.forEach(([cx,cz,rx,rz,h],i)=>{
    const dx=(x-cx)/rx,dz=(z-cz)/rz,a=Math.atan2(dz,dx),radius=Math.hypot(dx,dz);
    const coast=.88+.065*Math.sin(a*3+region.seed+i)+.035*Math.sin(a*7-i);
    if(radius>=coast)return;
    const inland=(coast-radius)/coast,ridge=.4+field(x*.17,z*.17,region.seed+i)*.48+Math.abs(Math.sin(x*.29+z*.17+i))*.18;
    y=Math.max(y,Math.pow(inland,.64)*h*ridge-.3);
   });
   return y;
  };
  const add=(buffer:typeof buffers[number],x:number,z:number)=>{
   const y=height(x,z);buffer.positions.push(x,y,z);
   const macro=field(x*.21,z*.21,region.seed);
   color.set(y<.12?'#aebdb2':y>.7?'#d2dccb':'#e2e7dc');color.multiplyScalar(.87+macro*.13);
   buffer.colors.push(color.r,color.g,color.b);
   const scale=METRES_PER_UNIT/(buffer===buffers[0]?TEXTURE_METRES.rock:TEXTURE_METRES.ground);buffer.uvs.push(x*scale,z*scale);
   normal.set(height(x-.12,z)-height(x+.12,z),.24,height(x,z-.12)-height(x,z+.12)).normalize();buffer.normals.push(normal.x,normal.y,normal.z);
  };
  const spacing=1.25;
  for(let z=region.z0;z<region.z1;z+=spacing)for(let x=region.x0;x<region.x1;x+=spacing){
   const x1=Math.min(x+spacing,region.x1),z1=Math.min(z+spacing,region.z1),cx=(x+x1)/2,cz=(z+z1)/2;
   if(Math.max(height(x,z),height(x1,z),height(x,z1),height(x1,z1))<-.26)continue;
   const slope=Math.hypot(height(cx-.3,cz)-height(cx+.3,cz),height(cx,cz-.3)-height(cx,cz+.3))/.6;
   // Low rocky margins become soil on gentler forest slopes, rather than
   // stretching the same moss photograph from waterline to summit.
   const buffer=buffers[height(cx,cz)>.4&&slope<.48?1:0];
   add(buffer,x,z);add(buffer,x,z1);add(buffer,x1,z1);add(buffer,x,z);add(buffer,x1,z1);add(buffer,x1,z);
  }
  const area=(region.x1-region.x0)*(region.z1-region.z0),occupied=new Map<string,{x:number;z:number}[]>();
  for(let i=0;i<Math.ceil(area*1.15);i++){
   const x=THREE.MathUtils.lerp(region.x0+.4,region.x1-.4,random(i,1,region.seed)),z=THREE.MathUtils.lerp(region.z0+.4,region.z1-.4,random(i,2,region.seed)),y=height(x,z);
   if(y<.1)continue;
   const cluster=field(x*.18,z*.18,region.seed+2),density=.07+THREE.MathUtils.smoothstep(cluster,.34,.72)*.72;
   if(random(i,3,region.seed)>density)continue;
   const gx=Math.floor(x/.65),gz=Math.floor(z/.65);let crowded=false;
   for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++)if(occupied.get(`${gx+dx},${gz+dz}`)?.some(t=>Math.hypot(t.x-x,t.z-z)<.48))crowded=true;
   if(crowded)continue;
   const key=`${gx},${gz}`,cell=occupied.get(key)??[];cell.push({x,z});occupied.set(key,cell);
   const species=random(i,4,region.seed),variant=species>.8?2:species>.42?1:0;
   const h=.85+Math.pow(random(i,5,region.seed),1.35)*2.8;
   trees.push({x,y,z,height:h,radius:(.2+random(i,6,region.seed)*.36)*(variant===2?1.3:1),variant,turn:random(i,7,region.seed)*Math.PI,tint:random(i,8,region.seed)});
  }
 }
 buffers.forEach((buffer,i)=>{
  const meshGeometry=geometry(buffer.positions,buffer.colors,buffer.uvs);meshGeometry.setAttribute('normal',new THREE.Float32BufferAttribute(buffer.normals,3));
  const ground=new THREE.Mesh(meshGeometry,createLakeMaterial(i===0?'rock':'ground',{color:'#ffffff',vertexColors:true,roughness:1}));ground.name=i===0?'headland-rock-faces':'headland-forest-floor';group.add(ground);
 });
 const canopyGeometry=new THREE.PlaneGeometry(1,1);canopyGeometry.translate(0,.5,0);
 const canopies=Array.from({length:3},(_,variant)=>{
  const count=trees.filter(tree=>tree.variant===variant).length;
  const mesh=new THREE.InstancedMesh(canopyGeometry,new THREE.MeshStandardMaterial({map:pineTexture(variant),color:'#eef1e7',alphaTest:.38,side:THREE.DoubleSide,roughness:1}),count*2);mesh.name=`headland-crown-${variant}`;group.add(mesh);return mesh;
 });
 const trunks=new THREE.InstancedMesh(new THREE.CylinderGeometry(.65,1,1,5),new THREE.MeshStandardMaterial({color:'#727468',roughness:1}),trees.length);
 const dummy=new THREE.Object3D(),tint=new THREE.Color();
 const offsets=[0,0,0];
 trees.forEach((tree,i)=>{
  dummy.position.set(tree.x,tree.y+tree.height*.5,tree.z);dummy.scale.set(.02+tree.height*.012,tree.height,.02+tree.height*.012);dummy.rotation.set(0,tree.turn,0);dummy.updateMatrix();trunks.setMatrixAt(i,dummy.matrix);
  const canopy=canopies[tree.variant],index=offsets[tree.variant]++;
  for(let tier=0;tier<2;tier++){
   dummy.position.set(tree.x,tree.y,tree.z);dummy.scale.set(tree.radius*2.5,tree.height,1);dummy.rotation.y=tree.turn+tier*Math.PI/2;dummy.updateMatrix();canopy.setMatrixAt(index*2+tier,dummy.matrix);
   tint.set('#c0ceba');tint.offsetHSL((tree.tint-.5)*.035,-.02,(tree.tint-.5)*.12);canopy.setColorAt(index*2+tier,tint);
  }
 });
 canopies.forEach(canopy=>{canopy.instanceMatrix.needsUpdate=true;canopy.computeBoundingSphere();});trunks.instanceMatrix.needsUpdate=true;trunks.computeBoundingSphere();group.add(trunks);
 // The backdrop is outside every playable route and cannot steal a ground click.
 group.traverse(o=>{o.raycast=()=>{};});return group;
}
