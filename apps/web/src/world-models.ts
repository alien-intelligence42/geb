import { translateText } from './i18n';
import * as THREE from 'three';
import type { Entity, WorldScene } from './types';
import { createLakeMaterial } from './lake-materials';

// Original environment geometry. One map unit represents roughly 3 m.
// Models own geometry and materials; photography textures are shared by the lake.
// Signs and needle silhouettes remain locally owned canvas textures.
type Surface = 'metal' | 'concrete' | 'wood' | 'soil' | 'rock' | 'plain';
const C = { steel: '#626d6d', dark: '#303938', concrete: '#a9a69a', trim: '#575e5a',
  orange: '#bd7442', timber: '#6f6250', green: '#40523d', glass: '#536c70' };

function random(seed: number) {
  let n = seed >>> 0;
  return () => { n = (1664525 * n + 1013904223) >>> 0; return n / 4294967296; };
}

function boxSurfaceScale(mesh:THREE.Mesh,size:[number,number,number],density=1){
 const uv=mesh.geometry.getAttribute('uv');
 for(let i=0;i<uv.count;i++){
  const face=Math.floor(i/4),width=face<2?size[2]:size[0],height=face<2?size[1]:face<4?size[2]:size[1];
  uv.setXY(i,uv.getX(i)*width*density,uv.getY(i)*height*density);
 }
 uv.needsUpdate=true;
}

class Prop {
  readonly group = new THREE.Group();
  private materials = new Map<string, THREE.MeshStandardMaterial>();
  material(color: string, surface: Surface = 'plain', glow = false) {
    const key = `${color}:${surface}:${glow}`;
    let result = this.materials.get(key);
    if (!result) {
      const parameters: THREE.MeshStandardMaterialParameters = {
        color, roughness: surface === 'metal' ? .72 : .94,
        metalness: surface === 'metal' ? .42 : 0,
        ...(glow ? { emissive: color, emissiveIntensity: .7 } : {}),
      };
      if (surface === 'plain') result = new THREE.MeshStandardMaterial(parameters);
      else {
        // The photograph supplies the surface colour; a pale tint preserves
        // it under the overcast sky instead of multiplying two dark colours.
        parameters.color = new THREE.Color(color).lerp(new THREE.Color('#ffffff'), surface === 'metal' ? .12 : surface === 'soil' ? .42 : .68);
        result = createLakeMaterial(surface === 'soil' ? 'ground' : surface, parameters);
      }
      this.materials.set(key, result);
    }
    return result;
  }
  mesh(geometry: THREE.BufferGeometry, color: string, x = 0, y = 0, z = 0,
    surface: Surface = 'plain', glow = false) {
    const result = new THREE.Mesh(geometry, this.material(color, surface, glow));
    result.position.set(x, y, z); result.castShadow = true; result.receiveShadow = true;
    this.group.add(result); return result;
  }
  box(size: [number, number, number], color: string, x = 0, y = 0, z = 0, surface: Surface = 'metal', glow = false) {
    return this.mesh(new THREE.BoxGeometry(...size), color, x, y, z, surface, glow);
  }
  cylinder(top: number, bottom: number, height: number, color: string,
    x = 0, y = 0, z = 0, surface: Surface = 'metal', sides = 12) {
    return this.mesh(new THREE.CylinderGeometry(top, bottom, height, sides), color, x, y, z, surface);
  }
  rod(a: THREE.Vector3, b: THREE.Vector3, radius: number, color: string, surface: Surface = 'metal') {
    const delta = b.clone().sub(a);
    const result = this.cylinder(radius, radius, delta.length(), color, 0, 0, 0, surface, 8);
    result.position.copy(a).add(b).multiplyScalar(.5);
    result.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
    return result;
  }
  sign(text: string, width: number, height: number, x: number, y: number, z: number, accent = false) {
    const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = accent ? '#b26f42' : '#283330'; ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = '#c5c5b4'; ctx.lineWidth = 2; ctx.strokeRect(10, 10, 492, 108);
    ctx.fillStyle = '#e0dfd1'; ctx.font = '500 42px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(translateText(text), 256, 65, 475);
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshStandardMaterial({ map: texture, roughness: .8 });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
    sign.position.set(x, y, z); this.group.add(sign); return sign;
  }
  bolts(width: number, height: number, x: number, y: number, z: number) {
    for (const dx of [-1, 1]) for (const dy of [-1, 1]) {
      const bolt = this.cylinder(.009, .009, .013, '#91968b', x + dx * width / 2, y + dy * height / 2, z, 'metal', 6);
      bolt.rotation.x = Math.PI / 2;
    }
  }
}

