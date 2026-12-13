// Each pose keeps its boots 13 pixels below the sprite origin.
// Build a small set of poses once, then blit them at the interpolated position.
const poses = new Map<string, HTMLCanvasElement>();
const clothing: Record<string, string[]> = {
  // Shadow, midtone and highlight for hair, coat and collar.
  human:    ['#201633','#34213c','#624157', '#202440','#414875','#8394cc', '#ab1f3a','#ed3934','#ff7742'],
  mentor:   ['#7568a1','#c8b9ec','#fff2d8', '#45377c','#9065cc','#dfbaff', '#88462f','#ffa84e','#fff1a8'],
  merchant: ['#692536','#b7492d','#ff9b47', '#1d354b','#368776','#8bdbc4', '#8b302c','#eb7038','#ffcd72'],
  engineer: ['#1a2c57','#246386','#65c0c9', '#22335e','#3d6296','#94c6ea', '#913a25','#ef8628','#ffd966'],
};

const hair = [
  '.......##..###.....',
  '.....##hh##hh#.....',
  '...#glHHHHhHHl##...',
  '..glHHHHHHHHHHHl#..',
  '.#lHHlHHHlHHHHHHl#.',
  '.gHlHHHHlHHHlHHHH#.',
  '#hHHHHHHHHHHHHHHHh#',
  '#HHHHhHHHHhHHhHHHh#',
  '.#HHhHHhHHhHHhhHH#.',
  '.#hhHhhsHhshHshhh#.',
];
const face = [
  '.#hhhsSSSSSSSSshh#.',
  '.#hhsSG#SSSSG#Ssh#.',
  '.#shsS##SSSS##Ssh#.',
  '..#hsS##SSSS##Sh#..',
  '..#hssrrSSSSrrsh#..',
  '...##sSSSSSSSs##...',
  '.....##ssssss##....',
];
// The profile looks east. Keep the eye clear of the fringe and the staff.
const profile = [
  '.#HHHHHhHHHHhHHHHh#',
  '#hHHHhHHHHHhHsHhh#.',
  '.#hHHHhhHHhhsSssh#.',
  '.#hhhssshHhsSSSG#s#',
  '.#hhhsSshhsSSSS##s#',
  '..#hhhsShhsSSSS##Ss#',
  '..#hhhhhhssSSSrrss#',
  '...#hhhhhsSSSSSSs#.',
  '....###h##ssssss#..',
];
const sideCoat = [
  '...#ccCCCCCCCcc#.',
  '..#cCCttttCCCCc#.',
  '..#cccccccccctc#.',
  '..#bBBLLBBbBcgg#.',
  '..#BLBbbbBBbBbG#.',
  '.#bLBbBBBbBbBbg#.',
  '.#bBBbBLBbBbBbg#.',
  '.#bBBbBLBbBbdgg#.',
  '.#bddbLBBbdddGb#.',
  '.#bbb#sSs#BBbBb#.',
  '..###b###bbbbb#..',
];
const sideRobe = [
  '..#LBbBBbBBBgc#..',
  '.#LBBbBBbBBBgC#..',
  '.#LBBbBBbBBBgC#..',
  '#LBBbbBBbBBBbgc#.',
  '#BbbgggggggggGg#.',
  '.#ggg##########..',
  '..###............',
];
const sideBoot = [
  '#bbb#..',
  '#BBb#..',
  '#ddd#..',
  '#gAa#..',
  '#daa##.',
  '#daAAa#',
  '#######',
];
const backCoat = [
  '.#bbbbbbbbbb#.',
  '#LBbBBBBBBbBL#',
  '#BBbBBBBBBbBB#',
  '#BBbBBBBBBbBB#',
  '#bbbaaaaaabbb#',
  '.#BbddddddbB#.',
  '.#bbb####bbb#.',
];
const braid = [
  '...#lhhHhl#..',
  '.#HHHhHHHHh#.',
  '#hHHhHHhHHHh#',
  '#HHhHHhHHhHh#',
  '.#hHHhHHhHh#.',
  '..#hhGGhhh#..',
  '...#gggg#....',
  '...#hlHHh#...',
  '...#HHhlH#...',
  '....#hHHh#...',
  '.....#hh#....',
  '......##.....',
];
const coat = [
  '...##cccccccc##...',
  '..#CCttCCCCCCcc#..',
  '..#cCCCttCCccCc#..',
  '.#bB#cccggcc#Bb#..',
  '.#LB#BbGggBb#BL#..',
  '.#LB#BBbgbBB#BL#..',
  '.#bb#BBbgbBB#bb#..',
  '.#Ss#ddgGgdd#sS#..',
  '..##bBBbdbBBb##...',
  '...#BBBb#bBBB#....',
  '...#bbb###bbb#....',
];
// The hair tips and scarf catch the same amber light as the guild windows.
const tousled = [
  '............g......',
  '.......g..gg#..g...',
  '.....g#h##hh###g...',
  '...g#hHHHhHHhHh#...',
  '..g#lHHHHHHHHHHh#g.',
  '#g#HHHllHHlHlHHHHg.',
  '.#HlHHHHHHHHHHhHhh#',
  '#hHHHhHHHHHHHhhHhh#',
  '.#HHhHHhHHHhHHhHh#.',
  '#HHhhHhhHHhhHhhHhh#',
  '.#hhHhhhHhhhHhhhh#.',
];
const nape = [
  '.#HHHHHlHHHHHhHHH#.',
  '.#hHHhHHHHhHHHHHh#.',
  '.#hHHhHHHhHHHhHHh#.',
  '.#hhHHhHHHhHhhHhh#.',
  '.#hhhhhHhhHhhhhhh#.',
  '..#hhhhhhhhhhhhh#..',
  '...#hh#hh#hhhh##...',
  '....##.#h##h##.....',
];
// Wind carries the scarf and the longer, gold-bound hem to the west.
const cape = [
  '..................#######',
  '...............##tCCCCCC#',
  '.........#####tCCCccccc#.',
  '......##tCCCCCCCCccmcmm#.',
  '....#tCCCcccccccccmmcm#..',
  '...#cccmmmmcccCCcmmccm#..',
  '..#cm##mmcccCCccmmccm#...',
  '.#m##.#cccCCccmmcccm#....',
  '##..#gttccccmmmcccm#.....',
  '...#gmmccccmmmcctg#......',
  '..##mmmccmmmmctg#m#......',
  '...##mmmmmmctgg#m#.......',
  '.....#gmmmgg##mm#........',
  '......#ggg##mm##.........',
  '.......#######...........',
];
const scarf = [
  '...............#tttCCCCCCCtt#',
  '......####...##tCCCCcccccCCc#',
  '....#ttCCC###tCCCcmmmmmcccm#.',
  '..#tCcccccCCCCc##cccccmmm##..',
  '.#Cc##mmccccc##..########....',
  '#c##..#######................',
];
const satchel = [
  '.#######.',
  '#gAAAAAa#',
  '#aAaaagd#',
  '#dddgddd#',
  '#daAGaad#',
  '.#daaaa#.',
  '..#####..',
];
const sleeves = [
  '..###........###..',
  '.#wwW#......#wWW#.',
  '.#www#......#www#.',
  '#wwWw#......#wWWw#',
  '#swWs#......#swWs#',
  '.#da#........#ag#.',
  '.#gd#........#da#.',
  '.#sS#........#Ss#.',
  '..##..........##..',
];
const automaton = [
  '.........###........',
  '........#Gtg#.......',
  '.........###........',
  '..........d.........',
  '....############....',
  '...#GGGGGGGGGGLb#...',
  '..#GLLLLLLLLLLLBb#..',
  '..#LL##########Bb#..',
  '.#gB#bbbbbbbbbb#Bg#.',
  '.#gB#bbttbbttbb#Bg#.',
  '.#dB#bbttbbttbb#Bd#.',
  '.#dB#bbCCbbCCbb#Bd#.',
  '..#B#bbbbbbbbbb#B#..',
  '..#BL##########Bb#..',
  '...#BLBLLLLLLBBb#...',
  '....##BBBBBBBB##....',
  '......########......',
  '...###gGGGGggg###...',
  '..#LBB#BBBBBB#LLB#..',
  '..#LBB#LLttLB#LBB#..',
  '..#BBb#LCttCB#BBb#..',
  '..##b##LBCCBB##b##..',
  '...#d##BBBBBb##d#...',
  '..#gGg#bbbbbb#gGg#..',
  '...##.########.##...',
];

