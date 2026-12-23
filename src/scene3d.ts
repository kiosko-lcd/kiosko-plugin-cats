/**
 * The cats room in 3D: the same scene as the 2D one (scene.ts decides who
 * is where, what each does, the tags, the gestures and their props), with
 * the room and the cats painted by a 3D renderer of our own (three/).
 *
 * The 2D room is already a perspective: a cat at depth z is drawn at scale
 * `1 - 0.72 z` standing at `452 - 172 z`, which is exactly what a pinhole
 * camera at the height of a cat's eyes sees (horizon at 213, see `REST`).
 * So the 3D camera at rest is that camera, every cat stands where the 2D one
 * stands and looks the same size, and everything the 2D scene draws on top
 * (tags, sign boards, bubbles, hats, props) lands where it should. The 3D
 * gives volume, light and shadows, and lets the camera move now and then.
 *
 * Nothing is painted twice: the room (wall, floor, furniture) is rendered
 * once per sky (every ten minutes at most) and size, each cat once per pose
 * and spot, and a still frame only composes them, as in 2D.
 */
import type { Canvas } from '@kiosko/sdk';
import { createCanvas } from './canvas.ts';
import { COATS, boxFront, collarFor } from './cat.ts';
import { type Actor, DESIGN_H, HORIZON, SILL } from './layout.ts';
import { flatten } from './layers.ts';
import { type X, hashString } from './paint.ts';
import { THEMES, WINDOW, type RoomName, type Sky, clockPos, daylight, lampX, paintRoom, rugColors, skyKey } from './room.ts';
import { type Light as SceneLight, type Painter, type RoomView, type Sprite, drawRoom, lightLevel, roomView } from './scene.ts';
import { buildCat, type CatLook, type CatSpec, type Gesture3, laptopDesk } from './three/cat3d.ts';
import { type Camera, Frame, Kind, type Lighting, type Material, type Mesh, MeshBuilder, type Texture, type V3, blurMask, downsample, drawMesh, drawShadow, lookAt, project } from './three/raster.ts';
import { box, compose, cylinder, ellipsoid, place, scaled, solid } from './three/shapes.ts';
import type { Pose } from './cat.ts';
import { type Beam, type WindowPlace, beamFor, floorPatches, inPatch, panesOf } from './sunlight.ts';
import type { Words } from './words.ts';

// ---------- The camera at rest ----------
/**
 * The 2D room's own camera, in design units: its axis meets the picture at
 * `cy` (the horizon) and it stands `eye` above the floor. A cat at scale `s`
 * is at distance `F / s`, so one world unit is one design unit at the front
 * of the floor. `F` only sets how strong the perspective of a cat's own
 * volume is: far enough not to stretch the cats at the edges of a wide bar.
 */
export const REST = { cy: 213.11, eye: 238.89, F: 1600 } as const;
/** Scale of the foot of the back wall (the 2D horizon, 272): the wall is that far. */
const WALL_S = (HORIZON - REST.cy) / REST.eye;
export const WALL_Z = REST.F / WALL_S;
/** Where the sill cat sleeps: just in front of the wall, drawn as big as the 2D one. */
const SILL_Z = WALL_Z - 90;

/** The world point of a point of the 2D design seen at scale `s`. */
export function worldOf(v: RoomView, x: number, y: number, s: number): V3 {
  const cx = v.x0 + v.W / 2;
  const z = REST.F / s;
  return [cx + ((x - cx) * z) / REST.F, REST.eye - ((y - REST.cy) * z) / REST.F, z];
}

/** Where a cat goes in the world, and how much bigger it is drawn (only the one on the sill or the shelf). */
export function actorPlace(v: RoomView, a: Pick<Actor, 'x' | 'floorY' | 'scale' | 'sill'>): { at: V3; size: number } {
  if (!a.sill) return { at: worldOf(v, a.x, a.floorY, a.scale), size: 1 };
  // Off the floor: on the sill against the wall. Further back and bigger, it looks the same from the camera.
  const cx = v.x0 + v.W / 2;
  const z = SILL_Z;
  return { at: [cx + ((a.x - cx) * z) / REST.F, REST.eye - ((a.floorY - REST.cy) * z) / REST.F, z], size: (a.scale * z) / REST.F };
}

/**
 * A move of the camera, `t` 0..1 through it, both ends at rest: it swings
 * round the middle of the room a few degrees to one side (`dir`), rising a
 * little and looking down, and comes back. Slow and small: no jumps, nothing
 * flashing (WCAG 2.3.1).
 */
export interface CameraMove {
  t: number;
  dir: 1 | -1;
}

/** How far the camera swings, in radians, and how much it rises, on a bar as wide as the 2D room's (1920×462). */
const SWING = 0.11;
const RISE = 120;

/** How much of the swing a picture of this shape takes: a narrow one sees less of the room, the same swing would sweep it. */
export const swingOf = (v: RoomView): number => Math.min(1, v.W / 1920) ** 1.2;

export function cameraFor(v: RoomView, k: number, move: CameraMove | null, ss = 1): Camera {
  const cx = v.x0 + v.W / 2;
  const f = REST.F * k * ss, px = (v.W / 2) * k * ss, py = REST.cy * k * ss;
  if (!move || move.t <= 0 || move.t >= 1) return { eye: [cx, REST.eye, 0], right: [1, 0, 0], up: [0, 1, 0], fwd: [0, 0, 1], f, cx: px, cy: py, near: 10 };
  const u = Math.sin(Math.PI * move.t) ** 2 * swingOf(v);
  const ang = move.dir * SWING * u;
  // Round a point in the middle of the floor.
  const pivot: V3 = [cx, REST.eye * 0.6, REST.F * 2.2];
  const r = pivot[2];
  const eye: V3 = [pivot[0] - Math.sin(ang) * r, REST.eye + RISE * u, pivot[2] - Math.cos(ang) * r];
  const target: V3 = [pivot[0], REST.eye - 40 * u, pivot[2]];
  return lookAt(eye, [target[0], eye[1] + (target[1] - eye[1]) * 0.6, target[2]], f, px, py);
}

