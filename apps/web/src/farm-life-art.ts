import { FARM_HEIGHT, FARM_LOCATIONS, FARM_WIDTH, type FarmLocation } from './farm-art';
import { drawFarmDecorations } from './farm-reward-art';

/** Cosmetic changes are driven by verified benchmark progress, never by visits. */
export interface FarmLifeState {
  completed: Record<string, string[]>;
  restored: string[];
  decorations?: string[];
}

const palette = {
  ink: '#513b35', wood: '#9b6537', woodLight: '#e2af60', cream: '#ffe4a0',
  leaf: '#2d783d', leafLight: '#8fc94e', red: '#e77755', blue: '#63bac7',
  pink: '#ed9aba', water: '#66cad0', gold: '#f9c84d',
};
const places = new Map(FARM_LOCATIONS.map(place => [place.id, place]));
const projectIds = ['first-stall', 'garden', 'water', 'festival'];
let layer: HTMLCanvasElement | null = null;
let signature = '';

function block(ctx: CanvasRenderingContext2D, color: string, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function line(ctx: CanvasRenderingContext2D, color: string, x: number, y: number, toX: number, toY: number) {
  const length = Math.max(Math.abs(toX - x), Math.abs(toY - y), 1);
  for (let step = 0; step <= length; step++) block(ctx, color, x + (toX - x) * step / length, y + (toY - y) * step / length, 1, 1);
}

function sparkle(ctx: CanvasRenderingContext2D, x: number, y: number, small = false) {
  block(ctx, '#fff6cc', x, y - 2, 1, 5);
  block(ctx, '#fff6cc', x - 2, y, 5, 1);
  if (!small) block(ctx, '#ffd56c', x - 1, y - 1, 3, 3);
  block(ctx, '#fffce9', x, y, 1, 1);
}

function basket(ctx: CanvasRenderingContext2D, x: number, y: number, eggs = false) {
  block(ctx, palette.ink, x - 1, y + 2, 18, 10);
  block(ctx, palette.wood, x, y + 1, 16, 10);
  block(ctx, palette.woodLight, x, y + 1, 16, 3);
  for (let row = 0; row < 3; row++) {
    block(ctx, '#c48a43', x + 1, y + 5 + row * 2, 14, 1);
    for (let column = 0; column < 3; column++) block(ctx, '#f1bd69', x + 2 + column * 5 + row % 2, y + 5 + row * 2, 2, 1);
  }
  for (let i = 0; i < 3; i++) {
    const px = x + 2 + i * 5, py = y - 3 + i % 2;
    block(ctx, eggs ? '#bd9e72' : '#974b37', px, py + 1, 4, 5);
    block(ctx, eggs ? '#fce6b8' : '#ec8b3c', px, py, 4, 4);
    block(ctx, eggs ? '#fff6d2' : '#ffd575', px + 1, py, 2, 2);
    if (!eggs) block(ctx, palette.leaf, px + 2, py - 2, 1, 2);
  }
}

function flower(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
  block(ctx, palette.leaf, x, y, 1, 6);
  block(ctx, palette.leafLight, x - 2, y + 3, 3, 1);
  block(ctx, color, x - 2, y - 1, 5, 3);
  block(ctx, color, x - 1, y - 2, 3, 5);
  block(ctx, '#fff0a0', x, y, 1, 1);
}

function planter(ctx: CanvasRenderingContext2D, x: number, y: number, colors = [palette.pink, palette.cream, palette.blue]) {
  block(ctx, '#5f4435', x - 1, y + 4, 20, 6);
  block(ctx, '#ae683e', x, y + 3, 18, 6);
  block(ctx, '#e7a65c', x, y + 3, 18, 2);
  for (let i = 0; i < 3; i++) flower(ctx, x + 3 + i * 6, y - i % 2, colors[i % colors.length]);
}

function bunting(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, lights = false) {
  const count = Math.max(3, Math.floor(width / 10));
  for (let px = 0; px <= width; px++) {
    const sag = Math.sin(px / width * Math.PI) * 4;
    block(ctx, '#70523b', x + px, y + sag, 1, 1);
  }
  for (let i = 0; i < count; i++) {
    const px = 5 + i * (width - 10) / (count - 1), py = Math.round(Math.sin(px / width * Math.PI) * 4);
    const color = [palette.red, palette.gold, palette.blue, palette.pink][i % 4];
    if (lights) {
      block(ctx, '#6f5a37', x + px, y + py + 1, 2, 3);
      block(ctx, '#b2803e', x + px - 2, y + py + 3, 6, 6);
      block(ctx, '#f3b849', x + px - 1, y + py + 3, 4, 5);
      block(ctx, palette.cream, x + px, y + py + 3, 2, 4);
    } else {
      for (let row = 0; row < 6; row++) block(ctx, color, x + px - Math.floor((5 - row) / 2), y + py + 1 + row, Math.max(1, 5 - row), 1);
      block(ctx, '#ffe8af', x + px - 2, y + py + 1, 4, 1);
    }
  }
}

function stageCount(state: FarmLifeState, id: string) {
  return new Set((state.completed[id] ?? []).filter(stage => /^.+-s[123]$/.test(stage))).size;
}

function firstStage(state: FarmLifeState, id: string) {
  return state.completed[id]?.includes(`${id}-s1`) ?? false;
}

function placeReward(ctx: CanvasRenderingContext2D, p: FarmLocation) {
  const { x, y, width: width, height: height } = p;
  switch (p.id) {
    case 'gsm8k': {
      // The basket and shop scale sit on the existing porch, clear of the door.
      basket(ctx, x + 12, y + height - 14, true);
      block(ctx, '#554c43', x + width - 26, y + height - 8, 15, 3);
      block(ctx, '#9c873e', x + width - 20, y + height - 25, 3, 18);
      line(ctx, '#d7b75c', x + width - 28, y + height - 24, x + width - 11, y + height - 24);
      for (const offset of [width - 26, width - 13]) {
        line(ctx, '#d7b75c', x + offset, y + height - 24, x + offset - 2, y + height - 16);
        block(ctx, '#c6a661', x + offset - 4, y + height - 16, 8, 2);
        block(ctx, '#ffe3a0', x + offset - 3, y + height - 17, 6, 1);
      }
      break;
    }
    case 'arc12':
      for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) {
        flower(ctx, x + 37 + col * 14, y + 40 + row * 14, [palette.pink, palette.cream, palette.blue][(row + col) % 3]);
      }
      planter(ctx, x + 8, y + height - 13);
      planter(ctx, x + width - 26, y + height - 13);
      break;
    case 'bfcl':
      block(ctx, palette.ink, x + 15, y + 43, 20, 26);
      block(ctx, '#bc894b', x + 16, y + 44, 18, 23);
      block(ctx, '#e4b36c', x + 16, y + 44, 18, 2);
      for (let tool = 0; tool < 3; tool++) {
        const tx = x + 20 + tool * 5;
        block(ctx, '#e8c083', tx, y + 51, 2, 13);
        block(ctx, '#4c6264', tx - 1, y + 48, 4, 6);
        block(ctx, '#a6c4b4', tx, y + 48, 2, 4);
      }
      block(ctx, palette.ink, x + 14, y + 66, 22, 3);
      break;
    case 'swebench':
      block(ctx, '#5d5549', x + 47, y + 43, 11, 13);
      for (const [dx, dy] of [[0, 4], [4, 0], [8, 4], [4, 8]]) block(ctx, '#d5b057', x + 45 + dx, y + 43 + dy, 6, 6);
      block(ctx, '#84643b', x + 49, y + 47, 6, 6);
      block(ctx, '#ffe2a0', x + 50, y + 48, 3, 3);
      block(ctx, '#523f31', x + 15, y + 45, 7, 11);
      block(ctx, '#82bb60', x + 16, y + 46, 5, 8);
      block(ctx, '#e1f7aa', x + 17, y + 46, 2, 6);
      break;
    case 'livecodebench':
      block(ctx, '#775033', x + width - 13, y - 9, 2, 34);
      block(ctx, '#e6c378', x + width - 13, y - 11, 3, 3);
      basket(ctx, x + 18, y + height - 16);
      break;
    case 'webarena':
      for (let i = 0; i < 5; i++) basket(ctx, x + 10 + i * 21, y + 48, i % 3 === 0);
      bunting(ctx, x + 7, y + 46, width - 14);
      break;
    case 'osworld':
      for (const dx of [17, 35, 79, 96]) {
        block(ctx, '#325f3b', x + dx, y + 53, 2, 21);
        for (let leaf = 0; leaf < 3; leaf++) {
          const side = leaf % 2 ? 1 : -1;
          block(ctx, '#408c45', x + dx + side * 3 - 2, y + 55 + leaf * 5, 5, 3);
          block(ctx, '#9bd168', x + dx + side * 3 - 1, y + 54 + leaf * 5, 3, 2);
        }
        flower(ctx, x + dx, y + 50, palette.cream);
      }
      break;
    case 'math':
      block(ctx, '#d6a651', x + 69, y + 4, 10, 9);
      block(ctx, '#a4dbe2', x + 70, y + 5, 7, 6);
      block(ctx, '#f1ffed', x + 70, y + 5, 2, 4);
      break;
    case 'gaia':
      block(ctx, '#4a5b56', x + 15, y + height - 15, 20, 6);
      block(ctx, '#7a94a7', x + 16, y + height - 15, 18, 4);
      block(ctx, '#f3dfa9', x + 17, y + height - 12, 16, 1);
      block(ctx, '#a36144', x + 17, y + height - 21, 16, 6);
      block(ctx, '#edd59f', x + 18, y + height - 20, 14, 3);
      block(ctx, '#d38b49', x + 19, y + height - 22, 15, 2);
      block(ctx, '#7d5a37', x + width - 26, y + height - 17, 12, 13);
      block(ctx, '#c39755', x + width - 25, y + height - 16, 10, 11);
      block(ctx, '#f0d794', x + width - 24, y + height - 17, 8, 3);
      break;
    case 'arc3':
      block(ctx, '#a76c39', x + 35, y + 37, 5, 3);
      line(ctx, '#936c43', x + 37, y + 39, x + 37, y + 44);
      block(ctx, '#6b4f39', x + 33, y + 44, 9, 14);
      block(ctx, '#e9b04a', x + 34, y + 46, 7, 10);
      block(ctx, '#fff0ab', x + 36, y + 46, 3, 8);
      block(ctx, '#797b9a', x + width - 19, y + height - 15, 10, 10);
      block(ctx, '#b5c9e1', x + width - 17, y + height - 17, 6, 9);
      block(ctx, '#edebe1', x + width - 17, y + height - 17, 2, 5);
      break;
  }
}