function makePose(kind: string, facing: string, stride: number, lift: number) {
  const sprite = document.createElement('canvas');
  sprite.width = 48;
  sprite.height = 40;
  const ctx = sprite.getContext('2d')!;
  ctx.translate(24, 23);
  const side = facing === 'left' || facing === 'right';
  const back = facing === 'up';
  if (facing === 'left') ctx.scale(-1, 1);
  const [h, H, hairLight, b, B, L, c, C, t] = clothing[kind] ?? clothing.human;
  const colors: Record<string, string> = {
    '#': '#101026', d: '#572638', a: '#974629', A: '#d67738', g: '#ffb84c', G: '#fff2a9',
    S: '#ffe0af', s: '#dd8766', r: '#f1785d', W: '#fff0bd', w: '#e1bcaa', m: '#611a39',
    h, H, l: hairLight, b, B, L, c, C, t,
  };
  const paint = (left: number, top: number, rows: string[]) => {
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const color = colors[row[x]];
        if (!color) continue;
        ctx.fillStyle = color;
        ctx.fillRect(left + x, top + y, 1, 1);
      }
    });
  };

  const boot = side ? sideBoot : ['#bbb#', '#BBb#', '#ddd#', '#gAa#', '#dad#', '#daaa#', '######'];
  // Keep the upper legs connected as the torso rises above the planted foot.
  paint(-6, 5, ['#bbb#..#bbb#', '#bbb#..#bbb#', '#bbb#..#bbb#']);
  paint(-6, 7 + stride, boot);
  paint(1, 7 - stride, boot);
  ctx.translate(0, -lift);
  if (kind === 'robot') {
    Object.assign(colors, { b: '#16324b', B: '#7fa4ba', L: '#d6f0f4', t: '#aaffeb', C: '#44eec3' });
    paint(-10, -18, automaton);
    if (back) paint(-5, -9, ['BBBBBBBBBB','BLLBBBBLLB','BBBBBBBBBB']);
    if (side) {
      paint(-8, -11, ['LLLLBBb########', 'LBBLLBB#bbbbbb#', 'BbgGgbB#bbbttb#',
        'BbGGgbB#bbbttb#', 'BbdggbB#bbbCCb#', 'BBBBBBB#bbbbbb#', 'BBBBBBb########']);
      paint(-5, 0, ['#BBBBB#','#LBLLB#','#LBBbB#','#BBbbB#','.#bbb#.','.#ggg#.']);
    }
    return sprite;
  }

  const hero = kind === 'human';
  if (hero && !back) paint(-21, -4 + stride, cape);
  if (kind === 'mentor' && !side && !back) {
    for (const x of [-10, 5]) {
      paint(x, -7, ['#HHh#','#HLH#','#HHh#','#HLh#','#HHh#','#Hh#.','#h#..']);
    }
  }
  if (side) paint(-8, -3, sideCoat);
  else {
    paint(-9, -3, coat);
    if (back && !hero) paint(-7, 1, backCoat);
  }
  if (hero) {
    if (!side) paint(-9, -3, sleeves);
    if (back) {
      paint(-21, -4 + stride, cape);
      paint(-2, -2, ['gABBLB','dAABLB','.dAALB','..dAAL','...dgA']);
      paint(0, 3, satchel);
    } else if (side) {
      paint(-5, -1, ['....#aA#', '...#aA#.', '..#aA#..', '.#aA#...', '#aA#....']);
      paint(-10, 3, satchel);
      paint(-3, 0, ['.###..','#wWW#.', '#wwwW#', '#swws#', '.#da#.', '.#gd#.', '.#sS#.', '..##..']);
    } else {
      paint(-5, -2, ['bLBBLBBBag','bLBBLBBAad','bLBBLBAad.','bLBBGAad..','bLBBAad...','bLBAad....']);
      paint(-9, 3, satchel);
    }
    paint(-22, -6, scarf);
  } else if (kind === 'merchant' || kind === 'engineer') {
    if (side) paint(3, 1, ['dBBBd','gBBBg','ddddd','dgggd','ddGGd','ddddd','dggdd','ddddd']);
    else if (!back) paint(-4, 1, ['dBBBBBBd','gBBBBBBg','dddddddd','dggggggd','dddGGddd','dddddddd','dggddggd','dddddddd']);
  } else if (kind === 'mentor') {
    if (side) {
      paint(-8, 5, sideRobe);
      paint(6, 1, ['#Bb#..', '#BLb##', '#BBBgS', '.###gs']);
      paint(-10, -5, ['#HHlh#','#hHHh#','#hHHh#','.#gg#.', '.#lHh#', '..#hH#','...##.']);
    } else {
      paint(-7, 5, ['..LBBbgGbBBL..','.bLBBbgGbBBLb.','#LBBBbgGbBBBL#','#LBBBbgGbBBBL#','#BbbbggGggbbB#','.#gggggggggg#.','..##########..']);
    }
    paint(8, -12, ['...G...', '..#G#..', '.#GLB#.', '#GLBBb#', '.#BBb#.', '..#b#..', '.#gGg#.', '..#g#..']);
    for (let y = -4; y <= 12; y++) paint(10, y, ['#g#']);
    if (side) paint(9, 2, ['.###.', 'gSSs#', 'gss#.', '.##..']);
  }

  paint(-10, hero ? -21 : -19, hero ? tousled : hair);
  const cheek = hero ? -10 : -9;
  if (back) {
    paint(-10, cheek - 2, nape);
    if (kind === 'mentor') paint(-7, -7, braid);
  } else {
    if (side) paint(-10, cheek - 2, profile);
    else paint(-10, cheek, face);
    if (kind === 'engineer') {
      if (side) paint(-9, -16, ['..........#####..', '.........#Ggggg#.', 'dddaagdddgGLBbgdd', 'ddddgGdddgLBbbgdd','.........#gggg#..']);
      else paint(-9, -16, ['...#####.#####...', '..#Ggggg#Ggggg#..','ddgGLBbgdgGLBbgdd','ddgLBbbgdgLBbbgdd','..#gggg#.#gggg#..']);
    } else if (kind === 'merchant') {
      if (side) paint(-1, -5, ['hHssSSssHh','hHlHHhhHHh','.hHHHHHhh.','..hhHHHh..','....hhh...']);
      else paint(-6, -5, ['hHssSSSSssHh','hHlHHhhHHlHh','.hHHHhhHHHh.','..hhHHHHhh..','....hhhh....']);
    } else if (kind === 'mentor') {
      paint(-10, -14, ['..g..', '.gGg.', 'ggGgg', '.gGg.', '..g..']);
    }
  }
  return sprite;
}

export function drawCharacter(ctx: CanvasRenderingContext2D, x: number, y: number, kind: string,
  facing: string, time: number, walking: boolean, reduced: boolean) {
  const stride = !reduced && walking ? Math.round(Math.sin(time / 85)) : 0;
  const lift = stride !== 0 ? 1 : 0;
  const key = [kind, facing, stride, lift].join('/');
  let sprite = poses.get(key);
  if (!sprite) {
    sprite = makePose(kind, facing, stride, lift);
    poses.set(key, sprite);
  }
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  ctx.fillStyle = '#090d288e';
  ctx.fillRect(-12, 11, 24, 3);
  ctx.fillRect(-9, 10, 18, 5);
  ctx.fillRect(-6, 9, 12, 7);
  ctx.fillStyle = '#080b1cdd';
  ctx.fillRect(-7, 12, 14, 3);
  ctx.drawImage(sprite, -24, -23);
  ctx.restore();
}