// ---------- Light ----------
/** The room's light for a light level (0 night, 1 dusk, 2 day): the window by day, the lamp at night. */
export function lightingFor(level: SceneLight['level'], v: RoomView): Lighting {
  const win = worldOf(v, WINDOW.x + WINDOW.w / 2, WINDOW.y + WINDOW.h * 0.55, WALL_S);
  win[2] -= 300;
  const lamp: V3 = [worldOf(v, lampX(v.RW), 0, 1)[0], 900, REST.F * 2.4];
  if (level === 2) {
    return {
      sky: [0.5, 0.53, 0.6], ground: [0.26, 0.22, 0.19], rim: [0.3, 0.34, 0.4],
      lights: [{ pos: win, color: [0.85, 0.82, 0.74], range: 5200 }, { dir: [0.15, -0.55, 1], color: [0.32, 0.3, 0.28] }],
    };
  }
  if (level === 1) {
    return {
      sky: [0.4, 0.36, 0.42], ground: [0.24, 0.17, 0.14], rim: [0.42, 0.28, 0.22],
      lights: [{ pos: win, color: [0.85, 0.55, 0.38], range: 5000 }, { pos: lamp, color: [0.35, 0.26, 0.16], range: 4000 }, { dir: [0.15, -0.55, 1], color: [0.18, 0.16, 0.16] }],
    };
  }
  return {
    sky: [0.2, 0.22, 0.34], ground: [0.12, 0.1, 0.1], rim: [0.25, 0.22, 0.3],
    lights: [{ pos: lamp, color: [0.95, 0.7, 0.42], range: 4200 }, { pos: win, color: [0.16, 0.2, 0.32], range: 4000 }, { dir: [0.15, -0.55, 1], color: [0.1, 0.1, 0.13] }],
  };
}

/** The light whose shadow the cats cast: the window by day, the lamp at night. */
const keyLight = (L: Lighting) => L.lights[0]!;
/**
 * The light the shadows are cast from: the key light, but never lower than
 * `SHADOW_H` (a window at a cat's height throws shadows across the room;
 * short ones read better and cost less).
 */
const SHADOW_H = 1500;
function shadowLight(L: Lighting): Lighting['lights'][number] {
  const l = keyLight(L);
  return l.pos ? { ...l, pos: [l.pos[0], Math.max(l.pos[1], SHADOW_H), l.pos[2]] } : l;
}

// ---------- The room ----------
const rgb = (h: string): V3 => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
const OUTDOOR = new Set<RoomName>(['playa', 'espacio', 'antartida', 'desierto', 'bosque']);
const FLOORS: Record<string, NonNullable<Material['floor']>['pattern']> = {
  tarima: 'planks', tablones: 'planks', baldosa: 'tiles', moqueta: 'carpet', tatami: 'tatami', oscuro: 'dark',
};
const OUTDOOR_FLOOR: Partial<Record<RoomName, NonNullable<Material['floor']>['pattern']>> = { playa: 'sand', antartida: 'snow', desierto: 'sand', bosque: 'grass' };

/** The canvas as a texture the renderer reads. */
function textureOf(c: Canvas, x = 0, y = 0, w = c.width, h = c.height): Texture {
  return { w, h, data: c.getContext('2d').getImageData(x, y, w, h).data as unknown as Uint8ClampedArray };
}

/** The 2D room painted for this view: the back wall of the 3D room, with its window and real sky. */
function roomPicture(v: RoomView, height: number, sky: Sky, room: RoomName, words: Words): Canvas {
  const k = height / DESIGN_H;
  const rc = createCanvas(Math.ceil(v.RW * k), height);
  const r = rc.getContext('2d');
  r.scale(k, k);
  paintRoom(r, v.RW, DESIGN_H, sky, room, words.notOnFriday);
  return rc;
}

/**
 * The room in 3D: the painted wall at the back (`picture`, the 2D room; or
 * none, when it is drawn as it is behind), the floor, the side walls and
 * the sill.
 */
export function roomMesh(v: RoomView, height: number, sky: Sky, room: RoomName, picture: Canvas | null, sides = true): MeshBuilder {
  const mb = new MeshBuilder();
  const k = height / DESIGN_H;
  const T = THEMES[room];
  const outdoor = OUTDOOR.has(room);
  const DL = daylight(sky.hour, sky.rise, sky.set);
  // The back wall: the 2D picture down to the floor line (all of it in space, where there is no floor), its own light already in it (a2 = 1).
  const wallH = room === 'espacio' ? DESIGN_H : HORIZON;
  const tl = worldOf(v, 0, 0, WALL_S), br = worldOf(v, v.RW, wallH, WALL_S);
  const z = WALL_Z;
  const quad = (p: [V3, V3, V3, V3], uv: [number, number][], m: Material, n: V3, emit = 0) => {
    const mid = mb.material(m);
    const ids = p.map((q, i) => mb.vertex(q, n, [1, 1, 1], [uv[i]![0], uv[i]![1], emit, 0]));
    mb.tri(ids[0]!, ids[1]!, ids[2]!, mid);
    mb.tri(ids[0]!, ids[2]!, ids[3]!, mid);
  };
  if (picture) {
    const tex = textureOf(picture, 0, 0, picture.width, Math.min(picture.height, Math.ceil(wallH * k)));
    // Corners left-top, right-top, right-bottom, left-bottom, seen from the camera.
    quad([[tl[0], tl[1], z], [br[0], tl[1], z], [br[0], br[1], z], [tl[0], br[1], z]], [[0, 0], [1, 0], [1, 1], [0, 1]], { kind: Kind.Texture, tex }, [0, 0, -1], 1);
  }
  if (room !== 'espacio') {
    // The floor, from behind the camera's feet to the wall.
    const fm: Material = { kind: Kind.Floor, floor: { a: rgb(T.floorColors[0]), b: rgb(T.floorColors[1]), pattern: OUTDOOR_FLOOR[room] ?? FLOORS[T.floor] ?? 'carpet' } };
    const x0 = tl[0] - 2000, x1 = br[0] + 2000;
    quad([[x0, 0, z], [x1, 0, z], [x1, 0, REST.F * 0.4], [x0, 0, REST.F * 0.4]], [[x0, z], [x1, z], [x1, REST.F * 0.4], [x0, REST.F * 0.4]], fm, [0, 1, 0]);
  }
  const rug = rugColors(room);
  if (rug) {
    // The rug, where the 2D one lies (an ellipse W·0.42 across, 60 above the bottom), flat on the floor.
    const c = worldOf(v, v.RW * 0.42, DESIGN_H - 60, (DESIGN_H - 60 - REST.cy) / REST.eye);
    const near = worldOf(v, v.RW * 0.42, DESIGN_H - 60 + 66, (DESIGN_H - 60 + 66 - REST.cy) / REST.eye)[2];
    const far = worldOf(v, v.RW * 0.42, DESIGN_H - 60 - 66, (DESIGN_H - 60 - 66 - REST.cy) / REST.eye)[2];
    const cz = (near + far) / 2, rz = (far - near) / 2, rx = (520 * c[2]) / REST.F;
    const ring = (k: number, col: V3, y: number) => {
      const m = mb.material({ kind: Kind.Plain, gloss: 0.05 });
      const mid = mb.vertex([c[0], y, cz], [0, 1, 0], col);
      const N = 48;
      const ids = Array.from({ length: N }, (_, i) => mb.vertex([c[0] + Math.cos((i / N) * Math.PI * 2) * rx * k, y, cz + Math.sin((i / N) * Math.PI * 2) * rz * k], [0, 1, 0], col));
      for (let i = 0; i < N; i++) mb.tri(mid, ids[(i + 1) % N]!, ids[i]!, m);
    };
    ring(1, rgb(rug[0]), 0.5);
    ring(0.93, rgb(rug[1]), 1);
    ring(0.88, rgb(rug[0]), 1.5);
  }
  if (!outdoor && sides) {
    // Side walls, out of sight at rest: a moving camera sees them instead of the void.
    const dim = (h: string): V3 => rgb(h).map((c) => c * (0.55 + 0.45 * DL)) as V3;
    const sideM: Material = { kind: Kind.Plain, twoSided: true };
    for (const [x, n] of [[tl[0], [1, 0, 0]], [br[0], [-1, 0, 0]]] as const) {
      const ids = ([[x, tl[1], REST.F * 0.4], [x, tl[1], z], [x, 0, z], [x, 0, REST.F * 0.4]] as V3[]).map((q, i) => mb.vertex(q, n as V3, dim(i < 2 ? T.wall[0] : T.wall[1])));
      const m = mb.material(sideM);
      if (n[0] > 0) {
        mb.tri(ids[0]!, ids[2]!, ids[1]!, m);
        mb.tri(ids[0]!, ids[3]!, ids[2]!, m);
      } else {
        mb.tri(ids[0]!, ids[1]!, ids[2]!, m);
        mb.tri(ids[0]!, ids[2]!, ids[3]!, m);
      }
    }
  }
  if (!outdoor) {
    // The window sill, out of the wall: where the sill cat sleeps.
    const sl = worldOf(v, WINDOW.x - 10, 226, WALL_S), sr = worldOf(v, WINDOW.x + WINDOW.w + 10, 240, WALL_S);
    const sillC = rgb(T.sill);
    box(mb, place([(sl[0] + sr[0]) / 2, (sl[1] + sr[1]) / 2, z - 80]), (sr[0] - sl[0]) / 2, (sl[1] - sr[1]) / 2, 80, { kind: Kind.Plain, gloss: 0.1 }, (_l, n) => ({ c: sillC.map((c) => c * (0.8 + 0.2 * n[1])) as V3 }));
  }
  return mb;
}

