/**
 * The room at the shapes panels and monitors have, to look at them side by side:
 *
 *   node --conditions=source scripts/sizes.ts <folder> [2d|3d] [room] [WxH…]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Registry, composeWidget, normalize } from '@kiosko/core';
import { themeById } from '@kiosko/sdk';
import core from '@kiosko/plugin-core';
import plugin, { demoSessions, demoWeather } from '../src/index.ts';

const [out = 'sizes', view = '2d', room = 'estudio', ...sizes] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const registry = new Registry();
registry.add(core);
registry.add(plugin);
const now = Date.parse(process.env.NOW ?? '2026-11-05T10:42:00');
// The sample ones and a few more, at work, asleep and waiting.
const [api, web, infra, docs] = demoSessions(now);
const more = [['mobile', infra, 4], ['data', infra, 12], ['scripts', { ...docs, state: 'idle' }, 50], ['site', infra, 31], ['tests', { ...docs, state: 'idle' }, 80], ['kiosko', web, 3]] as const;
const sessions = [api, web, infra, docs, ...more.map(([project, like, min]) => ({ ...like!, project, session_id: `s-${project}`, repo: `/r/${project}`, cwd: `/r/${project}`, since: now - min * 60_000 }))];
const sources = { 'agents/sessions': { sessions, zombieMs: 15 * 60_000 }, 'weather/current': { ...demoWeather(now), code: Number(process.env.CODE ?? 2) } };
const cfg = normalize({ locale: 'en', theme: 'midnight' });
for (const size of sizes.length ? sizes : ['1920x462', '1920x1080', '3840x2160', '480x480', '1280x480', '480x1920', '320x240', '172x320']) {
  const [width, height] = size.split('x').map(Number) as [number, number];
  const t = performance.now();
  const r = composeWidget({ cfg, registry, theme: themeById('midnight'), type: 'cats/room', width, height, now, sources, options: { view, room } });
  writeFileSync(join(out, `${view}-${room}-${size}.png`), r.canvas.toBuffer('image/png'));
  console.log(size, view, `${Math.round(performance.now() - t)} ms`, `${Math.round(process.memoryUsage().rss / 1e6)} MB`);
}
