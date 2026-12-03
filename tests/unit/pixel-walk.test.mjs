import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../../apps/web/src/pixel-walk.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const { canStandPixel, advancePixelWalk, pixelWalkRoute } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
const entity = (kind, x, y, challenge_id = null) => ({ id: kind, kind, position: { x, y }, challenge_id });
const fixture = entities => ({ player: { x: 3, y: 3 }, tiles: Array.from({ length: 8 }, () => Array(8).fill(0)), entities });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);

test('workstation side legs are solid while NPCs keep their smaller footprint', () => {
 const desk = fixture([entity('station', 4, 3, 'supply')]);
 assert.equal(canStandPixel(desk, { x: 3.4, y: 3 }), false);
 const npc = fixture([entity('mentor', 4, 3)]);
 assert.equal(canStandPixel(npc, { x: 3.4, y: 3 }), true);
 assert.equal(canStandPixel(npc, { x: 3.5, y: 3 }), false);
 let p = desk.player;
 for (let i = 0; i < 5; i++) p = advancePixelWalk(desk, p, { dx: 1, dy: 0, dt_ms: 200 });
 const edge = 4 - 21 / 32 - .18;
 assert.ok(p.x <= edge + 1e-9 && p.x > edge - .041);
 close(p.y, 3);
 assert.ok(Math.abs(p.x - 4) < 1.1);
});

test('legacy desk-edge saves recover on the same side and stay in server prediction agreement', () => {
 for (const side of [-1, 1]) {
  const world = fixture([entity('station', 4, 3, 'supply')]);
  const p = advancePixelWalk(world, { x: 4 + side * .6, y: 3 }, { dx: -side, dy: 0, dt_ms: 100 });
  close(p.x, 4 + side * (21 / 32 + .18));
  close(p.y, 3);
  const q = advancePixelWalk(world, p, { dx: side, dy: 0, dt_ms: 100 });
  close(q.x, p.x + side * .3);
  world.player = { x: 4 + side * .6, y: 3 };
  const route = pixelWalkRoute(world, { x: 4 + side * 2, y: 5 });
  assert.ok(route?.length, 'click navigation must also escape a legacy desk edge');
  assert.ok(route.every(point => canStandPixel(world, point)));
 }
});

test('recovery cannot turn walls or the middle of an entity into a valid starting point', () => {
 for (const wall of [false, true]) {
  const world = fixture([entity('station', 4, 3, 'supply')]);
  const p = { x: wall ? 3.4 : 3.8, y: 3 };
  if (wall) world.tiles[3][3] = 1;
  assert.deepEqual(advancePixelWalk(world, p, { dx: -1, dy: 0, dt_ms: 100 }), p);
 }
});

test('all ten real region layouts retain routes to residents, every workstation, and the exit', async () => {
 const regions = JSON.parse(await readFile(new URL('../../worlds/regions.json', import.meta.url), 'utf8'));
 for (const region of regions) {
  const world = {
   player: region.spawn, tiles: region.tiles,
   entities: [entity('mentor', region.mentor.x, region.mentor.y), entity('portal', region.portal.x, region.portal.y),
    ...region.stations.map((p, index) => entity('station', p.x, p.y, `${region.id}-s${index + 1}`))],
  };
  for (const target of world.entities) {
   const route = pixelWalkRoute(world, target.position, true);
   assert.ok(route, `${region.id}: ${target.challenge_id ?? target.kind} must remain reachable`);
   assert.ok(route.every(p => canStandPixel(world, p)));
   const end = route.at(-1) ?? world.player;
   assert.ok(Math.hypot(end.x - target.position.x, end.y - target.position.y) <= 1.02);
  }
  assert.ok(pixelWalkRoute(world, { x: 7, y: 10 }), `${region.id}: south exit`);
 }
});
