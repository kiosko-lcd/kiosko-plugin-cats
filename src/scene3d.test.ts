import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { registerFonts } from '@kiosko/core';
import { createBaseContext } from '@kiosko/sdk';
import { renderWidget } from '@kiosko/sdk/testing';
import { useCanvas } from './canvas.ts';
import { COATS, collarFor } from './cat.ts';
import { DESIGN_H, HORIZON } from './layout.ts';
import { cameraOf, cameraPlan, demoSessions, demoWeather, room, sunFor } from './index.ts';
import { type SceneInput, paintScene, renderScene, roomView, sceneLayout } from './scene.ts';
import { REST, WALL_Z, actorPlace, cache3dStats, cameraFor, dirtyRect, forget3d, movingParts, painter3d, patchesOf, renderActor, specOf, worldOf } from './scene3d.ts';
import { beamFor, inPatch } from './sunlight.ts';
import { buildCat, type Pose3 } from './three/cat3d.ts';
import { Frame, Kind, MeshBuilder, drawMesh, lookAt, project, type Lighting, type V3 } from './three/raster.ts';
import { place } from './three/shapes.ts';
import { wordsFor } from './words.ts';

registerFonts();
useCanvas({ createCanvas, loadImage });

const MIN = 60_000;
const T0 = Date.parse('2026-11-05T10:42:00');
const input = (extra: Partial<SceneInput> = {}): SceneInput => ({
  sessions: demoSessions(T0), now: T0, width: 1920, height: 462,
  options: { room: 'estudio', column: 'none', swapSidesMs: 0, zombieMs: 15 * MIN },
  words: wordsFor(createBaseContext({ now: 0, locale: 'es' })), weather: demoWeather(T0), sun: sunFor(T0, demoWeather(T0), undefined), ...extra,
});

test('3D camera at rest: every cat stands where the 2D one stands, as big', () => {
  for (const [w, h] of [[1920, 462], [800, 480], [172, 320]] as const) {
    const v = roomView(w, h);
    const k = h / DESIGN_H;
    const cam = cameraFor(v, k, null);
    for (const a of sceneLayout(input({ width: w, height: h })).actors) {
      const { at, size } = actorPlace(v, a);
      const foot = project(cam, at);
      assert.ok(Math.abs(foot.x - (a.x - v.x0) * k) < 0.01, `x of ${a.pose} at ${w}x${h}`);
      assert.ok(Math.abs(foot.y - a.floorY * k) < 0.01, `y of ${a.pose} at ${w}x${h}`);
      // 100 units of cat at its spot are 100·scale design units on screen, as in 2D.
      const top = project(cam, [at[0], at[1] + 100 * size, at[2]]);
      assert.ok(Math.abs((foot.y - top.y) / k - 100 * a.scale) < 0.01, `size of ${a.pose}`);
    }
    // The foot of the back wall is the 2D horizon.
    const wall = project(cam, worldOf(v, v.x0 + 10, HORIZON, (HORIZON - REST.cy) / REST.eye));
    assert.ok(Math.abs(wall.y - HORIZON * k) < 0.01 && Math.abs(wall.z - WALL_Z) < 0.01);
  }
});

const L: Lighting = { sky: [0.5, 0.5, 0.5], ground: [0.2, 0.2, 0.2], rim: [0, 0, 0], lights: [{ dir: [0, -0.3, 1], color: [0.6, 0.6, 0.6] }] };
const quad = (mb: MeshBuilder, z: number, c: V3, facing = true) => {
  const m = mb.material({ kind: Kind.Plain });
  const ids = ([[-50, -50, z], [50, -50, z], [50, 50, z], [-50, 50, z]] as V3[]).map((p) => mb.vertex(p, [0, 0, -1], c));
  // Seen from the camera (at the origin looking +z), counter-clockwise on screen is the front.
  if (facing) {
    mb.tri(ids[0]!, ids[3]!, ids[2]!, m);
    mb.tri(ids[0]!, ids[2]!, ids[1]!, m);
  } else {
    mb.tri(ids[0]!, ids[1]!, ids[2]!, m);
    mb.tri(ids[0]!, ids[2]!, ids[3]!, m);
  }
};
const centre = (fb: Frame) => [...fb.rgba.subarray((fb.h / 2) * fb.w * 4 + (fb.w / 2) * 4, (fb.h / 2) * fb.w * 4 + (fb.w / 2) * 4 + 4)];

