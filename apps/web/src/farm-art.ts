/** Original, locally rendered pixel artwork. Coordinates are in farm-world pixels. */
import { drawFarmAmbience } from './farm-ambience';
export const FARM_WIDTH = 1024;
export const FARM_HEIGHT = 704;

export interface FarmLocation {
  id: string;
  name: string;
  subtitle: string;
  x: number;
  y: number;
  width: number;
  height: number;
  door: { x: number; y: number };
  color: string;
  description: string;
}

export const FARM_LOCATIONS: FarmLocation[] = [
  { id: 'gsm8k', name: '麦穗杂货铺', subtitle: 'GSM8K', x: 112, y: 134, width: 96, height: 80, door: { x: 160, y: 226 }, color: '#b8673e', description: '算清一篮收成、一份订单。从生活里的小问题开始。' },
  { id: 'math', name: '星光观测塔', subtitle: 'MATH', x: 306, y: 90, width: 88, height: 92, door: { x: 350, y: 194 }, color: '#6376aa', description: '沿着数字与公式的阶梯，寻找更远的答案。' },
  { id: 'arc12', name: '拼图花园', subtitle: 'ARC-AGI-1/2', x: 526, y: 100, width: 104, height: 84, door: { x: 578, y: 196 }, color: '#8b8c65', description: '观察色块之间的规律，复原花园里失落的图案。' },
  { id: 'arc3', name: '回声矿洞', subtitle: 'ARC-AGI-3', x: 760, y: 106, width: 104, height: 84, door: { x: 812, y: 202 }, color: '#826992', description: '走进未知的交互世界。尝试、观察，再找到前进的方法。' },
  { id: 'swebench', name: '修补工坊', subtitle: 'SWE-bench', x: 98, y: 348, width: 104, height: 88, door: { x: 150, y: 448 }, color: '#648d86', description: '翻开项目、找出故障，用一次可靠的修补让机器重新转动。' },
  { id: 'livecodebench', name: '算法风车', subtitle: 'LiveCodeBench', x: 302, y: 284, width: 88, height: 100, door: { x: 346, y: 396 }, color: '#bd8b50', description: '把想法写成代码，让每一片风车叶都通过测试。' },
  { id: 'bfcl', name: '工具谷仓', subtitle: 'BFCL', x: 714, y: 318, width: 112, height: 92, door: { x: 770, y: 422 }, color: '#b75f47', description: '挑选合适的工具、准备正确的参数，完成农场的委托。' },
  { id: 'webarena', name: '河畔集市', subtitle: 'WebArena', x: 188, y: 524, width: 120, height: 76, door: { x: 248, y: 612 }, color: '#c08249', description: '穿行网页与店铺，在真实的操作流程里完成目标。' },
  { id: 'osworld', name: '玻璃温室', subtitle: 'OSWorld', x: 462, y: 516, width: 116, height: 88, door: { x: 520, y: 616 }, color: '#619c95', description: '整理桌面、操作应用，让每一步动作都落在正确的位置。' },
  { id: 'gaia', name: '林间图书馆', subtitle: 'GAIA', x: 756, y: 514, width: 112, height: 94, door: { x: 812, y: 620 }, color: '#8b7760', description: '带着问题走进书页与线索，收集证据，找到可靠的答案。' },
];

const C = {
  grass: '#83ad55', lightGrass: '#adc675', darkGrass: '#648f4c', deepGrass: '#466d49',
  path: '#dfb974', pathLight: '#efd098', pathEdge: '#b3985d', wood: '#896044',
  woodLight: '#d7ad73', woodDark: '#59483e', outline: '#3d5944', leaf: '#5d914f',
  leafLight: '#a2be68', leafDark: '#355d48', cream: '#f3dfad', water: '#5b9fa6',
};

type Box = [number, number, number, number];
const ponds: Box[] = [[912, 242, 64, 24], [884, 266, 112, 24], [872, 290, 128, 112], [888, 402, 108, 32], [908, 434, 72, 24]];
const orchard: [number, number][] = [[72, 294], [112, 288], [154, 292], [72, 332], [115, 326], [936, 535], [970, 570], [927, 608], [659, 568], [676, 618], [654, 522], [435, 107], [460, 147]];
const fences: [number, number, number][] = [[83,88,7],[200,290,4],[586,261,5],[334,510,5],[83,492,4],[881,112,4],[623,104,5]];
// Beds share their painted bounds with collision; the raised soil is solid.
const fields: [number,number,number,number,number][] = [[84,98,7,2,0],[237,128,3,5,1],[407,200,3,2,2],[632,124,5,4,1],[202,304,4,6,0],[588,276,5,6,2],[82,506,4,5,1],[334,524,5,5,2],[885,126,4,5,0]];
const yardObjects: Box[] = [
  [98,202,16,14],[211,202,16,14], // Grocery crates.
  [207,420,16,14],[209,406,16,14],[82,415,26,8], // Workshop crates and anvil stand.
  [830,394,16,14],[737,589,25,15], // Barn crate and library bench.
  [562,380,40,12],[489,306,46,36], // Noticeboard feet and the stone well.
];
// Rendering and navigation share the same connected trail geometry.
const paths: { points: number[][]; width: number }[] = [
  { points: [[80,240],[262,240],[350,236],[578,236],[812,236],[840,226]], width: 28 },
  { points: [[512,186],[512,270],[474,300],[474,354],[512,390],[512,450],[520,482],[608,482],[608,636],[520,636]], width: 30 },
  { points: [[146,450],[346,450],[512,450],[770,450],[850,454]], width: 30 },
  { points: [[104,636],[248,636],[520,636],[812,636],[913,640]], width: 28 },
  { points: [[404,384],[442,390],[512,390],[580,388],[620,402]], width: 38 },
  ...FARM_LOCATIONS.map(p => ({ points: [[p.door.x,p.y+p.height-1],[p.door.x,p.door.y],[p.door.x,p.y<200?236:p.y<450?450:636]], width: 22 })),
];

/** Whether a point lies on the dirt lane, including its square pixel-art ends. */
export function isFarmPath(x: number, y: number): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  return paths.some(route => route.points.some((to, i) => {
    if (!i) return false;
    const from = route.points[i - 1], half = route.width / 2;
    // Clip the centreline against a point-sized square expanded by half the
    // path width. This matches the square stamps used by the pixel renderer.
    let start = 0, end = 1;
    for (let axis = 0; axis < 2; axis++) {
      const point = axis ? y : x, delta = to[axis] - from[axis];
      if (!delta) { if (Math.abs(point - from[axis]) > half) return false; }
      else {
        const a = (point - half - from[axis]) / delta, b = (point + half - from[axis]) / delta;
        start = Math.max(start, Math.min(a,b)); end = Math.min(end, Math.max(a,b));
        if (start > end) return false;
      }
    }
    return true;
  }));
}

/** Clear ground for scenery and animals; unlike player movement, this includes grass. */
export function isFarmGroundClear(x: number, y: number): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  if (x < 46 || x > 978 || y < 60 || y > 674) return false;
  if (FARM_LOCATIONS.some(p => x > p.x - 4 && x < p.x + p.width + 4 && y > p.y - 2 && y < p.y + p.height + 4)) return false;
  if (ponds.some(([px, py, w, h]) => x > px - 7 && x < px + w + 7 && y > py - 7 && y < py + h + 7)) return false;
  if (orchard.some(([tx, ty]) => Math.abs(x - tx) < 9 && Math.abs(y - ty) < 6)) return false;
  if (fences.some(([fx, fy, count]) => x > fx - 3 && x < fx + count * 18 + 8 && y > fy - 14 && y < fy + 6)) return false;
  if (fields.some(([fx,fy,cols,rows]) => x >= fx-3 && x < fx+cols*18+3 && y >= fy-4 && y < fy+rows*18+4)) return false;
  return !yardObjects.some(([px,py,w,h]) => x > px && x < px+w && y > py && y < py+h);
}

