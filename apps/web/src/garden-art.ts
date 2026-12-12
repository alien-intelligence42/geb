// A shared 24 × 24 pixel grid keeps the flower beds and the puzzle pieces alike.
const leaves = [
  '...........Lg...........',
  '...........Lg...........',
  '...........Lg...........',
  '...........Lg.....LLG...',
  '....LLGG...Lg...LLGGg...',
  '....GLGGG..Lg..LGGGgg...',
  '.....GLGGg.Lg.GGGLgg....',
  '.....gGLGggLg.GLLgg.....',
  '......ggLLgLgGLgg.......',
  '........gggGGgg.........',
  '...........Gg...........',
];

const bud = [
  '..........hhp...........',
  '.........hphpp..........',
  '........hphhppd.........',
  '........hppppdd.........',
  '........ppppddd.........',
  '.......LgppdddgG........',
  '........GLpddGg.........',
  '.........GGGGg..........',
  '..........GGg...........',
];

// Every flower has a petal shadow, body and highlight (d, p, h).
const blossoms = [
  { colors: ['#e6782b', '#ffbc2e', '#fff292'], rows: [
    '...........hh...........',
    '.......hh.hhhp.pp.......',
    '......hhphhppppppp......',
    '....h.hhppppdppdpp.p....',
    '....hhhhpdoooooppdpp....',
    '....phpponmnmnoopppp....',
    '.....pponmmnmnmoopd.....',
    '...hhppomnmnonmoopppp...',
    '...hppdonnmoonooodppp...',
    '.....ppoomnooooopdd.....',
    '....hpppoooooooopppp....',
    '....ppdppdoooopppddp....',
    '....d.pppppdppddpd.d....',
    '......ppddpppddppd......',
    '......d...pppd...d......',
    '...........dd...........',
  ] },
  { colors: ['#c64775', '#ff7498', '#ffd0d0'], rows: [
    '........................',
    '........................',
    '...........hp...........',
    '.....hp...hhpp...ph.....',
    '.....hhp.hhhppp.pph.....',
    '.....hhpphhpppdpphp.....',
    '.....hhppphppdpphpp.....',
    '.....hwhpppddppphpp.....',
    '.....hhhpppdppppppd.....',
    '.....hhppppppppppdd.....',
    '......hpppppppppdd......',
    '......pppppppppddd......',
    '.......dpppppdddd.......',
    '........dddddddd........',
    '..........gggg..........',
  ] },
  { colors: ['#7759bd', '#ad86ff', '#eedaff'], rows: [
    '...........h............',
    '..........hHp...........',
    '..........ppd...........',
    '.........hpphp..........',
    '.........hpdpp..........',
    '.....hp...pdd.....h.....',
    '....hppd.hppph...hpp....',
    '.....ppd.hpdpd..hppd....',
    '....hpphp.dpd....pd.....',
    '....dpdpp.hpdp.hpphp....',
    '.....phdp.dppd.pdppd....',
    '.....dpph..gg..phpp.....',
    '......dpd..Lg..ppd......',
    '.......gg..Lg.Gg........',
    '........Gg.Lg.Gg........',
    '.........GgLgGg.........',
  ] },
  { colors: ['#a8bfd4', '#f1f4f9', '#fffbe4'], rows: [
    '........................',
    '..........hhh...........',
    '.........hhhpp..hh......',
    '.....hhh..hhpp.hhhp.....',
    '....hhhhp.hhpphhhpp.....',
    '....pphhpphppdhhppd.....',
    '.....ddpppYYYdppdd......',
    '.......dpYYyyydphhhh....',
    '...hhhhppYyyyaaphhhhp...',
    '...hpppppyaaaanpppppd...',
    '...dddddppnnnppdddd.....',
    '......hhppdppdhhp.......',
    '.....hhppdhhpphhpp......',
    '.....hppd.hhpdhhpp......',
    '......dd..hppd.dd.......',
    '..........ppd...........',
  ] },
  { colors: ['#4555b1', '#6899f8', '#a8edff'], rows: [
    '........................',
    '.......LLGG.............',
    '......LGggGG............',
    '.....GG....GG..LLGG.....',
    '....GLGGg...GGLgggGg....',
    '....hHHppp..GG....GG....',
    '...hhphpppd.Lg..GLGG....',
    '...hhpppppd.Lg.hhhppp...',
    '...hpphpppd.Lg.hphpppd..',
    '..hhpphppdpdLg.hphpppd..',
    '..hpddppddpdLghpphppppd.',
    '....Y.dd.Y.Lg.hpddppddd.',
    '....y....y.Lg...Y.dd.Y..',
    '...........Lg...y....y..',
  ] },
  { colors: ['#e16c59', '#ff9f76', '#ffe1ad'], rows: [
    '...........hp...........',
    '..........hhpp..........',
    '....h.....hhpp.....h....',
    '....hhh..hhpppd..hhp....',
    '....hhphhhhpHpphhhpp....',
    '.....hhpphhpypdpppp.....',
    '......hppYhpypYppp......',
    '.......dppyyYydpd.......',
    '......hpppdYYYdppp......',
    '.....hhppddpyppphpp.....',
    '....hhppddhpppddphpp....',
    '...hhhpd..hhppd.dphpp...',
    '...hpd....hpppd...dpp...',
    '..........hppd..........',
    '...........pp...........',
  ] },
];

