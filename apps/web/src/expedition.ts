import cloisterUrl from './assets/expedition-dusk.webp';
import type { WorldScene } from './types';

type View = WorldScene['world_view'];
type Context = CanvasRenderingContext2D;
const terrain = new Image();
const tile = 32;

// Only load the cloister when visiting a native region. The camp and imported
// challenges have their own maps even when their world IDs match a region.
export function expeditionReady() {
  if (!terrain.src) terrain.src = cloisterUrl;
  return terrain.complete && terrain.naturalWidth > 0;
}

const colors: Record<string, string> = {
  gsm8k: '#78ecdc', math: '#bba1ff', arc12: '#74edff', arc3: '#eb93ff',
  osworld: '#ffbb68', swebench: '#ffa862', webarena: '#ff998b',
  bfcl: '#a9c2ff', gaia: '#6cdeff', livecodebench: '#ff819e',
};

export function regionColor(id: string) {
  return colors[id] ?? '#edd8a6';
}

// The three horizontal paths are at rows 2, 6 and 9. Fit the walkable paving
// separately from the thicker south border and the grassy strip below row 9.
function paving(c: Context, view: View) {
  const { width, height } = c.canvas;
  if (!expeditionReady()) {
    view.tiles.forEach((row, y) => row.forEach((kind, x) => {
      c.fillStyle = ['#15334b','#0a1630','#125775','#46557d'][kind];
      c.fillRect(x * width / 16, y * height / 12, width / 16, height / 12);
    }));
    return;
  }
  const bands = [[0,0], [78,1], [758,10], [950,11], [1086,12]];
  c.imageSmoothingQuality = 'high';
  for (let i = 1; i < bands.length; i++) {
    const [start, row] = bands[i-1], [end, next] = bands[i];
    c.drawImage(terrain, 0, start, terrain.naturalWidth, end-start,
      0, row*height/12, width, (next-row)*height/12);
  }
}

// Draw a continuous shore: adjoining water tiles share an opening, including
// the elbow-shaped inlets on the island map. Only dry banks receive masonry.
function channel(c: Context, view: View, x: number, y: number) {
  const lava = view.id === 'swebench';
  const [deep, mid, bright, glint] = lava
    ? ['#621f28','#bd3923','#fb852e','#ffe68c']
    : view.id === 'gaia' ? ['#062452','#0c5594','#168bc1','#a7f1ff']
    : ['#072849','#0a6179','#149b9c','#92fff2'];
  const seed = 17*x + 53*y;
  c.save();
  c.translate(x*tile, y*tile);
  // Keep the light falloff continuous across neighboring tiles.
  const glow = c.createLinearGradient(-x*tile,-y*tile, (16-x)*tile,(12-y)*tile);
  glow.addColorStop(0,deep);
  glow.addColorStop(.32,mid);
  glow.addColorStop(.5,deep);
  glow.addColorStop(.65,mid);
  glow.addColorStop(1,deep);
  c.fillStyle = glow;
  c.fillRect(0,0,tile,tile);
  for (let k = 0; k < 18; k++) {
    const px = (seed*k+7*k*k)%23, py = (seed+7*k)%30;
    c.fillStyle = k%4===0 ? deep : bright;
    c.globalAlpha = k%6 === 0 ? .85 : .36;
    c.fillRect(px,py,3+k%6,1);
    c.fillRect(px+3,py+1,2+k%5,.5);
    if (k%6 !== 0) continue;
    c.fillStyle = glint;
    c.fillRect(px+3,py,2,1);
  }
  c.globalAlpha = 1;
  for (const [dx,dy] of [[0,-1],[1,0],[0,1],[-1,0]]) {
    if (view.tiles[y+dy]?.[x+dx] !== 2) {
      c.fillStyle = deep; c.fillRect(0,0,32,6);
      for (let i=0; i<4; i++) {
        const h = 3+((i+seed)%2);
        c.fillStyle = '#151836'; c.fillRect(i*8,0,8,h+1);
        c.fillStyle = lava ? '#81434a' : '#545181'; c.fillRect(i*8+.5,.5,7,h-1);
        c.fillStyle = lava ? '#e79555' : '#9898c6'; c.fillRect(i*8+1,1,5,1);
        c.fillStyle = lava ? '#ffc876' : '#cdc4eb'; c.fillRect(i*8+2,1,2,.5);
        c.fillStyle = bright; c.fillRect(i*8,h+2,6,1);
      }
    }
    c.translate(tile,0);
    c.rotate(Math.PI/2);
  }
  if (!lava && seed%3 === 0) {
    c.fillStyle='#0d2845';
    c.fillRect(11,17,10,4); c.fillRect(13,15,6,7);
    c.fillStyle='#419267';
    c.fillRect(11,16,10,3); c.fillRect(13,14,6,6);
    c.fillStyle='#a2c765';
    c.fillRect(13,14,5,1); c.fillRect(12,15,2,1);
    c.fillStyle='#0d2845'; c.fillRect(17,17,4,1);
    c.fillStyle='#ee94bd'; c.fillRect(13,12,5,2);
    c.fillStyle='#ffdfb7'; c.fillRect(14,11,3,2);
  }
  c.restore();
}