/** Players stay on the same dirt lanes that are painted on the map. */
export function isFarmWalkable(x: number, y: number): boolean {
  return isFarmPath(x,y) && isFarmGroundClear(x,y);
}

function rect(ctx: CanvasRenderingContext2D, color: string, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function random(seed: number) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}

/** Crisp scanline curves keep organic silhouettes on the native pixel grid. */
function oval(ctx:CanvasRenderingContext2D,color:string,x:number,y:number,rx:number,ry:number,step=1){
  for(let dy=-ry;dy<=ry;dy+=step){const half=Math.round(rx*Math.sqrt(Math.max(0,1-dy*dy/(ry*ry))));rect(ctx,color,x-half,y+dy,half*2+1,step);}
}

const treeSprites = new Map<string,HTMLCanvasElement>();
function treeSprite(variant:number,fruit:boolean){
  const key=`${variant}:${fruit}`;const existing=treeSprites.get(key);if(existing)return existing;
  const sprite=document.createElement('canvas');sprite.width=56;sprite.height=76;
  const c=sprite.getContext('2d')!;c.translate(28,72);c.imageSmoothingEnabled=false;
  const rnd=random(773+variant*237);
  // A tapered, branching trunk remains visible through the lower canopy.
  rect(c,'#55463b',-4,-32,9,32);rect(c,'#956b44',-3,-31,7,31);rect(c,'#b68a55',-2,-28,3,27);
  rect(c,'#d7b17a',-2,-22,1,18);rect(c,'#70513b',3,-24,2,22);
  for(let n=0;n<7;n++){rect(c,'#70513b',-5-n,-27-n,3,3);rect(c,'#a47a4c',-4-n,-27-n,2,2);rect(c,'#70513b',3+n,-23-n,3,3);}
  rect(c,'#8e6a46',-7,-3,5,3);rect(c,'#70513b',4,-3,5,3);rect(c,'#bc9662',-5,-2,3,2);
  const clusters=[[-13,-40,12,12],[11,-42,13,13],[-7,-54,13,13],[6,-58,11,11],[-18,-31,8,9],[16,-31,9,10],[0,-31,15,11],[0,-44,16,15]];
  for(const [x,y,rx,ry] of clusters)oval(c,'#385d45',x,y,rx+1,ry+1);
  for(const [x,y,rx,ry] of clusters)oval(c,y>-38?'#4d7c47':'#5c894a',x,y,rx,ry);
  // Broad, interlocking leaf masses carry the light; a few leaf pairs finish
  // their edges instead of stippling every free pixel with equal contrast.
  for(const [x,y,rx,ry] of clusters.slice(0,5))oval(c,'#79a255',x-2,y-3,rx-2,ry-3);
  oval(c,'#94b465',-7,-57,10,8);oval(c,'#a4be70',-14,-43,7,6);
  oval(c,'#86ab5a',4,-49,10,8);oval(c,'#73994e',11,-32,8,5);oval(c,'#83a75a',-6,-29,9,5);
  const inside=(x:number,y:number)=>clusters.some(([cx,cy,rx,ry])=>((x-cx)/rx)**2+((y-cy)/ry)**2<.87);
  for(let i=0;i<48;i++){
    const x=Math.floor(rnd()*46)-23,y=Math.floor(rnd()*48)-68;if(!inside(x,y))continue;
    const lit=y<-43&&x<10,palette=lit?['#b5cb83','#9bb96a','#88aa5b']:['#7ca253','#68914d','#8baa5c'];
    const color=palette[Math.floor(rnd()*palette.length)];
    rect(c,color,x,y,4,2);rect(c,color,x+3,y-2,2,2);
    if(i%4===0)rect(c,lit?'#c4d794':'#a0ba72',x+1,y-1,2,1);
  }
  // Small lit leaf groups define the scalloped outer contour.
  for(const [x,y] of [[-21,-40],[-15,-51],[-8,-65],[4,-67],[17,-50],[21,-35],[-19,-26],[3,-22]]){
    rect(c,'#7ca355',x,y,3,3);rect(c,'#acc779',x,y,2,1);
  }
  if(fruit)for(const [x,y] of [[-13,-40],[8,-48],[13,-30]]){oval(c,'#85523f',x,y,4,4);oval(c,'#cd8060',x,y-1,3,3);rect(c,'#edb481',x-1,y-3,2,2);rect(c,'#60503a',x,y-5,1,2);rect(c,'#a6bc71',x+1,y-5,2,1);}
  treeSprites.set(key,sprite);return sprite;
}

/** Foot of the trunk is (x, y); no ground repaint during foreground occlusion. */
export function drawPixelTree(ctx:CanvasRenderingContext2D,x:number,y:number,scale=1,fruit=false,shadow=true){
  ctx.save();ctx.translate(Math.round(x),Math.round(y));ctx.scale(scale,scale);
  if(shadow){oval(ctx,'#244c352f',2,0,25,7,2);oval(ctx,'#213b3427',3,0,17,4,2);}
  ctx.drawImage(treeSprite(Math.abs(Math.round(x*3+y))%4,fruit),-28,-72);ctx.restore();
}

function pine(ctx:CanvasRenderingContext2D,x:number,y:number,shade=false){
  const rnd=random(Math.round(x*17+y*3));
  rect(ctx,'#563b32',x-4,y-24,8,24);rect(ctx,'#a16631',x-2,y-25,3,24);rect(ctx,'#cf923e',x-2,y-16,1,13);
  // Irregular swept boughs, with dark negative space between tiers.
  for(let tier=5;tier>=0;tier--){
    const cy=y-60+tier*8,half=7+tier*3.2;
    for(let row=0;row<17;row++){const w=Math.max(2,Math.round(half*(.25+row/19)));const notch=row>12?Math.floor((row-12)/2):0;
      rect(ctx,shade?'#345b48':'#3e654a',x-w-notch,cy+row,w*2+notch*2,1);
      rect(ctx,shade?'#507d51':'#618b51',x-w+1,cy+row,Math.max(1,w*1.45),1);
      if(row<12)rect(ctx,shade?'#739655':'#8aaa5f',x-w+2,cy+row,Math.max(1,w*.7),1);
    }
    for(let n=0;n<4;n++){const px=x-half+rnd()*half*2,py=cy+7+rnd()*8;rect(ctx,shade?'#769759':'#9cb66c',px,py,3,1);}
  }
  rect(ctx,'#b4c681',x-1,y-62,2,3);
}

function path(ctx:CanvasRenderingContext2D,points:number[][],width:number,layer:'edge'|'fill'){
  for(let i=1;i<points.length;i++){
    const [x0,y0]=points[i-1],[x1,y1]=points[i],length=Math.hypot(x1-x0,y1-y0);
    for(let d=0;d<=length;d+=2){
      const k=length?d/length:0,x=x0+(x1-x0)*k,y=y0+(y1-y0)*k;
      const rough=((Math.floor(x/5)*7+Math.floor(y/5)*11)%4)*.35,edge=layer==='edge'?2+rough:0;
      rect(ctx,layer==='edge'?C.pathEdge:C.path,x-width/2-edge,y-width/2-edge,width+edge*2,width+edge*2);
    }
  }
}