// ---------- Painting ----------
/** Pixels drawn per output pixel and side: 2 smooths the edges of the cats. */
export const SS = 2;

/** A region of the camera's picture: where it starts, its size, and how many samples per pixel. */
interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
  ss: number;
}

/** The camera drawing into `r` (its own pixels, `ss` per output pixel). */
const regionCam = (cam: Camera, r: Region): Camera => ({ ...cam, cx: (cam.cx - r.x) * r.ss, cy: (cam.cy - r.y) * r.ss, f: cam.f * r.ss });

/**
 * The soft shadow of `casters` on the floor, at half the output resolution
 * (it is a blur anyway), as an alpha 0..255 per output pixel.
 */
function shadowMask(cam: Camera, r: Region, casters: Mesh[], L: Lighting, foot: V3 | null): Uint8Array {
  const q = 0.5;
  const w = Math.max(1, Math.ceil(r.w * q)), h = Math.max(1, Math.ceil(r.h * q));
  const c = regionCam(cam, { ...r, ss: q });
  const mask = new Uint8Array(w * h);
  for (const m of casters) drawShadow(mask, w, h, c, m, shadowLight(L), 110);
  if (foot) {
    // Contact shadow: a dark disc right under the cat, where the light can't reach.
    const disc = new MeshBuilder();
    cylinder(disc, place([foot[0], 0, foot[2]]), 120, 1, { kind: Kind.Plain }, solid([0, 0, 0]), 20);
    drawShadow(mask, w, h, c, disc.build(), { dir: [0, -1, 0], color: [0, 0, 0] }, 150, 0);
  }
  blurMask(mask, w, h, Math.max(1, Math.round((3 * cam.f) / (REST.F * 2))));
  // Back to output pixels, bilinear.
  const out = new Uint8Array(r.w * r.h);
  for (let y = 0; y < r.h; y++) {
    const fy = Math.min(h - 1.001, Math.max(0, (y + 0.5) * q - 0.5));
    const y0 = Math.floor(fy), ty = fy - y0;
    for (let x = 0; x < r.w; x++) {
      const fx = Math.min(w - 1.001, Math.max(0, (x + 0.5) * q - 0.5));
      const x0 = Math.floor(fx), tx = fx - x0;
      const i = y0 * w + x0;
      out[y * r.w + x] = (mask[i]! * (1 - tx) + mask[i + 1]! * tx) * (1 - ty) + (mask[i + w]! * (1 - tx) + mask[i + w + 1]! * tx) * ty;
    }
  }
  return out;
}

/** Renders `meshes` into a frame for region `r` (`ss` samples per pixel), on top of what `base` holds. */
function rasterize(cam: Camera, r: Region, meshes: Mesh[], L: Lighting, base?: Frame): Frame {
  const fb = new Frame(r.w * r.ss, r.h * r.ss);
  if (base) {
    fb.rgba.set(base.rgba);
    fb.depth.set(base.depth);
  }
  const c = regionCam(cam, r);
  for (const m of meshes) drawMesh(fb, c, m, L);
  return fb;
}

/** The frame down to output pixels, the shadow under it, as a canvas. */
function finish(fb: Frame, r: Region, shadow: Uint8Array | null, opaque = false): Canvas {
  return toCanvas(pixelsOf(fb, r, shadow, opaque), r.w, r.h);
}

/** The frame down to output pixels with the shadow under it (`shadow`: one alpha per output pixel). */
function pixelsOf(fb: Frame, r: Region, shadow: Uint8Array | null, opaque = false): Uint8ClampedArray {
  const rgba = r.ss > 1 ? downsample(fb.rgba, fb.w, fb.h, r.ss) : fb.rgba.slice();
  if (shadow) {
    // Under what was drawn, the shadow: black at its alpha.
    for (let i = 0, p = 3; i < shadow.length; i++, p += 4) {
      const sa = shadow[i]!;
      if (!sa) continue;
      const a = rgba[p]!;
      if (a >= 255) continue;
      const out = a + (sa * (255 - a)) / 255;
      // Colour weighted by alpha: the shadow is black.
      const k = a / (out || 1);
      rgba[p - 3] = rgba[p - 3]! * k;
      rgba[p - 2] = rgba[p - 2]! * k;
      rgba[p - 1] = rgba[p - 1]! * k;
      rgba[p] = out;
    }
  }
  if (opaque) for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
  return rgba;
}