const spring = [
  '........................',
  '...........ww...........',
  '..........wBBb..........',
  '..........wBbb..........',
  '.....ww....bb....wB.....',
  '.....wBb........wBb.....',
  '......b...wBBb...b......',
  '.........wBBBbb.........',
  '....LLGG.wBBbub.GLLG....',
  '...LGgggGwBbbwbgLLGGg...',
  '..GgRRRrwBwBbbBbggRRrg..',
  '..RRrrrswBBbbubbrRRrrs..',
  '..rrssuwBBbubbbbBussss..',
  '...suwBBbuubbuubBBbus...',
  '..ubBwwBBbbwwbbBBwwBbu..',
  '.ubBBBbwwBBBBBBwwbBBBbu.',
  '.uBwwBBbbbwwwwbbBBwwBbu.',
  '.uGGGbbwBBBBBBBBwbGGGbu.',
  '..LLGGgubbbBBbbbuGLLGg..',
  '..GRRrrgwwbbbbwwgRRRrg..',
  '..rrrsssuuuuuuuurrssss..',
  '....sss..........sss....',
];

const palette: Record<string, string> = {
  '#': '#21353a', g: '#28664e', G: '#71ac46', L: '#bdde67',
  o: '#552f37', n: '#92412d', m: '#d57934', a: '#f49037', y: '#ffc435', Y: '#fff789',
  s: '#36445a', r: '#627382', R: '#a8b3ae', u: '#24658b', b: '#319fd1', B: '#6cedf1',
  H: '#fff8dc', w: '#ecffff',
};

// One pixel of ink separates the silhouette from grass or a stream behind it.
function sprite(rows: string[], colors = palette) {
  const paths = new Map<string, string>();
  const pixel = (x: number, y: number) => colors[rows[y]?.[x]];
  const ink = (x: number, y: number) => {
    const edge = pixel(x - 1, y) || pixel(x + 1, y) || pixel(x, y - 1) || pixel(x, y + 1);
    return pixel(x, y) ?? (edge ? colors['#'] : null);
  };
  for (let y = 0; y < 24; y++) {
    for (let left = 0, right = 0; left < 24; left = right) {
      const fill = ink(left, y);
      right = left + 1;
      while (right < 24 && ink(right, y) === fill) right++;
      if (fill) paths.set(fill, (paths.get(fill) ?? '') + `M${left} ${y}H${right}v1H${left}z`);
    }
  }
  const body = Array.from(paths, ([fill, d]) => `<path fill="${fill}" d="${d}"/>`).join('');
  return {
    paths,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" width="100%" height="100%" viewBox="0 0 24 24" shape-rendering="crispEdges">${body}</svg>`,
  };
}

function plant(index: number, open: boolean) {
  const { rows, colors: [d, p, h] } = blossoms[index];
  const grid = Array<string>(24).fill('........................');
  grid.splice(11, leaves.length, ...leaves);
  (open ? rows : bud).forEach((row, i) => {
    const y = i + (open ? 1 : 6);
    grid[y] = row.replace(/\./g, (_, x) => grid[y][x]);
  });
  return sprite(grid, { ...palette, d, p, h });
}

const blooms = blossoms.map((_, i) => plant(i, true));
const buds = blossoms.map((_, i) => plant(i, false));
const water = sprite(spring).svg;
const canvases = new Map<number, HTMLCanvasElement>();

export function flowerArt(index: number, open: boolean): string {
  return (open ? blooms : buds)[index % blossoms.length].svg;
}

export function springArt(): string {
  return water;
}

export function drawFlower(c: CanvasRenderingContext2D, index: number, x: number, y: number, size: number): void {
  const species = index % blossoms.length;
  let image = canvases.get(species);
  if (!image) {
    image = document.createElement('canvas');
    image.width = image.height = 24;
    const ctx = image.getContext('2d')!;
    for (const [fill, path] of blooms[species].paths) {
      ctx.fillStyle = fill;
      ctx.fill(new Path2D(path));
    }
    canvases.set(species, image);
  }
  c.save();
  c.imageSmoothingEnabled = false;
  c.drawImage(image, Math.round(x - size / 2), Math.round(y - size / 2), size, size);
  c.restore();
}
