import * as THREE from 'three';
import type { Position } from './types';

/** Sample the scene's HDR sky directly, with an analytic fallback while it loads. */
export function createLakeWaterMaterial(){
 return new THREE.ShaderMaterial({
  uniforms:THREE.UniformsUtils.merge([THREE.UniformsLib.fog,{
   uTime:{value:0},uDrift:{value:new THREE.Vector2()},uCurrent:{value:new THREE.Vector2()},uBeacon:{value:new THREE.Vector3()},
   uEnvironment:{value:null},uEnvironmentAvailable:{value:0},uEnvironmentIntensity:{value:.35},
   uDeep:{value:new THREE.Color('#28464e')},uSky:{value:new THREE.Color('#75858a')},uFoam:{value:new THREE.Color('#b3c2bd')},
  }]),
  vertexShader:`
   varying vec3 vWorld;
   #include <fog_pars_vertex>
   void main(){
    vWorld=(modelMatrix*vec4(position,1.0)).xyz;
    vec4 mvPosition=modelViewMatrix*vec4(position,1.0);
    gl_Position=projectionMatrix*mvPosition;
    #include <fog_vertex>
   }`,
  fragmentShader:`
   uniform float uTime;
   uniform vec2 uDrift;
   uniform vec2 uCurrent;
   uniform vec3 uBeacon;
   uniform vec3 uDeep;
   uniform vec3 uSky;
   uniform vec3 uFoam;
   uniform sampler2D uEnvironment;
   uniform float uEnvironmentAvailable;
   uniform float uEnvironmentIntensity;
   varying vec3 vWorld;
   #include <fog_pars_fragment>
   float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
   // Value and analytic derivatives share four samples, avoiding extra normal passes.
   vec3 noiseGradient(vec2 p){
    vec2 cell=floor(p),f=fract(p),u=f*f*(3.0-2.0*f),du=6.0*f*(1.0-f);
    float a=hash(cell),b=hash(cell+vec2(1.0,0.0)),c=hash(cell+vec2(0.0,1.0)),d=hash(cell+vec2(1.0));
    return vec3(mix(mix(a,b,u.x),mix(c,d,u.x),u.y),mix(b-a,d-c,u.y)*du.x,mix(c-a,d-b,u.x)*du.y);
   }
   void main(){
    vec2 p=vWorld.xz;
    float cameraDistance=length(cameraPosition.xz-p);
    float detailFade=1.0-smoothstep(7.0,28.0,cameraDistance);
    vec3 swell=noiseGradient(p*.21+vec2(uTime*.018,-uTime*.014));
    vec3 crossing=noiseGradient(p*.62+vec2(-uTime*.035,uTime*.023));
    vec3 chop=noiseGradient(p*1.75+vec2(uTime*.055,-uTime*.08));
    // Vary phase and amplitude locally so a wavefront never reads as a ruled line.
    float a=dot(p,vec2(1.2,.45))-uTime*.42+swell.x*4.2;
    float b=dot(p,vec2(-.58,1.65))+uTime*.36+crossing.x*3.6;
    float c=dot(p,vec2(3.4,-2.3))-uTime*.78+chop.x*2.4;
    vec2 slope=(vec2(1.2,.45)+swell.yz*.882)*cos(a)*(.018+.008*crossing.x)
     +(vec2(-.58,1.65)+crossing.yz*2.232)*cos(b)*(.007+.010*swell.x)
     +(vec2(3.4,-2.3)+chop.yz*4.2)*cos(c)*.0022*detailFade
     +chop.yz*.009*detailFade;
    vec3 normal=normalize(vec3(-slope.x,1.0,-slope.y));
    vec3 eye=normalize(cameraPosition-vWorld);
    float fresnel=.17+.65*pow(1.0-max(dot(normal,eye),0.0),3.0);
    vec3 reflected=reflect(-eye,normal);
    float cloud=sin(reflected.x*5.0+reflected.z*3.0)*.04+sin(reflected.z*12.0-reflected.x*2.0)*.018;
    vec3 sky=uSky*(.69+cloud-reflected.y*.17);
    if(uEnvironmentAvailable>.5){
     // Match Three's equirectangular orientation and keep HDR values linear.
     vec2 skyUv=vec2(atan(reflected.z,reflected.x)*.159154943+.5,asin(clamp(reflected.y,-1.0,1.0))*.318309886+.5);
     sky=texture2D(uEnvironment,skyUv).rgb*uEnvironmentIntensity;
    }
    vec3 color=mix(uDeep,sky,fresnel);
    float broad=(swell.x-.5)*.012+(crossing.x-.5)*.007;
    color+=vec3(broad)*(.30+.70*max(dot(normal,eye),0.0));
    float glint=pow(max(dot(reflected,normalize(vec3(-.45,.55,.6))),0.0),42.0);
    color+=vec3(.32,.35,.31)*glint*mix(.18,.035,uEnvironmentAvailable);
    // Sparse foam moves with the server's local current. Wind ripples are independent.
    vec2 q=(p-uDrift)*.65,cell=floor(q),local=fract(q)-.5;
    float seed=hash(cell),angle=atan(uCurrent.y+.001,uCurrent.x+.001);
    mat2 turn=mat2(cos(angle),-sin(angle),sin(angle),cos(angle));
    vec2 f=turn*(local-vec2(hash(cell+1.7)-.5,hash(cell+9.2)-.5)*.45);
    float fleck=(1.0-smoothstep(.025,.065,length(f*vec2(.55,2.4))))*step(.86,seed);
    float distanceFade=1.0-smoothstep(8.0,30.0,cameraDistance);
    color=mix(color,uFoam,fleck*.18*distanceFade);
    // The repaired light leaves a small warm reflection toward the viewer.
    vec2 toEye=cameraPosition.xz-uBeacon.xy;
    float eyeDistance=length(toEye);
    vec2 reflectionDirection=toEye/max(eyeDistance,.001),offset=p-uBeacon.xy;
    float along=dot(offset,reflectionDirection);
    float across=length(offset-reflectionDirection*along);
    float width=.055+max(along,0.0)*.035;
    float beacon=exp(-pow(across/width,2.0))*exp(-max(along,0.0)*.18);
    beacon*=step(0.0,along)*step(along,min(eyeDistance,14.0))*uBeacon.z;
    color+=vec3(.46,.28,.095)*beacon*(.35+.65*pow(.5+.5*sin(a*1.8+b*.4),3.0));
    gl_FragColor=vec4(max(color,vec3(.015)),1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
   }`,
  fog:true,
 });
}