function landmark(c: Context, world: string, x: number, y: number) {
  const accent = regionColor(world);
  const ink = '#12132b', shadow = '#292849', stone = '#575180', light = '#a8a3d2';
  const gold = '#daa34e', rim = '#ffedab';
  c.save();
  c.translate(x*tile + 16, y*tile + 16);
  const rect = (x:number,y:number,w:number,h:number,color:string) => {
    c.fillStyle = color; c.fillRect(x,y,w,h);
  };
  rect(-15,8,30,7,'#07091e94');
  rect(-14,6,28,8,ink); rect(-13,7,26,4,stone); rect(-12,7,23,1,light);
  rect(-11,-7,22,15,shadow); rect(-9,-7,18,13,stone);
  rect(-11,5,22,2,gold); rect(-9,5,8,1,rim);
  if (world === 'webarena') {
    rect(-11,-3,22,10,ink);
    for (const i of [-10,8]) rect(i,-3,2,11,gold);
    for (let i = 0; i < 5; i++) {
      rect(-12+i*5,-11,5,10,ink);
      rect(-12+i*5,-10,5,8,i%2 ? '#ffd689' : '#c74856');
      rect(-11+i*5,-10,3,3,i%2 ? rim : accent);
    }
    rect(-10,-13,20,3,'#733749'); rect(-9,-13,17,1,rim);
    rect(-8,3,16,3,'#77404d'); rect(-7,3,4,2,accent); rect(2,3,3,2,rim);
  } else if (world === 'osworld') {
    rect(-12,-11,24,17,ink); rect(-11,-10,22,3,gold);
    rect(-9,-6,18,11,stone); rect(-7,-5,14,8,shadow);
    for (let i=-5;i<7;i+=3) rect(i,-4,2,6,accent);
    rect(-9,-13,18,3,stone); rect(-8,-13,11,1,light);
  } else {
    // Gilded columns, mirror shards or astrolabes, depending on the region.
    for (const side of [-1,1]) {
      rect(side*8-1,-9,3,14,shadow);
      rect(side*8-1,-8,1,12,light);
    }
    rect(-13,-12,26,6,ink); rect(-12,-11,24,3,stone);
    rect(-12,-10,24,1,gold); rect(-10,-13,20,2,light);
    rect(-6,-8,12,13,shadow);
    if (world==='bfcl') {
      rect(-5,-5,10,7,gold); rect(-4,-6,8,9,gold); rect(-4,-4,8,5,ink);
      rect(-3,-5,6,7,ink); rect(-1,-6,2,9,accent); rect(-4,-2,8,1,rim);
    } else if (world==='arc12'||world==='arc3') {
      rect(-4,-7,8,10,ink); rect(-3,-6,6,8,accent); rect(-2,-5,3,4,rim);
      rect(-1,0,3,2,'#5398c8');
    } else {
      for (const side of [-1,1]) rect(side*3-1,-5,2,7,accent);
      rect(-3,-4,6,1,accent);
    }
  }
  c.restore();
}

// Cache the painted floor and collision features in the display resolution.
// Replays can switch regions, so keep only the currently displayed map.
let layer: HTMLCanvasElement | undefined;
let lastView: View | undefined;
let ready = false;
export function drawExpedition(c: Context, view: View) {
  const { width, height } = c.canvas;
  // Observations are immutable. Compare tiles only on a new observation,
  // keeping animation frames free of serialization and canvas allocations.
  const changed = view !== lastView && (view.id !== lastView?.id ||
    view.tiles.some((row,y) => row.some((kind,x) => kind !== lastView?.tiles[y]?.[x])));
  lastView = view;
  if (!layer || changed || width !== layer.width || height !== layer.height || ready !== expeditionReady()) {
    ready = expeditionReady();
    layer = document.createElement('canvas');
    layer.width = width;
    layer.height = height;
    const ctx = layer.getContext('2d')!;
    paving(ctx, view);
    ctx.scale(width/(16*tile),height/(12*tile));
    view.tiles.forEach((row,y) => row.forEach((kind,x) => {
      if (kind === 2) channel(ctx, view, x, y);
      if (kind === 1 && x>0 && x<15 && y>0 && y<11) landmark(ctx, view.id, x, y);
    }));
  }
  c.drawImage(layer,0,0);
}
