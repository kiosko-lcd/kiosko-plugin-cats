/**
 * A small 3D rasteriser, in software: the panel paints with a 2D canvas in
 * Node, without a GPU or WebGL. Triangles with a depth buffer, shaded per
 * pixel (smooth normals, a key light, a fill light, the sky and the floor
 * bouncing light, a rim of light on the fur), perspective-correct, and
 * supersampled by the caller when edges must be smooth.
 *
 * World units: X to the right, Y up, Z away from the camera. One unit is a
 * design unit of the 2D room at the front of the floor (see scene3d.ts).
 *
 * Everything is deterministic: the same meshes and camera give the same
 * pixels, so what is painted can be cached and tested byte for byte.
 */

export type V3 = [number, number, number];

export const v3 = (x: number, y: number, z: number): V3 => [x, y, z];
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

// ---------- Camera ----------
/**
 * A pinhole camera. `f` is the focal length in pixels; (`cx`, `cy`) is where
 * its axis meets the picture, which need not be the middle (the 2D room's
 * horizon sits above it).
 */
export interface Camera {
  eye: V3;
  right: V3;
  up: V3;
  fwd: V3;
  f: number;
  cx: number;
  cy: number;
  /** Nothing nearer than this is drawn. */
  near: number;
}

/** A camera at `eye` looking at `target`, with the world's up kept up. */
export function lookAt(eye: V3, target: V3, f: number, cx: number, cy: number, near = 10): Camera {
  const fwd = norm(sub(target, eye));
  const right = norm(cross([0, 1, 0], fwd));
  const up = cross(fwd, right);
  return { eye, right, up, fwd, f, cx, cy, near };
}

/** The camera moved by (dx, dy) pixels in the picture: a crop of the same view. */
export const shifted = (c: Camera, dx: number, dy: number, k = 1): Camera => ({ ...c, f: c.f * k, cx: (c.cx - dx) * k, cy: (c.cy - dy) * k });

/** Where `p` lands in the picture (x, y in pixels) and how far it is along the axis. */
export function project(c: Camera, p: V3): { x: number; y: number; z: number } {
  const d = sub(p, c.eye);
  const z = dot(d, c.fwd);
  return { x: c.cx + (c.f * dot(d, c.right)) / z, y: c.cy - (c.f * dot(d, c.up)) / z, z };
}

// ---------- Materials ----------
export const Kind = {
  /** Coloured by its vertices, lit. */
  Plain: 0,
  /** Fur: stripes, grain and a rim of light. */
  Fur: 1,
  /** An eye: iris, pupil, two catchlights and the eyelid. */
  Eye: 2,
  /** A picture mapped on (the wall, a label). */
  Texture: 3,
  /** Shines by itself: a screen, a bulb. */
  Emissive: 4,
  /** Wooden planks or tiles, by the world position. */
  Floor: 5,
} as const;
export type Kind = (typeof Kind)[keyof typeof Kind];

export interface Texture {
  w: number;
  h: number;
  data: Uint8ClampedArray;
}

export interface Material {
  kind: Kind;
  /** Shine: 0 matte, 1 a glossy bell. */
  gloss?: number;
  /** Lit from both sides (ears, a laptop lid): never culled. */
  twoSided?: boolean;
  /** Fur: stripe colour (0..1) and strength. */
  stripe?: V3;
  stripeK?: number;
  /** Eye: iris stops [t, r, g, b] from the centre out, pupil radius (0..1) and how closed the lid is (0..1) and its colour. */
  iris?: [number, number, number, number][];
  pupil?: number;
  lid?: number;
  lidColor?: V3;
  tex?: Texture;
  /** Floor: plank colours and the pattern. */
  floor?: { a: V3; b: V3; pattern: 'planks' | 'tiles' | 'tatami' | 'carpet' | 'dark' | 'sand' | 'snow' | 'grass' | 'space' };
  /** Alpha of the whole material (0..1): a ghost. */
  alpha?: number;
}

// ---------- Meshes ----------
/**
 * A mesh as flat arrays: per vertex a position, a normal, a colour (0..1)
 * and four free attributes the material reads (stripe coordinates, eye
 * coordinates, texture coordinates); per triangle three indices and a
 * material.
 */
export interface Mesh {
  pos: Float32Array;
  nrm: Float32Array;
  col: Float32Array;
  att: Float32Array;
  idx: Uint32Array;
  mat: Uint16Array;
  materials: Material[];
}

export class MeshBuilder {
  pos: number[] = [];
  nrm: number[] = [];
  col: number[] = [];
  att: number[] = [];
  idx: number[] = [];
  mat: number[] = [];
  /** The part each triangle belongs to (see `part`): what a gesture moves is drawn apart. */
  grp: number[] = [];
  parts: string[] = [''];
  private current = 0;
  materials: Material[] = [];
  private matIds = new Map<Material, number>();

