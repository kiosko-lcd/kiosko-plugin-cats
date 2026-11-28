import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { registerFonts } from '@kiosko/core';
import { createBaseContext } from '@kiosko/sdk';
import { useCanvas } from './canvas.ts';
import { demoSessions, demoWeather, sunFor } from './index.ts';
import type { X } from './paint.ts';
import { type SceneInput, forgetCaches, renderScene } from './scene.ts';
import { storeStats, useStore } from './store.ts';
import { VERSION } from './version.ts';
import { wordsFor } from './words.ts';

registerFonts();
useCanvas({ createCanvas, loadImage });

const MIN = 60_000;
const words = wordsFor(createBaseContext({ now: 0, locale: 'es' }));
const input = (at: string, room: string, width = 1920, height = 462): SceneInput => {
  const now = Date.parse(at);
  return {
    sessions: demoSessions(now), now, width, height, options: { room, column: 'none', swapSidesMs: 0, zombieMs: 15 * MIN },
    words, weather: demoWeather(now), sun: sunFor(now, demoWeather(now), undefined),
  };
};
const pixels = (c: { getContext(t: '2d'): X; width: number; height: number }) => Buffer.from(c.getContext('2d').getImageData(0, 0, c.width, c.height).data.buffer);

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'cats-store-'));
  dirs.push(d);
  return d;
};
after(() => {
  useStore('');
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

/** A frame as a new thread paints it: nothing in memory. */
function fresh(i: SceneInput, cacheDir: string): Buffer {
  forgetCaches();
  useStore(cacheDir);
  return pixels(renderScene(i));
}

test('store: a new thread paints the cats and the room it finds kept, pixel for pixel as if it painted them', () => {
  const dir = tmp();
  // Day and night (other light on the cats), rooms of every kind, and a panel whose scale is not a round number.
  for (const i of [input('2026-11-05T10:42:00', 'estudio'), input('2026-11-05T23:10:00', 'playa'), input('2026-11-05T19:05:00', 'espacio', 1280, 300), input('2026-11-05T08:20:00', 'bosque', 960, 320)]) {
    const painted = fresh(i, '');
    const w0 = storeStats.writes, r0 = storeStats.reads;
    // The first thread paints them and keeps them…
    assert.ok(fresh(i, dir).equals(painted), 'painted with the store');
    const written = storeStats.writes - w0;
    assert.ok(written >= 2, `the room and some cats kept (${written})`);
    assert.equal(storeStats.reads, r0);
    // …and the next one paints nothing: it reads them.
    assert.ok(fresh(i, dir).equals(painted), 'read from the store');
    assert.equal(storeStats.writes - w0, written, 'nothing painted again');
    assert.equal(storeStats.reads - r0, written);
  }
});

test('store: a file cut short or of another size is not used, it is painted again', () => {
  const dir = tmp();
  const i = input('2026-11-05T10:42:00', 'estudio');
  const painted = fresh(i, '');
  fresh(i, dir);
  const files = readdirSync(join(dir, 'sprites'));
  truncateSync(join(dir, 'sprites', files[0]!), 100);
  writeFileSync(join(dir, 'sprites', files[1]!), Buffer.alloc(statSync(join(dir, 'sprites', files[1]!)).size));
  const w0 = storeStats.writes;
  assert.ok(fresh(i, dir).equals(painted));
  assert.equal(storeStats.writes - w0, 2, 'those two painted and kept again');
  assert.ok(fresh(i, dir).equals(painted));
});

test('store: the folder is RAM, so it keeps under its limit forgetting what was used longest ago', () => {
  const dir = tmp();
  const max = 12 * 1024 * 1024;
  for (const room of ['estudio', 'playa', 'espacio', 'desierto']) {
    forgetCaches();
    useStore(dir, max);
    renderScene(input('2026-11-05T10:42:00', room));
    const total = readdirSync(join(dir, 'sprites')).reduce((n, f) => n + statSync(join(dir, 'sprites', f)).size, 0);
    assert.ok(total <= max, `${total} ≤ ${max}`);
  }
  // The last room painted is all there: a new thread reads it whole.
  const w0 = storeStats.writes;
  forgetCaches();
  useStore(dir, max);
  renderScene(input('2026-11-05T10:42:00', 'desierto'));
  assert.equal(storeStats.writes, w0);
});

test('store: the version kept with the files is the package\'s', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
  assert.equal(VERSION, pkg.version);
});
