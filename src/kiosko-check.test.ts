// Written by kiosko's scripts/scaffold-plugin-repos.ts: every widget paints with
// its demo data at several sizes, in every theme and language, without throwing.
// `kiosko plugins check` shows the rest (spills, slow paints, conventions).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { checkPlugin } from '@kiosko/sdk/testing';
import plugin, { room } from './index.ts';

/**
 * One language at a time, collecting in between: the canvas library frees
 * what a paint leaves only when its objects are collected, and all the
 * paints of two rooms in a row (hundreds) held over 6 GB before that.
 */
function collector(): () => void {
  setFlagsFromString('--expose-gc');
  const gc = runInNewContext('gc') as () => void;
  return () => gc();
}

/** Every language of `p`, one at a time, collecting in between; what threw. */
async function check(p: typeof plugin) {
  const gc = collector();
  const issues = [];
  for (const locale of plugin.languages ?? ['en']) {
    issues.push(...checkPlugin(p, { locales: [locale] }));
    gc();
    await new Promise((r) => setTimeout(r, 10));
    gc();
  }
  return issues.filter((i) => /threw/.test(i.problem));
}

test('every widget paints with its demo data, at every size, theme and language, without throwing', async () => {
  assert.deepEqual(await check(plugin), []);
});

// The room's other view, 3D, through the same check: its demo starts it so.
test('the room in 3D paints too, at every size, theme and language, without throwing', async () => {
  const room3d = { ...room, demo: (ctx: Parameters<NonNullable<typeof room.demo>>[0]) => ({ ...room.demo!(ctx), options: { ...ctx.options, view: '3d' as const } }) };
  assert.deepEqual(await check({ ...plugin, widgets: [room3d as never] }), []);
});