  /** The triangles added from now on belong to `name` ('' for the still body). */
  part(name: string): void {
    let i = this.parts.indexOf(name);
    if (i < 0) {
      i = this.parts.length;
      this.parts.push(name);
    }
    this.current = i;
  }

  /** Index of `m` in this mesh, added the first time. */
  material(m: Material): number {
    let i = this.matIds.get(m);
    if (i === undefined) {
      i = this.materials.length;
      this.materials.push(m);
      this.matIds.set(m, i);
    }
    return i;
  }

  vertex(p: V3, n: V3, c: V3, a: [number, number, number, number] = [0, 0, 0, 0]): number {
    const i = this.pos.length / 3;
    this.pos.push(p[0], p[1], p[2]);
    this.nrm.push(n[0], n[1], n[2]);
    this.col.push(c[0], c[1], c[2]);
    this.att.push(a[0], a[1], a[2], a[3]);
    return i;
  }

  tri(a: number, b: number, c: number, m: number): void {
    this.idx.push(a, b, c);
    this.mat.push(m);
    this.grp.push(this.current);
  }

  /** Everything of `other` appended to this one. */
  append(other: Mesh): void {
    const base = this.pos.length / 3;
    const remap = other.materials.map((m) => this.material(m));
    for (let i = 0; i < other.pos.length; i++) this.pos.push(other.pos[i]!);
    for (let i = 0; i < other.nrm.length; i++) this.nrm.push(other.nrm[i]!);
    for (let i = 0; i < other.col.length; i++) this.col.push(other.col[i]!);
    for (let i = 0; i < other.att.length; i++) this.att.push(other.att[i]!);
    for (let i = 0; i < other.idx.length; i++) this.idx.push(other.idx[i]! + base);
    for (let i = 0; i < other.mat.length; i++) {
      this.mat.push(remap[other.mat[i]!]!);
      this.grp.push(this.current);
    }
  }

  /** The mesh; with `keep`, only the triangles of the parts it keeps. */
  build(keep?: (part: string) => boolean): Mesh {
    let idx = this.idx, mat = this.mat;
    if (keep) {
      const ok = this.parts.map(keep);
      idx = [];
      mat = [];
      for (let t = 0; t < this.mat.length; t++) {
        if (!ok[this.grp[t]!]) continue;
        idx.push(this.idx[t * 3]!, this.idx[t * 3 + 1]!, this.idx[t * 3 + 2]!);
        mat.push(this.mat[t]!);
      }
    }
    return {
      pos: Float32Array.from(this.pos), nrm: Float32Array.from(this.nrm), col: Float32Array.from(this.col), att: Float32Array.from(this.att),
      idx: Uint32Array.from(idx), mat: Uint16Array.from(mat), materials: this.materials,
    };
  }
}

// ---------- Lights ----------
export interface Light {
  /** A point light (the lamp, the window) or a direction it shines towards (the sun). */
  pos?: V3;
  dir?: V3;
  color: V3;
  /** How far a point light still lights at half strength. */
  range?: number;
}

export interface Lighting {
  /** Light from above (the sky, the ceiling) and from below (the floor bouncing). */
  sky: V3;
  ground: V3;
  lights: Light[];
  /** Back light catching the edge of the fur. */
  rim: V3;
}

// ---------- Compiled, for the inner loop ----------
/**
 * A material with every field present, in one shape: the pixel loop reads
 * them thousands of times and V8 is fastest with a single hidden class.
 */
class Mat {
  kind: number;
  gloss: number;
  twoSided: boolean;
  sr: number;
  sg: number;
  sb: number;
  stripeK: number;
  iris: [number, number, number, number][];
  pupil: number;
  lid: number;
  lr: number;
  lg: number;
  lb: number;
  tex: Texture | null;
  floor: Material['floor'] | null;
  alpha: number;
  constructor(m: Material) {
    this.kind = m.kind;
    this.gloss = m.gloss ?? 0;
    this.twoSided = !!m.twoSided;
    [this.sr, this.sg, this.sb] = m.stripe ?? [0, 0, 0];
    this.stripeK = m.stripeK ?? 0;
    this.iris = m.iris ?? [[0, 0, 0, 0], [1, 0, 0, 0]];
    this.pupil = m.pupil ?? 0.35;
    this.lid = m.lid ?? 0;
    [this.lr, this.lg, this.lb] = m.lidColor ?? [0.6, 0.5, 0.4];
    this.tex = m.tex ?? null;
    this.floor = m.floor ?? null;
    this.alpha = m.alpha ?? 1;
  }
}
const compiled = new WeakMap<Material, Mat>();
const matOf = (m: Material) => {
  let c = compiled.get(m);
  if (!c) {
    c = new Mat(m);
    compiled.set(m, c);
  }
  return c;
};

