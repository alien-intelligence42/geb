import test from 'node:test';
import assert from 'node:assert/strict';
import { farmArt, navigation } from '../helpers/farm-geometry.mjs';

const { FARM_LOCATIONS, isFarmPath, isFarmWalkable } = farmArt;
const { canStandOnFarm, findFarmRoute, nearestFarmPosition } = navigation;
const spawn = { x: 512, y: 390 }, board = { x: 584, y: 408 };
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function verifyRoute(start, target) {
  const route = findFarmRoute(start, target);
  assert.ok(route.length, `No path from ${JSON.stringify(start)} to ${JSON.stringify(target)}`);
  assert.ok(distance(route.at(-1), target) < 5, 'The route must finish at the requested doorstep');
  let previous = start;
  for (const next of route) {
    // Check the complete segments, not merely the search nodes: a short segment
    // can otherwise cut a dirt-lane corner or cross a narrow object footprint.
    const steps = Math.max(1, Math.ceil(distance(previous, next)));
    for (let i = 0; i <= steps; i++) {
      const x = previous.x + (next.x - previous.x) * i / steps;
      const y = previous.y + (next.y - previous.y) * i / steps;
      assert.ok(isFarmPath(x, y), `Route leaves the painted trail at ${x}, ${y}`);
      assert.ok(canStandOnFarm(x, y), `Footbox overlaps an obstacle at ${x}, ${y}`);
    }
    previous = next;
  }
}

test('grass, planted beds, and solid objects cannot be occupied', () => {
  for (const [name, x, y] of [
    ['lawn', 700, 500], ['carrot bed', 620, 380], ['cabbage bed', 254, 165],
    ['well', 512, 327], ['noticeboard posts', 584, 386], ['shop wall', 160, 190],
    ['pond', 930, 340], ['fence post', 586, 261], ['tree trunk', 72, 294],
  ]) {
    assert.equal(isFarmWalkable(x, y), false, `${name} should block walking`);
    assert.equal(canStandOnFarm(x, y), false, `${name} should block the feet`);
    assert.deepEqual(findFarmRoute(spawn, { x, y }), [], `Clicking ${name} must not start a walk`);
  }
  assert.equal(canStandOnFarm(spawn.x, spawn.y), true);
  assert.equal(canStandOnFarm(board.x, board.y), true);
  for (const bad of [NaN, Infinity, -Infinity]) assert.equal(canStandOnFarm(bad, spawn.y), false);
});

test('all ten doorsteps and the noticeboard remain connected by a safe continuous trail', () => {
  for (const destination of [...FARM_LOCATIONS.map(place => place.door), board]) {
    assert.equal(canStandOnFarm(destination.x, destination.y), true);
    verifyRoute(spawn, destination);
    verifyRoute(destination, spawn);
  }
});

test('a fractional standing position can join the path without cutting grass or corners', () => {
  for (const start of [{ x: 512.3, y: 390.7 }, { x: 690.7, y: 450.3 }, { x: 518.6, y: 637.4 }]) {
    assert.equal(canStandOnFarm(start.x, start.y), true);
    for (const target of [FARM_LOCATIONS[0].door, FARM_LOCATIONS.at(-1).door, board]) verifyRoute(start, target);
  }
});

test('legacy grass positions recover nearby, and a legal fractional position is left unchanged', () => {
  const old = { x: 700, y: 500 }, recovered = nearestFarmPosition(old);
  assert.ok(canStandOnFarm(recovered.x, recovered.y));
  assert.ok(distance(old, recovered) < 65, 'Recovery should use the nearby road, not reset to village spawn');
  assert.ok(distance(spawn, recovered) > 100);
  const valid = { x: 690.7, y: 450.3 };
  assert.deepEqual(nearestFarmPosition(valid), valid);
});
