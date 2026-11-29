/**
 * The cats and the rooms already painted, kept as files in the plugin's RAM
 * cache (`ctx.cacheDir`, a tmpfs), so a new screen thread doesn't paint them
 * again.
 *
 * A cat is tens of thousands of hairs: rasterising the cats of a room takes
 * Skia some 180 ms and the room some 40, and every screen thread used to pay
 * that on its first paint, again after every restart (a paused screen's
 * thread is stopped and started anew). A file is read back in a few ms.
 *
 * What is kept are the pixels the memory caches of scene.ts keep: a file is
 * named after the same key, plus what else could change the drawing (the
 * plugin's version, and a probe of how this Skia and these fonts paint), so
 * the painted frame is the same pixel for pixel. The pixels go in as
 * `getImageData` gives them (straight RGBA) and come back with
 * `putImageData`: Skia keeps them premultiplied, and premultiplied → straight
 * → premultiplied gives back the same bytes.
 *
 * Only a file asked for is read, into the same memory caches: nothing more is
 * kept decoded than before. The folder is RAM, so it is kept under `MAX_BYTES`
 * by forgetting the files used least recently.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Canvas } from '@kiosko/sdk';
import { createCanvas } from './canvas.ts';
import { MONO_BOLD } from './fonts.ts';
import { VERSION } from './version.ts';

/** The most the folder may hold (it is RAM): some six rooms with their cats, at 1920 × 462. */
export const MAX_BYTES = 32 * 1024 * 1024;
const MAGIC = 0x4b435331; // "KCS1"
const HEADER = 12;

let dir = '';
let made = false;
let maxBytes = MAX_BYTES;
let probe = '';

/** Keep the painted cats and rooms under `cacheDir` (`''`: only in memory), at most `max` bytes. */
export function useStore(cacheDir: string, max = MAX_BYTES): void {
  maxBytes = max;
  const d = cacheDir ? join(cacheDir, 'sprites') : '';
  if (d === dir) return;
  dir = d;
  made = false;
}

/** For the tests and diagnostics: files read and written. */
export const storeStats = { reads: 0, writes: 0, errors: 0 };

/**
 * How this Skia and these fonts paint: a few hairs, a gradient, a blur and a
 * word, hashed. If an upgrade of Kiosko paints them otherwise, the files
 * kept by the one before are not used.
 */
function rendererProbe(): string {
  if (probe) return probe;
  const c = createCanvas(48, 24);
  const x = c.getContext('2d');
  const g = x.createRadialGradient(12, 12, 1, 12, 12, 14);
  g.addColorStop(0, '#FFC27C');
  g.addColorStop(1, 'rgba(138,62,14,0.4)');
  x.fillStyle = g;
  x.beginPath();
  x.ellipse(12, 12, 11, 9, 0.3, 0, Math.PI * 2);
  x.fill();
  x.strokeStyle = 'rgba(238,148,64,0.7)';
  x.lineWidth = 0.7;
  x.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    x.beginPath();
    x.moveTo(3 + i * 2.3, 20);
    x.quadraticCurveTo(5 + i * 2.1, 9, 8 + i * 2.7, 3.5);
    x.stroke();
  }
  x.font = `bold 13px ${MONO_BOLD}`;
  x.fillStyle = '#E2E6EA';
  x.fillText('Kq', 24, 17);
  const b = createCanvas(48, 24);
  const y = b.getContext('2d');
  y.filter = 'blur(1.5px)';
  y.drawImage(c, 0, 0);
  probe = createHash('sha1').update(Buffer.from(y.getImageData(0, 0, 48, 24).data.buffer)).digest('hex').slice(0, 12);
  return probe;
}

const fileOf = (key: string) => join(dir, `${createHash('sha1').update(`${VERSION}|${rendererProbe()}|${key}`).digest('hex')}.rgba`);

/** The canvas kept under `key`, if there is one of `w` × `h`. */
export function loadCanvas(key: string, w: number, h: number): Canvas | null {
  if (!dir) return null;
  let buf: Buffer;
  const file = fileOf(key);
  try {
    buf = readFileSync(file);
  } catch {
    return null;
  }
  if (buf.length !== HEADER + w * h * 4 || buf.readUInt32LE(0) !== MAGIC || buf.readUInt32LE(4) !== w || buf.readUInt32LE(8) !== h) return null;
  const canvas = createCanvas(w, h);
  const c = canvas.getContext('2d');
  const img = c.createImageData(w, h);
  img.data.set(buf.subarray(HEADER));
  c.putImageData(img, 0, 0);
  storeStats.reads++;
  // Used: the last to be forgotten.
  try {
    const now = new Date();
    utimesSync(file, now, now);
  } catch {
    // Forgotten meanwhile by another thread: it is in memory now.
  }
  return canvas;
}

/** Keeps `canvas` under `key`, for the next thread. Never fails the paint. */
export function saveCanvas(key: string, canvas: Canvas): void {
  if (!dir) return;
  try {
    if (!made) {
      mkdirSync(dir, { recursive: true });
      made = true;
    }
    const { width: w, height: h } = canvas;
    const px = canvas.getContext('2d').getImageData(0, 0, w, h).data;
    const buf = Buffer.allocUnsafe(HEADER + px.length);
    buf.writeUInt32LE(MAGIC, 0);
    buf.writeUInt32LE(w, 4);
    buf.writeUInt32LE(h, 8);
    buf.set(px, HEADER);
    const file = fileOf(key);
    // Whole or not at all: another thread may be reading it.
    const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    writeFileSync(tmp, buf);
    renameSync(tmp, file);
    storeStats.writes++;
    prune();
  } catch {
    storeStats.errors++;
  }
}

/** Keeps the folder under `maxBytes`: the files used least recently go first. */
function prune(): void {
  const files = readdirSync(dir).flatMap((name) => {
    try {
      const s = statSync(join(dir, name));
      return [{ name, size: s.size, at: s.mtimeMs }];
    } catch {
      return [];
    }
  });
  let total = files.reduce((n, f) => n + f.size, 0);
  for (const f of files.sort((a, b) => a.at - b.at)) {
    if (total <= maxBytes) break;
    try {
      unlinkSync(join(dir, f.name));
    } catch {
      // Another thread got there first.
    }
    total -= f.size;
  }
}
