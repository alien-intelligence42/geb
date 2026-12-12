export type Puzzle = {
  size: number;
  source: number;
  flowers: number[];
  solved: number[];
  initial: number[];
};

export function fixed(puzzle: Puzzle, i: number) {
  return i === puzzle.source || puzzle.flowers.includes(i) || puzzle.solved[i] === 15;
}

// From low to high bit, the four exits are north, east, south and west.
export function turn(mask: number, times = 1): number {
  const steps = times & 3;
  return ((mask << steps) | (mask >> (4 - steps))) & 15;
}

// A corrupt undo log should never discard a playable board or turn a fixed tile.
export function restoreBoard(puzzle: Puzzle, tiles: unknown, history: unknown): { tiles: number[]; history: number[] } | null {
  if (!Array.isArray(tiles) || tiles.length !== puzzle.solved.length) return null;
  const validTile = (value: unknown, i: number) => value === puzzle.solved[i] ||
    (!fixed(puzzle, i) && [1, 2, 3].some(n => turn(puzzle.solved[i], n) === value));
  if (!tiles.every(validTile)) return null;
  const validMove = (i: number) => Number.isInteger(i) && i >= 0 && i < tiles.length && !fixed(puzzle, i);
  return { tiles, history: Array.isArray(history) && history.every(validMove) ? history : [] };
}

function neighbors(index: number, size: number) {
  const column = index % size;
  return [
    index - size,
    column === size - 1 ? -1 : index + 1,
    index + size,
    column === 0 ? -1 : index - 1,
  ];
}

export function makePuzzle(size: number, seed: number): Puzzle {
  if (![3, 4, 5].includes(size)) throw new RangeError('Garden size must be 3, 4 or 5');
  let state = Math.imul(seed, 0x9e3779b1);
  function random(limit: number) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return Math.floor(state / 4294967296 * limit);
  }

  const source = size === 4 ? 1 + random(2) : Math.floor(size / 2);
  const solved = Array<number>(size * size).fill(0);
  // A randomized depth-first walk gives long meanders with occasional forks.
  // Join only unvisited squares so each flower has one path from the spring.
  const stack = [random(solved.length)];
  while (stack.length) {
    const here = stack[stack.length - 1];
    const next = neighbors(here, size);
    const options = [0, 1, 2, 3].filter(d => solved[next[d]] === 0);
    if (!options.length) {
      stack.pop();
      continue;
    }
    const d = options[random(options.length)];
    const there = next[d];
    solved[here] |= 1 << d;
    solved[there] |= 1 << (d ^ 2);
    stack.push(there);
  }

  const flowers: number[] = [];
  const movable: number[] = [];
  solved.forEach((mask, index) => {
    if (index === source) return;
    if ((mask & (mask - 1)) === 0) flowers.push(index);
    else if (turn(mask) !== mask) movable.push(index);
  });

  const initial = solved.slice();
  const tutorial = size === 3 && seed === 1;
  const changes = tutorial ? 2 : Math.ceil(movable.length * 0.6);
  for (let i = 0; i < changes; i++) {
    const [index] = movable.splice(random(movable.length), 1);
    const straight = turn(solved[index], 2) === solved[index];
    const clicks = tutorial || straight ? 1 : 1 + random(3);
    initial[index] = turn(solved[index], -clicks);
  }
  return { size, source, flowers, solved, initial };
}

export function flow(puzzle: Puzzle, tiles: number[]): Set<number> {
  const wet = new Set([puzzle.source]);
  // Set iteration visits newly added tiles in breadth-first order.
  for (const here of wet) {
    neighbors(here, puzzle.size).forEach((there, d) => {
      if ((tiles[here] & (1 << d)) && (tiles[there] & (1 << (d ^ 2)))) wet.add(there);
    });
  }
  return wet;
}

export function hint(puzzle: Puzzle, tiles: number[]): number {
  if (flow(puzzle, tiles).size === tiles.length) return -1;
  // Start at the spring, preserving the connected part of the intended route.
  for (const index of flow(puzzle, puzzle.solved)) {
    if (tiles[index] !== puzzle.solved[index]) return index;
  }
  return -1;
}
