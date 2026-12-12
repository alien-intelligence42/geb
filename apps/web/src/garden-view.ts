import { flowerArt } from './garden-art';

export function gardenView(count: number) {
  const flowers = Array.from({length: 6}, (_, i) =>
    `<span class="${i < count ? 'bloom' : 'bud'}">${flowerArt(i, i < count)}</span>`
  ).join('');
  return `<div class="meadow-view" aria-hidden="true">
    <svg class="meadow" viewBox="0 0 240 80" shape-rendering="crispEdges">
      <path fill="#132940" d="M0 51h7v3h12v4h14v2h18v3h12v-2h19v-2h12v-1h12v2h9v3h28v1h24v-3h11v-2h8v-2h16v2h18v-3h9v-5h11v30H0z"/>
      <path fill="#24505b" d="M0 61h9v-4h2v3h2v-2h2v4h11v2h14v2h24v-1h18v-2h8v-3h2v2h3v-3h1v4h16v1h11v3h16v-1h6v-3h2v3h4v-2h2v2h10v-2h20v-3h13v-1h12v3h12v-3h10v-3h2v2h3v-4h2v2h3v23H0z"/>
      <path fill="#163749" d="M0 63h19v3h14v3h16v-2h31v-2h22v2h26v2h33v-1h13v-2h17v-2h6v-1h9v2h15v-2h19v17H0z"/>
      <path fill="#0b2238" d="M0 69h24v4h31v-3h20v2h20v1h23v-3h16v2h45v-2h14v-1h15v2h20v-4h12v14H0z"/>
      <path fill="#245574" d="M115 60h8v1h-5v2h9v2h4v3h-5v2h-10v3h8v2h6v5h-20v-3h5v-2h-6v-5h5v-2h9v-2h-9v-2h-3v-3h4z"/>
      <path fill="#4192aa" d="M115 61h3v1h-3zm3 3h7v1h-7zm5 2h6v1h-6zm-7 3h6v1h-6zm-5 2h4v1h-4zm5 3h7v1h-7zm7 3h4v1h-4zm-10 2h9v1h-9z"/>
      <path fill="#a9d2d4" d="M120 64h3v1h-3zm2 4h3v1h-3zm-9 3h2v1h-2zm4 3h4v1h-4zm4 4h4v1h-4z"/>
      <path fill="#80aa90" d="M4 63h4v1H4zm14 6h3v1h-3zm21-4h1v2h-1zm4 1h2v1h-2zm23 6h3v1h-3zm11-7h4v1h-4zm26-1h4v1h-4zm13 5h2v1h-2zm46-3h5v1h-5zm17 4h3v1h-3zm12-9h3v1h-3zm12 2h3v1h-3zm21 1h4v1h-4z"/>
      <path fill="#ffe1a0" d="M16 48h1v1h-1zm31 8h2v2h-2zm31-9h1v1h-1zm52 8h1v1h-1zm32-2h2v2h-2zm36 3h1v1h-1zm27-9h1v1h-1z"/>
    </svg>
    <div class="meadow-flowers">${flowers}</div>
  </div>`;
}

// Keep the same moonlit grass in place while the player turns the channels.
let ground = '';
const streams = new Map<number, string>();
type Rect = (x: number, y: number, w: number, h: number, color: string) => void;

function texture(size: number, paint: (rect: Rect, rand: (limit: number) => number) => void) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = size;
  const c = tile.getContext('2d')!;
  let seed = 257;
  paint((x, y, w, h, color) => {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  }, limit => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed * limit / 4294967296);
  });
  return tile.toDataURL();
}

export function gardenGround() {
  if (ground) return ground;
  ground = texture(240, (rect, rand) => {
    for (let i = 0; i < 740; i++) {
      const x = rand(240), y = rand(240);
      const shade = i % 3 ? '#102b4a47' : '#61a6a62e';
      rect(x, y, 3 + rand(9), 2 + rand(3), shade);
      rect(x + 2, y - 1, 3 + rand(5), 1, shade);
    }
    for (let i = 0; i < 365; i++) {
      const x = rand(240), y = rand(240), h = 1 + rand(3);
      rect(x - 1, y + 1, 6, 1, '#0b2248ad');
      rect(x, y - 1, 1, 2, '#518d87');
      rect(x + 2, y - h, 1, h + 1, '#326869');
      rect(x + 3, y - h, 1, 1, '#83bc9aa8');
      if (i % 9 === 0) {
        const tint = ['#a3a5e6', '#e594aa', '#8fc6dd'][rand(3)];
        rect(x - 1, y - 3, 3, 1, tint);
        rect(x, y - 4, 1, 3, tint);
        rect(x, y - 3, 1, 1, '#ffd189');
      }
    }
  });
  return ground;
}

// Rasterize each of the 15 channel shapes once per water state. The midpoints
// and widths of all four exits are identical, including on quarter turns.
export function channel(mask: number, wet: boolean) {
  const key = mask | (wet ? 16 : 0);
  let image = streams.get(key);
  if (!image) {
    image = texture(64, (rect, rand) => {
      const bend = [3, 6, 9, 12].includes(mask);
      const highlights: [number, number][] = [];
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
        const dx = x - 31.5, dy = y - 31.5;
        const vertical = mask & (dy < 0 ? 1 : 4);
        const horizontal = mask & (dx < 0 ? 8 : 2);
        const d = bend
          ? Math.abs(Math.hypot(dx + (mask & 2 ? -32 : 32), dy + (mask & 4 ? -32 : 32)) - 32)
          : Math.min(Math.hypot(horizontal ? 0 : dx, dy), Math.hypot(dx, vertical ? 0 : dy));
        if (d > 12.8) continue;
        let ink: string;
        if (d > 11.8) ink = '#0c203c';
        else if (d > 9.4) {
          const seam = (Math.abs(dy) > Math.abs(dx) ? y : x) % 8 === 0;
          ink = seam ? '#2c405d' : d > 10.6 ? '#7791a2' : '#516585';
        } else if (d > 8) ink = wet ? '#173c68' : '#3b3042';
        else if (wet) ink = d > 6.5 ? '#207499' : d > 4 ? '#359fba' : '#52bfcf';
        else ink = d > 6 ? '#69535a' : d > 4.5 ? '#856758' : '#a58566';
        rect(x, y, 1, 1, ink);
        if (d < 4.5 && rand(45) === 0) highlights.push([x, y]);
      }
      for (const [x, y] of highlights) {
        if (wet) {
          rect(x - 1, y, 2 + rand(3), 1, '#c4f7ed');
          rect(x + 1, y + 2, 2, 1, '#86deeb');
        } else {
          rect(x, y, 2, 1, '#856658');
          rect(x, y - 1, 1, 1, '#c7a47c');
        }
      }
    });
    streams.set(key, image);
  }
  return `<img class="stream" alt="" draggable="false" src="${image}">`;
}
