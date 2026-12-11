/**
 * The pictures of the room in 3D (`view: '3d'`) in the README (docs/room3d*.png), painted by
 * Kiosko's own compositor with the sample data (four made-up sessions on
 * made-up projects) at the sizes panels have, and, with FRAMES, the frames
 * of a short clip: a camera move and a few gestures, as the panel plays them.
 *
 *   node --conditions=source scripts/screenshots.ts
 *   SHOTS=room3d-bar node --conditions=source scripts/screenshots.ts   # only those whose file starts so
 *   OUT=/tmp/x node --conditions=source scripts/screenshots.ts         # somewhere else than docs/
 *   FRAMES=/tmp/frames node --conditions=source scripts/screenshots.ts # the clip's frames, then:
 *   ffmpeg -framerate 12 -i /tmp/frames/%04d.png -c:v libvpx-vp9 -b:v 0 -crf 34 docs/room3d.webm
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Registry, composePage, composeWidget, normalize } from '@kiosko/core';
import { themeById, type AnimationPlan } from '@kiosko/sdk';
import core from '@kiosko/plugin-core';
import plugin, { cameraPlan } from '../src/index.ts';
import { candidates, planGesture, type GestureKind } from '../src/anim.ts';
import { sceneLayout } from '../src/scene.ts';
import { demoSessions, demoWeather } from '../src/index.ts';

const now = Date.parse('2026-11-05T10:42:00');
const out = process.env.OUT ?? new URL('../docs/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const registry = new Registry();
registry.add(core);
registry.add(plugin);

const only = process.env.SHOTS;
// file, width, height, locale, theme, options, hour, weather code (the sample's otherwise)
const shots: [string, number, number, string, string, Record<string, unknown>, number?, number?][] = [
  ['room3d.png', 1920, 462, 'en', 'midnight', { room: 'estudio' }],
  ['room3d-bar.png', 1920, 462, 'es', 'midnight', { room: 'cabana' }],
  ['room3d-night.png', 1920, 462, 'es', 'midnight', { room: 'atico' }, 22.5],
  ['room3d-beach.png', 1920, 462, 'de', 'midnight', { room: 'playa' }, 18.6],
  ['room3d-middle.png', 800, 480, 'es', 'midnight', { room: 'estudio' }],
  ['room3d-small.png', 320, 240, 'es', 'midnight', { room: 'cocina' }],
  ['room3d-esp32.png', 172, 320, 'es', 'midnight', { room: 'estudio' }],
  ['room3d-ink.png', 1280, 308, 'en', 'ink', { room: 'estudio' }],
  // The light through the window (facing south, in the sample's Madrid, a November day).
  ['room3d-sun-morning.png', 1920, 462, 'es', 'midnight', { room: 'estudio' }, 9.6, 0],
  ['room3d-sun-noon.png', 1920, 462, 'es', 'midnight', { room: 'estudio' }, 13, 0],
  ['room3d-sun-evening.png', 1920, 462, 'es', 'midnight', { room: 'estudio' }, 16.2, 0],
  ['room3d-sun-cloudy.png', 1920, 462, 'es', 'midnight', { room: 'estudio' }, 13, 3],
];
for (const [file, width, height, locale, themeId, options, hour, code] of shots) {
  if (only && !file.startsWith(only)) continue;
  const at = hour === undefined ? now : now - (10.7 - hour) * 3_600_000;
  const cfg = normalize({ locale, theme: themeId });
  // The sample's sessions at that hour, and its weather with another sky if asked.
  const sources = code === undefined ? undefined : { 'agents/sessions': { sessions: demoSessions(at, locale), zombieMs: 15 * 60_000 }, 'weather/current': { ...demoWeather(at), code } };
  const r = composeWidget({ cfg, registry, theme: themeById(themeId), type: 'cats/room', width, height, now: at, options: { view: '3d', ...options }, ...(sources ? { sources } : {}) });
  writeFileSync(join(out, file), r.canvas.toBuffer('image/png'));
  console.log(join(out, file));
}

if (process.env.FRAMES) {
  // The clip: a camera move, then a yawn, a tail and the one at the laptop typing, at rest in between.
  const dir = process.env.FRAMES;
  mkdirSync(dir, { recursive: true });
  const [width, height] = [1920, 462];
  const cfg = normalize({ locale: 'es', theme: 'midnight' });
  const theme = themeById('midnight');
  const options = { view: '3d', room: 'estudio', camera: 'often' };
  const inst = { id: 'w', type: 'cats/room', options };
  const page = { id: 'p', name: 'p', grid: { cols: 1, rows: 1, gap: 0, padding: 0 }, gravity: 'none' as const, background: { color: theme.colors.bg }, tiles: [{ id: 't', x: 0, y: 0, w: 1, h: 1, widgets: [inst], rotateMs: 0, chrome: 'bare' as const }] };
  const frame = (plan: AnimationPlan | null, i: number) =>
    composePage({
      cfg, screen: { width, height, pixelShift: { enabled: false, amplitude: 0, periodMs: 1 } }, page: page as never, theme, registry, now, working: true,
      dataOf: () => undefined, sourcesOf: () => ({}), demo: true, demoOptions: true, noShift: true,
      ...(plan ? { animate: [{ tileId: 't', instanceId: 'w', frame: { plan, i, t: i / (plan.frames - 1) } }] } : {}),
    } as never).canvas;
  const actors = sceneLayout({ sessions: demoSessions(now), now, width, height, options: { room: 'estudio', column: 'none', swapSidesMs: 0, zombieMs: 15 * 60_000 } }).actors;
  const gesture = (kind: GestureKind): AnimationPlan => {
    const pick = candidates(actors, now, false, {}).find((c) => c.kind === kind)!;
    const p = planGesture(pick, 12);
    return { id: p.id, frames: p.frames, fps: p.fps, params: p.params };
  };
  const plans: (AnimationPlan | null)[] = [null, cameraPlan(Math.ceil(now / 600_000) * 600_000, 600_000), null, gesture('bostezo'), null, gesture('cola'), null, gesture('teclea'), null];
  let n = 0;
  for (const plan of plans) {
    const frames = plan ? plan.frames : 12;
    for (let i = 0; i < frames; i++) writeFileSync(join(dir, `${String(n++).padStart(4, '0')}.png`), frame(plan, plan ? i : 0).toBuffer('image/png'));
  }
  console.log(`${n} frames in ${dir}`);
}
