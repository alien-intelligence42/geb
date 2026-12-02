import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

export type LakeSurface='concrete'|'ground'|'wood'|'metal'|'rock';
type Channel='color'|'normal'|'roughness';
const textures=new Map<string,THREE.Texture>();
const images=new Map<string,{image:HTMLImageElement;ready:boolean;variants:Set<THREE.Texture>}>();
let sky:Promise<THREE.DataTexture>|null=null;

/** Owned by the asset library, not by individual scene rebuilds. */
export function isSharedLakeTexture(texture:THREE.Texture){return texture.userData.lakeAsset===true;}

function photoTexture(kind:LakeSurface,channel:Channel,repeat:[number,number]):THREE.Texture {
 const path=`/assets/lake/${kind}-${channel}.jpg`,key=`${path}:${repeat.join(',')}`;
 const cached=textures.get(key);if(cached)return cached;
 const placeholder=document.createElement('canvas');placeholder.width=placeholder.height=1;
 const fallback={concrete:'#686b66',ground:'#5b5940',wood:'#665441',metal:'#a9a59a',rock:'#656a5b'}[kind];
 const ctx=placeholder.getContext('2d')!;ctx.fillStyle=channel==='normal'?'#8080ff':channel==='color'?fallback:'#ffffff';ctx.fillRect(0,0,1,1);
 const texture:THREE.Texture=new THREE.Texture(placeholder);texture.name=`lake-${kind}-${channel}`;
 texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.repeat.set(...repeat);
 texture.colorSpace=channel==='color'?THREE.SRGBColorSpace:THREE.NoColorSpace;
 texture.anisotropy=4;texture.userData.lakeAsset=true;texture.needsUpdate=true;
 textures.set(key,texture);
 let source=images.get(path);
 if(!source){
  const image=new Image();source={image,ready:false,variants:new Set()};images.set(path,source);
  const entry=source;
  image.onload=()=>{
   entry.ready=true;
   for(const variant of entry.variants){
    // WebGL2 texture storage is immutable: the 1px fallback must be released
    // before replacing it with a 1K photograph on already-rendered materials.
    variant.dispose();variant.image=image;variant.needsUpdate=true;
   }
  };
  // Neutral one-pixel maps keep the scene playable if an asset cannot load.
  image.onerror=()=>console.warn(`Lake material could not load: ${path}`);
  image.src=path;
 }
 source.variants.add(texture);
 if(source.ready){texture.image=source.image;texture.needsUpdate=true;}
 return texture;
}

/** Each caller owns its material; colour/normal/roughness photographs are shared. */
export function createLakeMaterial(kind:LakeSurface,parameters:THREE.MeshStandardMaterialParameters={},repeat:[number,number]=[1,1]){
 const strength={concrete:.34,ground:.6,wood:.4,metal:.22,rock:.65}[kind];
 return new THREE.MeshStandardMaterial({
  color:'#ffffff',roughness:kind==='metal'?.72:.94,metalness:kind==='metal'?.35:0,
  map:photoTexture(kind,'color',repeat),normalMap:photoTexture(kind,'normal',repeat),
  roughnessMap:photoTexture(kind,'roughness',repeat),normalScale:new THREE.Vector2(strength,strength),
  envMapIntensity:kind==='metal'?.8:.45,...parameters,
 });
}

/** One local HDR photograph serves the visible sky, surface lighting and water. */
export function loadLakeSky():Promise<THREE.DataTexture>{
 if(!sky)sky=new HDRLoader().loadAsync('/assets/lake/overcast-sky.hdr').then(texture=>{
  texture.name='lake-overcast-sky';texture.mapping=THREE.EquirectangularReflectionMapping;
  texture.userData.lakeAsset=true;return texture;
 });
 return sky;
}