export function createTree(seed: number): THREE.Group {
  const p = new Prop(), rand = random(seed * 977 + 83);
  const profile=Math.floor(rand()*3),gapLevel=1+Math.floor(rand()*6),gapSide=rand()>.5?1:-1;
  const crownWidth=profile===0?.76:profile===1?.92:1,lean=(rand()-.5)*.07;
  p.cylinder(.023, .082, 2.48, '#6c6050', 0, 1.24, 0, 'wood', 10);
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.lineCap = 'round';
  // A real alpha silhouette: small needle sprays along branching twigs. It is
  // shared by the crossed cards of this tree, with no opaque conical canopy.
  const twig = (ax: number, ay: number, bx: number, by: number, density: number) => {
    ctx.strokeStyle = '#6c6950'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    const dx = bx - ax, dy = by - ay, length = Math.hypot(dx, dy);
    const nx = -dy / length, ny = dx / length;
    for (let i = 0; i < density; i++) {
      const t = .08 + i / density * .92, x = ax + dx * t, y = ay + dy * t;
      for (const side of [-1, 1]) {
        const needle = 5 + rand() * (profile===1?8:12), green = 86 + Math.floor(rand() * 43);
        ctx.strokeStyle = `rgb(${Math.round(green * .79)},${green},${Math.round(green * .63)})`;
        ctx.lineWidth = 1.2 + rand() * .8;
        ctx.beginPath(); ctx.moveTo(x, y);
        ctx.lineTo(x + nx * needle * side + dx / length * 6, y + ny * needle * side + dy / length * 6);
        ctx.stroke();
      }
    }
  };
  twig(128, 246, 127, 15, 44);
  for (let level = 0; level < 10; level++) {
    const y = 224 - level * 18.5+(rand()-.5)*7, width = (101 - level * 8.3)*(.75+rand()*.25);
    for (const side of [-1, 1]) {
      if(side===gapSide&&(level===gapLevel||profile===1&&level===gapLevel+1))continue;
      const endX = 128 + side * width, endY = y - 17 - rand() * 14;
      twig(128, y + 8, endX, endY, profile===1?12:18);
      for (let spray = 1; spray < 5; spray++) {
        const t = spray / 5, x = 128 + (endX - 128) * t, yy = y + 8 + (endY - y - 8) * t;
        twig(x, yy, x + side * (7 + rand() * 11), yy - 17 - rand() * 14, 8);
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const needles = new THREE.MeshStandardMaterial({ map: texture, color: ['#c2c7aa','#b7c5ad','#c4c8b7'][profile],
    roughness: 1, metalness: 0, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide,
    alphaTest: .42, alphaToCoverage: true, emissive: '#526144', emissiveIntensity: .06 });
  // Vary the silhouette within the old horizontal envelope, never adding to
  // the previous ceiling of fifteen cards and nine structural branches.
  const tiers=profile===1?4:5;
  for (let tier = 0; tier < tiers; tier++) {
    const fraction=tier/(tiers-1),y=.95+fraction*1.32+(rand()-.5)*.12;
    const radius=(.62-fraction*.42)*crownWidth*(.87+rand()*.13),height=(.81-fraction*.16)*(.85+rand()*.15);
    for (let axis = 0; axis < 3; axis++) {
      if(profile===1&&tier===1&&axis===1||profile===2&&tier===2&&axis===gapLevel%3)continue;
      const card = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2.1, height, 1, 2), needles);
      card.position.set(lean*fraction+(rand()-.5)*.045,y+height*.37,(rand()-.5)*.045);
      card.rotation.set((axis-1)*.19+(rand()-.5)*.23,
        axis*Math.PI/3+tier*1.19+(rand()-.5)*.42,(rand()-.5)*.17);
      card.castShadow = true; card.receiveShadow = true;
      p.group.add(card);
      if (tier < 3) {
        const angle = axis * Math.PI * 2 / 3 + tier * 1.5;
        p.rod(new THREE.Vector3(0, y, 0), new THREE.Vector3(Math.cos(angle) * radius * .85,
          y - .10, Math.sin(angle) * radius * .85), .013, '#675e4c', 'wood');
      }
    }
  }
  const widthScale=.86+rand()*.10;
  p.group.scale.set(widthScale,.83+rand()*.50,widthScale); p.group.rotation.y = rand() * Math.PI * 2;
  return p.group;
}

export function createCabin(roof = '#555b59'): THREE.Group {
  const p = new Prop();
  p.box([2.34, .09, 1.20], '#85867d', 0, .045, 0, 'concrete');
  boxSurfaceScale(p.box([2.20, .95, 1.08], C.concrete, 0, .55, 0, 'wood'),[2.20,.95,1.08],1.25);
  p.box([2.25, .15, 1.12], '#73756c', 0, .17, 0, 'concrete');
  // Pitched sheet roof with standing seams and gutter.
  const shape = new THREE.Shape();
  shape.moveTo(-1.23, 0); shape.lineTo(0, .23); shape.lineTo(1.23, 0); shape.closePath();
  p.mesh(new THREE.ExtrudeGeometry(shape, { depth: 1.26, bevelEnabled: false }), roof, 0, 1.04, -.63, 'metal');
  for (const x of [-.95, -.65, -.35, 0, .35, .65, .95]) {
    p.box([.018, .025, 1.29], '#727775', x, 1.28 - Math.abs(x) * .187, 0);
  }
  for (const x of [-1.12, 1.12]) p.box([.065, .065, 1.30], '#454e4c', x, 1.06);
  for(const z of [-.61,.61])for(const side of [-1,1]){
    const fascia=p.box([1.25,.045,.035],'#b2b1a3',side*.60,1.16,z,'wood');fascia.rotation.z=-side*.184;
    boxSurfaceScale(fascia,[1.25,.045,.035],1.25);
  }
  for(const x of [-1.08,1.08])p.box([.055,.87,.065],'#9ca499',x,.58,.55,'wood');
  p.box([.34, .71, .025], '#2d3835', -.34, .455, .552);
  boxSurfaceScale(p.box([.30, .65, .018], '#59615c', -.34, .45, .573, 'wood'),[.30,.65,.018],1.25);
  p.box([.25, .27, .008], '#666e65', -.34, .59, .589, 'wood');
  p.box([.25, .22, .008], '#515b53', -.34, .28, .589, 'wood');
  for (const y of [.24, .68]) p.box([.028, .055, .021], '#858a7a', -.49, y, .60);
  p.box([.018, .12, .027], '#a4a798', -.24, .43, .60);
  p.box([.36, .07, .16], '#93958b', -.34, .11, .62, 'concrete');
  for(const x of [-.515,-.165])p.box([.025,.72,.045],'#aaa995',x,.455,.596,'wood');
  p.box([.375,.03,.045],'#aaa995',-.34,.82,.596,'wood');
  p.box([.32,.012,.075],'#a4a492',-.34,.151,.63,'metal');
  p.sign('FIELD STATION', .53, .13, -.34, .91, .557);
  for (const x of [-.82, .58]) {
    p.box([.36, .28, .045], '#343f3b', x, .68, .555);
    const glass = p.box([.30, .22, .048], '#687b79', x, .68, .58, 'plain');
    glass.material.roughness = .19; glass.material.metalness = .20;
    // Sky reflection bands sit behind the iron mullions.
    const reflection = p.box([.12, .19, .002], '#849a94', x - .065, .68, .606, 'plain');
    reflection.material.transparent = true; reflection.material.opacity = .19;
    reflection.castShadow = false;
    for (const dx of [-.105, 0, .105]) p.box([.014, .25, .025], C.trim, x + dx, .68, .617);
    p.box([.34, .018, .025], C.trim, x, .68, .619);
    for(const dx of [-.185,.185])p.box([.027,.32,.06],'#a5ada1',x+dx,.68,.59,'wood');
    for(const y of [.52,.84])p.box([.40,.027,.06],'#a5ada1',x,y,.59,'wood');
    p.box([.40, .03, .10], '#797c72', x, .52, .59, 'concrete');
  }
  p.box([.20, .19, .10], '#6b716c', 1.13, .69, .16);
  for (let y = .63; y < .77; y += .025) p.box([.013, .008, .16], '#333e39', 1.188, y, .16);
  p.box([.42, .03, .10], '#3a4440', -.34, .81, .62);
  const doorLight = p.box([.35, .027, .065], '#e0d0a3', -.34, .788, .65, 'plain', true);
  doorLight.material.emissiveIntensity = 2.2;
  for (const x of [-.52, -.16]) p.box([.018, .043, .09], '#657065', x, .788, .65);
  // Gutter drain, conduit and wall anchors keep the broad facade articulated.
  p.cylinder(.021, .021, .84, '#687266', 1.035, .57, .575);
  for (const y of [.27, .71]) p.box([.075, .032, .055], '#929587', 1.035, y, .572);
  p.rod(new THREE.Vector3(1.035, .15, .575), new THREE.Vector3(1.035, .10, .67), .022, '#687266');
  p.rod(new THREE.Vector3(.85, .55, .567), new THREE.Vector3(.85, .91, .567), .009, '#646f62');
  p.rod(new THREE.Vector3(.85, .91, .567), new THREE.Vector3(.42, .91, .567), .009, '#646f62');
  p.box([.12, .13, .035], '#6c7668', .42, .91, .565);
  p.cylinder(.035, .045, .26, '#636c66', .75, 1.34, -.22);
  p.cylinder(.06, .06, .028, '#92958a', .75, 1.48, -.22);
  p.box([.26, .43, .16], '#5b645a', .85, .31, .68);
  p.sign('02', .11, .075, .85, .35, .768, true);
  p.bolts(.21, .36, .85, .31, .766);
  p.box([.11, .025, .016], '#9da38c', .85, .22, .775);
  return p.group;
}

function terminal(label: string, active: boolean, completed = false): THREE.Group {
  const p = new Prop(), signal = completed ? '#88b29a' : active ? '#bb9261' : '#59625a';
  p.box([.44, .08, .35], '#8d9085', 0, .04, 0, 'concrete');
  p.box([.31, .57, .24], '#565f59', 0, .36);
  p.box([.37, .28, .17], '#3b4643', 0, .76, -.025);
  p.box([.28, .15, .016], '#20332f', 0, .78, .073, 'plain');
  for (let row = 0; row < 4; row++) {
    p.box([.16 - row % 2 * .05, .009, .005], signal, -.025, .825 - row * .025, .084, 'plain', active);
  }
  p.box([.37, .035, .20], '#737a6d', 0, .61, .08).rotation.x = .14;
  for (const x of [-.11, -.055, 0, .055, .11]) p.box([.023, .012, .025], '#202c29', x, .637, .11);
  p.sign(label, .31, .075, 0, .935, .067, active);
  p.box([.36, .10, .14], '#4c5750', 0, .93, -.02);
  // The sign is just in front of the radio's upper enclosure.
  p.cylinder(.008, .012, .43, '#899184', -.14, 1.15, -.075, 'metal', 6);
  p.cylinder(.022, .022, .025, '#414e46', -.14, .94, -.075);
  p.box([.20, .08, .012], '#272f2b', 0, .25, .126);
  for (let i = 0; i < 5; i++) p.box([.14, .004, .005], '#798074', 0, .23 + i * .012, .135);
  p.bolts(.26, .48, 0, .35, .13);
  p.box([.035, .12, .015], C.orange, .145, .46, .135);
  return p.group;
}

/** A radio left on a workbench: the person speaking is elsewhere on the lake. */
function fieldRadio(): THREE.Group {
  const p = new Prop();
  p.box([.68, .055, .50], '#746957', 0, .37, 0, 'wood');
  for (const x of [-.27, .27]) for (const z of [-.18, .18]) {
    p.box([.045, .34, .045], '#4b5750', x, .18, z);
  }
  p.box([.57, .035, .035], '#4b5750', 0, .17, -.18);
  p.box([.39, .24, .23], '#445d59', -.045, .52, -.045);
  p.box([.35, .20, .014], '#283e3c', -.045, .52, .08);
  for (let i = 0; i < 6; i++) p.box([.12, .008, .012], '#889587', -.12, .465 + i * .022, .092);
  p.box([.135, .055, .014], '#192d2d', .055, .58, .098);
  p.box([.105, .014, .007], '#e5bd72', .055, .58, .108, 'plain', true);
  p.box([.007, .046, .009], '#e9dbc0', .079, .58, .111);
  for (const x of [.015, .095]) {
    const knob = p.cylinder(.023, .023, .028, '#929f8e', x, .49, .113, 'metal', 12);
    knob.rotation.x = Math.PI / 2;
  }
  p.box([.27, .018, .035], '#9caa95', -.045, .68, -.045);
  for (const x of [-.175, .085]) p.box([.018, .055, .035], '#9caa95', x, .65, -.045);
  p.rod(new THREE.Vector3(-.20, .63, -.13), new THREE.Vector3(-.26, 1.03, -.16), .007, '#bdc3ab');
  // A folded chart and pencil make the station feel used, without adding another control.
  p.box([.18, .007, .24], '#c4bfa2', .21, .405, .07, 'plain');
  for (let i = 0; i < 3; i++) p.box([.13 - i * .02, .003, .008], '#6e8277', .21, .411, .005 + i * .05, 'plain');
  const pencil = p.cylinder(.005, .005, .16, '#bb8b45', .27, .418, .07, 'plain', 6);
  pencil.rotation.x = Math.PI / 2;
  p.sign('艾琳 · 无线电', .31, .065, -.045, .665, .085);
  p.sign('灯站 →', .22, .065, .19, .31, .256);
  p.group.userData.footprint = { halfWidth: .34, halfDepth: .25 };
  return p.group;
}

/** The optional observation exercise is a stone artefact, not another computer. */
function carvedSeal(entity: Entity): THREE.Group {
  const p = new Prop();
  p.box([.78, .065, .60], '#777d70', 0, .033, 0, 'concrete');
  p.box([.50, .23, .36], '#616d65', 0, .18, -.04, 'concrete');
  const reading = new THREE.Group(); reading.position.set(0, .51, -.02); reading.rotation.x = -.42;
  p.group.add(reading);
  const slab = new Prop();
  slab.box([.74, .49, .075], '#82877b', 0, 0, 0, 'rock');
  const index = Number(entity.id.split('-').at(-1)) || 0;
  const examples = index === 0
    ? [[1, 0, 0, 1, 1, 0, 0, 0, 0], [0, 0, 1, 0, 1, 1, 0, 0, 0]]
    : index === 1
      ? [[1, 1, 0, 0, 1, 0, 0, 0, 0], [0, 1, 1, 0, 0, 1, 0, 0, 0]]
      : [[1, 1, 1, 1, 0, 1, 1, 1, 1], [1, 1, 1, 1, 1, 1, 1, 1, 1]];
  for (let side = 0; side < 2; side++) {
    const center = side === 0 ? -.19 : .19;
    slab.box([.27, .27, .009], '#344b48', center, .035, .043, 'plain');
    for (let cell = 0; cell < 9; cell++) slab.box([.065, .065, .009], examples[side][cell] ? '#bfac78' : '#53645b',
      center + ((cell % 3) - 1) * .077, .112 - Math.floor(cell / 3) * .077, .050, 'plain', entity.completed && !!examples[side][cell]);
  }
  slab.box([.045, .009, .009], '#bfac78', 0, .035, .048, 'plain');
  const arrow = slab.box([.020, .009, .009], '#bfac78', .018, .041, .048, 'plain'); arrow.rotation.z = -.55;
  slab.sign(['镜面刻痕', '迁徙刻痕', '补全刻痕'][index] ?? '旧日刻痕', .45, .065, 0, -.175, .045);
  reading.add(slab.group);
  p.group.userData.footprint = { halfWidth: .39, halfDepth: .30 };
  return p.group;
}

function portal(open: boolean, completed: boolean): THREE.Group {
  const p = new Prop(), signal = completed ? '#8cae9b' : open ? '#93aeb0' : '#5b6663';
  p.box([1.12, .08, .55], '#747d74', 0, .04, 0, 'concrete');
  for (const x of [-.43, .43]) {
    p.box([.25, 1.17, .32], '#9b9c8e', x, .66, 0, 'concrete');
    p.box([.28, .13, .36], '#6c746c', x, .16);
    p.box([.035, .82, .018], C.dark, x - Math.sign(x) * .10, .72, .18);
    p.box([.015, .61, .022], signal, x - Math.sign(x) * .10, .72, .191, 'plain', open);
    for (let i = 0; i < 3; i++) {
      const stripe = p.box([.17, .035, .014], i % 2 ? '#3b443e' : C.orange, x, .28 + i * .055, .173);
      stripe.rotation.z = -.34;
    }
    p.bolts(.13, .70, x, .78, .17);
  }
  p.box([1.11, .23, .34], '#a9a99a', 0, 1.28, 0, 'concrete');
  p.sign(open ? 'RELAY / ONLINE' : 'RELAY / STANDBY', .69, .11, 0, 1.28, .177);
  p.box([.57, .91, .04], '#223d3f', 0, .68, -.075, 'plain');
  for (let i = 0; i < 7; i++) p.box([.47, .012, .012], signal, 0, .32 + i * .12, -.04, 'plain', open);
  p.box([.57, .03, .045], '#bcc0a8', 0, 1.14, .02, 'plain', open);
  return p.group;
}

/** A shore instrument, not a doorway that invites walking through its collider. */
function relayStation(entity:Entity,locked:boolean):THREE.Group {
  const p=new Prop(),index=Number(entity.id.split('-').at(-1));
  const state=entity.completed?'recovered':locked?'locked':'available';
  const accent=entity.completed?'#c4dfad':locked?'#4c5c58':'#ceab6b';
  // Every solid part stays inside the server's existing .5-unit entity circle.
  const foundation=p.box([.78,.08,.54],'#969f96',0,.04,0,'concrete');
  boxSurfaceScale(foundation,[.78,.08,.54],1.5);
  p.box([.55,.37,.40],'#536663',0,.265,-.035,'metal');
  p.box([.58,.045,.43],'#77837b',0,.46,-.035,'metal');
  for(const x of [-.20,.20])p.box([.025,.25,.016],'#354641',x,.26,.172,'metal');
  for(let i=0;i<4;i++)p.box([.006,.015,.22],'#273b39',.280,.22+i*.042,-.03,'plain');
  p.bolts(.43,.25,0,.265,.172);

  // The eye-height lens and its brass focus wheel explain where to interact.
  p.box([.44,.35,.25],'#374c4d',0,.665,-.04,'metal');
  const barrel=p.cylinder(.205,.205,.23,'#7d806c',0,.665,.115,'metal',24);barrel.rotation.x=Math.PI/2;
  const rim=p.mesh(new THREE.TorusGeometry(.177,.024,8,28),'#b5aa81',0,.665,.245,'metal');
  rim.rotation.z=Math.PI/8;
  const glass=p.mesh(new THREE.CircleGeometry(.151,28),locked?'#283936':'#567c80',0,.665,.255,'plain',!locked);
  glass.material.roughness=locked?.82:.18;glass.material.metalness=locked?.25:.12;
  glass.material.emissiveIntensity=entity.completed?.48:locked?0:.065;
  glass.name='relay-lens';glass.userData.recoveryIndicator=true;
  if(locked){
   for(const y of [-.075,0,.075])p.box([.25,.018,.012],'#566663',0,.665+y,.265,'metal');
  }else{
   const ring=p.mesh(new THREE.TorusGeometry(.109,.006,6,24),'#99b4ab',0,.665,.260,'plain');
   const center=p.mesh(new THREE.CircleGeometry(.048,20),'#142d35',0,.665,.262,'plain');
   ring.userData.nativePreviewFallback=center.userData.nativePreviewFallback=true;
   // A square fits wholly inside the round lens: all 64×64 native pixels stay
   // visible. The relay presentation owns the optional texture, not this model.
   const screen=new THREE.Mesh(new THREE.PlaneGeometry(.208,.208),new THREE.MeshBasicMaterial({color:0xffffff,toneMapped:false}));
   screen.name='relay-native-preview';screen.position.set(0,.665,.267);screen.visible=false;
   p.group.add(screen);
  }
  const focus=p.cylinder(.067,.067,.041,'#aa9a70',.265,.57,.10,'metal',16);focus.rotation.z=Math.PI/2;
  p.box([.16,.055,.09],'#a7aa96',-.12,.485,.17,'metal');

  // Identity and completion are separate: an available instrument has not yet
  // recovered its native signal, and never labels itself ONLINE prematurely.
  p.box([.66,.16,.055],'#364e4e',0,.985,-.005,'metal');
  p.sign(`${['Ⅰ','Ⅱ','Ⅲ'][index]??'·'}  ${entity.name}`,.62,.115,0,.986,.025);
  p.sign(entity.completed?'信标已接通':locked?'等待上游信标':'透镜待探索',.49,.09,0,.32,.176);
  p.cylinder(.014,.021,.58,'#7e8c81',-.275,.89,-.10,'metal',8);
  p.cylinder(.065,.065,.025,'#2c4542',-.275,1.177,-.10,'metal',12);
  const beacon=p.cylinder(.046,.046,.085,accent,-.275,1.23,-.10,'plain',16);
  beacon.material.emissive.set(accent);beacon.material.emissiveIntensity=entity.completed?1.75:locked?0:.10;
  beacon.material.roughness=.27;beacon.name='relay-beacon';beacon.userData.recoveryIndicator=true;
  p.cylinder(.063,.063,.025,'#667a6c',-.275,1.283,-.10,'metal',12);
  p.cylinder(.009,.015,.62,'#768780',.268,1.02,-.14,'metal',8);
  p.rod(new THREE.Vector3(.17,1.21,-.14),new THREE.Vector3(.365,1.21,-.14),.007,'#a4aca0','metal');
  p.group.userData.footprint={radius:.475};
  p.group.userData.relay={index,state,interactionHeight:.665};
  return p.group;
}

export function createLantern(color = '#c4ba98'): THREE.Group {
  const p = new Prop();
  p.box([.20, .045, .20], '#737a70', 0, .0225, 0, 'concrete');
  p.cylinder(.025, .035, .86, '#5f6960', 0, .45);
  p.box([.19, .12, .13], '#3e4841', 0, .93);
  const lamp = p.box([.145, .07, .018], color, 0, .93, .074, 'plain', true);
  lamp.material.emissiveIntensity = 2;
  p.box([.23, .025, .18], '#515d53', 0, 1.005, .015);
  p.box([.025, .07, .025], C.trim, 0, .93, .085);
  p.bolts(.14, .07, 0, .93, .082);
  return p.group;
}

export function createFlower(color: string): THREE.Group {
  const p = new Prop();
  p.cylinder(.006, .009, .16, '#58634a', 0, .08, 0, 'plain', 5);
  for (let i = 0; i < 4; i++) {
    const angle = i * Math.PI / 2;
    const petal = p.mesh(new THREE.SphereGeometry(.021, 6, 4), color,
      Math.cos(angle) * .021, .17, Math.sin(angle) * .021);
    petal.scale.y = .35;
  }
  p.mesh(new THREE.SphereGeometry(.012, 6, 4), '#b3a16d', 0, .174);
  return p.group;
}

function garden(scene: WorldScene): THREE.Group {
  const p = new Prop(), state = scene.world_view.camp?.garden;
  p.box([.85, .06, .72], state?.watered ? '#453f31' : '#615746', 0, .03, 0, 'soil');
  for (const z of [-.38, .38]) p.box([.94, .10, .045], '#6e6653', 0, .05, z, 'wood');
  for (const x of [-.45, .45]) p.box([.045, .10, .79], '#6e6653', x, .05, 0, 'wood');
  for (const z of [-.22, 0, .22]) {
    p.box([.80, .025, .055], '#3b392e', 0, .065, z, 'soil');
    if (!state?.planted) continue;
    for (const x of [-.25, 0, .25]) {
      if (state.growth >= 2) {
        const flower = createFlower('#a59482'); flower.position.set(x, .08, z); p.group.add(flower);
      } else {
        const leaf = p.mesh(new THREE.ConeGeometry(.035, .11 + state.growth * .05, 5), '#687356', x, .12, z);
        leaf.rotation.z = x * .7;
      }
    }
  }
  return p.group;
}

function campfire(): THREE.Group {
  const p = new Prop();
  for (let i = 0; i < 9; i++) {
    const angle = i * Math.PI * 2 / 9;
    const rock = p.mesh(new THREE.IcosahedronGeometry(.086), '#77786c', Math.cos(angle) * .26, .05, Math.sin(angle) * .26, 'rock');
    rock.scale.y = .65;
  }
  for (const angle of [-.6, .6]) {
    const log = p.cylinder(.042, .045, .43, '#423d32', 0, .08, 0, 'wood', 7);
    log.rotation.set(Math.PI / 2, 0, angle);
  }
  const flame = p.mesh(new THREE.ConeGeometry(.11, .27, 7), '#b37d41', 0, .19, 0, 'plain', true);
  flame.name = 'flame';
  p.mesh(new THREE.ConeGeometry(.06, .17, 6), '#d5af6c', .02, .145, .035, 'plain', true);
  return p.group;
}

function bell(completed: boolean): THREE.Group {
  const p = new Prop();
  p.box([.65, .07, .48], '#83877c', 0, .035, 0, 'concrete');
  for (const x of [-.24, .24]) p.box([.055, .83, .07], '#606a5d', x, .49);
  p.box([.62, .07, .11], '#737968', 0, .94);
  p.cylinder(.014, .014, .12, '#7e8064', 0, .84);
  p.cylinder(.10, .19, .25, '#a99a6f', 0, .67, 0, 'metal', 20);
  const rim = p.mesh(new THREE.TorusGeometry(.19, .018, 6, 24), '#b5aa7d', 0, .54, 0, 'metal');
  rim.rotation.x = Math.PI / 2;
  p.cylinder(.015, .025, .07, '#676650', 0, .49);
  p.sign(completed ? 'SIGNAL RECEIVED' : 'RETURN SIGNAL', .54, .10, 0, 1.04, .06);
  p.box([.03, .03, .03], completed ? '#92ab87' : '#ab784b', .26, 1.04, .08, 'plain', true);
  return p.group;
}

function supply(entity: Entity): THREE.Group {
  const p = new Prop();
  if (entity.completed) { p.box([.48, .025, .32], '#696652', 0, .0125, 0, 'wood'); return p.group; }
  p.box([.55, .34, .39], entity.locked ? '#676b5d' : '#81745b', 0, .20, 0, 'wood');
  p.box([.58, .045, .42], '#776c56', 0, .392, 0, 'wood');
  for (const x of [-.20, .20]) p.box([.04, .38, .43], '#4a534a', x, .215);
  p.box([.07, .11, .022], '#a5a58a', 0, .30, .227);
  p.sign('FIELD SUPPLY', .25, .075, 0, .19, .203);
  p.bolts(.46, .25, 0, .20, .225);
  return p.group;
}

export function createEntity(entity: Entity, scene: WorldScene): THREE.Group {
  const order = scene.world_view.quest_order ?? [], index = entity.challenge_id ? order.indexOf(entity.challenge_id) : -1;
  const locked = entity.locked ?? (index >= 0 && order.slice(0, index).some(id => !scene.progress.completed.includes(id)));
  let group: THREE.Group;
  switch (entity.kind) {
    case 'guide': group = fieldRadio(); break;
    case 'mentor': group = terminal('GUILD / COMMS', true); break;
    case 'engineer': group = terminal('ENGINEERING', !locked, entity.completed); break;
    case 'merchant': group = terminal('SUPPLY CONTROL', !locked, entity.completed); break;
    case 'portal': group = portal(scene.progress.portal_open || scene.world_view.entities.filter(e => e.challenge_id).every(e => e.completed), scene.progress.portal_open); break;
    case 'gate': group = relayStation(entity,locked); break;
    case 'bell': group = bell(entity.completed); break;
    case 'garden': group = garden(scene); break;
    case 'campfire': group = campfire(); break;
    case 'find': group = supply(entity); break;
    case 'seal': group = carvedSeal(entity); break;
    default: group = terminal(entity.kind === 'seal' ? 'ARCHIVE TERMINAL' : entity.kind === 'rune' ? 'RELAY CONTROL' : 'FIELD TERMINAL', !locked, entity.completed);
  }
  group.name = `entity-${entity.id}`; group.userData.entityId = entity.id;
  return group;
}

export function createBoat(color: string): THREE.Group {
  const p = new Prop(), shape = new THREE.Shape();
  shape.moveTo(-.30, .09); shape.lineTo(-.18, -.035); shape.lineTo(.18, -.035);
  shape.lineTo(.30, .09); shape.lineTo(0, .04); shape.closePath();
  p.mesh(new THREE.ExtrudeGeometry(shape, { depth: .16, bevelEnabled: false }), '#b4afa0', 0, .03, -.08);
  const fold = new THREE.Shape(); fold.moveTo(-.13, 0); fold.lineTo(0, .18); fold.lineTo(.13, 0); fold.closePath();
  const folded = p.mesh(new THREE.ShapeGeometry(fold), '#ccc6b5', 0, .07); folded.material.side = THREE.DoubleSide;
  p.cylinder(.035, .04, .075, '#4d594b', .08, .115, .03);
  p.box([.024, .035, .025], color, .08, .14, .03, 'plain', true);
  p.group.rotation.y = -.25;
  return p.group;
}

export function createCompanion(colors: string[]): THREE.Group {
  // Reinterpret the existing companion reward as a small floating field sensor.
  const p = new Prop();
  p.box([.20, .11, .14], '#747e70');
  p.box([.10, .065, .018], '#263a36', 0, 0, .08);
  p.box([.06, .012, .012], colors[0] ?? '#b4b27e', 0, 0, .095, 'plain', true);
  for (const x of [-.14, .14]) {
    p.box([.08, .025, .08], '#414e45', x, 0);
    const guard = p.mesh(new THREE.TorusGeometry(.055, .007, 5, 16), '#8b9380', x, .018, 0, 'metal');
    guard.rotation.x = Math.PI / 2;
  }
  p.box([.026, .025, .026], colors[1] ?? '#9c8e72', -.06, .065, 0, 'plain', true);
  return p.group;
}

function containerPaint(color: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d')!, rand = random(3279);
  ctx.fillStyle = color; ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = i % 2 ? 'rgba(232,229,203,.045)' : 'rgba(15,24,25,.08)';
    ctx.fillRect(rand() * 256, rand() * 256, .8 + rand() * 2, .5 + rand() * 2);
  }
  for (let i = 0; i < 26; i++) {
    const x = rand() * 256, y = rand() > .35 ? rand() * 38 + 211 : rand() * 256;
    const radius = 2 + rand() * 11;
    const rust = ctx.createRadialGradient(x, y, 0, x, y, radius);
    rust.addColorStop(0, 'rgba(116,65,34,.55)'); rust.addColorStop(.4, 'rgba(88,52,32,.36)');
    rust.addColorStop(1, 'rgba(67,44,31,0)');
    ctx.fillStyle = rust; ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    const streak = ctx.createLinearGradient(0, y, 0, Math.min(256, y + 38));
    streak.addColorStop(0, 'rgba(105,62,35,.27)'); streak.addColorStop(1, 'rgba(105,62,35,0)');
    ctx.fillStyle = streak; ctx.fillRect(x - 1, y, 2 + rand() * 2, 34);
  }
  ctx.strokeStyle = 'rgba(182,182,157,.23)'; ctx.lineWidth = .7;
  for (let i = 0; i < 22; i++) {
    const x = rand() * 256, y = rand() * 256;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + rand() * 31, y + 1); ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.anisotropy = 4;
  return texture;
}

