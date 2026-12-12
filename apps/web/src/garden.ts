import { flowerArt, springArt } from './garden-art';
import { fixed, flow, hint, makePuzzle, restoreBoard, turn, type Puzzle } from './garden-puzzle';
import { channel, gardenGround, gardenView } from './garden-view';
import { localizeHTML, translateText as tr } from './i18n';
import { icon } from './icons';
import './garden.css';

const species = ['向日葵', '郁金香', '薰衣草', '雏菊', '风铃草', '百合'];
const sizes = [3, 4, 5];
const key = 'geb.garden.v1';
interface Plot {
  seed: number;
  tiles: number[];
  history: number[];
  award: number | null;
}
interface Journal {
  size: number;
  plots: Record<number, Plot>;
  count: number;
  favorite: number;
}

function newPlot(size: number, seed: number): Plot {
  return { seed, tiles: makePuzzle(size, seed).initial, history: [], award: null };
}
function load(raw: string | null): Journal {
  const data: Journal = { size: 3, plots: {}, count: 0, favorite: 0 };
  try {
    const saved: Journal = JSON.parse(raw || 'null');
    if (saved && Number.isSafeInteger(saved.count) && saved.count >= 0) {
      data.count = saved.count;
      if (sizes.includes(saved.size)) data.size = saved.size;
      if (Number.isInteger(saved.favorite) && species[saved.favorite] && saved.favorite < saved.count) {
        data.favorite = saved.favorite;
      }
      for (const size of sizes) {
        const plot = saved.plots?.[size];
        if (!plot || !Number.isSafeInteger(plot.seed) || plot.seed < 1) continue;
        const puzzle = makePuzzle(size, plot.seed);
        const board = restoreBoard(puzzle, plot.tiles, plot.history);
        if (!board) continue;
        const won = flow(puzzle, board.tiles).size === board.tiles.length;
        const { seed, award } = plot;
        if (won ? award === null || !Number.isInteger(award) || !species[award] || award >= data.count : award !== null) continue;
        data.plots[size] = { seed, award, ...board };
      }
    }
  } catch { /* A damaged save must not prevent a new garden from opening. */ }
  return data;
}

const directions = ['北', '东', '南', '西'];

export class Garden {
  private journal: Journal;
  private stored = true;
  constructor() {
    let raw = null;
    try { raw = localStorage.getItem(key); }
    catch { this.stored = false; }
    this.journal = load(raw);
  }
  private get plot() {
    const { plots, size } = this.journal;
    return plots[size] ??= newPlot(size, 1);
  }
  get blooms() { return Math.min(this.journal.count, species.length); }
  get favorite() { return this.journal.favorite; }
  private save() {
    try {
      localStorage.setItem(key, JSON.stringify(this.journal));
      this.stored = true;
    } catch { this.stored = false; }
  }

  card() {
    return localizeHTML(`
      <div class="garden-link-text"><strong>溪畔花园</strong><span>${this.blooms} / 6</span></div>
      ${gardenView(this.blooms)}
      <div class="garden-link-cta">${this.journal.count ? '回花园看看' : '引水浇花'} ${icon('chevron')}</div>
    `);
  }