function drawStatic(ctx: CanvasRenderingContext2D, state: FarmLifeState) {
  drawFarmDecorations(ctx, state.decorations ?? []);
  for (const p of FARM_LOCATIONS) {
    if (!firstStage(state, p.id)) continue;
    placeReward(ctx, p);
    // Later stages make the same place richer, without spawning road obstacles.
    if (stageCount(state, p.id) >= 2) planter(ctx, p.x + 5, p.y + p.height - 10);
    if (stageCount(state, p.id) >= 3) bunting(ctx, p.x + 9, p.y + 35, p.width - 18);
  }
  if (state.restored.includes('first-stall')) {
    const p = places.get('gsm8k')!;
    bunting(ctx, p.x + 9, p.y + 45, p.width - 18);
    basket(ctx, p.x + p.width - 30, p.y + p.height - 16);
    block(ctx, '#7e7147', p.x + 29, p.y + p.height - 14, 7, 12);
    block(ctx, '#f7daa1', p.x + 30, p.y + p.height - 15, 6, 9);
    block(ctx, '#c9944c', p.x + 32, p.y + p.height - 13, 1, 4);
  }
  if (state.restored.includes('garden')) {
    // These are low ground flowers beside the green, not a new collision island.
    for (let row = 0; row < 3; row++) for (let col = 0; col < 5; col++) {
      const px = 530 + col * 6, py = 354 + row * 6;
      block(ctx, '#5b8d35', px - 2, py + 2, 5, 3);
      flower(ctx, px, py, [palette.pink, palette.cream, palette.blue][(row + col) % 3]);
    }
    const p = places.get('webarena')!;
    bunting(ctx, p.x + 6, p.y + 9, p.width - 12);
  }
  if (state.restored.includes('water')) {
    // A short spout stays entirely in the well footprint; irrigation runs inside fields.
    block(ctx, '#6c7364', 519, 319, 12, 5);
    block(ctx, '#b9b88b', 520, 319, 11, 2);
    block(ctx, '#317f91', 523, 322, 4, 9);
    block(ctx, palette.water, 524, 322, 2, 8);
    for (const [x, y, width] of [[591, 280, 82], [337, 528, 82], [240, 132, 47]]) {
      block(ctx, '#6e6238', x, y, width, 4);
      block(ctx, '#368d9d', x + 1, y, width - 2, 2);
      block(ctx, '#9ed7c1', x + 2, y, width - 5, 1);
    }
  }
  if (state.restored.includes('festival')) {
    for (const id of ['math', 'gaia', 'osworld', 'arc3']) {
      const p = places.get(id)!;
      bunting(ctx, p.x + 8, p.y + 30, p.width - 16, true);
    }
    if (projectIds.every(id => state.restored.includes(id))) {
      for (const id of ['gsm8k', 'bfcl', 'swebench', 'webarena']) {
        const p = places.get(id)!;
        bunting(ctx, p.x + 8, p.y + 39, p.width - 16, true);
      }
    }
  }
}