function toCanvas(rgba: Uint8ClampedArray, w: number, h: number): Canvas {
  const c = createCanvas(w, h);
  const x = c.getContext('2d');
  const d = x.createImageData(w, h);
  d.data.set(rgba);
  x.putImageData(d, 0, 0);
  return c;
}

/**
 * Where in region `r` (output pixels, [x0, y0, x1, y1) clamped to it) the
 * triangles of `m` fall; null if nowhere.
 */
export function dirtyRect(cam: Camera, r: Region, m: Mesh): [number, number, number, number] | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const seen = new Uint8Array(m.pos.length / 3);
  for (const i of m.idx) {
    if (seen[i]) continue;
    seen[i] = 1;
    const q = project(cam, [m.pos[i * 3]!, m.pos[i * 3 + 1]!, m.pos[i * 3 + 2]!]);
    if (q.z < cam.near) continue;
    x0 = Math.min(x0, q.x);
    y0 = Math.min(y0, q.y);
    x1 = Math.max(x1, q.x);
    y1 = Math.max(y1, q.y);
  }
  // A pixel more each side: the box filter and the rounding.
  const a = Math.max(0, Math.floor(x0 - r.x) - 2), b = Math.max(0, Math.floor(y0 - r.y) - 2);
  const c = Math.min(r.w, Math.ceil(x1 - r.x) + 2), d = Math.min(r.h, Math.ceil(y1 - r.y) + 2);
  return c > a && d > b ? [a, b, c, d] : null;
}

/**
 * A gesture's frame: the still cat's pixels, and in the rectangle where the
 * moving parts fall, those parts rendered over the still ones (their depth
 * kept) and brought down to output pixels again. The rest of the sprite is
 * not touched: it is the same as the still one.
 */
function gestureFrame(cam: Camera, still: StillLayer, m: Mesh, L: Lighting): Uint8ClampedArray {
  const { r, fb: base } = still;
  const rgba = still.out!.slice();
  const d = dirtyRect(cam, r, m);
  if (!d) return rgba;
  const [dx0, dy0, dx1, dy1] = d;
  const sub: Region = { x: r.x + dx0, y: r.y + dy0, w: dx1 - dx0, h: dy1 - dy0, ss: r.ss };
  // The still frame's pixels under the rectangle, then the moving parts over them.
  const fb = new Frame(sub.w * r.ss, sub.h * r.ss);
  for (let y = 0; y < fb.h; y++) {
    const from = (dy0 * r.ss + y) * base.w + dx0 * r.ss;
    fb.rgba.set(base.rgba.subarray(from * 4, (from + fb.w) * 4), y * fb.w * 4);
    fb.depth.set(base.depth.subarray(from, from + fb.w), y * fb.w);
  }
  drawMesh(fb, regionCam(cam, sub), m, L);
  let shadow: Uint8Array | null = null;
  if (still.shadow) {
    shadow = new Uint8Array(sub.w * sub.h);
    for (let y = 0; y < sub.h; y++) shadow.set(still.shadow.subarray((dy0 + y) * r.w + dx0, (dy0 + y) * r.w + dx1), y * sub.w);
  }
  const px = pixelsOf(fb, sub, shadow);
  for (let y = 0; y < sub.h; y++) rgba.set(px.subarray(y * sub.w * 4, (y + 1) * sub.w * 4), ((dy0 + y) * r.w + dx0) * 4);
  return rgba;
}

/** Where the projected mesh falls, in pixels: [x0, y0, x1, y1]. */
function bounds(cam: Camera, mbs: MeshBuilder[], extra: V3[] = []): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const take = (p: V3) => {
    const q = project(cam, p);
    if (q.z < cam.near) return;
    x0 = Math.min(x0, q.x);
    y0 = Math.min(y0, q.y);
    x1 = Math.max(x1, q.x);
    y1 = Math.max(y1, q.y);
  };
  for (const mb of mbs) for (let i = 0; i < mb.pos.length; i += 3) take([mb.pos[i]!, mb.pos[i + 1]!, mb.pos[i + 2]!]);
  for (const p of extra) take(p);
  return [Math.floor(x0) - 3, Math.floor(y0) - 3, Math.ceil(x1) + 3, Math.ceil(y1) + 3];
}

/**
 * Where the shadow of a mesh lands, approximately: its points pushed along
 * the light onto the floor, never further than `reach` from the cat (a
 * point almost as high as the lamp would throw it to the horizon).
 */
function shadowReach(mb: MeshBuilder, L: Lighting, foot: V3, reach: number): V3[] {
  const l = shadowLight(L);
  const out: V3[] = [];
  const clampTo = (q: V3): V3 => {
    const dx = q[0] - foot[0], dz = q[2] - foot[2];
    const d = Math.hypot(dx, dz);
    return d <= reach ? q : [foot[0] + (dx / d) * reach, 0, foot[2] + (dz / d) * reach];
  };
  // One point in five, and the corners of the box round it all (a box's own corners are a few points among a cat's thousands).
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mb.pos.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k]!, mb.pos[i + k]!);
      hi[k] = Math.max(hi[k]!, mb.pos[i + k]!);
    }
  }
  const pts: V3[] = [];
  for (let i = 0; i < mb.pos.length; i += 3 * 5) pts.push([mb.pos[i]!, mb.pos[i + 1]!, mb.pos[i + 2]!]);
  for (let c = 0; c < 8; c++) pts.push([c & 1 ? hi[0] : lo[0], c & 2 ? hi[1] : lo[1], c & 4 ? hi[2] : lo[2]]);
  for (const p of pts) {
    if (l.pos) {
      const dy = l.pos[1] - p[1];
      if (dy <= 1) continue;
      const t = p[1] / dy;
      out.push(clampTo([p[0] + (p[0] - l.pos[0]) * t, 0, p[2] + (p[2] - l.pos[2]) * t]));
    } else if (l.dir && l.dir[1] < -0.05) {
      const t = p[1] / -l.dir[1];
      out.push(clampTo([p[0] + l.dir[0] * t, 0, p[2] + l.dir[2] * t]));
    }
  }
  // And the contact shadow's disc.
  for (let i = 0; i < 8; i++) out.push([foot[0] + Math.cos(i) * 130, 0, foot[2] + Math.sin(i) * 130]);
  return out;
}

/**
 * The background painted from `cam`: the picture `width`×`height` and
 * `margin` pixels around it (the stage of a camera move). At rest the wall
 * is the 2D room as it is, and only the floor and what stands out of the
 * wall are rendered over it.
 */