/** The lights as numbers: per light [point?, x, y, z (or the direction to it), r, g, b, 1/range²]. */
class Lit {
  n: number;
  d: Float64Array;
  skyR: number;
  skyG: number;
  skyB: number;
  grR: number;
  grG: number;
  grB: number;
  rimR: number;
  rimG: number;
  rimB: number;
  constructor(L: Lighting) {
    this.n = L.lights.length;
    this.d = new Float64Array(this.n * 8);
    L.lights.forEach((l, i) => {
      const o = i * 8;
      if (l.pos) {
        this.d.set([1, l.pos[0], l.pos[1], l.pos[2]], o);
        const rg = l.range ?? 2000;
        this.d[o + 7] = 1 / (rg * rg);
      } else {
        this.d.set([0, -l.dir![0], -l.dir![1], -l.dir![2]], o);
      }
      this.d.set(l.color, o + 4);
    });
    [this.skyR, this.skyG, this.skyB] = L.sky;
    [this.grR, this.grG, this.grB] = L.ground;
    [this.rimR, this.rimG, this.rimB] = L.rim;
  }
}

/** The eye, for the pixel being shaded. */
let EX = 0, EY = 0, EZ = 0;

// ---------- Frame buffer ----------
export class Frame {
  readonly w: number;
  readonly h: number;
  readonly rgba: Uint8ClampedArray;
  /** 1/z of what is drawn at each pixel, 0 where nothing is. */
  readonly depth: Float32Array;
  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.rgba = new Uint8ClampedArray(w * h * 4);
    this.depth = new Float32Array(w * h);
  }
}

/** Pixels shaded, for tests and the measures. */
export const rasterStats = { pixels: 0, triangles: 0, visited: 0 };

const NEAR_EPS = 1e-6;

/**
 * Draws `mesh` on `fb` through `cam`. The camera's picture is the frame's:
 * shift it (see `shifted`) to draw a part of a bigger picture.
 */
export function drawMesh(fb: Frame, cam: Camera, mesh: Mesh, lighting: Lighting): void {
  const n = mesh.pos.length / 3;
  // View space: x right, y up, z forward.
  const vx = new Float32Array(n), vy = new Float32Array(n), vz = new Float32Array(n);
  const [ex, ey, ez] = cam.eye;
  const [rx, ry, rz] = cam.right, [ux, uy, uz] = cam.up, [fx, fy, fz] = cam.fwd;
  for (let i = 0; i < n; i++) {
    const px = mesh.pos[i * 3]! - ex, py = mesh.pos[i * 3 + 1]! - ey, pz = mesh.pos[i * 3 + 2]! - ez;
    vx[i] = px * rx + py * ry + pz * rz;
    vy[i] = px * ux + py * uy + pz * uz;
    vz[i] = px * fx + py * fy + pz * fz;
  }
  const ntri = mesh.idx.length / 3;
  [EX, EY, EZ] = cam.eye;
  const mats = mesh.materials.map(matOf);
  const lit = new Lit(lighting);
  // Last added first: the parts nearest the camera (a face over its body) are built last, and
  // drawing them first spares shading what they hide.
  for (let t = ntri - 1; t >= 0; t--) {
    const i0 = mesh.idx[t * 3]!, i1 = mesh.idx[t * 3 + 1]!, i2 = mesh.idx[t * 3 + 2]!;
    const m = mats[mesh.mat[t]!]!;
    const z0 = vz[i0]!, z1 = vz[i1]!, z2 = vz[i2]!;
    if (z0 < cam.near && z1 < cam.near && z2 < cam.near) continue;
    if (z0 >= cam.near && z1 >= cam.near && z2 >= cam.near) {
      triangle(fb, cam, mesh, m, lit, [i0, i1, i2], [1, 0, 0, 0, 1, 0, 0, 0, 1], vx, vy, vz);
      continue;
    }
    // Clipped by the near plane: one or two triangles of blended vertices.
    clipNear(fb, cam, mesh, m, lit, [i0, i1, i2], vx, vy, vz);
  }
}

/** A clipped vertex: a blend of the triangle's three (weights). */
type Weights = [number, number, number, number, number, number, number, number, number];

