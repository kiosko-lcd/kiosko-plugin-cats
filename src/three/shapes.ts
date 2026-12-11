/**
 * Shapes the cats and the furniture are built from: ellipsoids, tubes along
 * a curve (tails, legs), cones (ears), boxes, cylinders and rings. Each one
 * is added to a `MeshBuilder` already placed (a `Place`: turned, then moved)
 * with a colour per vertex and the four attributes its material reads.
 */
import { type Material, type MeshBuilder, type V3, add, cross, norm, scale, sub } from './raster.ts';

/** A rotation (3×3, rows) and a translation: where a shape goes. */
export interface Place {
  r: [number, number, number, number, number, number, number, number, number];
  t: V3;
}

export const IDENTITY: Place = { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };

/** Turned by `yaw` (around Y), `pitch` (around X) and `roll` (around Z), in that order applied roll first, then moved to `t`. */
export function place(t: V3, yaw = 0, pitch = 0, roll = 0): Place {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  // R = Ry · Rx · Rz
  const rz = [cr, -sr, 0, sr, cr, 0, 0, 0, 1];
  const rx = [1, 0, 0, 0, cp, -sp, 0, sp, cp];
  const ry = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
  return { r: mul3(ry, mul3(rx, rz)) as Place['r'], t };
}

function mul3(a: number[], b: number[]): number[] {
  const o = new Array<number>(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3]! * b[j]! + a[i * 3 + 1]! * b[3 + j]! + a[i * 3 + 2]! * b[6 + j]!;
  return o;
}

/** The same place, everything in it `k` times bigger (a cat on the sill, drawn bigger and further back). */
export function scaled(p: Place, k: number): Place {
  return { r: p.r.map((v) => v * k) as Place['r'], t: p.t };
}

/** `inner` then `outer`: a part placed on a body that is itself placed. */
export function compose(outer: Place, inner: Place): Place {
  return { r: mul3(outer.r, inner.r) as Place['r'], t: apply(outer, inner.t) };
}

export const rotate = (p: Place, v: V3): V3 => [
  p.r[0] * v[0] + p.r[1] * v[1] + p.r[2] * v[2],
  p.r[3] * v[0] + p.r[4] * v[1] + p.r[5] * v[2],
  p.r[6] * v[0] + p.r[7] * v[1] + p.r[8] * v[2],
];
export const apply = (p: Place, v: V3): V3 => add(rotate(p, v), p.t);

/** What colours a vertex and fills its attributes: by its local position and normal. */
export type Paint = (local: V3, n: V3) => { c: V3; a?: [number, number, number, number] };
export const solid = (c: V3): Paint => () => ({ c });

/**
 * An ellipsoid of radii (`rx`, `ry`, `rz`) centred on the place's origin.
 * `seg` around, `seg / 2` from pole to pole. `cut` (-1..1) leaves out what
 * is below that height (a dome).
 */
export function ellipsoid(mb: MeshBuilder, at: Place, rx: number, ry: number, rz: number, mat: Material, paint: Paint, seg = 24, cut = -1): void {
  const m = mb.material(mat);
  const rings = Math.max(4, Math.round(seg / 2));
  const base = mb.pos.length / 3;
  const v0 = Math.acos(Math.max(-1, Math.min(1, cut)));
  for (let i = 0; i <= rings; i++) {
    const th = (i / rings) * v0;
    const sy = Math.cos(th), sr = Math.sin(th);
    for (let j = 0; j <= seg; j++) {
      const ph = (j / seg) * Math.PI * 2;
      const local: V3 = [sr * Math.cos(ph) * rx, sy * ry, sr * Math.sin(ph) * rz];
      const nl = norm([local[0] / (rx * rx), local[1] / (ry * ry), local[2] / (rz * rz)]);
      const { c, a } = paint(local, nl);
      mb.vertex(apply(at, local), rotate(at, nl), c, a);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < seg; j++) {
      const a = base + i * (seg + 1) + j, b = a + seg + 1;
      // Seen from outside: counter-clockwise.
      mb.tri(a, a + 1, b, m);
      mb.tri(a + 1, b + 1, b, m);
    }
  }
}

/**
 * A tube along `pts` (local), its radius `radius(t)` from 0 at the first
 * point to 1 at the last, closed with a round cap at each end.
 */