test('3D raster: the nearer wins whatever the order, and backs are not drawn', () => {
  const cam = lookAt([0, 0, 0], [0, 0, 1], 200, 50, 50);
  for (const order of [[300, 600], [600, 300]]) {
    const mb = new MeshBuilder();
    for (const z of order) quad(mb, z, z === 300 ? [1, 0, 0] : [0, 0, 1]);
    const fb = new Frame(100, 100);
    drawMesh(fb, cam, mb.build(), L);
    const [r, , b, a] = centre(fb);
    assert.ok(r! > b! && a === 255, `order ${order}: the red one, nearer, in front`);
  }
  const back = new MeshBuilder();
  quad(back, 300, [1, 1, 1], false);
  const fb = new Frame(100, 100);
  drawMesh(fb, cam, back.build(), L);
  assert.equal(centre(fb)[3], 0, 'a triangle seen from behind is culled');
});

test('3D cats: every pose builds, and a gesture moves only its parts', () => {
  const look = { coat: COATS.humo!, collar: collarFor('claude'), pupil: 0.3, seed: 7 };
  const poses: Pose3[] = ['cartel', 'sentado', 'portatil', 'dormido', 'caja', 'schrodinger', 'corazon', 'amasa', 'bufido', 'carrera'];
  for (const pose of poses) {
    const b = buildCat({ pose, looks: [look, { ...look, seed: 9 }], text: {} }, place([0, 0, 1600]));
    assert.ok(b.mb.build().idx.length / 3 > 40, `${pose} is built`);
  }
  const front = buildCat({ pose: 'sentado', looks: [look], gesture: { yawn: 0.5 } }, place([0, 0, 1600])).mb;
  for (const part of ['tail', 'eyes', 'mouth', 'earR']) assert.ok(front.build((p) => p === part).idx.length > 0, `part ${part}`);
  assert.deepEqual(movingParts({ lid: 0.5 }), ['eyes']);
  assert.deepEqual(movingParts({ swing: 0.3 }), ['tail']);
  assert.deepEqual(movingParts(undefined), []);
});

test('3D gesture: a frame brings down to pixels again only the rectangle where the moving part falls', () => {
  const look = { coat: COATS.humo!, collar: collarFor('claude'), pupil: 0.3, seed: 7 };
  const v = roomView(1920, 462);
  const cam = cameraFor(v, 1, null);
  const cat = buildCat({ pose: 'cartel', looks: [look], gesture: { swing: 0.6 } }, place([960, 0, REST.F * 1.1])).mb;
  const whole = { x: 600, y: 100, w: 700, h: 362, ss: 2 };
  const tail = cat.build((p) => p === 'tail');
  const r = dirtyRect(cam, whole, tail)!;
  assert.ok(r[0] >= 0 && r[1] >= 0 && r[2] <= whole.w && r[3] <= whole.h, 'inside the sprite');
  assert.ok((r[2] - r[0]) * (r[3] - r[1]) < (whole.w * whole.h) / 4, 'a small part of it');
  // Every vertex of the tail falls inside.
  for (const i of tail.idx) {
    const q = project(cam, [tail.pos[i * 3]!, tail.pos[i * 3 + 1]!, tail.pos[i * 3 + 2]!]);
    assert.ok(q.x - whole.x >= r[0] && q.x - whole.x <= r[2] && q.y - whole.y >= r[1] && q.y - whole.y <= r[3]);
  }
  // Nothing of it in the sprite: nothing to do.
  assert.equal(dirtyRect(cam, { ...whole, x: 5000 }, tail), null);
});