function fence(ctx:CanvasRenderingContext2D,x:number,y:number,count:number){
  rect(ctx,'#2a633434',x+3,y+3,count*18,6);
  for(const offset of [-12,-4]){rect(ctx,'#5c3c32',x,y+offset,count*18,5);rect(ctx,'#b8803e',x,y+offset,count*18,3);rect(ctx,'#e8b95e',x,y+offset,count*18,1);}
  for(let i=0;i<=count;i++){
    const px=x+i*18;rect(ctx,'#583a32',px-1,y-18,7,23);rect(ctx,'#a66d35',px,y-18,5,21);rect(ctx,'#d89c47',px,y-18,2,20);rect(ctx,'#f4c363',px+1,y-20,3,3);
    rect(ctx,'#77502f',px+3,y-15,1,14);rect(ctx,'#4d3e35',px+2,y-10,1,1);rect(ctx,'#4d3e35',px+2,y-2,1,1);
  }
}

function crop(ctx:CanvasRenderingContext2D,x:number,y:number,kind:number){
  const variant=Math.abs(Math.floor(x*7+y*11))%4;
  oval(ctx,'#4b49352e',x+7,y+8,7,3);
  if(kind===0){
    for(const [dx,dy]of [[2,variant%2],[6,-3],[10,-1-variant%2]]){rect(ctx,'#7f8849',x+dx,y-3,1,13);rect(ctx,'#b6a15a',x+dx-1,y-9+dy,3,10);rect(ctx,'#dfbe6b',x+dx,y-10+dy,2,8);rect(ctx,'#f4dca0',x+dx,y-10+dy,1,6);for(let n=0;n<3;n++){rect(ctx,'#eace86',x+dx-2,y-8+dy+n*3,2,2);rect(ctx,'#b89750',x+dx+2,y-7+dy+n*3,2,2);}}
    rect(ctx,'#9ca15b',x+3,y+2,3,1);rect(ctx,'#8e9854',x+8,y+4,3,1);
  }else if(kind===1){
    oval(ctx,'#426d46',x+7,y+3,7,6);oval(ctx,'#6c974f',x+6,y+1,6,5);oval(ctx,variant%2?'#9eb872':'#8eac62',x+5,y-1,4,4);oval(ctx,'#bfd18e',x+4,y-2,2,2);
    rect(ctx,'#d5dfa6',x+3,y-3,2,1);rect(ctx,'#a8c17b',x+9,y,2,3);rect(ctx,'#5a8249',x+4,y+3,3,1);rect(ctx,'#becf92',x+3,y+1,1,2);
  }else{
    rect(ctx,'#537b47',x+6,y-7,2,14);oval(ctx,'#709a52',x+3,y-3,4,2);oval(ctx,'#8eae60',x+10,y-6,4,2);rect(ctx,'#bdca83',x+10,y-7,3,1);
    oval(ctx,'#9b6146',x+7,y+5,6,4);oval(ctx,variant%2?'#d69c5c':'#d48c55',x+6,y+4,5,4);oval(ctx,'#e8b572',x+5,y+3,3,3);rect(ctx,'#f4d39a',x+4,y+2,2,2);rect(ctx,'#ae7348',x+8,y+3,1,5);rect(ctx,'#6e8748',x+6,y,2,2);
  }
}

function field(ctx:CanvasRenderingContext2D,x:number,y:number,cols:number,rows:number,kind:number){
  rect(ctx,'#6d894a',x-3,y-4,cols*18+6,rows*18+8);rect(ctx,'#b18a56',x-1,y-3,cols*18+2,rows*18+5);
  rect(ctx,'#c5a16b',x,y-3,cols*18,1);rect(ctx,'#8e714c',x+cols*18,y,1,rows*18+2);
  for(let r=0;r<rows;r++){
    rect(ctx,'#78543d',x,y+r*18,cols*18,13);rect(ctx,'#956d47',x+1,y+r*18+1,cols*18-2,8);rect(ctx,'#c09a63',x,y+r*18+12,cols*18,2);
    for(let c=0;c<cols;c++){
      const shift=(c*5+r*3)%3-1;
      rect(ctx,'#a57f51',x+c*18+4,y+r*18+9,9,2);rect(ctx,'#6e513b',x+c*18+11,y+r*18+6,2,1);
      crop(ctx,x+c*18+2+shift,y+r*18-2+(c+r)%2,kind);
      if((c+r*3)%7===0){rect(ctx,'#6c8c4c',x+c*18+15,y+r*18+10,1,3);rect(ctx,'#a3b269',x+c*18+16,y+r*18+9,1,3);}
    }
  }
}

function windowPane(ctx: CanvasRenderingContext2D, x: number, y: number, w = 16, h = 20, lit = true) {
  rect(ctx, '#665448', x - 3, y - 3, w + 6, h + 7);
  rect(ctx, '#c6a576', x - 2, y - 2, w + 4, h + 4);
  rect(ctx, lit ? '#afaa81' : '#6e9995', x, y, w, h);
  rect(ctx, lit ? '#ead2a0' : '#a4c7b7', x + 1, y + 1, w - 2, h / 2 - 1);
  rect(ctx, lit ? '#d6bb8b' : '#8eb5a7', x + 1, y + h / 2, w - 2, h / 2 - 1);
  for(let i=0;i<3;i++)rect(ctx,lit?'#f8e6bb':'#d6e6cb',x+2+i,y+2+i,2,1);
  rect(ctx, '#8e7555', x + w / 2 - 1, y, 2, h); rect(ctx, '#8e7555', x, y + h / 2 - 1, w, 2);
  rect(ctx, '#e3c593', x - 3, y + h + 1, w + 6, 2);rect(ctx,'#a88a63',x-2,y+h+3,w+5,2);
  rect(ctx,'#f4deb1',x-2,y-2,w+3,1);
}

function door(ctx: CanvasRenderingContext2D, x: number, y: number, w = 16, h = 26) {
  rect(ctx, '#5d493a', x - 3, y - 3, w + 6, h + 3);rect(ctx,'#d8b281',x-3,y-3,w+6,1);
  rect(ctx, '#926d49', x, y, w, h); rect(ctx, '#b58b5d', x + 2, y + 1, w - 5, h - 2);
  rect(ctx, '#7c5d40', x + w / 2, y + 2, 1, h - 3);rect(ctx,'#c6a175',x+3,y+3,1,h-5);
  rect(ctx,'#725640',x+w-5,y+h/2,3,4);rect(ctx,'#e8c781',x+w-5,y+h/2,2,2);rect(ctx,'#f8e0a8',x+w-5,y+h/2,1,1);
  rect(ctx,'#7a7760',x-5,y+h,w+10,5);rect(ctx,'#bbb393',x-5,y+h,w+10,2);
  rect(ctx,'#8d846b',x-7,y+h+4,w+14,4);rect(ctx,'#d7cba7',x-7,y+h+4,w+14,2);
  rect(ctx,'#ede0ba',x-5,y+h+4,w+6,1);rect(ctx,'#9f9579',x+3,y+h+5,1,2);
}