export function renderRoom(cam: Camera, width: number, height: number, v: RoomView, sky: Sky, room: RoomName, words: Words, level: SceneLight['level'], margin: { x: number; y: number } = { x: 0, y: 0 }, beam: Beam | null = null): Canvas {
  const atRest = !margin.x && !margin.y;
  if (atRest) {
    const c = createCanvas(width, height);
    const x = c.getContext('2d');
    // The 2D room, the same picture (and the same cache) as the 2D scene's.
    drawRoom(x, v, height, sky, room, words);
    // The floor, the rug and the sill over it: they change with the light, not with the sky (rendered once for a day).
    x.drawImage(floors.get(`${width}x${height}|${v.RW}|${v.x0}|${room}|${level}`, () => renderFloor(cam, width, height, v, sky, room, words, level, margin)), 0, 0);
    // The light through the window, over the floor: a few polygons, drawn again only when it changes visibly.
    if (beam) drawBeam(x, cam, 0, 0, v, room, beam);
    return c;
  }
  const c = renderFloor(cam, width, height, v, sky, room, words, level, margin);
  if (beam) drawBeam(c.getContext('2d'), cam, margin.x, margin.y, v, room, beam);
  return c;
}

/** The patch of the window's light on the floor of the room (floor x, z). */
export function patchesOf(v: RoomView, room: RoomName, beam: Beam): [number, number][][] {
  return floorPatches(panesOf(room), beam, (x, y) => worldOf(v, x, y, WALL_S), REST.F * 0.4);
}

/**
 * The window's light on the floor: each pane's patch seen from `cam`
 * (offset by `ox`, `oy` pixels), soft at its edges (more with clouds),
 * lightening what is under it in its colour.
 */
export function drawBeam(x: X, cam: Camera, ox: number, oy: number, v: RoomView, room: RoomName, beam: Beam): void {
  const patches = patchesOf(v, room, beam);
  if (!patches.length) return;
  const k = cam.f / REST.F;
  x.save();
  x.beginPath();
  for (const poly of patches) {
    poly.forEach(([px, pz], i) => {
      const q = project(cam, [px, 0, pz]);
      if (i) x.lineTo(q.x + ox, q.y + oy);
      else x.moveTo(q.x + ox, q.y + oy);
    });
    x.closePath();
  }
  const [r, g, b] = beam.color.map((c) => Math.round(c * 255));
  x.filter = `blur(${Math.max(1, Math.round((2.5 + 26 * beam.soft) * k))}px)`;
  x.globalCompositeOperation = 'screen';
  x.fillStyle = `rgba(${r},${g},${b},${Math.min(0.85, beam.strength * (beam.moon ? 0.6 : 0.9))})`;
  x.fill();
  x.restore();
}

/** The room's light with the window's beam on a cat that sits in it: it lights the cat and its shadow goes the beam's way. */
export function withBeam(L: Lighting, beam: Beam): Lighting {
  const t = beam.toward;
  const s = beam.strength * (beam.moon ? 0.6 : 0.9);
  // Its way across the floor, but from higher up: a low sun's shadow would cross the whole room as a dark bar.
  const up = Math.max(t[1], 0.75), l = Math.hypot(t[0], up, t[2]);
  return { ...L, lights: [{ dir: [-t[0] / l, -up / l, -t[2] / l], color: beam.color.map((c) => c * s) as V3 }, ...L.lights] };
}

/** What `renderRoom` renders in 3D: at rest the floor and what stands out of the wall; moved, all of it. */
function renderFloor(cam: Camera, width: number, height: number, v: RoomView, sky: Sky, room: RoomName, words: Words, level: SceneLight['level'], margin: { x: number; y: number }): Canvas {
  const L = lightingFor(level, v);
  const r: Region = { x: -margin.x, y: -margin.y, w: width + 2 * margin.x, h: height + 2 * margin.y, ss: 1 };
  const atRest = !margin.x && !margin.y;
  // At rest the side walls are out of sight (and the only part that follows the sky's daylight): not rendered.
  const mb = roomMesh(v, height, sky, room, atRest ? null : roomPicture(v, height, sky, room, words), !atRest);
  const fb = new Frame(r.w, r.h);
  if (!atRest) {
    // Out of the room (above the wall, past its ends): the wall's own colour, not black.
    const [wr, wg, wb] = rgb(THEMES[room].wall[0]).map((c) => Math.round(c * 255 * (0.4 + 0.6 * daylight(sky.hour, sky.rise, sky.set))));
    for (let i = 0; i < fb.rgba.length; i += 4) {
      fb.rgba[i] = wr!;
      fb.rgba[i + 1] = wg!;
      fb.rgba[i + 2] = wb!;
      fb.rgba[i + 3] = 255;
    }
  } else {
    // The wall stands at its depth for what is in front of it (the sill), and lets the floor be drawn below the horizon.
    fb.depth.fill(1 / WALL_Z);
  }
  return finish(rasterize(cam, r, [mb.build()], L, fb), r, null, !atRest);
}

// ---------- The camera move ----------
/**
 * A camera move is not rendered again frame by frame (half a second each at
 * 1920×462): the room is rendered once from the camera at rest with a margin
 * around (the stage), and each frame takes from it the back wall (a plane:
 * one 2D transform) and the floor in strips (each strip a plane at one
 * depth: one transform each); the cats, already rendered, are moved and
 * scaled as their spot on the floor goes. A few milliseconds a frame. In a
 * few degrees of swing what is lost (a cat's side seen a little more) does
 * not show; what shows is the depth: the near moves more than the far.
 */
export interface Stage {
  canvas: Canvas;
  /** Where the picture at rest starts in the stage. */
  mx: number;
  my: number;
}

/** How far the move takes the picture's corners at most, in pixels: the stage's margin. */
export function stageMargin(v: RoomView, k: number): { x: number; y: number } {
  const rest = cameraFor(v, k, null);
  let x = 0, y = 0;
  for (const dir of [1, -1] as const) {
    const cam = cameraFor(v, k, { t: 0.5, dir });
    for (const [px, py, sc] of [[v.x0, 0, WALL_S], [v.x0 + v.W, 0, WALL_S], [v.x0, HORIZON, WALL_S], [v.x0 + v.W, HORIZON, WALL_S], [v.x0, DESIGN_H, 1], [v.x0 + v.W, DESIGN_H, 1]] as const) {
      const p = worldOf(v, px, py, sc);
      const a = project(rest, p), b = project(cam, p);
      x = Math.max(x, Math.abs(b.x - a.x));
      y = Math.max(y, Math.abs(b.y - a.y));
    }
  }
  return { x: Math.ceil(x * 1.1) + 4, y: Math.ceil(y * 1.1) + 4 };
}