export function setLakeWaterEnvironment(material:THREE.Material|THREE.Material[],texture:THREE.Texture|null,intensity:number){
 for(const item of Array.isArray(material)?material:[material]){
  if(!(item instanceof THREE.ShaderMaterial)||!item.uniforms.uEnvironment)continue;
  item.uniforms.uEnvironment.value=texture;
  item.uniforms.uEnvironmentAvailable.value=texture?1:0;
  item.uniforms.uEnvironmentIntensity.value=Number.isFinite(intensity)?Math.max(0,intensity):.35;
 }
}

export function updateLakeWater(material:THREE.Material|THREE.Material[],dt:number,t:number,reduced:boolean,current?:Position,beacon?:Position){
 for(const item of Array.isArray(material)?material:[material]){
  if(!(item instanceof THREE.ShaderMaterial)||!item.uniforms.uDrift)continue;
  item.uniforms.uTime.value=reduced?0:t/1000;
  const velocity=item.uniforms.uCurrent.value as THREE.Vector2;velocity.set(current?.x??0,current?.y??0);
  (item.uniforms.uBeacon.value as THREE.Vector3).set(beacon?.x??0,beacon?.y??0,beacon?1:0);
  if(!reduced)(item.uniforms.uDrift.value as THREE.Vector2).addScaledVector(velocity,dt);
 }
}