function roof(ctx:CanvasRenderingContext2D,x:number,y:number,w:number,h:number,color:string,light:string){
  for(let r=0;r<h;r+=5){
    const inset=Math.max(0,Math.floor((h-r)/3));
    const rowHeight=Math.min(5,h-r),right=x+w-inset;
    rect(ctx,'#684d44',x+inset-2,y+r+1,w-inset*2+4,rowHeight+2);rect(ctx,color,x+inset,y+r,w-inset*2,rowHeight);
    for(let sx=x+inset-8+((r/5)%2?6:0);sx<right;sx+=12){
      const start=Math.max(x+inset,sx),end=Math.min(right,sx+11),width=end-start;if(width<1)continue;
      rect(ctx,light,start,y+r,width,1);
      if(width>3)rect(ctx,'#f2dab62b',start+1,y+r+1,width-2,1);
      rect(ctx,'#684a4438',end,y+r+1,1,Math.max(1,rowHeight-1));
      if((sx+r)%3===0&&width>5)rect(ctx,'#704d4225',start+2,y+r+3,3,1);
    }
    rect(ctx,'#51434b20',right-7,y+r,7,rowHeight);
  }
  rect(ctx,'#504139',x-3,y+h,w+6,5);rect(ctx,'#765744',x-2,y+h+3,w+4,2);
  rect(ctx,light,x-2,y+h-1,w+4,2);rect(ctx,'#ead3a666',x-1,y+h-1,w-1,1);
}

function cottage(ctx:CanvasRenderingContext2D,p:FarmLocation,roofColor:string,roofLight:string,wall='#f0cf91'){
  const {x,y,width:w,height:h}=p;
  oval(ctx,'#3e5a4433',x+w/2+5,y+h,w/2+6,9);
  rect(ctx,'#583d37',x+4,y+31,w-8,h-30);rect(ctx,wall,x+7,y+33,w-14,h-35);
  rect(ctx,'#b08d653b',x+w-22,y+35,15,h-40);rect(ctx,'#9c7b57',x+w-9,y+36,3,h-37);
  for(let v=y+41;v<y+h-8;v+=8){rect(ctx,'#8c6e4d40',x+8,v,w-17,1);rect(ctx,'#fff4d23d',x+8,v+1,w-21,1);}
  rect(ctx,'#66524c',x+5,y+h-7,w-10,7);for(let sx=x+7;sx<x+w-8;sx+=13){rect(ctx,'#a39a79',sx,y+h-6,11,4);rect(ctx,'#d5c89a',sx,y+h-6,10,1);}
  rect(ctx,'#65504b',x+w-26,y+3,13,29);rect(ctx,'#b69b7b',x+w-24,y+3,9,24);for(let iy=0;iy<4;iy++)rect(ctx,'#78665b',x+w-24,y+7+iy*5,9,1);rect(ctx,'#d7c09a',x+w-28,y+1,17,5);
  roof(ctx,x,y+7,w,34,roofColor,roofLight);
  // Deep eaves, corner beams, sills and little curtains give the wall weight.
  rect(ctx,'#604b442a',x+7,y+45,w-14,4);rect(ctx,'#604b4418',x+7,y+49,w-14,2);
  rect(ctx,'#81543c',x+8,y+44,3,h-52);rect(ctx,'#eebd6e',x+9,y+44,1,h-52);
  windowPane(ctx,x+14,y+h-32,16,19);windowPane(ctx,x+w-30,y+h-32,16,19);
  for(const wx of [x+14,x+w-30]){rect(ctx,'#bf8166',wx+1,y+h-30,3,14);rect(ctx,'#e2b492',wx+2,y+h-30,1,11);rect(ctx,'#a96554',wx+12,y+h-30,3,14);}
  door(ctx,x+w/2-8,y+h-26);
}

function crate(ctx: CanvasRenderingContext2D, x: number, y: number, produce = false) {
  rect(ctx, '#694e34', x, y, 16, 14); rect(ctx, '#bb9056', x + 1, y + 1, 14, 11);
  rect(ctx, '#d5ad70', x, y, 16, 3); rect(ctx, '#805b38', x + 2, y + 6, 12, 2);
  rect(ctx, '#e0b77c', x + 1, y + 1, 2, 12); rect(ctx, '#956b40', x + 12, y + 1, 2, 12);
  if (produce) { rect(ctx, '#81a34d', x + 3, y - 5, 5, 6); rect(ctx, '#e4a855', x + 8, y - 4, 6, 5); }
}