function clipNear(fb: Frame, cam: Camera, mesh: Mesh, m: Mat, L: Lit, ids: [number, number, number], vx: Float32Array, vy: Float32Array, vz: Float32Array): void {
  const near = cam.near;
  const pts: { w: [number, number, number]; z: number }[] = [
    { w: [1, 0, 0], z: vz[ids[0]]! }, { w: [0, 1, 0], z: vz[ids[1]]! }, { w: [0, 0, 1], z: vz[ids[2]]! },
  ];
  const out: [number, number, number][] = [];
  for (let i = 0; i < 3; i++) {
    const a = pts[i]!, b = pts[(i + 1) % 3]!;
    const ain = a.z >= near, bin = b.z >= near;
    if (ain) out.push(a.w);
    if (ain !== bin) {
      const t = (near - a.z) / (b.z - a.z);
      out.push([a.w[0] + (b.w[0] - a.w[0]) * t, a.w[1] + (b.w[1] - a.w[1]) * t, a.w[2] + (b.w[2] - a.w[2]) * t]);
    }
  }
  for (let i = 1; i + 1 < out.length; i++) {
    const a = out[0]!, b = out[i]!, c = out[i + 1]!;
    triangle(fb, cam, mesh, m, L, ids, [...a, ...b, ...c] as Weights, vx, vy, vz);
  }
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** A cheap, steady hash of two numbers to 0..1: the grain of the fur. */
function grain(a: number, b: number): number {
  let h = Math.imul(Math.floor(a * 7.3) ^ Math.imul(Math.floor(b * 5.1), 0x27d4eb2d), 0x165667b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** Interpolated attributes of the pixel being shaded (normal, colour, attributes, world position). */
const P = new Float64Array(13);
/** Per corner: the 13 attributes and 1/z, all divided by z; then the planes. */
const CORNER = new Float64Array(14 * 3);
const ROW = new Float64Array(14);
const DX = new Float64Array(14);
const DY = new Float64Array(14);

/**
 * One triangle. `w` holds, for each of its three corners, the weights of
 * the mesh's vertices `ids` (the identity unless the near plane clipped it).
 * What is divided by z varies linearly across the picture: each value is a
 * plane, stepped pixel by pixel, and only the pixels inside are visited.
 */
function triangle(fb: Frame, cam: Camera, mesh: Mesh, m: Mat, L: Lit, ids: [number, number, number], w: Weights, vx: Float32Array, vy: Float32Array, vz: Float32Array): void {
  rasterStats.triangles++;
  const W = fb.w, H = fb.h;
  let sx0 = 0, sy0 = 0, sx1 = 0, sy1 = 0, sx2 = 0, sy2 = 0;
  const C = CORNER;
  C.fill(0);
  for (let c = 0; c < 3; c++) {
    let x = 0, y = 0, z = 0;
    const o = c * 14;
    for (let k = 0; k < 3; k++) {
      const wk = w[c * 3 + k]!;
      if (!wk) continue;
      const i = ids[k]!;
      x += vx[i]! * wk;
      y += vy[i]! * wk;
      z += vz[i]! * wk;
      C[o] = C[o]! + mesh.nrm[i * 3]! * wk;
      C[o + 1] = C[o + 1]! + mesh.nrm[i * 3 + 1]! * wk;
      C[o + 2] = C[o + 2]! + mesh.nrm[i * 3 + 2]! * wk;
      C[o + 3] = C[o + 3]! + mesh.col[i * 3]! * wk;
      C[o + 4] = C[o + 4]! + mesh.col[i * 3 + 1]! * wk;
      C[o + 5] = C[o + 5]! + mesh.col[i * 3 + 2]! * wk;
      C[o + 6] = C[o + 6]! + mesh.att[i * 4]! * wk;
      C[o + 7] = C[o + 7]! + mesh.att[i * 4 + 1]! * wk;
      C[o + 8] = C[o + 8]! + mesh.att[i * 4 + 2]! * wk;
      C[o + 9] = C[o + 9]! + mesh.att[i * 4 + 3]! * wk;
      C[o + 10] = C[o + 10]! + mesh.pos[i * 3]! * wk;
      C[o + 11] = C[o + 11]! + mesh.pos[i * 3 + 1]! * wk;
      C[o + 12] = C[o + 12]! + mesh.pos[i * 3 + 2]! * wk;
    }
    const iz = 1 / Math.max(z, NEAR_EPS);
    for (let a = 0; a < 13; a++) C[o + a] = C[o + a]! * iz;
    C[o + 13] = iz;
    const px = cam.cx + cam.f * x * iz, py = cam.cy - cam.f * y * iz;
    if (c === 0) {
      sx0 = px;
      sy0 = py;
    } else if (c === 1) {
      sx1 = px;
      sy1 = py;
    } else {
      sx2 = px;
      sy2 = py;
    }
  }
  const area = (sx1 - sx0) * (sy2 - sy0) - (sx2 - sx0) * (sy1 - sy0);
  if (Math.abs(area) < 1e-9) return;
  // A triangle whose (b - a) × (c - a) points out of the shape has a positive area when it faces the camera.
  const front = area > 0;
  if (!front && !m.twoSided) return;
  const minX = Math.max(0, Math.floor(Math.min(sx0, sx1, sx2)));
  const maxX = Math.min(W - 1, Math.ceil(Math.max(sx0, sx1, sx2)));
  const minY = Math.max(0, Math.floor(Math.min(sy0, sy1, sy2)));
  const maxY = Math.min(H - 1, Math.ceil(Math.max(sy0, sy1, sy2)));
  if (minX > maxX || minY > maxY) return;

  // Planes: value = C0 + DX (x - sx0) + DY (y - sy0).
  const inv = 1 / area;
  const ex1 = sx1 - sx0, ey1 = sy1 - sy0, ex2 = sx2 - sx0, ey2 = sy2 - sy0;
  for (let a = 0; a < 14; a++) {
    const v0 = C[a]!, d1 = C[14 + a]! - v0, d2 = C[28 + a]! - v0;
    DX[a] = (d1 * ey2 - d2 * ey1) * inv;
    DY[a] = (d2 * ex1 - d1 * ex2) * inv;
  }
  // Edges, as inside ≥ 0 whatever the winding.
  const sg = front ? 1 : -1;
  // e_i(x, y) = A_i x + B_i y + C_i
  const eA0 = -(sy2 - sy1) * sg, eB0 = (sx2 - sx1) * sg, eC0 = ((sy2 - sy1) * sx1 - (sx2 - sx1) * sy1) * sg;
  const eA1 = -(sy0 - sy2) * sg, eB1 = (sx0 - sx2) * sg, eC1 = ((sy0 - sy2) * sx2 - (sx0 - sx2) * sy2) * sg;
  const eA2 = -(sy1 - sy0) * sg, eB2 = (sx1 - sx0) * sg, eC2 = ((sy1 - sy0) * sx0 - (sx1 - sx0) * sy0) * sg;

  const rgba = fb.rgba, depth = fb.depth;
  const flip = front ? 1 : -1;
  for (let y = minY; y <= maxY; y++) {
    const py = y + 0.5;
    // The span of this row inside all three edges.
    let lo = minX, hi = maxX;
    const e0 = eB0 * py + eC0, e1 = eB1 * py + eC1, e2 = eB2 * py + eC2;
    let empty = false;
    for (let k = 0; k < 3 && !empty; k++) {
      const A = k === 0 ? eA0 : k === 1 ? eA1 : eA2;
      const B = k === 0 ? e0 : k === 1 ? e1 : e2;
      // A (x + 0.5) + B ≥ 0
      if (A > 0) lo = Math.max(lo, Math.ceil(-B / A - 0.5 - 1e-9));
      else if (A < 0) hi = Math.min(hi, Math.floor(-B / A - 0.5 + 1e-9));
      else if (B < 0) empty = true;
    }
    if (empty || lo > hi) continue;
    const fx = lo + 0.5 - sx0, fy = py - sy0;
    for (let a = 0; a < 14; a++) ROW[a] = C[a]! + DX[a]! * fx + DY[a]! * fy;
    let di = y * W + lo;
    rasterStats.visited += hi - lo + 1;
    for (let x = lo; x <= hi; x++, di++) {
      const izp = ROW[13]!;
      if (izp > depth[di]!) {
        const zz = 1 / izp;
        for (let a = 0; a < 13; a++) P[a] = ROW[a]! * zz;
        if (shade(m, L, flip, rgba, di * 4)) depth[di] = izp;
        rasterStats.pixels++;
      }
      for (let a = 0; a < 14; a++) ROW[a] = ROW[a]! + DX[a]!;
    }
  }
}

/** Shades the pixel whose attributes are in `P` into `rgba` at `o`. True if it is opaque (it writes the depth). */
function shade(m: Mat, L: Lit, flip: number, rgba: Uint8ClampedArray, o: number): boolean {
  let nx = P[0]!, ny = P[1]!, nz = P[2]!;
  const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
  nx = (nx / nl) * flip;
  ny = (ny / nl) * flip;
  nz = (nz / nl) * flip;
  let r = P[3]!, g = P[4]!, b = P[5]!;
  const a0 = P[6]!, a1 = P[7]!, a2 = P[8]!, a3 = P[9]!;
  const wx = P[10]!, wy = P[11]!, wz = P[12]!;
  // Towards the eye.
  let vdx = EX - wx, vdy = EY - wy, vdz = EZ - wz;
  const vl = Math.sqrt(vdx * vdx + vdy * vdy + vdz * vdz) || 1;
  vdx /= vl;
  vdy /= vl;
  vdz /= vl;
  let ndv = nx * vdx + ny * vdy + nz * vdz;
  if (ndv < 0 && m.twoSided) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
    ndv = -ndv;
  }
  let emit = 0;
  let spec = m.gloss;
  let rimK = 0;
  switch (m.kind) {
    case Kind.Fur: {
      // a0: along (stripes run across it), a1: around, a2: how much stripe shows here, a3: grain seed.
      const k = m.stripeK * a2;
      if (k > 0.01) {
        const wave = Math.sin(a0 * 0.16 + Math.sin(a1 * 0.09) * 1.3);
        const s = smoothstep(0.35, 0.8, wave) * k;
        r += (m.sr - r) * s;
        g += (m.sg - g) * s;
        b += (m.sb - b) * s;
      }
      // Short strands: cells thin across and long up and down.
      const gr = 0.95 + grain(wx * 0.7 + wz * 0.55 + a3, wy * 0.2 + wx * 0.05) * 0.1;
      r *= gr;
      g *= gr;
      b *= gr;
      rimK = 1;
      break;
    }
    case Kind.Eye: {
      // a0, a1: where on the eye, -1..1 (y down); outside the iris, the white.
      const d = Math.sqrt(a0 * a0 + a1 * a1);
      const lid = m.lid;
      if (lid > 0 && a1 < -1 + 2.05 * lid) {
        r = m.lr;
        g = m.lg;
        b = m.lb;
        spec = 0;
        // The line of the closed lid.
        if (Math.abs(a1 - (-1 + 2.05 * lid)) < 0.12) {
          r *= 0.25;
          g *= 0.18;
          b *= 0.12;
        }
        rimK = 1;
        break;
      }
      const stops = m.iris;
      const pupil = m.pupil;
      if (d < pupil) {
        r = 0.04;
        g = 0.03;
        b = 0.05;
      } else if (d < 0.92) {
        const t = (d - pupil) / (0.92 - pupil);
        let j = 0;
        while (j < stops.length - 2 && stops[j + 1]![0] <= t) j++;
        const [t0, r0, g0, bb0] = stops[j]!, [t1, r1, g1, bb1] = stops[j + 1]!;
        const u = Math.max(0, Math.min(1, (t - t0) / (t1 - t0 || 1)));
        r = r0 + (r1 - r0) * u;
        g = g0 + (g1 - g0) * u;
        b = bb0 + (bb1 - bb0) * u;
      } else {
        r = 0.12;
        g = 0.08;
        b = 0.06;
      }
      // Catchlights: they are what makes an eye look wet and alive.
      const h1x = a0 + 0.32, h1y = a1 + 0.36, h2x = a0 - 0.3, h2y = a1 - 0.3;
      if (h1x * h1x + h1y * h1y < 0.0484 || h2x * h2x + h2y * h2y < 0.01) emit = 1;
      spec = 0.9;
      break;
    }
    case Kind.Texture: {
      const t = m.tex!;
      const u = Math.max(0, Math.min(t.w - 1.001, a0 * t.w - 0.5)), v = Math.max(0, Math.min(t.h - 1.001, a1 * t.h - 0.5));
      const x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0;
      const o00 = (y0 * t.w + x0) * 4, o10 = o00 + 4, o01 = o00 + t.w * 4, o11 = o01 + 4;
      const d = t.data;
      const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
      r = (d[o00]! * w00 + d[o10]! * w10 + d[o01]! * w01 + d[o11]! * w11) / 255;
      g = (d[o00 + 1]! * w00 + d[o10 + 1]! * w10 + d[o01 + 1]! * w01 + d[o11 + 1]! * w11) / 255;
      b = (d[o00 + 2]! * w00 + d[o10 + 2]! * w10 + d[o01 + 2]! * w01 + d[o11 + 2]! * w11) / 255;
      // a2: how much the picture already carries its own light (a painted wall: all of it).
      if (a2 > 0) emit = a2;
      break;
    }
    case Kind.Emissive:
      emit = 1;
      break;
    case Kind.Floor: {
      const f = m.floor!;
      const c = floorColor(f, a0, a1);
      r = c[0];
      g = c[1];
      b = c[2];
      spec = f.pattern === 'tiles' || f.pattern === 'dark' ? 0.25 : f.pattern === 'planks' ? 0.12 : 0;
      break;
    }
    default:
      break;
  }
  let outR: number, outG: number, outB: number;
  if (emit >= 1) {
    outR = r;
    outG = g;
    outB = b;
  } else {
    // Hemisphere: sky from above, the floor's bounce from below.
    const hk = ny * 0.5 + 0.5;
    let lr = L.grR + (L.skyR - L.grR) * hk;
    let lg = L.grG + (L.skyG - L.grG) * hk;
    let lb = L.grB + (L.skyB - L.grB) * hk;
    let sr = 0, sg = 0, sb = 0;
    const ld = L.d;
    for (let li = 0, o8 = 0; li < L.n; li++, o8 += 8) {
      let ldx = ld[o8 + 1]!, ldy = ld[o8 + 2]!, ldz = ld[o8 + 3]!, att = 1;
      if (ld[o8]! > 0) {
        ldx -= wx;
        ldy -= wy;
        ldz -= wz;
        const d2 = ldx * ldx + ldy * ldy + ldz * ldz;
        const d = Math.sqrt(d2) || 1;
        ldx /= d;
        ldy /= d;
        ldz /= d;
        att = 1 / (1 + d2 * ld[o8 + 7]!);
      }
      const ndl = nx * ldx + ny * ldy + nz * ldz;
      // Wrapped light: fur and felt never go black at the terminator.
      const diff = Math.max(0, (ndl + 0.35) / 1.35) * att;
      const cr = ld[o8 + 4]!, cg = ld[o8 + 5]!, cb = ld[o8 + 6]!;
      lr += cr * diff;
      lg += cg * diff;
      lb += cb * diff;
      if (spec > 0 && ndl > 0) {
        let hx = ldx + vdx, hy = ldy + vdy, hz = ldz + vdz;
        const hl = Math.sqrt(hx * hx + hy * hy + hz * hz) || 1;
        hx /= hl;
        hy /= hl;
        hz /= hl;
        const h1 = Math.max(0, nx * hx + ny * hy + nz * hz), h2 = h1 * h1, h4 = h2 * h2, h8 = h4 * h4, h32 = h8 * h8 * h8 * h8;
        const s = h32 * h8 * spec * att;
        sr += cr * s;
        sg += cg * s;
        sb += cb * s;
      }
    }
    outR = r * lr + sr;
    outG = g * lg + sg;
    outB = b * lb + sb;
    if (emit > 0) {
      outR += (r - outR) * emit;
      outG += (g - outG) * emit;
      outB += (b - outB) * emit;
    }
    if (rimK > 0) {
      const rr = 1 - Math.max(0, ndv);
      const rim = rr * rr * rr * rimK;
      outR += L.rimR * rim;
      outG += L.rimG * rim;
      outB += L.rimB * rim;
    }
  }
  const alpha = m.alpha;
  if (alpha >= 1) {
    rgba[o] = outR * 255;
    rgba[o + 1] = outG * 255;
    rgba[o + 2] = outB * 255;
    rgba[o + 3] = 255;
    return true;
  }
  // A see-through material (a ghost) blends and leaves the depth alone.
  const da = rgba[o + 3]! / 255;
  rgba[o] = rgba[o]! * (1 - alpha) + outR * 255 * alpha;
  rgba[o + 1] = rgba[o + 1]! * (1 - alpha) + outG * 255 * alpha;
  rgba[o + 2] = rgba[o + 2]! * (1 - alpha) + outB * 255 * alpha;
  rgba[o + 3] = (da + alpha * (1 - da)) * 255;
  return false;
}

/** The colour of a floor at world (x, z). */
function floorColor(f: NonNullable<Material['floor']>, x: number, z: number): V3 {
  const [a, b] = [f.a, f.b];
  const mixc = (t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  // Lines on the floor widen and fade with distance, as many pixels as they cover:
  // across (x) a pixel spans ~z/1600 units, along (z) ~z²/(1600·240). No shimmering far away.
  const wx = Math.max(1, z / 1600), wz = Math.max(1, (z * z) / 384000);
  const line = (d: number, period: number, width: number, w: number, dark: number) => {
    const ww = Math.min(period, width * w * 1.5);
    const k = dark * Math.min(1, (width * 1.5) / ww);
    return (((d % period) + period) % period) < ww ? 1 - k : 1;
  };
  switch (f.pattern) {
    case 'planks': {
      // Boards 120 wide along z, staggered, each a shade of its own.
      const row = Math.floor(x / 120);
      const len = Math.floor((z + row * 377) / 900);
      const shade = grain(row * 3.1, len * 7.7);
      const t = 0.25 + shade * 0.55 + (grain(x * 0.6, z * 0.02) - 0.5) * 0.08;
      const seam = Math.min(line(x, 120, 2, wx, 0.4), line(z + row * 377, 900, 3, wz, 0.4));
      const c = mixc(t);
      return [c[0] * seam, c[1] * seam, c[2] * seam];
    }
    case 'tiles': {
      const cx = Math.floor(x / 260), cz = Math.floor(z / 260);
      const c = (cx + cz) & 1 ? b : a;
      const grout = Math.min(line(x, 260, 3, wx, 0.25), line(z, 260, 3, wz, 0.25));
      return [c[0] * grout, c[1] * grout, c[2] * grout];
    }
    case 'tatami': {
      const cx = Math.floor(x / 450), cz = Math.floor(z / 900);
      const weave = 0.9 + 0.1 * Math.sin(x * 0.5);
      const edge = line(x, 450, 10, wx, 1) < 0.5 || line(z, 900, 10, wz, 1) < 0.5;
      const c = edge ? ([0.18, 0.16, 0.1] as V3) : mixc(((cx + cz) & 1) * 0.4 + 0.3);
      return [c[0] * weave, c[1] * weave, c[2] * weave];
    }
    case 'dark':
      return mixc(0.3 + 0.2 * (Math.floor(x / 300) + Math.floor(z / 300) & 1));
    case 'sand':
    case 'snow':
      return mixc(0.5 + (grain(x * 0.05, z * 0.05) - 0.5) * 0.25 + 0.15 * Math.sin(x * 0.004 + z * 0.002));
    case 'grass':
      return mixc(0.4 + (grain(x * 0.2, z * 0.2) - 0.5) * 0.5);
    case 'space':
      return mixc(0.5);
    default:
      // Carpet: a soft weave.
      return mixc(0.5 + (grain(x * 0.4, z * 0.4) - 0.5) * 0.12);
  }
}

// ---------- Shadows ----------
/**
 * The shadow `mesh` casts on the floor (y = 0) from `light`: its triangles
 * squashed onto the floor along the light, drawn into `mask` (0..255 how
 * much shade), with no depth test. Points at or above the light cast none.
 */
export function drawShadow(mask: Uint8Array, w: number, h: number, cam: Camera, mesh: Mesh, light: Light, strength = 255, floorY = 0): void {
  const n = mesh.pos.length / 3;
  const sx = new Float32Array(n), sy = new Float32Array(n), ok = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const p: V3 = [mesh.pos[i * 3]!, mesh.pos[i * 3 + 1]!, mesh.pos[i * 3 + 2]!];
    let q: V3;
    if (light.pos) {
      const dy = light.pos[1] - p[1];
      if (dy <= 1) continue;
      const t = (p[1] - floorY) / dy;
      q = [p[0] + (p[0] - light.pos[0]) * t, floorY, p[2] + (p[2] - light.pos[2]) * t];
    } else {
      const d = light.dir!;
      if (d[1] >= -0.05) continue;
      const t = (p[1] - floorY) / -d[1];
      q = [p[0] + d[0] * t, floorY, p[2] + d[2] * t];
    }
    const pr = project(cam, q);
    if (pr.z < cam.near) continue;
    sx[i] = pr.x;
    sy[i] = pr.y;
    ok[i] = 1;
  }
  for (let t = 0; t < mesh.idx.length / 3; t++) {
    const a = mesh.idx[t * 3]!, b = mesh.idx[t * 3 + 1]!, c = mesh.idx[t * 3 + 2]!;
    if (!ok[a] || !ok[b] || !ok[c]) continue;
    if (mesh.materials[mesh.mat[t]!]!.kind === Kind.Emissive) continue;
    fillTri(mask, w, h, sx[a]!, sy[a]!, sx[b]!, sy[b]!, sx[c]!, sy[c]!, strength);
  }
}

function fillTri(mask: Uint8Array, w: number, h: number, x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, v: number): void {
  const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
  if (Math.abs(area) < 1e-9) return;
  const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2))), maxX = Math.min(w - 1, Math.ceil(Math.max(x0, x1, x2)));
  const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2))), maxY = Math.min(h - 1, Math.ceil(Math.max(y0, y1, y2)));
  for (let y = minY; y <= maxY; y++) {
    const py = y + 0.5;
    for (let x = minX; x <= maxX; x++) {
      const px = x + 0.5;
      const e0 = (x2 - x1) * (py - y1) - (y2 - y1) * (px - x1);
      const e1 = (x0 - x2) * (py - y2) - (y0 - y2) * (px - x2);
      const e2 = (x1 - x0) * (py - y0) - (y1 - y0) * (px - x0);
      if (area > 0 ? e0 < 0 || e1 < 0 || e2 < 0 : e0 > 0 || e1 > 0 || e2 > 0) continue;
      const i = y * w + x;
      if (mask[i]! < v) mask[i] = v;
    }
  }
}

