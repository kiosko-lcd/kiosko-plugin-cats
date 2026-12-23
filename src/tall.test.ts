import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import { candidates } from './anim.ts';
import { useCanvas } from './canvas.ts';
import { demoSessions } from './index.ts';
import { layoutScene, perchesFor } from './layout.ts';
import { ROOMS } from './room.ts';
import { forgetCaches, renderScene, roomView, sceneLayout, type SceneInput } from './scene.ts';
import { cache3dStats, forget3d, painter3d } from './scene3d.ts';
import type { SessionView } from './types.ts';
import { createBaseContext } from '@kiosko/sdk';
import { wordsFor } from './words.ts';

before(() => useCanvas({ createCanvas } as never));

const WORDS = wordsFor(createBaseContext({ now: 0, locale: 'en' }));
const NOW = Date.parse('2026-11-05T10:42:00');
const MIN = 60_000;
const OPTIONS = { room: 'estudio', column: 'none' as const, swapSidesMs: 60 * MIN, zombieMs: 15 * MIN };
const [api, web, infra, docs] = demoSessions(NOW) as [SessionView, SessionView, SessionView, SessionView];
const like = (s: SessionView, id: string, extra: Partial<SessionView> = {}): SessionView => ({ ...s, session_id: id, project: id, repo: `/r/${id}`, cwd: `/r/${id}`, ...extra });
const many = [api, web, infra, docs, ...['a', 'b', 'c', 'd'].map((n) => like(infra, `work-${n}`)), like(docs, 'zz1', { state: 'idle' }), like(docs, 'zz2', { state: 'idle' }), like(web, 'wait')];
const at = (width: number, height: number, sessions = many) => sceneLayout({ sessions, now: NOW, width, height, options: OPTIONS });
const input = (width: number, height: number, extra: Partial<SceneInput> = {}): SceneInput => ({ sessions: many, now: NOW, width, height, options: OPTIONS, words: WORDS, ...extra });

test('a bar and the small screens see the room they always saw; a monitor, a square and an upright bar, more of it upwards', () => {
  for (const [w, h] of [[1920, 462], [1920, 480], [1344, 462], [1280, 480], [320, 240], [172, 320], [480, 320]] as const) {
    const v = roomView(w, h);
    assert.deepEqual([v.k, v.up, v.oy, v.h0], [h / 462, 0, 0, h], `${w}x${h}`);
    assert.equal(at(w, h).perches.length, 0);
  }
  for (const [w, h] of [[1920, 1080], [3840, 2160], [480, 480], [800, 480], [480, 1920], [1080, 1920]] as const) {
    const v = roomView(w, h);
    assert.ok(v.up >= 200 && v.k < h / 462, `${w}x${h}`);
    assert.ok(Number.isInteger(v.oy) && Number.isInteger(v.h0) && v.oy + v.h0 === h);
    assert.ok(at(w, h).perches.length >= 2, `${w}x${h}`);
  }
});

test('the platforms are in view, apart from each other, and under the ceiling', () => {
  for (const [lo, hi, up] of [[0, 1700, 494], [630, 1430, 338], [630, 1250, 2018], [0, 1330, 494]] as const) {
    const p = perchesFor(lo, hi, up);
    for (const a of p) {
      assert.ok(a.x - a.half >= lo && a.x + a.half <= hi && a.y < 0 && a.y - 140 >= -up);
      for (const b of p) if (a !== b) assert.ok(Math.abs(a.x - b.x) >= a.half + b.half || Math.abs(a.y - b.y) >= 170);
    }
  }
  assert.deepEqual(perchesFor(0, 1700, 0), []);
});

test('in a tall room everyone fits: at work and asleep up the trees, what needs you on the floor', () => {
  const L = at(1920, 1080);
  assert.equal(L.overflow.length, 0);
  assert.ok(at(1920, 462).overflow.length > 0, 'on a bar they did not');
  const up = L.actors.filter((a) => a.perch);
  assert.equal(new Set(up.map((a) => a.perch)).size, up.length, 'one to a platform');
  assert.ok(up.length >= 5);
  for (const a of L.actors) {
    if (a.pose === 'portatil') assert.ok(a.perch);
    if (a.pose === 'cartel' || a.pose === 'sentado') assert.ok(!a.perch);
  }
});