test('3D room: a still frame renders nothing again, only composes what it keeps', () => {
  forget3d();
  renderScene(input({ painter: painter3d(1920, 462) }));
  const first = cache3dStats();
  assert.equal(first.roomRenders, 1);
  assert.equal(first.spriteRenders, 4, 'one per cat');
  // Repainted again within the minute (another tile changed, the screen woke up): the same room and cats.
  for (const sec of [15, 30, 45]) renderScene(input({ now: T0 + sec * 1000, painter: painter3d(1920, 462) }));
  const after = cache3dStats();
  assert.equal(after.roomRenders, 1);
  assert.equal(after.spriteRenders, 4);
  assert.ok(after.bytes < 16 * 1024 * 1024, `kept ${after.bytes} bytes`);
});

test('3D room: a new sky in the same light composes the floor again, it does not render it', () => {
  forget3d();
  renderScene(input({ painter: painter3d(1920, 462) }));
  assert.deepEqual([cache3dStats().roomRenders, cache3dStats().floorRenders], [1, 1]);
  // Every ten minutes the sky in the window changes; the light of the room (day) does not.
  for (const min of [11, 22, 33]) renderScene(input({ now: T0 + min * MIN, painter: painter3d(1920, 462) }));
  const s = cache3dStats();
  assert.ok(s.roomRenders > 1, 'the sky changed');
  assert.equal(s.floorRenders, 1, 'the floor, once');
  // At night, another light: the floor again.
  renderScene(input({ now: T0 + 12 * 60 * MIN, painter: painter3d(1920, 462) }));
  assert.equal(cache3dStats().floorRenders, 2);
});

test('3D window light: drawn again only when it changes visibly, never the floor; the cats in it lit', () => {
  forget3d();
  const madrid = { facing: 's' as const, lat: 40.4168, lon: -3.7038 };
  const noon = Date.parse('2026-12-11T12:00:00Z');
  const clear = { ...demoWeather(noon), code: 0 };
  const at = (now: number) => input({ now, sessions: demoSessions(noon), weather: clear, sun: sunFor(now, clear, undefined), painter: painter3d(1920, 462, null, madrid) });
  // Half an hour, a frame a minute: the sun moves a few degrees.
  for (let m = 0; m < 30; m++) renderScene(at(noon + m * MIN));
  const s = cache3dStats();
  assert.equal(s.floorRenders, 1, 'the floor, once');
  assert.ok(s.roomRenders > 1 && s.roomRenders <= 10, `the light ${s.roomRenders} times in 30 frames`);
  // A cat in the patch: lit by it, its sprite not the one out of it.
  const v = roomView(1920, 462);
  const cam = cameraFor(v, 1, null);
  let found = false;
  for (let h = 9; h <= 15 && !found; h += 0.25) {
    const now = Date.parse('2026-12-11T00:00:00Z') + h * 60 * MIN;
    const b = beamFor({ hour: h + 1, code: 0, now }, madrid);
    if (!b) continue;
    const patches = patchesOf(v, 'estudio', b);
    for (const a of sceneLayout(input({ now, sessions: demoSessions(noon) })).actors) {
      const { at: foot } = actorPlace(v, a);
      if (a.sill || !inPatch(patches, foot[0], foot[2])) continue;
      const spec = specOf(a, undefined, '', input().words, '');
      const lit = renderActor(cam, v, a, spec, 2, 0, { beam: b }).canvas.getContext('2d').getImageData(0, 0, 50, 50).data;
      const plain = renderActor(cam, v, a, spec, 2, 0).canvas;
      const px = (c: Uint8ClampedArray) => c.reduce((t, x) => t + x, 0);
      assert.notEqual(px(lit), px(plain.getContext('2d').getImageData(0, 0, 50, 50).data));
      found = true;
      break;
    }
  }
  assert.ok(found, 'a cat in the light at some hour');
});