  mount(root: HTMLElement, onBloom: () => void) {
    root.innerHTML = localizeHTML(`
      <div class="garden-header">
        <h2 id="garden-title">溪畔花园</h2>
        <div class="plot-sizes" role="group" aria-label="花圃大小">
          ${sizes.map(n => `<button data-size="${n}">${n} × ${n}</button>`).join('')}
        </div>
        <button class="icon-button" data-close aria-label="关闭">${icon('close')}</button>
      </div>
      <div class="garden-body">
        <div class="stream-board" role="group" aria-label="水渠" aria-describedby="garden-guide garden-keys"></div>
        <div class="garden-journal">
          <div class="garden-instructions">
            <div class="garden-progress">
              <h3 id="garden-objective"></h3>
              <span id="garden-flow"></span>
            </div>
            <p id="garden-guide"></p>
            <span class="sr-only" id="garden-keys">方向键选择水渠，按回车或空格旋转。按 Ctrl 或 Command 加 Z 撤销。</span>
          </div>
          <div class="garden-controls">
            <button class="button" id="garden-undo">${icon('undo')} 撤销</button>
            <button class="button" id="garden-hint">${icon('bulb')} 提示</button>
            <button class="button primary" id="garden-next" hidden>下一片花圃 ${icon('chevron')}</button>
          </div>
          <div class="garden-album">
            <div class="album-title"><strong>花朵图鉴</strong><span id="garden-count"></span></div>
            <div id="garden-collection"></div>
            <p id="garden-arrangement"></p>
          </div>
          <small id="garden-save"></small>
        </div>
      </div>
      <div class="sr-only" id="garden-update" aria-live="polite" aria-atomic="true"></div>
    `);
    const get = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
    const board = get('.stream-board');
    board.style.setProperty('--ground', 'url(' + gardenGround() + ')');
    const undo = get<HTMLButtonElement>('#garden-undo');
    const next = get<HTMLButtonElement>('#garden-next');
    const guide = get('#garden-hint');
    const journal = this.journal;
    let puzzle: Puzzle;
    let highlight = -1;
    let cells: HTMLButtonElement[] = [];
    let albumState = '';

    const album = () => {
      const state = [journal.count, journal.favorite, this.stored].join('/');
      if (albumState === state) return;
      albumState = state;
      get('#garden-count').textContent = `${this.blooms} / 6`;
      get('#garden-collection').innerHTML = species.map((name, i) => {
        const grown = i < this.blooms;
        const label = tr(grown ? name : '尚未开花');
        return `<button data-plant="${i}" title="${label}" aria-label="${label}" ${grown ? '' : 'disabled'}
          aria-pressed="${grown && i === journal.favorite}">${flowerArt(i, grown)}</button>`;
      }).join('');
      get('#garden-arrangement').textContent = this.blooms
        ? tr(`池边种着${species[journal.favorite]}，点花朵可以换种。`)
        : tr('每接通一片花圃，就能在公会池边种花。');
      get('#garden-save').textContent = tr(!this.stored ? '无法在此浏览器保存进度'
        : `已浇灌 ${journal.count} 片花圃 · 本机自动保存`);
    };
    const draw = () => {
      const { tiles, award, seed, history } = this.plot;
      const { size, source, flowers } = puzzle;
      const wet = flow(puzzle, tiles);
      const done = award !== null;
      const type = award ?? journal.count % species.length;
      const tutorial = size === 3 && seed === 1 && !done;
      if (tutorial) highlight = hint(puzzle, tiles);
      const count = flowers.filter(i => wet.has(i)).length;
      cells.forEach((cell, i) => {
        const watered = wet.has(i);
        cell.classList.toggle('suggested', !done && highlight === i);
        const key = [tiles[i], watered, done, type].join('/');
        if (cell.dataset.state === key) return;
        const blossoming = !!cell.dataset.state && !cell.classList.contains('watered') && watered;
        cell.dataset.state = key;
        const bud = flowers.includes(i);
        const immovable = fixed(puzzle, i);
        const art = i === source ? springArt() : bud ? flowerArt(type, watered) : '';
        const exits = directions.filter((_, bit) => tiles[i] & (1 << bit)).map(d => tr(d)).join(' ');
        const label = tr(i === source ? '泉眼' : bud ? watered ? '花朵' : '花苞' : watered ? '通水的水渠' : '干涸的水渠');
        cell.setAttribute('aria-label', tr(`第 ${Math.floor(i / size) + 1} 行第 ${i % size + 1} 列`) + ' · ' + label + ' · ' + exits);
        cell.setAttribute('aria-disabled', String(immovable || done));
        cell.classList.toggle('watered', watered);
        cell.innerHTML = channel(tiles[i], watered) + (art ? `<span class="garden-sprite">${art}</span>` : '');
        if (bud && blossoming) cell.querySelector('.garden-sprite')?.classList.add('opening');
      });
      get('#garden-objective').textContent = done ? tr(`${species[type]}开了！`) : tr(`花开 ${count} / ${flowers.length}`);
      get('#garden-flow').textContent = tr(`通水 ${wet.size} / ${tiles.length} 格`);
      get('#garden-guide').textContent = tr(done ? '水渠全部接通了。选一朵花，种在公会的池塘边。'
        : tutorial ? '点金框里的水渠转动它，让泉水流到花苞。'
        : highlight >= 0 ? '试试转动金框里的水渠。'
        : count === flowers.length ? '花都开了，再接通剩下的干渠吧。'
        : '点击水渠顺时针旋转，接通整条溪流。泉眼和花苞固定不动。');
      const progress = get('#garden-objective').textContent + ' · ' + get('#garden-flow').textContent;
      const update = get('#garden-update');
      if (update.textContent !== progress) update.textContent = progress;
      undo.disabled = !history.length;
      undo.hidden = guide.hidden = done;
      next.hidden = !done;
      board.classList.toggle('complete', done);
      album();
    };
    const build = () => {
      const { size } = journal;
      puzzle = makePuzzle(size, this.plot.seed);
      highlight = -1;
      root.querySelectorAll<HTMLButtonElement>('[data-size]').forEach(b => {
        b.setAttribute('aria-pressed', String(Number(b.dataset.size) === size));
      });
      board.style.setProperty('--size', String(size));
      board.dataset.season = String((this.plot.seed - 1) % 3);
      board.innerHTML = this.plot.tiles.map((_, i) => `<button data-tile="${i}" tabindex="-1"></button>`).join('');
      cells = [...board.querySelectorAll('button')];
      draw();
      cells[highlight >= 0 ? highlight : cells.findIndex((_, i) => !fixed(puzzle, i))].tabIndex = 0;
    };
    const focusCell = (i: number) => {
      cells[i].focus({ preventScroll: true });
      cells[i].scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    board.addEventListener('focusin', event => {
      cells.forEach(c => c.tabIndex = c === event.target ? 0 : -1);
    });
    board.onkeydown = event => {
      const { size } = puzzle;
      const i = cells.indexOf(event.target as HTMLButtonElement);
      if (i < 0) return;
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (!event.repeat && this.plot.award === null) undoMove(true);
        return;
      }
      const move: Record<string, number> = { ArrowUp: -size, ArrowDown: size, ArrowLeft: -1, ArrowRight: 1 };
      if (!(event.key in move)) return;
      event.preventDefault();
      const dest = i + move[event.key];
      if (cells[dest] && (Math.abs(move[event.key]) === size || Math.floor(i / size) === Math.floor(dest / size))) focusCell(dest);
    };
    board.onclick = event => {
      const cell = (event.target as Element).closest<HTMLButtonElement>('[data-tile]');
      if (!cell || cell.getAttribute('aria-disabled') === 'true') return;
      const i = Number(cell.dataset.tile);
      const plot = this.plot;
      plot.tiles[i] = turn(plot.tiles[i]);
      plot.history.push(i);
      highlight = -1;
      if (flow(puzzle, plot.tiles).size === plot.tiles.length) {
        plot.award = journal.count % species.length;
        if (journal.count < species.length) journal.favorite = plot.award;
        journal.count++;
        onBloom();
      }
      this.save();
      draw();
      cell.querySelector('.stream')?.classList.add('turning');
      if (plot.award !== null) next.focus({ preventScroll: true });
      else if (event.detail === 0 && highlight >= 0) focusCell(highlight);
    };
    const undoMove = (returnToTile: boolean) => {
      const { tiles, history } = this.plot;
      const i = history.pop();
      if (i === undefined) return;
      tiles[i] = turn(tiles[i], -1);
      highlight = -1;
      this.save();
      draw();
      if (returnToTile || undo.disabled) focusCell(i);
    };
    undo.onclick = () => undoMove(false);
    guide.onclick = () => {
      highlight = hint(puzzle, this.plot.tiles);
      draw();
      if (highlight >= 0) focusCell(highlight);
    };
    next.onclick = () => {
      journal.plots[journal.size] = newPlot(journal.size, this.plot.seed + 1);
      this.save();
      build();
      focusCell(cells.findIndex(c => c.tabIndex === 0));
    };
    get('.plot-sizes').onclick = event => {
      const choice = (event.target as Element).closest<HTMLButtonElement>('[data-size]');
      if (!choice || Number(choice.dataset.size) === journal.size) return;
      journal.size = Number(choice.dataset.size);
      this.save();
      build();
    };
    get('#garden-collection').onclick = event => {
      const button = (event.target as Element).closest<HTMLButtonElement>('[data-plant]');
      if (!button || button.disabled) return;
      journal.favorite = Number(button.dataset.plant);
      this.save();
      album();
      get(`[data-plant="${journal.favorite}"]`).focus({ preventScroll: true });
    };
    build();
  }
}
