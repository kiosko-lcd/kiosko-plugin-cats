import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roomView } from './scene.ts';
import { patchesOf } from './scene3d.ts';
import { beamFor, cloudOf, inPatch, panesOf, sunColor, sunPosition, type WindowPlace } from './sunlight.ts';

const MADRID = { lat: 40.4168, lon: -3.7038 };
const at = (iso: string) => Date.parse(iso);
const sky = (iso: string, code = 0) => ({ hour: new Date(at(iso)).getUTCHours() + 1, code, now: at(iso) });
const v = roomView(1920, 462);
/** Middle of the patch on the floor (x, nearest z). */
const shape = (iso: string, place: WindowPlace, code = 0) => {
  const b = beamFor(sky(iso, code), place);
  if (!b) return null;
  const pts = patchesOf(v, 'estudio', b).flat();
  return { b, x: pts.reduce((s, p) => s + p[0], 0) / pts.length, near: Math.min(...pts.map((p) => p[1])) };
};

test('sun position: noon high in summer and low in winter, east at sunrise at the equinox', () => {
  const june = sunPosition(at('2026-06-21T12:00:00Z'), 40, 0);
  assert.ok(Math.abs(june.alt - 73.4) < 1 && Math.abs(june.az - 180) < 3, JSON.stringify(june));
  const dec = sunPosition(at('2026-12-21T12:00:00Z'), 40, 0);
  assert.ok(Math.abs(dec.alt - 26.6) < 1, JSON.stringify(dec));
  const eq = sunPosition(at('2026-03-20T06:07:00Z'), 0, 0);
  assert.ok(Math.abs(eq.alt) < 1.5 && Math.abs(eq.az - 90) < 2, JSON.stringify(eq));
  // Madrid, an afternoon: west of south.
  assert.ok(sunPosition(at('2026-12-11T15:00:00Z'), MADRID.lat, MADRID.lon).az > 200);
});

test('window light: from one side in the morning, the other in the afternoon, short at noon in summer', () => {
  const south: WindowPlace = { facing: 's', ...MADRID };
  const morning = shape('2026-12-11T09:00:00Z', south)!, noon = shape('2026-12-11T12:15:00Z', south)!, evening = shape('2026-12-11T14:45:00Z', south)!;
  // The sun in the south-east throws the light to the right of someone facing the window; in the south-west, to the left.
  assert.ok(morning.x > noon.x && evening.x < noon.x, `${morning.x} ${noon.x} ${evening.x}`);
  // Summer noon, the sun high: the patch stays by the wall; in winter it comes further in.
  const summer = shape('2026-06-21T12:15:00Z', south)!;
  assert.ok(summer.near > noon.near, `${summer.near} ${noon.near}`);
  // Warm low, white high.
  assert.ok(morning.b.color[2] < noon.b.color[2]);
  assert.ok(sunColor(3)[2] < sunColor(45)[2]);
});

test('window light: each orientation its hours, nothing with the sun behind the wall or at night without moon', () => {
  const east: WindowPlace = { facing: 'e', ...MADRID }, west: WindowPlace = { facing: 'w', ...MADRID };
  assert.ok(beamFor(sky('2026-06-21T06:00:00Z'), east));
  assert.equal(beamFor(sky('2026-06-21T16:00:00Z'), east), null);
  assert.ok(beamFor(sky('2026-06-21T17:00:00Z'), west));
  assert.equal(beamFor(sky('2026-06-21T07:00:00Z'), west), null);
  // A north window in Madrid never sees the winter sun.
  for (const h of [9, 11, 13, 15]) assert.equal(beamFor(sky(`2026-12-11T${String(h).padStart(2, '0')}:00:00Z`), { facing: 'n', ...MADRID }), null);
  // Night with a thin moon: nothing. Full moon, clear: a faint blue one; cloudy: nothing.
  assert.equal(beamFor(sky('2026-12-11T22:00:00Z'), { facing: 's', ...MADRID }), null);
  const moon = beamFor(sky('2026-12-24T23:00:00Z'), { facing: 's', ...MADRID });
  assert.ok(moon && moon.moon && moon.color[2] > moon.color[0] && moon.strength < 0.5);
  assert.equal(beamFor(sky('2026-12-24T23:00:00Z', 3), { facing: 's', ...MADRID }), null);
  // Automatic: south in the north, north in the south.
  assert.ok(beamFor(sky('2026-12-11T12:00:00Z'), { facing: 'auto', ...MADRID }));
  assert.ok(beamFor(sky('2026-06-21T11:00:00Z'), { facing: 'auto', lat: -33.9, lon: 18.4 }));
});

test('window light: clouds, rain and fog make it faint and diffuse', () => {
  const s: WindowPlace = { facing: 's', ...MADRID };
  const clear = beamFor(sky('2026-12-11T12:00:00Z', 0), s)!, overcast = beamFor(sky('2026-12-11T12:00:00Z', 3), s)!, rain = beamFor(sky('2026-12-11T12:00:00Z', 63), s);
  assert.ok(overcast.strength < clear.strength / 2 && overcast.soft === 1 && clear.soft === 0);
  assert.ok(!rain || rain.strength < overcast.strength);
  assert.ok(cloudOf(45).k < cloudOf(2).k);
});

test('window light: the patch has the window\'s panes, and tells who sits in it', () => {
  assert.equal(panesOf('estudio').length, 4);
  assert.equal(panesOf('japonesa').length, 8);
  assert.equal(panesOf('ventanal').length, 4);
  const b = beamFor(sky('2026-12-11T12:15:00Z'), { facing: 's', ...MADRID })!;
  const patches = patchesOf(v, 'estudio', b);
  assert.equal(patches.length, 4);
  const [x, z] = patches[0]![0]!;
  const mid = patches[0]!.reduce((a, p) => [a[0] + p[0] / patches[0]!.length, a[1] + p[1] / patches[0]!.length], [0, 0]);
  assert.ok(inPatch(patches, mid[0]!, mid[1]!));
  assert.ok(!inPatch(patches, x - 5000, z));
});