/** ISO-style cargo container. Long axis is X; cargo doors face +X. */
export function createContainer(color = '#75473d'): THREE.Group {
  const p = new Prop(), paint = containerPaint(color);
  const painted = new THREE.MeshStandardMaterial({ map: paint, bumpMap: paint, bumpScale: .004,
    metalness: .43, roughness: .64 });
  const hull = new THREE.Mesh(new THREE.BoxGeometry(2.76, 1.01, .98), painted);
  hull.position.y = .525; hull.castShadow = hull.receiveShadow = true; p.group.add(hull);
  // Corrugations share one draw call, including the roof ribs.
  const ribs = new THREE.InstancedMesh(new THREE.BoxGeometry(.036, .92, .035), painted, 78);
  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), rotation = new THREE.Quaternion();
  let index = 0;
  for (let i = 0; i < 26; i++) {
    const x = -1.30 + i * .104;
    for (const z of [-.502, .502]) {
      position.set(x, .525, z); rotation.identity();
      matrix.compose(position, rotation, new THREE.Vector3(1, 1, 1)); ribs.setMatrixAt(index++, matrix);
    }
    position.set(x, 1.045, 0); rotation.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
    matrix.compose(position, rotation, new THREE.Vector3(1, 1, 1)); ribs.setMatrixAt(index++, matrix);
  }
  ribs.castShadow = ribs.receiveShadow = true; p.group.add(ribs);
  for (const x of [-1.37, 1.37]) for (const z of [-.48, .48]) {
    p.box([.075, 1.05, .075], '#555c53', x, .525, z);
    for (const y of [.042, 1.008]) {
      p.box([.095, .085, .10], '#7c7e6b', x, y, z);
      p.box([.042, .022, .004], '#242c28', x, y, z + Math.sign(z) * .052);
    }
  }
  for (const y of [.035, 1.015]) for (const z of [-.48, .48]) {
    p.box([2.80, .07, .065], '#515b52', 0, y, z);
  }
  for (const x of [-1.38, 1.38]) for (const y of [.035, 1.015]) {
    p.box([.065, .07, .96], '#515b52', x, y, 0);
  }
  // Twin doors, hinges, vertical lock rods and lever handles.
  for (const z of [-.235, .235]) {
    p.box([.024, .92, .45], color, 1.397, .525, z);
    p.box([.012, .89, .012], '#303a32', 1.414, .525, z + Math.sign(z) * .215);
    for (const dz of [-.13, .13]) {
      p.cylinder(.010, .010, .88, '#9b9f8c', 1.431, .525, z + dz, 'metal', 8);
      for (const y of [.17, .89]) p.box([.025, .04, .035], '#757e6d', 1.435, y, z + dz);
      p.box([.026, .025, .11], '#a4a793', 1.455, .44, z + dz + .04);
    }
    for (const y of [.19, .51, .86]) p.box([.035, .045, .075], '#939782', 1.429, y, z + Math.sign(z) * .205);
  }
  const serial = p.sign('GEBU 308142 6', .46, .115, 1.419, .79, -.18);
  serial.rotation.y = Math.PI / 2;
  p.sign('GEB / SHIPPING', .64, .14, -.84, .79, .528);
  p.sign('MAX. GROSS 30 480 KG', .44, .07, -.94, .61, .528);
  for (const x of [-1.20, 1.20]) {
    p.box([.10, .028, .009], '#c7bc8b', x, .15, .532, 'plain');
    p.box([.10, .028, .009], '#9e7247', x, .19, .532, 'plain');
  }
  p.group.name = 'cargo-container';
  return p.group;
}