function buildings(ctx: CanvasRenderingContext2D) {
  const byId = (id: string) => FARM_LOCATIONS.find(p => p.id === id)!;
  let p = byId('gsm8k'); cottage(ctx,p,'#b86d50','#dba278','#e5cd9e');
  crate(ctx, p.x - 14, p.y + p.height - 12, true); crate(ctx, p.x + p.width + 3, p.y + p.height - 12, true);
  rect(ctx, '#684d31', p.x + 36, p.y + 40, 24, 12); rect(ctx, '#d2aa5d', p.x + 38, p.y + 42, 20, 8);
  // Produce awnings and a brass balance identify the trading cottage at a glance.
  for(const offset of [11,p.width-34])for(let stripe=0;stripe<4;stripe++){
    rect(ctx,stripe%2?'#f5d696':'#c77f47',p.x+offset+stripe*6,p.y+43,6,7);
    rect(ctx,stripe%2?'#d8b876':'#a96539',p.x+offset+stripe*6,p.y+50,6,3);
  }
  rect(ctx,'#6b5136',p.x+39,p.y+44,18,2);rect(ctx,'#8e662f',p.x+47,p.y+42,2,10);
  for(const offset of [41,54]){rect(ctx,'#80603c',p.x+offset,p.y+45,1,5);rect(ctx,'#f5d99b',p.x+offset-2,p.y+49,6,2);}

  p = byId('math');
  oval(ctx,'#244d3738',p.x+46,p.y+90,39,8);
  rect(ctx,'#54505a',p.x+14,p.y+31,60,59);rect(ctx,'#c0bba0',p.x+18,p.y+30,52,58);rect(ctx,'#8f9587',p.x+60,p.y+31,10,57);
  for(let i=0;i<6;i++){rect(ctx,'#86867b',p.x+17,p.y+36+i*9,54,1);for(let j=0;j<3;j++){const xx=p.x+24+j*18+(i%2?8:0);if(xx<p.x+68){rect(ctx,'#87887d',xx,p.y+37+i*9,1,7);rect(ctx,'#e7d7ae',xx+2,p.y+37+i*9,11,1);}}}
  // A blue observatory dome with curved bands and a brass telescope.
  for(let r=0;r<9;r++){const inset=Math.round((1-Math.sqrt(1-Math.pow(1-r/9,2)))*35);rect(ctx,'#39445d',p.x+4+inset,p.y+r*3,80-inset*2,4);rect(ctx,'#5c78a2',p.x+6+inset,p.y+r*3,74-inset*2,3);rect(ctx,'#88aac0',p.x+10+inset,p.y+r*3,Math.max(5,25-inset*.35),1);}
  rect(ctx,'#403e51',p.x+7,p.y+26,74,4);rect(ctx,'#c6b88d',p.x+12,p.y+29,64,4);rect(ctx,'#f1d59d',p.x+12,p.y+29,63,1);
  rect(ctx,'#8b6336',p.x+63,p.y+8,8,20);rect(ctx,'#e6b84b',p.x+64,p.y+7,6,20);rect(ctx,'#ffe79b',p.x+64,p.y+7,2,19);rect(ctx,'#523e3b',p.x+69,p.y+5,8,8);rect(ctx,'#aec5ce',p.x+70,p.y+6,5,5);
  windowPane(ctx,p.x+25,p.y+43,12,16);windowPane(ctx,p.x+52,p.y+43,12,16);door(ctx,p.x+36,p.y+66);
  for(const dx of [10,67]){oval(ctx,'#326d35',p.x+dx,p.y+86,8,5);rect(ctx,'#8bbb39',p.x+dx-3,p.y+81,4,3);}

  p = byId('arc12');
  rect(ctx,'#53673c',p.x,p.y+19,p.width,p.height-17);
  for(let yy=0;yy<3;yy++)for(let xx=0;xx<5;xx++){const sx=p.x+8+xx*18,sy=p.y+27+yy*18;rect(ctx,'#8f8e70',sx,sy,16,16);rect(ctx,'#d2c194',sx+1,sy,14,2);rect(ctx,'#b3a783',sx+1,sy+3,12,10);rect(ctx,'#5a6c42',sx+12,sy+12,3,3);}
  for(const [dx,dy]of [[5,8],[82,7],[6,44],[82,44]]){
    rect(ctx,'#53594d',p.x+dx,p.y+dy,17,32);rect(ctx,'#a6a483',p.x+dx+2,p.y+dy,12,30);rect(ctx,'#e1d3a6',p.x+dx+2,p.y+dy+1,3,27);rect(ctx,'#d3c294',p.x+dx-2,p.y+dy,20,6);rect(ctx,'#6b7256',p.x+dx+2,p.y+dy+14,12,1);
    oval(ctx,'#316b35',p.x+dx+7,p.y+dy+31,11,4);rect(ctx,'#8bbb3a',p.x+dx+1,p.y+dy+27,4,3);
  }
  rect(ctx,'#5a6251',p.x+18,p.y+10,65,14);rect(ctx,'#c1b891',p.x+18,p.y+10,65,4);rect(ctx,'#e9d8ad',p.x+20,p.y+10,61,1);
  const colors=['#e37737','#40b8cb','#eac34a','#9a71c9','#92bc37','#df7187','#40b8cb','#eac34a','#e37737'];
  colors.forEach((color,i)=>{const sx=p.x+32+(i%3)*14,sy=p.y+35+Math.floor(i/3)*14;rect(ctx,'#5b5b4a',sx-1,sy-1,14,14);rect(ctx,color,sx,sy,12,12);rect(ctx,'#fff1b647',sx+1,sy,10,2);rect(ctx,'#3f3b5a44',sx+10,sy+2,2,10);});
  for(const [dx,dy]of [[12,8],[21,10],[70,12],[87,22],[9,46],[88,55]]){oval(ctx,'#266a39',p.x+dx,p.y+dy,5,4);rect(ctx,'#6eb735',p.x+dx-2,p.y+dy-3,3,3);rect(ctx,'#b8d746',p.x+dx-2,p.y+dy-3,1,1);}

  p = byId('arc3');
  const rocks=[[32,15,19,14],[55,14,22,15],[75,26,24,17],[18,35,19,22],[48,35,29,24],[83,52,19,25],[18,66,20,17],[55,67,30,17]];
  for(const [dx,dy,rx,ry]of rocks)oval(ctx,'#49434d',p.x+dx,p.y+dy,rx,ry,2);
  for(const [dx,dy,rx,ry]of rocks){oval(ctx,'#777b72',p.x+dx,p.y+dy-2,rx-2,ry-2,2);oval(ctx,'#aaa68a',p.x+dx-4,p.y+dy-7,rx-7,Math.max(3,ry-8),2);rect(ctx,'#c9bd97',p.x+dx-8,p.y+dy-11,9,2);rect(ctx,'#5f6660',p.x+dx+rx-7,p.y+dy+3,4,8);}
  oval(ctx,'#27353d',p.x+52,p.y+53,23,30,1);rect(ctx,'#202c35',p.x+31,p.y+52,43,30);
  rect(ctx,'#573c35',p.x+26,p.y+33,8,49);rect(ctx,'#bc813b',p.x+28,p.y+34,4,48);rect(ctx,'#e8b35c',p.x+28,p.y+34,1,47);
  rect(ctx,'#573c35',p.x+73,p.y+33,8,49);rect(ctx,'#c78b42',p.x+74,p.y+34,4,48);rect(ctx,'#d2a35a',p.x+25,p.y+31,56,8);rect(ctx,'#ffe0a0',p.x+27,p.y+31,52,1);
  for(let n=0;n<3;n++){const cx=p.x+7+n*6,cy=p.y+58-n*5;rect(ctx,'#553c79',cx,cy,6,18);rect(ctx,'#9270cf',cx+1,cy-3,4,20);rect(ctx,'#d2b3fa',cx+1,cy-3,1,16);rect(ctx,'#ece0ff',cx+1,cy-4,2,2);}
  rect(ctx,'#704a30',p.x+68,p.y+42,7,12);rect(ctx,'#f0b545',p.x+69,p.y+43,5,9);rect(ctx,'#fff19a',p.x+70,p.y+44,3,6);
  for(const dx of [39,61]){rect(ctx,'#4b3e39',p.x+dx-1,p.y+69,4,22);rect(ctx,'#bbb69d',p.x+dx,p.y+69,2,22);}
  for(let n=0;n<4;n++)rect(ctx,'#9c6d35',p.x+36,p.y+71+n*6,32,2);
  for(const [dx,dy]of [[5,77],[92,79],[12,35]]){oval(ctx,'#286d39',p.x+dx,p.y+dy,7,4);rect(ctx,'#7eb734',p.x+dx-2,p.y+dy-3,4,2);}

  p = byId('swebench'); cottage(ctx,p,'#518982','#96b49b','#b7bfaa');
  // Folded metal roof panels and a gear badge distinguish the repair shed from timber homes.
  for(let panel=0;panel<7;panel++){
    const px=p.x+8+panel*13,top=p.y+20-Math.min(panel,6-panel)*3;
    rect(ctx,'#367f80',px,top,11,p.y+40-top);rect(ctx,'#96c3ac',px,top,2,p.y+40-top);
    rect(ctx,'#245c66',px+11,top+1,1,p.y+40-top);
  }
  for(const side of [11,p.width-11])for(let row=0;row<4;row++)rect(ctx,'#57766e',p.x+side,p.y+47+row*9,2,2);
  rect(ctx, '#6c6a5a', p.x + 77, p.y - 1, 13, 29); rect(ctx, '#a9a489', p.x + 76, p.y - 3, 15, 5);
  crate(ctx, p.x + 109, p.y + 72); crate(ctx, p.x + 111, p.y + 58);
  rect(ctx, '#644b34', p.x - 16, p.y + 70, 24, 5); rect(ctx, '#ac8557', p.x - 16, p.y + 67, 26, 5);
  rect(ctx, '#625b4b', p.x - 5, p.y + 57, 5, 11); rect(ctx, '#b0b4a4', p.x - 11, p.y + 55, 16, 5);
  rect(ctx, '#ceaf78', p.x + 44, p.y + 45, 17, 7); rect(ctx, '#746c5b', p.x + 49, p.y + 43, 5, 12);
  for(let tooth=0;tooth<8;tooth++){const angle=tooth*Math.PI/4;rect(ctx,'#5c5b48',p.x+52+Math.cos(angle)*9-2,p.y+49+Math.sin(angle)*9-2,4,4);}
  oval(ctx,'#d6b66a',p.x+52,p.y+49,8,8);oval(ctx,'#8d743f',p.x+52,p.y+49,5,5);rect(ctx,'#ecdb9c',p.x+50,p.y+47,4,4);

  p = byId('livecodebench');
  rect(ctx,'#597d4966',p.x+12,p.y+92,76,12);
  for(let r=0;r<12;r++){const inset=18-Math.floor(r*.8);rect(ctx,'#9e8357',p.x+inset,p.y+28+r*6,p.width-inset*2,7);rect(ctx,'#dfc18a',p.x+inset+3,p.y+28+r*6,p.width-inset*2-7,5);}
  roof(ctx,p.x+7,p.y+3,p.width-14,30,'#b87b53','#deb17a');
  door(ctx,p.x+36,p.y+74); windowPane(ctx,p.x+33,p.y+46,22,19);
  // Sails live in the dynamic layer so the windmill can visibly turn.

  p=byId('bfcl'); cottage(ctx,p,'#9f594a','#cb8b66','#b97858');
  rect(ctx,'#f0d8a4',p.x+9,p.y+42,4,45);rect(ctx,'#f0d8a4',p.x+p.width-13,p.y+42,4,45);
  rect(ctx,'#683e30',p.x+37,p.y+54,38,36);rect(ctx,'#a2533e',p.x+40,p.y+56,32,32);
  rect(ctx,'#ead1a0',p.x+53,p.y+55,3,34);rect(ctx,'#ead1a0',p.x+39,p.y+55,34,3);
  for(let i=0;i<8;i++){rect(ctx,'#ead1a0',p.x+40+i*2,p.y+61+i*3,3,4);rect(ctx,'#ead1a0',p.x+69-i*2,p.y+61+i*3,3,4);}
  rect(ctx,'#d5bc7d',p.x+45,p.y+23,24,14);rect(ctx,'#684a34',p.x+48,p.y+26,18,9);
  crate(ctx,p.x+p.width+4,p.y+76,true);

  p=byId('webarena');
  rect(ctx,'#57794766',p.x+4,p.y+65,120,18);
  for(const dx of [6,108])rect(ctx,'#775238',p.x+dx,p.y+20,6,56);
  rect(ctx,'#7b5335',p.x+4,p.y+55,112,20);rect(ctx,'#c29356',p.x+7,p.y+57,106,16);
  for(let i=0;i<7;i++){rect(ctx,i%2?'#f0d8a2':'#bd7251',p.x+i*17,p.y+14,17,32);rect(ctx,i%2?'#d1bb8e':'#9f573e',p.x+i*17,p.y+43,17,7);}
  rect(ctx,'#6d5838',p.x+4,p.y+11,112,4);
  for(let i=0;i<5;i++){crate(ctx,p.x+10+i*21,p.y+53,true);}
  rect(ctx,'#8a5b3b',p.x+32,p.y+73,57,3);

  p=byId('osworld');
  rect(ctx,'#5e814d66',p.x+4,p.y+80,116,14);
  rect(ctx,'#7b8e78',p.x+4,p.y+28,108,58);rect(ctx,'#84b8a1',p.x+8,p.y+30,100,52);
  for(let i=0;i<7;i++)rect(ctx,'#e0d7a4',p.x+8+i*16,p.y+30,3,52);
  rect(ctx,'#d7d09b',p.x+7,p.y+54,101,3);
  for(let r=0;r<7;r++){const inset=22-r*3;rect(ctx,'#668d83',p.x+inset,p.y+5+r*4,p.width-inset*2,4);rect(ctx,'#a7cfb7',p.x+inset+2,p.y+5+r*4,40,3);}
  rect(ctx,'#e7ddac',p.x,p.y+30,p.width,4);rect(ctx,'#d5c58f',p.x+55,p.y+6,4,28);
  for(const [dx,dy] of [[16,55],[38,55],[77,55],[92,55]]){rect(ctx,'#8a6745',p.x+dx,p.y+dy+18,11,8);crop(ctx,p.x+dx,p.y+dy+11,1);}
  rect(ctx,'#d4c799',p.x+45,p.y+52,26,34);rect(ctx,'#b3d3b6',p.x+49,p.y+55,18,27);rect(ctx,'#6e917a',p.x+57,p.y+55,2,27);rect(ctx,'#f6e5a9',p.x+62,p.y+69,2,3);

  for(const [dx,dy]of [[12,35],[30,35],[77,35],[94,35],[14,60],[78,60]]){
    for(let n=0;n<5;n++)rect(ctx,'#c6efe0aa',p.x+dx+n*2,p.y+dy+n*2,2,1);
  }
  for(const dx of [8,24,40,72,88,104]){rect(ctx,'#557a67',p.x+dx,p.y+31,1,51);rect(ctx,'#f3e2a6',p.x+dx+2,p.y+31,1,51);}

  p=byId('gaia'); cottage(ctx,p,'#537e60','#94af78','#e9d7ae');
  // An open bookcase fills the left bay, while the right bay keeps its reading light.
  rect(ctx,'#4d5840',p.x+12,p.y+60,22,28);rect(ctx,'#80633e',p.x+14,p.y+61,18,25);
  for(let shelf=0;shelf<2;shelf++){
    for(let book=0;book<5;book++){const bx=p.x+15+book*3,by=p.y+72+shelf*12,h=7+book%3;rect(ctx,['#b76b4c','#829d79','#d4b468','#7e91a3','#b98e82'][book],bx,by-h,2,h);rect(ctx,'#efcf89',bx,by-h+2,2,1);}
    rect(ctx,'#d5ae71',p.x+14,p.y+73+shelf*12,18,2);
  }
  rect(ctx,'#6b5c40',p.x+42,p.y+43,28,13);rect(ctx,'#ead29b',p.x+46,p.y+45,9,8);rect(ctx,'#e0bf86',p.x+57,p.y+45,9,8);rect(ctx,'#745b3f',p.x+55,p.y+44,2,11);
  for(let i=0;i<3;i++){rect(ctx,'#596f45',p.x+5,p.y+47+i*10,9,8);rect(ctx,'#81a656',p.x+8,p.y+43+i*10,8,9);}
  rect(ctx,'#93734e',p.x-18,p.y+78,23,5);rect(ctx,'#c9a16a',p.x-19,p.y+75,25,5);rect(ctx,'#795b3e',p.x-15,p.y+81,4,9);rect(ctx,'#795b3e',p.x+1,p.y+81,4,9);
}