/** Call after drawFarm and before the farmer. All additions preserve navigation. */
export function drawFarmLife(ctx: CanvasRenderingContext2D, time: number, state: FarmLifeState) {
  const nextSignature = FARM_LOCATIONS.map(p => `${firstStage(state, p.id) ? 1 : 0}:${stageCount(state, p.id)}`).join('|') + '/' + projectIds.filter(id => state.restored.includes(id)).join('|') + '/' + [...new Set(state.decorations ?? [])].sort().join('|');
  if (!layer) {
    layer = document.createElement('canvas');
    layer.width = FARM_WIDTH;
    layer.height = FARM_HEIGHT;
  }
  if (signature !== nextSignature) {
    signature = nextSignature;
    const brush = layer.getContext('2d')!;
    brush.clearRect(0, 0, FARM_WIDTH, FARM_HEIGHT);
    brush.imageSmoothingEnabled = false;
    drawStatic(brush, state);
  }
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(layer, 0, 0);
  if (firstStage(state, 'livecodebench')) {
    const p = places.get('livecodebench')!, wave = time ? Math.floor(time / 260) % 3 - 1 : 0;
    for (let column = 0; column < 16; column++) {
      const dip = column < 5 ? 0 : column < 11 ? wave : -wave;
      block(ctx, column < 9 ? palette.blue : palette.gold, p.x + p.width - 11 + column, p.y - 8 + dip, 1, column > 12 ? 15 - column : 7);
      block(ctx, '#c8ecbf', p.x + p.width - 11 + column, p.y - 8 + dip, 1, 1);
    }
  }
  if (firstStage(state, 'math') && (!time || Math.floor(time / 800) % 3 !== 1)) {
    const p = places.get('math')!;
    sparkle(ctx, p.x + 74, p.y + 7, true);
  }
  if (state.restored.includes('water')) {
    const shift = time ? Math.floor(time / 180) % 6 : 0;
    block(ctx, '#a6eece', 503 + shift, 315, 7, 1);
    block(ctx, '#c4f1de', 515 - shift, 318, 5, 1);
    for (const [x, y] of [[610, 280], [367, 528], [265, 132]]) block(ctx, '#d6f1c2', x + shift, y, 4, 1);
  }
  if (projectIds.every(id => state.restored.includes(id))) {
    // Tiny pollen-like flecks over the village green, stable when motion is reduced.
    for (let i = 0; i < 7; i++) {
      const phase = time ? time / 1800 + i * 1.7 : i * 1.7;
      const x = 488 + i * 13 + Math.sin(phase) * 4;
      const y = 346 + Math.sin(phase * .6 + i) * 15;
      if (i % 3 === 0) sparkle(ctx, x, y, true);
      else block(ctx, i % 2 ? palette.cream : '#eab6c1', x, y, 2, 2);
    }
  }
  ctx.restore();
}