/** Nine-metre mast with three downward-facing floodlights; emits no scene lights. */
export function createFloodlight(): THREE.Group {
  const p = new Prop();
  p.box([.38, .12, .38], '#777e74', 0, .06, 0, 'concrete');
  p.box([.25, .032, .25], '#5b655e', 0, .135);
  p.cylinder(.033, .057, 2.94, '#6c766d', 0, 1.62, 0, 'metal', 12);
  for (const x of [-.09, .09]) for (const z of [-.09, .09]) p.cylinder(.014, .014, .03, '#9d9e8a', x, .17, z, 'metal', 6);
  p.box([.17, .26, .12], '#515f54', 0, .53, .09);
  p.sign('POWER / 04', .13, .047, 0, .54, .155);
  p.rod(new THREE.Vector3(.035, .25, .06), new THREE.Vector3(.035, 2.93, .06), .006, '#242f28');
  p.box([1.03, .055, .055], '#758070', 0, 2.99);
  p.rod(new THREE.Vector3(-.43, 2.97, 0), new THREE.Vector3(0, 2.69, 0), .016, '#6d7768');
  p.rod(new THREE.Vector3(.43, 2.97, 0), new THREE.Vector3(0, 2.69, 0), .016, '#6d7768');
  for (const x of [-.36, 0, .36]) {
    const head = new Prop();
    head.box([.30, .22, .12], '#3b4841');
    for (const y of [-.075, -.025, .025, .075]) head.box([.29, .012, .045], '#627063', 0, y, -.075);
    head.box([.265, .185, .02], '#79877a', 0, 0, .072);
    const lens = head.box([.231, .15, .012], '#dce8e3', 0, 0, .087, 'plain', true);
    lens.material.emissiveIntensity = 5;
    lens.castShadow = false;
    for (const xx of [-.10, 0, .10]) head.box([.009, .16, .009], '#5d6e61', xx, 0, .099);
    head.group.position.set(x, 3.115, .035); head.group.rotation.x = .43;
    p.group.add(head.group);
    p.rod(new THREE.Vector3(x - .10, 2.99, 0), new THREE.Vector3(x - .10, 3.09, -.02), .012, '#778470');
  }
  p.group.name = 'floodlight-mast';
  p.group.userData.lightPosition = [0, 3.1, .14];
  return p.group;
}

