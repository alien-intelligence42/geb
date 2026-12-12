import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = new URL('../apps/web/src/garden-puzzle.ts', import.meta.url);
const { outputText } = ts.transpileModule(readFileSync(source, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { makePuzzle, turn, flow, hint, restoreBoard } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputText).toString('base64')
);

test('Turning rotates all exits clockwise and is reversible', () => {
  assert.equal(turn(1), 2);
  assert.equal(turn(8), 1);
  assert.equal(turn(9), 3);
  for (let mask = 1; mask <= 15; mask++) {
    assert.equal(turn(mask, 4), mask);
    assert.equal(turn(turn(mask), -1), mask);
  }
});

test('Water requires reciprocal openings and cannot wrap around a board edge', () => {
  const puzzle = makePuzzle(3, 1);
  const tiles = [4, 2, 10, 8, 1, 1, 1, 1, 1];
  assert.deepEqual([...flow(puzzle, tiles)], [1, 2]);
  tiles[2] = 2;
  assert.deepEqual([...flow(puzzle, tiles)], [1]);
});

test('The first spring opens one flower on each of two guided taps', () => {
  const puzzle = makePuzzle(3, 1);
  const tiles = [...puzzle.initial];
  const blooms = () => puzzle.flowers.filter(i => flow(puzzle, tiles).has(i)).length;
  assert.equal(blooms(), 0);
  for (let i = 1; i <= 2; i++) {
    const index = hint(puzzle, tiles);
    tiles[index] = turn(tiles[index]);
    assert.equal(blooms(), i);
  }
  assert.equal(flow(puzzle, tiles).size, 9);
  assert.equal(hint(puzzle, tiles), -1);
});

test('A damaged undo log keeps the current channels without allowing moves on fixed tiles', () => {
  const puzzle = makePuzzle(3, 1);
  const tiles = [...puzzle.initial];
  const move = hint(puzzle, tiles);
  tiles[move] = turn(tiles[move]);
  assert.deepEqual(restoreBoard(puzzle, tiles, [move]), { tiles, history: [move] });
  for (const history of [undefined, 'bad', [move, puzzle.source], [puzzle.flowers[0]], [9], [-1], [1.5]]) {
    assert.deepEqual(restoreBoard(puzzle, tiles, history), { tiles, history: [] });
  }
  assert.equal(restoreBoard(puzzle, tiles.slice(1), []), null);
  assert.equal(restoreBoard(puzzle, null, []), null);
  for (const index of [puzzle.source, ...puzzle.flowers, move]) {
    const damaged = [...tiles];
    damaged[index] = index === move ? 0 : turn(tiles[index]);
    assert.equal(restoreBoard(puzzle, damaged, []), null);
  }
});

for (const size of [3, 4, 5]) {
  test(`Each ${size}×${size} garden is a reproducible tree with fixed flowers and solvable hints`, () => {
    const layouts = new Set();
    for (let seed = 1; seed <= 120; seed++) {
      const puzzle = makePuzzle(size, seed);
      assert.deepEqual(puzzle, makePuzzle(size, seed));
      const { source, solved, initial, flowers } = puzzle;
      layouts.add(solved.join(','));
      assert.ok(source >= 0 && source < size);
      assert.ok(flowers.length > 0);
      assert.equal(solved.length, size * size);
      assert.equal(flow(puzzle, solved).size, solved.length);
      assert.ok(flow(puzzle, initial).size < solved.length);
      let exits = 0;
      solved.forEach((mask, i) => {
        assert.ok(mask > 0 && mask <= 15);
        if (i < size) assert.equal(mask & 1, 0);
        if (i % size === size - 1) assert.equal(mask & 2, 0);
        if (i >= solved.length - size) assert.equal(mask & 4, 0);
        if (i % size === 0) assert.equal(mask & 8, 0);
        const degree = [1, 2, 4, 8].filter(bit => mask & bit).length;
        exits += degree;
        assert.equal(flowers.includes(i), degree === 1 && i !== source);
        if (i === source || flowers.includes(i)) assert.equal(initial[i], mask);
      });
      assert.equal(exits, 2 * (solved.length - 1));

      const tiles = [...initial];
      for (let taps = 0; taps < tiles.length * 3; taps++) {
        const index = hint(puzzle, tiles);
        if (index === -1) break;
        assert.ok(index !== source && !flowers.includes(index));
        assert.notEqual(tiles[index], solved[index]);
        tiles[index] = turn(tiles[index]);
      }
      assert.equal(flow(puzzle, tiles).size, tiles.length);
      assert.equal(hint(puzzle, tiles), -1);
    }
    assert.ok(layouts.size > 30);
  });
}
