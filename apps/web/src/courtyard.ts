import terrainUrl from './assets/courtyard-dusk.webp';
import guildTiles from '../../../worlds/guild/tilemap.json';

type Context = CanvasRenderingContext2D;

// Decode while the title menu is visible. The terrain follows the original
// 16 × 12 tile map, leaving the portal, NPCs and collectible blooms to the renderer.
const terrain = new Image();
terrain.src = terrainUrl;
export const courtyardReady = () => terrain.naturalWidth > 0 && terrain.complete;

let surface: HTMLCanvasElement | undefined;

export function drawCourtyard(c: Context, tiles = guildTiles) {
  const { width, height } = c.canvas;
  if (!courtyardReady()) {
    // Preserve the walkable layout even if the artwork is still loading or unavailable.
    const palette = ['#15334b', '#0a1630', '#125775', '#46557d'];
    const tw = width / 16, th = height / 12;
    tiles.forEach((row, y) => row.forEach((kind, x) => {
      c.fillStyle = palette[kind];
      c.fillRect(x * tw, y * th, tw, th);
    }));
    return;
  }
  // Resample once at the display canvas resolution. The native sprite grid is
  // half this size and would lose the fine roof tiles and window lights.
  if (!surface || surface.width !== width || surface.height !== height) {
    surface = document.createElement('canvas');
    surface.width = width;
    surface.height = height;
    const ctx = surface.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(terrain, 0, 0, width, height);
  }
  c.drawImage(surface, 0, 0);
}

const lights = [[180, 55], [303, 55], [181, 190], [296, 190], [184, 316], [295, 316]];

// Small highlights only. Leave the windows and the shadows in the painting still.
export function courtyardLights(c: Context, time: number) {
  if (!time || !courtyardReady()) return;
  c.save();
  c.globalCompositeOperation = 'lighter';
  lights.forEach(([x,y], i) => {
    const light = c.createRadialGradient(x, y, 0, x, y, 16);
    light.addColorStop(0, '#ffbe66');
    light.addColorStop(1, 'rgba(255,160,50,0)');
    c.globalAlpha = .085 + .035 * Math.sin(time / 1450 + i * 7);
    c.fillStyle = light;
    c.fillRect(x - 16, y - 16, 32, 32);
  });
  for (let i = 0; i < 9; i++) {
    const y = 237 + i * 8;
    const x = 121 + Math.round(Math.sin(i * 7 + time / 2100) * (5 + i));
    c.globalAlpha = .2 + Math.sin(time / 950 - i) * .16;
    c.fillStyle = i < 5 ? '#ffe6a3' : '#96eefa';
    c.fillRect(x, y, 3 + i % 4, 1);
  }
  c.restore();
}