/** The 2D transform that takes three points (pixels of the stage) to three others (pixels of the frame). */
function affine(a: [number, number][], b: [number, number][]): [number, number, number, number, number, number] {
  const [[x0, y0], [x1, y1], [x2, y2]] = a as [[number, number], [number, number], [number, number]];
  const [[u0, v0], [u1, v1], [u2, v2]] = b as [[number, number], [number, number], [number, number]];
  const det = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0) || 1e-9;
  // [u] = A [x] + t: solve for A's columns from two edges.
  const A = ((u1 - u0) * (y2 - y0) - (u2 - u0) * (y1 - y0)) / det;
  const C = ((u2 - u0) * (x1 - x0) - (u1 - u0) * (x2 - x0)) / det;
  const B = ((v1 - v0) * (y2 - y0) - (v2 - v0) * (y1 - y0)) / det;
  const D = ((v2 - v0) * (x1 - x0) - (v1 - v0) * (x2 - x0)) / det;
  return [A, B, C, D, u0 - A * x0 - C * y0, v0 - B * x0 - D * y0];
}

/** Floor strips of a camera move, in pixels of the stage: finer near the horizon, where depth changes fastest. */
const STRIPS = 28;

/** One frame of the camera move: the stage's wall and floor where `cam` sees them. */
export function paintMoved(ctx: X, st: Stage, v: RoomView, k: number, cam: Camera, room: RoomName): void {
  const rest = cameraFor(v, k, null);
  const W = st.canvas.width, H = st.canvas.height;
  // A stage pixel at rest to the world: on the wall plane, or on the floor.
  const toWorld = (px: number, py: number, plane: 'wall' | 'floor'): V3 => {
    const x = px - st.mx, y = py - st.my;
    const dx = (x - rest.cx) / rest.f, dy = (y - rest.cy) / rest.f;
    // Along the ray from the eye: to the wall (z = WALL_Z) or to the floor (y = 0).
    const z = plane === 'wall' ? WALL_Z : dy > 1e-6 ? REST.eye / dy : WALL_Z;
    return [rest.eye[0] + dx * z, REST.eye - dy * z, z];
  };
  const toFrame = (p: V3): [number, number] => {
    const q = project(cam, p);
    return [q.x, q.y];
  };
  const horizon = Math.round(HORIZON * k) + st.my;
  ctx.save();
  // The back wall, down to the floor line (all of it in space, where there is no floor).
  const wallBottom = room === 'espacio' ? H : horizon;
  const wa: [number, number][] = [[0, 0], [W, 0], [0, wallBottom]];
  ctx.save();
  ctx.transform(...affine(wa, wa.map(([x, y]) => toFrame(toWorld(x, y, 'wall')))));
  ctx.drawImage(st.canvas, 0, 0, W, wallBottom + 1, 0, 0, W, wallBottom + 1);
  ctx.restore();
  if (room !== 'espacio') {
    // The floor in strips, each at its depth: even steps of 1/z (the picture's rows at rest).
    const rows = H - horizon;
    for (let i = 0; i < STRIPS; i++) {
      // Finer near the horizon: rows spaced as a square.
      const y0 = horizon + Math.floor(rows * (i / STRIPS) ** 1.6), y1 = horizon + Math.ceil(rows * ((i + 1) / STRIPS) ** 1.6);
      if (y1 <= y0) continue;
      const ym = Math.max(horizon + 0.5, y0);
      const a: [number, number][] = [[0, ym], [W, ym], [0, y1]];
      ctx.save();
      ctx.transform(...affine(a, a.map(([x, y]) => toFrame(toWorld(x, y, 'floor')))));
      // One row over the next strip: no seams.
      ctx.drawImage(st.canvas, 0, y0, W, y1 - y0 + 1, 0, y0, W, y1 - y0 + 1);
      ctx.restore();
    }
  }
  ctx.restore();
}

// ---------- The cats ----------
const coat = (name: string) => COATS[name] ?? COATS.canela!;
const seedOf = (id: string) => hashString(id) & 0xffff;

/** The textures painted on the boxes, in the panel's language. */
const boxTextures = new Map<string, { label?: Texture; question?: Texture }>();
function boxText(words: Words): { label?: Texture; question?: Texture } {
  let t = boxTextures.get(words.fragile);
  if (!t) {
    const c = createCanvas(300, 130);
    boxFront(c.getContext('2d'), 0, 0, 300, 130, words.fragile, `bold 26px DejaVu Sans Mono`);
    const q = createCanvas(230, 164);
    const qx = q.getContext('2d');
    boxFront(qx, 0, 0, 230, 164);
    qx.fillStyle = 'rgba(40,20,5,0.85)';
    qx.font = 'bold 64px DejaVu Sans Mono';
    qx.fillText('?', 150, 140);
    t = { label: textureOf(c), question: textureOf(q) };
    if (boxTextures.size > 8) boxTextures.clear();
    boxTextures.set(words.fragile, t);
  }
  return t;
}

/** The spec of a cat for the 3D builder, from the actor and the pose the 2D scene asks for. */
export function specOf(a: Actor, pose: Pose | undefined, flavor: string, words: Words, variant: string, breath = 0): CatSpec {
  const looks: CatLook[] = a.records.map((r, i) => ({
    coat: coat(a.coats[i] ?? a.coats[0]!),
    collar: collarFor(r.provider),
    pupil: flavor.includes('n') ? 0.62 : a.pose === 'cartel' ? 0.45 : 0.3,
    seed: seedOf(r.session_id),
  }));
  const g: Gesture3 = { ...(pose ?? {}), breath };
  return { pose: a.pose, looks, gesture: g, variant, ghost: a.pose === 'caja' && flavor.includes('f'), text: a.pose === 'caja' || a.pose === 'schrodinger' ? boxText(words) : {} };
}

/** Which parts of a cat a gesture moves (see `MeshBuilder.part`); the rest is drawn once. */
export function movingParts(pose: Pose | undefined): string[] {
  if (!pose) return [];
  const out: string[] = [];
  if (pose.lid) out.push('eyes');
  if (pose.yawn) out.push('eyes', 'mouth');
  if (pose.swing) out.push('tail');
  if (pose.ear) out.push('earR');
  return out;
}

/** The still parts of a cat during a gesture, already drawn: each frame draws only what moves on a copy. */
interface StillLayer {
  fb: Frame;
  r: Region;
  shadow: Uint8Array | null;
  foot: V3;
  /** Its output pixels, shadow included (only for a gesture's still parts). */
  out?: Uint8ClampedArray;
}
const stillLayers = new Map<string, StillLayer>();