function flower(ctx:CanvasRenderingContext2D,x:number,y:number,color:string){
  rect(ctx,'#618a4b',x,y,1,6);rect(ctx,'#9fb567',x-2,y+3,3,1);rect(ctx,color,x-2,y-1,5,2);rect(ctx,color,x,y-3,1,6);rect(ctx,'#e7c580',x,y-1,1,1);
}

type DepthItem = {x:number;y:number;width:number;height:number;paint:(ctx:CanvasRenderingContext2D)=>void};
let depthItems:DepthItem[]=[];

function drawWell(ctx:CanvasRenderingContext2D,shadow=true){
  if(shadow){oval(ctx,'#405c4338',515,335,28,8);oval(ctx,'#344d3d28',514,335,21,4);}
  rect(ctx,'#7b806c',491,316,42,21);rect(ctx,'#999d83',493,316,38,19);rect(ctx,'#b7b498',493,316,31,17);
  for(let row=0;row<3;row++){
    const sy=318+row*6;rect(ctx,'#828771',493,sy+5,38,1);
    for(let col=0;col<4;col++){const sx=494+col*10+(row%2?5:0);if(sx>528)continue;rect(ctx,'#d3c9a5',sx,sy,Math.min(8,530-sx),1);rect(ctx,'#8a8d75',sx+2,sy+1,1,4);}
  }
  rect(ctx,'#747f6e',489,309,46,8);rect(ctx,'#d5c9a5',491,308,42,8);rect(ctx,'#ebe0ba',492,308,39,2);
  rect(ctx,'#62776c',498,310,28,5);rect(ctx,'#416d71',500,311,24,4);rect(ctx,'#8bb2a7',502,312,8,1);
  rect(ctx,'#a79d80',490,316,44,2);
  rect(ctx,'#73593f',490,292,4,32);rect(ctx,'#c69d69',491,293,1,29);rect(ctx,'#73593f',530,292,4,32);rect(ctx,'#a88359',530,293,1,28);
  // The axle, rope and little stave bucket make the well legible at play scale.
  rect(ctx,'#715b43',493,300,38,3);rect(ctx,'#be9b68',494,300,36,1);rect(ctx,'#e5d2a0',512,301,1,10);
  rect(ctx,'#775d45',524,315,8,8);rect(ctx,'#b08e5c',525,316,6,6);rect(ctx,'#d6b985',525,316,2,5);rect(ctx,'#71624d',524,318,8,1);rect(ctx,'#d7bf8d',525,314,6,1);
  roof(ctx,484,283,56,14,'#a77957','#caa173');
}
function drawNoticeboard(ctx:CanvasRenderingContext2D){
  rect(ctx,'#775c40',566,368,4,21);rect(ctx,'#775c40',594,368,4,21);rect(ctx,'#c09b67',566,371,1,16);rect(ctx,'#a38156',594,371,1,16);
  rect(ctx,'#5d4e3b',562,348,40,26);rect(ctx,'#aa8154',564,350,36,22);rect(ctx,'#c6a16b',565,351,34,19);
  for(let row=0;row<3;row++){rect(ctx,'#a181534d',565,355+row*6,34,1);rect(ctx,'#e0be8538',565,356+row*6,32,1);}
  rect(ctx,'#e4c18a',563,348,38,2);rect(ctx,'#795d3e',563,372,38,2);
  rect(ctx,'#8c714e',569,354,12,14);rect(ctx,'#f5e6c0',569,353,11,13);rect(ctx,'#e1cfab',578,354,2,12);
  rect(ctx,'#8c714e',584,356,12,10);rect(ctx,'#ebdcba',583,355,12,10);rect(ctx,'#f8ebcc',584,355,10,1);
  rect(ctx,'#9e8b67',571,357,6,1);rect(ctx,'#b7a07b',571,360,5,1);rect(ctx,'#b7a07b',585,359,7,1);rect(ctx,'#b7a07b',585,361,5,1);
  rect(ctx,'#b77d5c',573,353,2,2);rect(ctx,'#d6a475',573,353,1,1);rect(ctx,'#698773',588,355,2,2);
}