test('3D room: the same scene as 2D, the same texts in the same order', () => {
  const texts = (painter: SceneInput['painter']) => {
    const c = createCanvas(1920, 462);
    const x = c.getContext('2d');
    const seen: string[] = [];
    const fill = x.fillText.bind(x);
    x.fillText = (t: string, px: number, py: number, mw?: number) => {
      seen.push(t);
      fill(t, px, py, mw);
    };
    paintScene(x as never, 0, 0, input({ painter }));
    return seen;
  };
  const flat = texts(null);
  assert.ok(flat.includes('¿PUEDO?') && flat.includes('web-app'));
  assert.deepEqual(texts(painter3d(1920, 462)), flat);
});

test('3D camera: a move starts and ends at rest, and comes now and then, the same on every screen', () => {
  const v = roomView(1920, 462);
  const rest = cameraFor(v, 1, null);
  for (const t of [0, 1]) assert.deepEqual(cameraFor(v, 1, { t, dir: 1 }), rest);
  const mid = cameraFor(v, 1, { t: 0.5, dir: 1 });
  assert.notDeepEqual(mid.eye, rest.eye);
  // Every ten minutes ("often"), in the first seconds of it; never when off.
  const p0 = Math.ceil(T0 / (10 * MIN)) * 10 * MIN;
  const plan = cameraPlan(p0 + 2_000, 10 * MIN);
  assert.ok(plan && plan.frames >= 3);
  assert.equal(cameraPlan(p0 + 60_000, 10 * MIN), null);
  assert.equal(cameraPlan(p0 + 2_000, 0), null);
  // One way and then the other.
  const next = cameraPlan(p0 + 10 * MIN + 2_000, 10 * MIN);
  assert.notEqual((plan!.params as { dir: number }).dir, (next!.params as { dir: number }).dir);
  assert.deepEqual(cameraOf({ plan: plan!, i: 3, t: 0.25 }), { t: 0.25, dir: (plan!.params as { dir: 1 | -1 }).dir });
  assert.equal(cameraOf(undefined), null);
});

test('3D camera move: a frame costs little, the cats follow their spots', () => {
  forget3d();
  renderScene(input({ painter: painter3d(1920, 462) }));
  const p = painter3d(1920, 462, { t: 0.5, dir: 1 });
  renderScene(input({ painter: p }));
  const before = cache3dStats();
  assert.equal(before.stageRenders, 1, 'the stage, once');
  const t0 = performance.now();
  for (let i = 1; i < 10; i++) renderScene(input({ painter: painter3d(1920, 462, { t: i / 10, dir: 1 }) }));
  const after = cache3dStats();
  assert.equal(after.spriteRenders, before.spriteRenders, 'no cat rendered again');
  assert.equal(after.stageRenders, 1);
  assert.ok((performance.now() - t0) / 9 < 60, 'a few ms a frame');
  // The nearer a spot, the more it moves.
  const near = p.move!(960, 452, 1, false), far = p.move!(960, 300, (300 - REST.cy) / REST.eye, false);
  assert.ok(Math.abs(near.x - 960) > Math.abs(far.x - 960));
});

test('the room in 3D: paints at every size from a small panel up, and falls back to 2D on ink', () => {
  const view3d = { room: 'estudio', view: '3d' };
  for (const size of [{ w: 1920, h: 462 }, { w: 800, h: 480 }, { w: 320, h: 240 }, { w: 172, h: 320 }]) {
    const r = renderWidget(room, { size, locale: 'es', options: view3d });
    assert.equal(r.error, undefined, `${size.w}x${size.h}`);
    assert.equal(r.outside, 0);
  }
  // The view chosen is the one painted: 3D is not the flat picture.
  const size = { w: 1920, h: 462 };
  const solid = renderWidget(room, { size, locale: 'es', options: view3d }).png();
  assert.ok(!solid.equals(renderWidget(room, { size, locale: 'es', options: { room: 'estudio' } }).png()), '3D is not 2D');
  // Ink: the 2D drawings, the same picture as the 2D view.
  const ink = renderWidget(room, { size, theme: 'ink', locale: 'es', options: view3d }).png();
  const flat = renderWidget(room, { size, theme: 'ink', locale: 'es', options: { room: 'estudio' } }).png();
  assert.ok(ink.equals(flat));
});