/** Harbour gantry crane, spanning 8 units with a 7-unit upper truss. */
export function createCrane(): THREE.Group {
  const p = new Prop(), paint = '#8a7845', pale = '#a69559', dark = '#424d43';
  const beam = (a: [number, number, number], b: [number, number, number], width = .10, color = paint) => {
    const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b), direction = end.clone().sub(start);
    const result = p.box([width, direction.length(), width], color);
    result.position.copy(start).add(end).multiplyScalar(.5);
    result.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    return result;
  };
  for (const x of [-2.8, 2.8]) for (const z of [-.82, .82]) {
    p.box([.65, .18, .48], '#666b59', x, .12, z);
    for (const dx of [-.20, .20]) {
      const wheel = p.cylinder(.14, .14, .13, '#323d34', x + dx, .12, z, 'metal', 12);
      wheel.rotation.x = Math.PI / 2;
    }
    beam([x, .23, z], [x * .88, 6.32, z * .61], .18);
    p.box([.26, .28, .27], dark, x, .39, z);
    for (let level = 1; level < 5; level++) {
      const xx = x * (1 - level * .12 / 6.1), zz = z * (1 - level * .39 / 6.1);
      p.box([.22, .11, .21], pale, xx, level + .35, zz);
    }
  }
  // Front and rear portal braces leave the dock lane open below.
  for (const z of [-.72, .72]) {
    beam([-2.70, 2.0, z], [-1.54, 6.35, z * .72], .105);
    beam([2.70, 2.0, z], [1.54, 6.35, z * .72], .105);
    beam([-2.56, 4.35, z * .84], [2.56, 4.35, z * .84], .095);
  }
  for (const x of [-2.6, 2.6]) {
    beam([x, 2, -.72], [x * .97, 4.4, .61], .075);
    beam([x, 2, .72], [x * .97, 4.4, -.61], .075);
  }
  for (const y of [6.32, 6.98]) for (const z of [-.49, .49]) beam([-4, y, z], [4, y, z], .13);
  for (let bay = 0; bay < 8; bay++) {
    const x = -4 + bay;
    for (const z of [-.49, .49]) {
      beam([x, 6.32, z], [x + 1, 6.98, z], .065, pale);
      beam([x, 6.98, z], [x + 1, 6.32, z], .065, paint);
    }
    beam([x, 6.98, -.49], [x, 6.98, .49], .085);
  }
  beam([4, 6.98, -.49], [4, 6.98, .49], .085);
  // Catwalk edge and its guardrail.
  p.box([7.8, .04, .29], dark, 0, 6.25, .69);
  beam([-3.9, 6.62, .82], [3.9, 6.62, .82], .024, '#7b835f');
  for (let x = -3.8; x <= 3.8; x += .95) beam([x, 6.26, .82], [x, 6.62, .82], .023, '#7b835f');
  // Enclosed control cab, winch trolley, four cables and an empty spreader.
  p.box([.56, .58, .57], pale, -2.24, 5.79, .83);
  p.box([.44, .31, .018], '#395359', -2.24, 5.87, 1.125, 'plain');
  p.box([.022, .33, .03], dark, -2.24, 5.87, 1.143);
  p.box([.022, .31, .39], '#4b6060', -1.95, 5.87, .84, 'plain');
  p.box([.65, .07, .65], dark, -2.24, 6.10, .83);
  p.box([.66, .22, .72], '#66694c', .82, 6.13, 0);
  const winch = p.cylinder(.11, .11, .48, '#858875', .82, 6.27, 0, 'metal', 16); winch.rotation.z = Math.PI / 2;
  for (const x of [.59, 1.05]) for (const z of [-.25, .25]) beam([x, 6.06, z], [x, 2.43, z], .012, '#262f2b');
  p.box([1.00, .12, .65], paint, .82, 2.38, 0);
  for (const x of [.38, 1.26]) p.box([.08, .20, .08], dark, x, 2.24, .27);
  p.sign('GEB // PORT 04', 1.65, .24, -2.3, 6.67, .567);
  for (const x of [-3.9, 3.9]) {
    const beacon = p.box([.07, .11, .07], '#b47553', x, 7.08, 0, 'plain', true);
    beacon.material.emissiveIntensity = 2;
  }
  // Maintenance ladder on a rear leg, intentionally outside the play area.
  for (const z of [-.12, .12]) beam([-2.77, .45, -.86 + z], [-2.51, 5.75, -.58 + z], .016, '#778065');
  for (let y = .60; y < 5.7; y += .24) {
    const t = (y - .45) / 5.3;
    beam([-2.77 + t * .26, y, -.98 + t * .28], [-2.77 + t * .26, y, -.74 + t * .28], .014, '#778065');
  }
  p.group.name = 'harbour-gantry-crane';
  return p.group;
}