function drawBase(ctx:CanvasRenderingContext2D){
  depthItems=[];
  const rnd=random(13872);
  rect(ctx,C.grass,0,0,FARM_WIDTH,FARM_HEIGHT);
  // Clumps of meadow hues replace uniform static-like speckles.
  for(let i=0;i<135;i++){
    const x=Math.floor(rnd()*FARM_WIDTH),y=Math.floor(rnd()*FARM_HEIGHT),rx=10+rnd()*42,ry=6+rnd()*20;
    oval(ctx,['#88b15a','#7ca650','#8cb35f','#7da653'][Math.floor(rnd()*4)],x,y,rx,ry,2);
  }
  for(let i=0;i<780;i++){
    const x=Math.floor(rnd()*FARM_WIDTH),y=Math.floor(rnd()*FARM_HEIGHT),lit=rnd()>.5;
    rect(ctx,lit?'#a8c170':'#6f974e',x,y,1,3);rect(ctx,lit?'#a0bc68':'#759d50',x+2,y+1,1,2);
    if(i%3===0){rect(ctx,'#92b060',x-2,y+2,2,1);rect(ctx,'#b6c980',x,y,1,1);}
  }
  // Woodland shade pools around the boundary, rather than straight color strips.
  for(let x=0;x<FARM_WIDTH;x+=18){oval(ctx,'#5b874f',x,40+Math.floor(rnd()*13),26,24,2);oval(ctx,'#68924f',x,692+Math.floor(rnd()*8),25,22,2);}
  for(let y=0;y<FARM_HEIGHT;y+=18){oval(ctx,'#5b874f',18,y,30,24,2);oval(ctx,'#57824d',1014,y,29,23,2);}
  // The pond keeps its collision outline; narrow rippled banks soften each edge.
  for(const [x,y,w,h]of ponds){rect(ctx,'#547d4c',x-7,y-6,w+14,h+12);rect(ctx,'#ac9a65',x-4,y-3,w+8,h+6);rect(ctx,'#d9c68c',x-2,y-1,w+4,h+2);}
  for(const [x,y,w,h]of ponds)rect(ctx,C.water,x,y,w,h);
  ctx.save();ctx.beginPath();for(const [x,y,w,h]of ponds)ctx.rect(x,y,w,h);ctx.clip();
  oval(ctx,'#4a8c99',953,370,64,84,2);oval(ctx,'#447e8d',969,386,45,59,2);oval(ctx,'#70afa9',911,307,31,47,2);
  for(let i=0;i<65;i++){const x=878+rnd()*116,y=245+rnd()*211;rect(ctx,rnd()>.5?'#80bdb4':'#a1cfbf',x,y,3+rnd()*8,1);}
  ctx.restore();
  const wet=(x:number,y:number)=>ponds.some(([px,py,w,h])=>x>=px&&x<px+w&&y>=py&&y<py+h);
  for(let y=242;y<459;y+=3)for(let x=872;x<1001;x+=3){
    if(!wet(x,y))continue;
    if(!wet(x-3,y)){rect(ctx,'#a5cfc0',x,y,2,3);rect(ctx,'#c9d19d',x-3,y+1,2,2);}
    if(!wet(x,y-3))rect(ctx,'#c3dec8',x,y,3,1);
    if(!wet(x+3,y))rect(ctx,'#457d7e',x,y,2,3);
  }
  // Paint all path borders first; interiors keep every real junction open.
  for(const layer of ['edge','fill']as const)for(const route of paths)path(ctx,route.points,route.width,layer);
  const terrain=ctx.getImageData(0,0,FARM_WIDTH,FARM_HEIGHT).data;
  const at=(x:number,y:number)=>{const n=(Math.floor(y)*FARM_WIDTH+Math.floor(x))*4;return [terrain[n],terrain[n+1],terrain[n+2]];};
  const pathRgb=parseInt(C.path.slice(1),16),edgeRgb=parseInt(C.pathEdge.slice(1),16);
  for(let i=0;i<3900;i++){
    const x=Math.floor(rnd()*FARM_WIDTH),y=Math.floor(rnd()*FARM_HEIGHT),pixel=at(x,y);
    const rgb=(pixel[0]<<16)|(pixel[1]<<8)|pixel[2];
    if(rgb===pathRgb){rect(ctx,rnd()>.4?'#edcd92':'#cea96a',x,y,2+rnd()*3,1);if(i%23===0){rect(ctx,'#b89a66',x,y,3,2);rect(ctx,'#f1d7a5',x,y-1,2,1);}}
    else if(rgb===edgeRgb&&i%2===0){rect(ctx,'#6e924d',x,y-2,1,4);rect(ctx,'#94b05e',x+1,y-1,1,3);rect(ctx,'#c0cc85',x+1,y-2,1,1);}
  }
  fields.forEach(([x,y,cols,rows,kind])=>field(ctx,x,y,cols,rows,kind));
  fences.forEach(([x,y,count])=>fence(ctx,x,y,count));
  // A small stone well at the village green.
  drawWell(ctx);
  depthItems.push({x:484,y:340,width:58,height:57,paint:c=>drawWell(c,false)});
  // A noticeboard, seed baskets and stepping stones around the square.
  drawNoticeboard(ctx);
  depthItems.push({x:562,y:389,width:40,height:41,paint:drawNoticeboard});
  for(const [x,y] of [[443,417],[458,421],[470,420],[852,464],[862,477]]){rect(ctx,'#adb38c',x,y,11,6);rect(ctx,'#c6c59c',x+1,y,8,2);}
  // Meadow flowers, with seeded placement so the field never flickers.
  for(let i=0;i<110;i++){
    const x=54+rnd()*920,y=72+rnd()*590;
    if(!isFarmGroundClear(x,y))continue;
    const pixel=ctx.getImageData(Math.floor(x),Math.floor(y),1,1).data;
    if(pixel[1]>pixel[0]&&pixel[0]<160){
      const color=['#f4e6b7','#e9b4ab','#d5e2d4','#d3c4dc'][Math.floor(rnd()*4)];flower(ctx,x,y,color);
      if(i%3===0)flower(ctx,x+5,y+3,color);
    }
  }
  buildings(ctx);
  orchard.forEach(([x,y])=>{
    drawPixelTree(ctx,x,y,.82,true);
    depthItems.push({x:x-28*.82,y,width:56*.82,height:72*.82,paint:c=>drawPixelTree(c,x,y,.82,true,false)});
  });
  // Boundary trees are layered, staggered and deliberately irregular.
  const borderPine=(x:number,y:number,shade:boolean)=>{pine(ctx,x,y,shade);depthItems.push({x:x-25,y,width:50,height:68,paint:c=>pine(c,x,y,shade)});};
  const borderTree=(x:number,y:number,scale:number)=>{drawPixelTree(ctx,x,y,scale);depthItems.push({x:x-28*scale,y,width:56*scale,height:72*scale,paint:c=>drawPixelTree(c,x,y,scale,false,false)});};
  for(let x=0;x<1040;x+=34){borderPine(x,66+Math.floor(rnd()*13),rnd()>.5);if(x%68===0)borderTree(x+15,62,1.15);}
  for(let y=122;y<685;y+=49){borderPine(17+rnd()*12,y,rnd()>.5);borderPine(1004+rnd()*16,y,rnd()>.5);}
  for(let x=2;x<1040;x+=47)borderTree(x,744+Math.floor(rnd()*12),1.25);
  // Tiny details near the water: reeds, lily pads and a wooden fishing platform.
  for(const [x,y] of [[892,269],[882,390],[919,452],[976,285],[984,409]]){for(let j=0;j<4;j++){rect(ctx,'#637f48',x+j*3,y-10-j%2*5,2,17);rect(ctx,'#bba558',x+j*3,y-12-j%2*5,2,5);}}
  for(const [x,y] of [[922,300],[957,378],[908,417]]){rect(ctx,'#739b64',x,y,12,5);rect(ctx,'#97b76f',x+2,y-2,9,5);flower(ctx,x+4,y-3,'#edc1b1');}
  rect(ctx,'#674d34',847,336,45,26);for(let j=0;j<7;j++){rect(ctx,'#b18b54',849+j*6,334,5,27);rect(ctx,'#d1ac72',849+j*6,334,5,2);}rect(ctx,'#88623c',846,332,5,34);rect(ctx,'#88623c',889,332,5,34);
}