/**
 * One cat (or pair, or box) painted from `cam` with its shadow, cut to its
 * size. `ox`, `oy`: where its foot point falls in the picture. During a
 * gesture (`layer` names the cat at rest) only the moving parts are drawn
 * each frame, over the rest drawn once.
 */
export function renderActor(cam: Camera, v: RoomView, a: Actor, spec: CatSpec, level: SceneLight['level'], fog: number, opts: { ss?: number; layer?: string; rest?: CatSpec; beam?: Beam | null } = {}): Sprite {
  const { at, size } = actorPlace(v, a);
  const root = size === 1 ? place(at) : scaled(place(at), size);
  const L = opts.beam ? withBeam(lightingFor(level, v), opts.beam) : lightingFor(level, v);
  const built = buildCat(spec, root);
  const moving = opts.layer && opts.rest ? movingParts(spec.gesture) : [];
  let still = moving.length ? stillLayers.get(opts.layer!) : undefined;
  if (!still) {
    // What stays still (all of it, without a gesture), drawn once.
    const restBuilt = moving.length ? buildCat(opts.rest!, root) : built;
    const casters = a.sill ? [] : [restBuilt.mb];
    const [bx0, by0, bx1, by1] = bounds(cam, [restBuilt.mb], casters.length ? shadowReach(restBuilt.mb, L, at, 700 * size) : []);
    // Only what can be seen: the picture and a margin (a walk moves the sprite a little).
    const PW = cam.cx * 2, PH = cam.cy / (REST.cy / DESIGN_H);
    const x0 = Math.max(bx0, Math.floor(-0.25 * PW)), y0 = Math.max(by0, Math.floor(-0.25 * PH));
    const r: Region = {
      x: x0, y: y0, ss: opts.ss ?? SS,
      w: Math.max(1, Math.min(bx1, Math.ceil(1.25 * PW)) - x0), h: Math.max(1, Math.min(by1, Math.ceil(1.25 * PH)) - y0),
    };
    const keep = moving.length ? (p: string) => !moving.includes(p) : undefined;
    const fb = rasterize(cam, r, [restBuilt.mb.build(keep)], L);
    const shadow = casters.length ? shadowMask(cam, r, casters.map((c) => c.build()), L, a.pose === 'schrodinger' || a.pose === 'caja' ? null : at) : null;
    still = { fb, r, shadow, foot: at, ...(moving.length ? { out: pixelsOf(fb, r, shadow) } : {}) };
    if (moving.length) {
      // One cat moving at a time: the layer of the one before is no longer needed.
      stillLayers.clear();
      stillLayers.set(opts.layer!, still);
    }
  }
  const { r } = still;
  const canvas = moving.length ? toCanvas(gestureFrame(cam, still, built.mb.build((p) => moving.includes(p)), L), r.w, r.h) : finish(still.fb, r, still.shadow);
  const c = canvas.getContext('2d');
  // Whiskers: thin lines, drawn as lines.
  c.lineCap = 'round';
  for (const l of built.lines) {
    const p = project(cam, l.a), q = project(cam, l.b);
    if (p.z < cam.near || q.z < cam.near) continue;
    c.strokeStyle = l.color;
    c.lineWidth = Math.max(0.6, (l.w * cam.f) / p.z);
    c.beginPath();
    c.moveTo(p.x - r.x, p.y - r.y);
    c.lineTo(q.x - r.x, q.y - r.y);
    c.stroke();
  }
  if (fog > 0) {
    // Aerial perspective, as in 2D: what is far melts into the room.
    c.globalCompositeOperation = 'source-atop';
    c.fillStyle = `rgba(42,49,68,${fog})`;
    c.fillRect(0, 0, r.w, r.h);
  }
  const foot = project(cam, at);
  return { canvas: flatten(canvas), ox: foot.x - r.x, oy: foot.y - r.y };
}

// ---------- The painter ----------
/** Tiny LRU, as the 2D scene's. */
class Lru<V> {
  private map = new Map<string, V>();
  misses = 0;
  private readonly max: number;
  constructor(max: number) {
    this.max = max;
  }
  get(key: string, make: () => V): V {
    const hit = this.map.get(key);
    if (hit !== undefined) {
      this.map.delete(key);
      this.map.set(key, hit);
      return hit;
    }
    this.misses++;
    const v = make();
    this.map.set(key, v);
    if (this.map.size > this.max) this.map.delete(this.map.keys().next().value!);
    return v;
  }
  get size() {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
    this.misses = 0;
  }
  values(): IterableIterator<V> {
    return this.map.values();
  }
}

/**
 * The room for each size shown (a panel, its preview…), the last sky only:
 * a new sky replaces the old one of that size rather than keeping both.
 */
class Rooms {
  private by = new Lru<{ key: string; canvas: Canvas }>(4);
  misses = 0;
  get(size: string, key: string, make: () => Canvas): Canvas {
    const hit = this.by.get(size, () => ({ key: '', canvas: null as unknown as Canvas }));
    if (hit.key !== key) {
      this.misses++;
      hit.canvas = make();
      hit.key = key;
    }
    return hit.canvas;
  }
  get size() {
    return this.by.size;
  }
  clear(): void {
    this.by.clear();
    this.misses = 0;
  }
  *values(): IterableIterator<Canvas> {
    for (const r of this.by.values()) yield r.canvas;
  }
}
const rooms = new Rooms();
// The floor of the room at rest per size, room and light (see `renderRoom`): a new sky only composes it again.
const floors = new Lru<Canvas>(4);
const sprites = new Lru<Sprite>(32);
// A gesture's poses and a walk: their own cache, not to push the still cats out.
const moving = new Lru<Sprite>(24);
// The stage of a camera move (the room with a margin): one, it is only needed while it moves.
const stages = new Lru<Stage>(1);

/** For tests and diagnostics: what is kept and how often it had to be rendered. */
export function cache3dStats(): { rooms: number; roomRenders: number; floorRenders: number; stages: number; stageRenders: number; sprites: number; spriteRenders: number; movingRenders: number; bytes: number } {
  const px = (c: Canvas) => c.width * c.height * 4;
  let bytes = 0;
  for (const c of rooms.values()) bytes += px(c);
  for (const c of floors.values()) bytes += px(c);
  for (const st of stages.values()) bytes += px(st.canvas);
  for (const s of sprites.values()) bytes += px(s.canvas);
  for (const s of moving.values()) bytes += px(s.canvas);
  for (const l of stillLayers.values()) bytes += l.fb.rgba.length * 2 + (l.out?.length ?? 0);
  return { rooms: rooms.size, roomRenders: rooms.misses, floorRenders: floors.misses, stages: stages.size, stageRenders: stages.misses, sprites: sprites.size, spriteRenders: sprites.misses, movingRenders: moving.misses, bytes };
}