test('whoever comes or goes, the rest stay on their platforms', () => {
  const places = (sessions: SessionView[]) => new Map(at(1920, 1080, sessions).actors.filter((a) => a.perch).map((a) => [a.records[0]!.session_id, `${a.x},${a.floorY}`]));
  const all = places([infra, like(infra, 'work-a')]), one = places([infra]);
  assert.equal([...one.keys()].filter((id) => all.get(id) === one.get(id)).length, 1);
});

test('nobody up a tree does what needs floor', () => {
  const L = at(1920, 1080);
  const up = new Set(L.actors.filter((a) => a.perch).map((a) => a.records[0]!.session_id));
  // In the small hours the ones at work dash across the room: not from up there.
  const night = Date.parse('2026-11-05T03:00:00');
  const kinds = candidates(L.actors, night, false, { windy: true }).filter((c) => up.has(c.id)).map((c) => c.kind);
  assert.ok(!kinds.some((k) => k === 'carrera' || k === 'viento' || k === 'portal'));
  const bar = layoutScene([infra], night, { zombieMs: 15 * MIN, side: 'derecha', swapSidesMs: 0 }, 1920, 0).actors;
  assert.ok(candidates(bar, night, false, {}).some((c) => c.kind === 'carrera'), 'on the floor, they do');
});

test('every room goes on up, by day and by night, to the last pixel', () => {
  for (const room of ROOMS) for (const hour of ['12', '23']) {
    const now = Date.parse(`2026-11-05T${hour}:00:00`);
    const c = renderScene(input(640, 480, { now, sessions: [], options: { ...OPTIONS, room } }));
    const d = c.getContext('2d').getImageData(0, 0, 640, 480).data, v = roomView(640, 480);
    let empty = 0;
    // The background of the scene showing through would be a hole.
    for (let i = 0; i < 640 * v.oy * 4; i += 4) if (d[i + 3] !== 255 || (d[i] === 9 && d[i + 1] === 12 && d[i + 2] === 16)) empty++;
    assert.ok(empty < 640 * v.oy * 0.02, `${room} at ${hour}: ${empty} empty`);
  }
});

test('3D: the same cat on a larger screen is painted again, larger', () => {
  forget3d();
  forgetCaches();
  const one = [infra];
  renderScene(input(640, 154, { sessions: one, painter: painter3d(640, 154) }));
  const first = cache3dStats().spriteRenders;
  renderScene(input(1280, 308, { sessions: one, painter: painter3d(1280, 308) }));
  assert.equal(cache3dStats().spriteRenders, first * 2);
});

test('3D: a camera move in a tall room, wherever its tile is, starts and ends as at rest and leaves no hole', () => {
  const paint = (t: number) => {
    const c = renderScene(input(640, 480, { painter: painter3d(640, 480, { t, dir: 1 }) }));
    return c.getContext('2d').getImageData(0, 0, 640, 480).data;
  };
  const rest = paint(0), mid = paint(0.5);
  assert.deepEqual(paint(1), rest);
  let moved = 0, black = 0;
  for (let i = 0; i < mid.length; i += 4) {
    if (Math.abs(mid[i]! - rest[i]!) > 12) moved++;
    if (mid[i] === 9 && mid[i + 1] === 12 && mid[i + 2] === 16) black++;
  }
  assert.ok(moved > 5000);
  assert.ok(black < 300, `${black} empty`);
});

test('tall: a stretch of a bar stays as it was; a square is seen from closer than a monitor', () => {
  for (const [w, h] of [[1920, 462], [1000, 462], [960, 462], [960, 231], [1280, 480]] as const) assert.equal(roomView(w, h).up, 0, `${w}x${h}`);
  assert.ok(roomView(1080, 1080).W < roomView(1920, 1080).W);
});