let cached:HTMLCanvasElement|null=null;
export function drawFarm(ctx:CanvasRenderingContext2D,time:number){
  if(!cached){cached=document.createElement('canvas');cached.width=FARM_WIDTH;cached.height=FARM_HEIGHT;const surface=cached.getContext('2d',{willReadFrequently:true})!;surface.imageSmoothingEnabled=false;drawBase(surface);}
  ctx.imageSmoothingEnabled=false;ctx.drawImage(cached,0,0);
  drawFarmAmbience(ctx,time,isFarmGroundClear);
  const beat=Math.floor(time/650)%4;
  for(const [x,y,w] of [[910,321,17],[956,288,13],[941,427,15],[887,361,11]]){
    rect(ctx,'#bcddcf',x+beat*2,y,w,1);rect(ctx,'#91c9c4',x+beat*2-4,y+3,5,1);
  }
  // Quiet drifting butterflies and chimney smoke stay on the pixel grid.
  const t=time/1800;
  for(const [x,y,phase] of [[427,344,0],[650,230,2],[286,489,4]]){
    const bx=Math.round(x+Math.sin(t+phase)*12),by=Math.round(y+Math.cos(t*1.3+phase)*6),wing=beat%2?3:1;
    rect(ctx,'#f3d892',bx-wing,by,wing,3);rect(ctx,'#f3d892',bx+2,by,wing,3);rect(ctx,'#7e7044',bx,by,2,3);
  }
  for(let i=0;i<3;i++){
    const phase=(time/95+i*13)%40;ctx.globalAlpha=(1-phase/40)*.45;
    rect(ctx,'#eee8ca',178+Math.sin(phase/8)*4,343-phase,7+phase/6,5+phase/7);
  }ctx.globalAlpha=1;
}


let foregroundMask:HTMLCanvasElement|null=null;

/** Restore the scene only within silhouettes in front of the farmer. */
export function drawFarmForeground(ctx:CanvasRenderingContext2D,player:{x:number;y:number},paintOverlay?:(ctx:CanvasRenderingContext2D)=>void){
  const left=Math.round(player.x)-12,right=left+24,top=Math.round(player.y)-44,bottom=top+46;
  const objects=depthItems.filter(item=>item.y>player.y&&item.x<right&&item.x+item.width>left&&item.y>top&&item.y-item.height<bottom);
  if(!objects.length||!cached)return;
  if(!foregroundMask){foregroundMask=document.createElement('canvas');foregroundMask.width=24;foregroundMask.height=46;}
  const mask=foregroundMask.getContext('2d')!;
  mask.clearRect(0,0,24,46);mask.imageSmoothingEnabled=false;
  mask.save();mask.translate(-left,-top);
  objects.forEach(item=>item.paint(mask));
  // Overlapping tree crowns retain the static composition: repainting the trees
  // themselves in a different order would reveal seams around the moving farmer.
  mask.globalCompositeOperation='source-in';mask.drawImage(cached,0,0);
  // Construction decorations must match the scene drawn before the farmer.
  // Source-atop keeps the original silhouette alpha, including its empty gaps.
  if(paintOverlay){mask.globalCompositeOperation='source-atop';paintOverlay(mask);}
  mask.restore();
  ctx.drawImage(foregroundMask,left,top);
}