/** For the tests: forget everything rendered, as a new thread would start. */
export function forget3d(): void {
  for (const c of [rooms, floors, sprites, moving, stages]) c.clear();
  boxTextures.clear();
  stillLayers.clear();
}

/** Aerial perspective, softer than the 2D one: the 3D light already says what is far. */
const fogOf = (a: Actor) => (a.sill ? 0.12 : (Math.round(a.z * 20) / 20) * 0.22);

/**
 * The 3D painter of a frame `width`×`height`: the room and the cats seen
 * from the camera at rest, or moved (`camera`, see `paintMoved`).
 */
export function painter3d(width: number, height: number, camera: CameraMove | null = null, window: WindowPlace | null = null): Painter {
  const v = roomView(width, height);
  const k = v.k;
  const moved = camera && camera.t > 0 && camera.t < 1 ? camera : null;
  const rest = cameraFor(v, k, null);
  // The window's light of this frame (set when the room is painted, before the cats), and its patch on the floor.
  let beam: Beam | null = null;
  let patches: [number, number][][] = [];
  /** The beam on this cat, if it sits in the patch (the sill cat is in front of the window, not under it). */
  const beamOn = (a: Actor): Beam | null => {
    if (!beam || a.sill) return null;
    const { at } = actorPlace(v, a);
    return inPatch(patches, at[0], at[2], 40) ? beam : null;
  };
  const sprite = (a: Actor, spec: CatSpec, level: SceneLight['level'], key: string, still: boolean, layer?: { key: string; spec: CatSpec }): Sprite => {
    const b = beamOn(a);
    return (still ? sprites : moving).get(b ? `${key}|${b.catKey}` : key, () => renderActor(rest, v, a, spec, level, fogOf(a), { ...(layer ? { layer: b ? `${layer.key}|${b.catKey}` : layer.key, rest: layer.spec } : {}), beam: b }));
  };
  // The screen's size too: the same cat at the same spot is another picture on a larger one.
  const where = (a: Actor) => `${width}x${height},${a.x.toFixed(1)},${a.floorY.toFixed(1)},${a.scale.toFixed(3)},${a.sill ? 1 : 0}`;
  const p: Painter = {
    floorShadow: false,
    room(ctx: X, rv: RoomView, h: number, sky: Sky, room: RoomName, words: Words) {
      const level = lightLevel(sky);
      beam = window && !OUTDOOR.has(room) ? beamFor(sky, window) : null;
      patches = beam ? patchesOf(v, room, beam) : [];
      if (beam && !patches.length) beam = null;
      const key = `${width}x${h}|${rv.RW}|${rv.x0}|${room}|${skyKey(sky)}|${words.notOnFriday}|${level}|${beam?.key ?? '-'}`;
      if (!moved) {
        ctx.drawImage(rooms.get(`${width}x${h}`, key, () => renderRoom(rest, width, h, rv, sky, room, words, level, undefined, beam)), 0, 0);
        return;
      }
      const st = stages.get(key, () => {
        const m = stageMargin(v, k);
        return { canvas: renderRoom(rest, width, h, rv, sky, room, words, level, m, beam), mx: m.x, my: m.y };
      });
      paintMoved(ctx, st, v, k, cameraFor(v, k, moved), room);
    },
    sprite(a, _k, pose, light, flavor, words, variant) {
      // Up a cat tree: seen from its own height, not from the floor.
      if (a.perch) a = { ...a, x: v.x0 + v.W / 2, floorY: SILL.y };
      const spec = specOf(a, pose, flavor, words, variant);
      const still = !pose || !(pose.lid || pose.swing || pose.yawn || pose.ear);
      const drawing = [a.pose, a.coats.join(','), a.records.map((r) => `${r.provider}:${seedOf(r.session_id)}`).join(','), where(a), variant, flavor, words.fragile, light.level].join('|');
      if (still) return sprite(a, spec, light.level, drawing, !variant);
      return sprite(a, spec, light.level, `${drawing}|${JSON.stringify(pose)}`, false, { key: drawing, spec: specOf(a, undefined, flavor, words, variant) });
    },
    runner(a, _k, scale, stretch, light) {
      const r0 = a.records[0]!;
      const look: CatLook = { coat: coat(a.coats[0]!), collar: collarFor(r0.provider), pupil: 0.3, seed: seedOf(r0.session_id) };
      const sc = Math.round(scale * 20) / 20;
      const at = { ...a, scale: sc, floorY: REST.cy + REST.eye * sc };
      const key = ['carrera', a.coats[0], seedOf(r0.session_id), r0.provider, where(at), stretch, light.level].join('|');
      return sprite(at, { pose: 'carrera', looks: [look], stretch }, light.level, key, false);
    },
  };
  if (moved) {
    const cam = cameraFor(v, k, moved);
    const toDesign = (q: V3) => {
      const r = project(cam, q);
      return { x: r.x / k + v.x0, y: r.y / k, z: r.z };
    };
    p.move = (x, y, s, sill) => {
      // Where that point is in the world: on the floor, or on the sill against the wall.
      const z0 = sill ? SILL_Z : REST.F / s;
      const cx = v.x0 + v.W / 2;
      const q = toDesign([cx + ((x - cx) * z0) / REST.F, REST.eye - ((y - REST.cy) * z0) / REST.F, z0]);
      // Nearer, bigger: as much as the distance changed.
      return { x: q.x, y: q.y, s: (s * z0) / q.z };
    };
    // The wall's three corners, at rest and now: the affine that takes one to the other.
    const a0 = { x: v.x0, y: 0 }, a1 = { x: v.x0 + v.W, y: 0 }, a2 = { x: v.x0, y: HORIZON };
    const [b0, b1, b2] = [a0, a1, a2].map((q) => toDesign(worldOf(v, q.x, q.y, WALL_S)));
    // Solve [b] = M [a] for M = (a, b, c, d, e, f) with x' = a x + c y + e, y' = b x + d y + f.
    const ax = (b1!.x - b0!.x) / (a1.x - a0.x), bx = (b1!.y - b0!.y) / (a1.x - a0.x);
    const cy = (b2!.x - b0!.x) / (a2.y - a0.y), dy = (b2!.y - b0!.y) / (a2.y - a0.y);
    p.wall = [ax, bx, cy, dy, b0!.x - ax * a0.x - cy * a0.y, b0!.y - bx * a0.x - dy * a0.y];
  }
  return p;
}

export { clockPos };