export function tube(mb: MeshBuilder, at: Place, pts: V3[], radius: (t: number) => number, mat: Material, paint: (t: number, local: V3, n: V3) => { c: V3; a?: [number, number, number, number] }, seg = 12): void {
  const m = mb.material(mat);
  // A frame along the curve that doesn't twist (parallel transport).
  const tan = pts.map((_, i) => norm(sub(pts[Math.min(pts.length - 1, i + 1)]!, pts[Math.max(0, i - 1)]!)));
  let ref: V3 = Math.abs(tan[0]![1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let nrm = norm(cross(cross(tan[0]!, ref), tan[0]!));
  const base = mb.pos.length / 3;
  let len = 0;
  const total = pts.reduce((s, p, i) => (i ? s + Math.hypot(...sub(p, pts[i - 1]!)) : 0), 0) || 1;
  for (let i = 0; i < pts.length; i++) {
    if (i) {
      len += Math.hypot(...sub(pts[i]!, pts[i - 1]!));
      nrm = norm(cross(cross(tan[i]!, nrm), tan[i]!));
    }
    const bin = cross(tan[i]!, nrm);
    const t = len / total;
    const r = radius(t);
    for (let j = 0; j <= seg; j++) {
      const ph = (j / seg) * Math.PI * 2;
      const n: V3 = norm(add(scale(nrm, Math.cos(ph)), scale(bin, Math.sin(ph))));
      const local = add(pts[i]!, scale(n, r));
      const { c, a } = paint(t, local, n);
      mb.vertex(apply(at, local), rotate(at, n), c, a ?? [len, ph * 20, 0, 0]);
    }
  }
  for (let i = 0; i + 1 < pts.length; i++) {
    for (let j = 0; j < seg; j++) {
      const a = base + i * (seg + 1) + j, b = a + seg + 1;
      mb.tri(a, a + 1, b, m);
      mb.tri(a + 1, b + 1, b, m);
    }
  }
  // Round ends.
  for (const [i, s] of [[0, -1], [pts.length - 1, 1]] as const) {
    const r = radius(i ? 1 : 0);
    if (r < 0.5) continue;
    const { c, a } = paint(i ? 1 : 0, pts[i]!, scale(tan[i]!, s));
    const cap = norm(scale(tan[i]!, s));
    ellipsoidAlong(mb, at, pts[i]!, cap, r, mat, c, a);
  }
}

/** A small sphere at `p`: the rounded end of a tube. */
function ellipsoidAlong(mb: MeshBuilder, at: Place, p: V3, _dir: V3, r: number, mat: Material, c: V3, a?: [number, number, number, number]): void {
  ellipsoid(mb, compose(at, { ...IDENTITY, t: p }), r, r, r, mat, () => ({ c, a }), 10);
}

/**
 * A cone from a base ellipse (`rx`, `rz`) at the origin up to a tip at
 * `h` along Y, a little rounded: an ear.
 */
export function cone(mb: MeshBuilder, at: Place, rx: number, rz: number, h: number, mat: Material, paint: Paint, seg = 14, bulge = 0.18): void {
  const m = mb.material(mat);
  const rings = 6;
  const base = mb.pos.length / 3;
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    // A slightly convex side: ears are not paper cones.
    const k = (1 - t) * (1 + bulge * Math.sin(Math.PI * t));
    for (let j = 0; j <= seg; j++) {
      const ph = (j / seg) * Math.PI * 2;
      const local: V3 = [Math.cos(ph) * rx * k, t * h, Math.sin(ph) * rz * k];
      const n = norm([Math.cos(ph) / rx, (Math.max(rx, rz) / h) * 0.9, Math.sin(ph) / rz]);
      const { c, a } = paint(local, n);
      mb.vertex(apply(at, local), rotate(at, n), c, a);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < seg; j++) {
      const a = base + i * (seg + 1) + j, b = a + seg + 1;
      mb.tri(a, b, a + 1, m);
      mb.tri(a + 1, b, b + 1, m);
    }
  }
}

/** A box of half sizes (`hx`, `hy`, `hz`) centred on the origin, flat faces. `faces` colours each face (+x, -x, +y, -y, +z, -z). */
export function box(mb: MeshBuilder, at: Place, hx: number, hy: number, hz: number, mat: Material | Material[], paint: (local: V3, n: V3, face: number) => { c: V3; a?: [number, number, number, number] }): void {
  const faces: [V3, V3, V3][] = [
    [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  ];
  const h: V3 = [hx, hy, hz];
  faces.forEach(([n, u, v], f) => {
    const m = mb.material(Array.isArray(mat) ? mat[f]! : mat);
    const centre: V3 = [n[0] * h[0], n[1] * h[1], n[2] * h[2]];
    const hu = Math.abs(u[0] * h[0] + u[1] * h[1] + u[2] * h[2]), hv = Math.abs(v[0] * h[0] + v[1] * h[1] + v[2] * h[2]);
    const ids: number[] = [];
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      const local = add(centre, add(scale(u, su * hu), scale(v, sv * hv)));
      const p = paint(local, n, f);
      // Texture coordinates across the face (0..1, v down), unless the paint gives its own.
      ids.push(mb.vertex(apply(at, local), rotate(at, n), p.c, p.a ?? [(su + 1) / 2, (1 - sv) / 2, 0, 0]));
    }
    // u × v = n: counter-clockwise seen from outside, like the ellipsoids.
    mb.tri(ids[0]!, ids[1]!, ids[2]!, m);
    mb.tri(ids[0]!, ids[2]!, ids[3]!, m);
  });
}

/** An upright cylinder of radius `r` from y = 0 to `h`, with its top (and bottom) closed. */
export function cylinder(mb: MeshBuilder, at: Place, r: number, h: number, mat: Material, paint: Paint, seg = 20, r2 = r): void {
  const m = mb.material(mat);
  const base = mb.pos.length / 3;
  for (let i = 0; i <= 1; i++) {
    const rr = i ? r2 : r;
    for (let j = 0; j <= seg; j++) {
      const ph = (j / seg) * Math.PI * 2;
      const local: V3 = [Math.cos(ph) * rr, i * h, Math.sin(ph) * rr];
      const n = norm([Math.cos(ph), (r - r2) / h, Math.sin(ph)]);
      const { c, a } = paint(local, n);
      mb.vertex(apply(at, local), rotate(at, n), c, a);
    }
  }
  for (let j = 0; j < seg; j++) {
    const a = base + j, b = a + seg + 1;
    mb.tri(a, b, a + 1, m);
    mb.tri(a + 1, b, b + 1, m);
  }
  for (const [y, rr, up] of [[h, r2, 1], [0, r, -1]] as const) {
    const n: V3 = [0, up, 0];
    const c0 = mb.vertex(apply(at, [0, y, 0]), rotate(at, n), paint([0, y, 0], n).c);
    const ring: number[] = [];
    for (let j = 0; j <= seg; j++) {
      const ph = (j / seg) * Math.PI * 2;
      const local: V3 = [Math.cos(ph) * rr, y, Math.sin(ph) * rr];
      ring.push(mb.vertex(apply(at, local), rotate(at, n), paint(local, n).c));
    }
    for (let j = 0; j < seg; j++) {
      if (up > 0) mb.tri(c0, ring[j + 1]!, ring[j]!, m);
      else mb.tri(c0, ring[j]!, ring[j + 1]!, m);
    }
  }
}

/** A ring (torus) around Y: radius `R`, thickness `r`. A collar. */
export function torus(mb: MeshBuilder, at: Place, R: number, r: number, mat: Material, paint: Paint, seg = 28, sides = 8, rz = R): void {
  const m = mb.material(mat);
  const base = mb.pos.length / 3;
  for (let i = 0; i <= seg; i++) {
    const ph = (i / seg) * Math.PI * 2;
    const cx = Math.cos(ph), cz = Math.sin(ph);
    for (let j = 0; j <= sides; j++) {
      const th = (j / sides) * Math.PI * 2;
      const n = norm([cx * Math.cos(th), Math.sin(th), cz * Math.cos(th)]);
      const local: V3 = [cx * (R + r * Math.cos(th)), r * Math.sin(th), cz * (rz + r * Math.cos(th))];
      const { c, a } = paint(local, n);
      mb.vertex(apply(at, local), rotate(at, n), c, a);
    }
  }
  for (let i = 0; i < seg; i++) {
    for (let j = 0; j < sides; j++) {
      const a = base + i * (sides + 1) + j, b = a + sides + 1;
      mb.tri(a, a + 1, b, m);
      mb.tri(a + 1, b + 1, b, m);
    }
  }
}

/** Points along a cubic Bézier (or several chained, 3n+1 points). */
export function bezier3(ctrl: V3[], steps = 10): V3[] {
  const out: V3[] = [];
  for (let s = 0; s + 3 < ctrl.length; s += 3) {
    const [p0, p1, p2, p3] = [ctrl[s]!, ctrl[s + 1]!, ctrl[s + 2]!, ctrl[s + 3]!];
    for (let i = s ? 1 : 0; i <= steps; i++) {
      const t = i / steps, u = 1 - t;
      const w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
      out.push([0, 1, 2].map((k) => w[0]! * p0[k]! + w[1]! * p1[k]! + w[2]! * p2[k]! + w[3]! * p3[k]!) as V3);
    }
  }
  return out;
}