/** A box blur of `r` pixels, twice (close to a gaussian): soft shadow edges. */
export function blurMask(mask: Uint8Array, w: number, h: number, r: number): void {
  if (r < 1) return;
  const n = 2 * r + 1;
  const line = new Float32Array(Math.max(w, h) + 2 * r + 2);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++) {
      const row = y * w;
      // The row with its ends repeated r times, then a running sum.
      for (let x = 0; x < r; x++) {
        line[x] = mask[row]!;
        line[r + w + x] = mask[row + w - 1]!;
      }
      for (let x = 0; x < w; x++) line[r + x] = mask[row + x]!;
      let acc = 0;
      for (let x = 0; x < n; x++) acc += line[x]!;
      for (let x = 0; x < w; x++) {
        mask[row + x] = acc / n;
        acc += line[x + n]! - line[x]!;
      }
    }
    for (let x = 0; x < w; x++) {
      for (let y = 0; y < r; y++) {
        line[y] = mask[x]!;
        line[r + h + y] = mask[(h - 1) * w + x]!;
      }
      for (let y = 0; y < h; y++) line[r + y] = mask[y * w + x]!;
      let acc = 0;
      for (let y = 0; y < n; y++) acc += line[y]!;
      for (let y = 0; y < h; y++) {
        mask[y * w + x] = acc / n;
        acc += line[y + n]! - line[y]!;
      }
    }
  }
}

/**
 * Halves a picture drawn `ss` times bigger (box filter, colour weighted by
 * coverage): the smooth edges of supersampling.
 */
export function downsample(src: Uint8ClampedArray, w: number, h: number, ss: number): Uint8ClampedArray {
  const ow = Math.floor(w / ss), oh = Math.floor(h / ss);
  const out = new Uint8ClampedArray(ow * oh * 4);
  const n = ss * ss;
  for (let y = 0; y < oh; y++) {
    for (let x = 0; x < ow; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let j = 0; j < ss; j++) {
        let o = ((y * ss + j) * w + x * ss) * 4;
        for (let i = 0; i < ss; i++, o += 4) {
          const al = src[o + 3]!;
          r += src[o]! * al;
          g += src[o + 1]! * al;
          b += src[o + 2]! * al;
          a += al;
        }
      }
      const q = (y * ow + x) * 4;
      if (a > 0) {
        out[q] = r / a;
        out[q + 1] = g / a;
        out[q + 2] = b / a;
        out[q + 3] = a / n;
      }
    }
  }
  return out;
}
