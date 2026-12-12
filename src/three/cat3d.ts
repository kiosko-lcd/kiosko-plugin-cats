/**
 * The cats in 3D: the same cats as the 2D room (each session its coat, its
 * agent's collar, the same poses and gestures), built from rounded shapes
 * like a vinyl toy and lit by the room.
 *
 * Local units are the 2D drawing's: the origin on the floor under the cat,
 * Y up (the 2D y down, turned), a sitting cat about 310 tall and its head's
 * top at 258, so the hats, ties and bubbles the 2D scene puts on top land
 * where they should. Front cats look at the camera (towards -Z); the ones at
 * their laptops look away (towards +Z).
 */
import { hex, type RGB } from '@loksly/lcd-canvas-kit';
import type { Pose as GesturePose } from '../cat.ts';
import type { Coat } from '../paint.ts';
import { Kind, type Material, MeshBuilder, type Texture, type V3 } from './raster.ts';
import { IDENTITY, type Place, apply, bezier3, box, compose, cone, ellipsoid, place, scaled, solid, torus, tube } from './shapes.ts';

const c01 = (c: RGB): V3 => [c[0] / 255, c[1] / 255, c[2] / 255];
const mixv = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const rgb = (h: string): V3 => c01(hex(h));

/** What one cat looks like: its coat, its collar and how its eyes are. */
export interface CatLook {
  coat: Coat;
  collar: string;
  /** Pupil radius, 0..1 of the iris: wide when it asks, huge after midnight. */
  pupil: number;
  /** Seed of the grain and the small differences. */
  seed: number;
  /** Ears back, puffed tail, narrow pupils. */
  angry?: boolean;
}

/** A cat in 3D: its mesh and the whiskers, drawn afterwards as lines. */
export interface Built {
  mb: MeshBuilder;
  /** Whisker segments in world units, with how thick and how white. */
  lines: { a: V3; b: V3; w: number; color: string }[];
}

/** The materials of one coat, made once per cat. */
interface Mats {
  fur: Material;
  cream: Material;
  pink: Material;
  nose: Material;
  dark: Material;
  eye: Material;
  collar: Material;
  bell: Material;
  innerEar: Material;
}

function mats(look: CatLook, lid: number): Mats {
  const k = look.coat;
  const iris = k.eye.map(([t, col]) => [t, ...c01(hex(col))] as [number, number, number, number]);
  return {
    fur: { kind: Kind.Fur, stripe: c01(k.stripe), stripeK: k.stripeK },
    cream: { kind: Kind.Fur, stripeK: 0 },
    pink: { kind: Kind.Plain, gloss: 0.15 },
    nose: { kind: Kind.Plain, gloss: 0.6 },
    dark: { kind: Kind.Plain, gloss: 0.3 },
    eye: { kind: Kind.Eye, iris, pupil: look.angry ? 0.12 : look.pupil, lid, lidColor: c01(k.fur.mid) },
    collar: { kind: Kind.Plain, gloss: 0.25 },
    bell: { kind: Kind.Plain, gloss: 1 },
    innerEar: { kind: Kind.Plain, twoSided: true },
  };
}

/** Fur colour of a vertex: lighter on top, deeper underneath, the stripes' coordinates in its attributes. */
function furPaint(coat: Coat, seed: number, along: (l: V3) => number, stripe: (l: V3, n: V3) => number) {
  const dark = c01(coat.fur.dark), mid = c01(coat.fur.mid), light = c01(coat.fur.light);
  return (l: V3, n: V3) => {
    const up = n[1];
    const c = up > 0 ? mixv(mid, light, up * 0.45) : mixv(mid, dark, -up * 0.35);
    return { c, a: [along(l), l[0] + l[2], stripe(l, n), seed % 97] as [number, number, number, number] };
  };
}

const creamPaint = (coat: Coat) => {
  const mid = c01(coat.cream.mid), light = c01(coat.cream.light), dark = c01(coat.cream.dark);
  return (_l: V3, n: V3) => ({ c: n[1] > 0 ? mixv(mid, light, n[1] * 0.6) : mixv(mid, dark, -n[1] * 0.5), a: [0, 0, 0, 0] as [number, number, number, number] });
};

/** Eye coordinates: across the eye's face, -1..1, y down. */
const eyePaint = (rx: number, ry: number) => (l: V3) => ({ c: [1, 1, 1] as V3, a: [l[0] / rx, -l[1] / ry, 0, 0] as [number, number, number, number] });

export interface Gesture3 extends GesturePose {
  /** Breathing or stretching: the body a little taller. */
  breath?: number;
  /** The head lifted off the neck (detached HEAD), units. */
  headLift?: number;
  /** Leaning forward into the laptop, units. */
  lean?: number;
}

// ---------- The head ----------
/**
 * A head looking at -Z, centred at `at`. `face`: false from behind (no eyes,
 * no muzzle). `sleepy`: eyes shut in a curve.
 */
function head(mb: MeshBuilder, lines: Built['lines'], at: Place, look: CatLook, M: Mats, g: Gesture3, face: boolean, s = 1, tag = false): void {
  const coat = look.coat;
  const part = (name: string) => mb.part(tag ? name : '');
  const fur = furPaint(coat, look.seed, (l) => l[0] * 1.4, (l) => (l[1] > 30 * s ? 1 : 0.15));
  ellipsoid(mb, at, 100 * s, 80 * s, 84 * s, M.fur, fur, 30);
  // Cheek fluff, wider than the skull: the round face of a cat.
  for (const sx of [-1, 1]) ellipsoid(mb, compose(at, place([sx * 60 * s, -24 * s, -16 * s], 0, 0, sx * 0.3)), 50 * s, 40 * s, 48 * s, M.fur, fur, 18);
  // Ears, a little apart and turned out; the right one twitches.
  for (const sx of [-1, 1]) {
    part(sx > 0 ? 'earR' : '');
    const twitch = sx > 0 ? (g.ear ?? 0) * 0.45 : 0;
    const roll = -sx * (look.angry ? 0.95 : 0.42) - sx * twitch;
    const ear = compose(at, place([sx * 54 * s, 46 * s, 6 * s], sx * 0.15, look.angry ? -0.5 : -0.08, roll));
    cone(mb, ear, 36 * s, 14 * s, 74 * s, M.fur, fur, 14);
    if (face) cone(mb, compose(ear, place([0, 6 * s, -9 * s])), 23 * s, 4 * s, 52 * s, M.innerEar, solid(rgb('#F2A6B4')), 10, 0.1);
  }
  part('');
  if (!face) return;
  const cream = creamPaint(coat);
  // Muzzle: two puffs and a chin.
  for (const sx of [-1, 1]) ellipsoid(mb, compose(at, place([sx * 17 * s, -48 * s, -74 * s])), 25 * s, 19 * s, 18 * s, M.cream, cream, 14);
  ellipsoid(mb, compose(at, place([0, -62 * s, -66 * s])), 17 * s, 12 * s, 14 * s, M.cream, cream, 12);
  // The yawn: a mouth that opens under the nose.
  const yawn = g.yawn ?? 0;
  part('mouth');
  if (yawn > 0) {
    ellipsoid(mb, compose(at, place([0, -62 * s, -78 * s])), 20 * yawn * s + 4, 26 * yawn * s + 3, 8 * s, M.dark, solid(rgb('#5A1E28')), 14);
    ellipsoid(mb, compose(at, place([0, -76 * s, -82 * s])), 12 * yawn * s + 2, 8 * yawn * s + 1, 5 * s, M.pink, solid(rgb('#E8788A')), 10);
  }
  part('');
  // Nose: a small pink cushion.
  ellipsoid(mb, compose(at, place([0, -34 * s, -86 * s], 0, -0.3)), 11 * s, 8 * s, 7 * s, M.nose, solid(rgb('#E0708A')), 12);
  // Eyes: big, glossy and a little bulging.
  const lid = Math.max(g.lid ?? 0, yawn * 0.8);
  const eyeM = lid > 0 ? { ...M.eye, lid } : M.eye;
  part('eyes');
  for (const sx of [-1, 1]) {
    const e = compose(at, place([sx * 38 * s, 4 * s, -70 * s], sx * 0.28));
    ellipsoid(mb, e, 27 * s, 30 * s, 14 * s, eyeM, eyePaint(27 * s, 30 * s), 22);
  }
  part('');
  // Whiskers, three a side, fanning out from the muzzle.
  for (const sx of [-1, 1]) {
    for (const [dy, ey] of [[4, 18], [-2, 0], [-8, -16]] as const) {
      lines.push({ a: apply(at, [sx * 36 * s, (-48 + dy) * s, -82 * s]), b: apply(at, [sx * 150 * s, (-48 + dy + ey) * s, -60 * s]), w: 1.6 * s, color: 'rgba(255,255,255,0.8)' });
    }
  }
}

// ---------- Poses ----------
/** Sitting and looking at you: the one that waits, the one with the sign. */
function sittingFront(mb: MeshBuilder, lines: Built['lines'], root: Place, look: CatLook, g: Gesture3, tag = true): void {
  const M = mats(look, 0);
  const coat = look.coat;
  const b = 1 + (g.breath ?? 0);
  const fur = furPaint(coat, look.seed, (l) => l[1], (_l, n) => Math.max(0, 0.35 + n[2] * 0.9 + Math.abs(n[0]) * 0.4));
  const cream = creamPaint(coat);
  const R = (p: Place) => compose(root, p);
  // Tail first, curled round the right side on the floor.
  const sw = (g.swing ?? 0) * 0.5;
  const tailPts = bezier3([[40, 14, 40], [120 + sw * 40, 14, 30], [150 + sw * 80, 70 + sw * 30, -20], [110 + sw * 90, 125, -40 + sw * 30]], 14);
  mb.part(tag ? 'tail' : '');
  tube(mb, R(IDENTITY), tailPts, (t) => (look.angry ? 22 : 15) * (1 - t * 0.35), M.fur, (t, l, n) => ({ ...fur(l, n), a: [t * 300, 0, 0.9, look.seed % 97] }));
  mb.part('');
  // Body: a pear, with the haunches out to the sides.
  ellipsoid(mb, R(place([0, 98 * b, 12])), 80, 102 * b, 74, M.fur, fur, 30);
  for (const sx of [-1, 1]) ellipsoid(mb, R(place([sx * 52, 46, 24], sx * 0.25)), 50, 46, 62, M.fur, fur, 20);
  // Chest: the cream bib.
  ellipsoid(mb, R(place([0, 112 * b, -38])), 50, 64 * b, 38, M.cream, cream, 20);
  // Front legs and paws.
  for (const sx of [-1, 1]) {
    tube(mb, R(IDENTITY), [[sx * 28, 110 * b, -36], [sx * 26, 60, -48], [sx * 24, 18, -54]], () => 17, M.fur, (t, l, n) => ({ ...fur(l, n), a: [l[1], 0, 0.6, look.seed % 97] }), 12);
    ellipsoid(mb, R(place([sx * 24, 12, -62])), 22, 13, 26, M.cream, cream, 14);
  }
  // Collar and bell.
  // Round the neck, under the chin and over the bib: the colour of the agent, as in 2D.
  torus(mb, R(place([0, 146 * b, -12], 0, -0.22)), 72, 10, M.collar, solid(rgb(look.collar)), 32, 8, 68);
  ellipsoid(mb, R(place([0, 122 * b, -92])), 13, 13, 13, M.bell, solid(rgb('#E8B931')), 12);
  const h = R(place([0, 198 * b + (g.headLift ?? 0), -22], 0, 0, look.angry ? 0 : 0.04));
  head(mb, lines, h, look, M, g, true, 1, tag);
}

/** From behind, at the laptop: the one working. */
function sittingBack(mb: MeshBuilder, lines: Built['lines'], root: Place, look: CatLook, g: Gesture3, tag = true): void {
  const M = mats(look, 0);
  const coat = look.coat;
  const b = 1 + (g.breath ?? 0);
  const fur = furPaint(coat, look.seed, (l) => l[1], () => 1);
  const R = (p: Place) => compose(root, p);
  const sw = (g.swing ?? 0) * 0.35;
  // Tail along the floor towards the camera, its tip curling up.
  const tailPts = bezier3([[40, 14, -40], [125 + sw * 50, 12, -50], [150 + sw * 70, 30, -110], [110 + sw * 60, 60, -140]], 14);
  mb.part(tag ? 'tail' : '');
  tube(mb, R(IDENTITY), tailPts, (t) => 15 * (1 - t * 0.35), M.fur, (t, l, n) => ({ ...fur(l, n), a: [t * 300, 0, 0.9, look.seed % 97] }));
  mb.part('');
  const lean = g.lean ?? 0;
  ellipsoid(mb, R(place([0, 98 * b, 0 + lean * 0.4], 0, lean * 0.004)), 82, 102 * b, 74, M.fur, fur, 30);
  for (const sx of [-1, 1]) ellipsoid(mb, R(place([sx * 52, 46, -18], -sx * 0.25)), 50, 46, 60, M.fur, fur, 20);
  torus(mb, R(place([0, 146 * b, 4 + lean * 0.6], 0, 0.2)), 72, 10, M.collar, solid(rgb(look.collar)), 32, 8, 68);
  // The head turned away, a little down to the screen.
  const h = R(place([0, 198 * b + (g.headLift ?? 0), 16 + lean], Math.PI, -0.1));
  head(mb, lines, h, look, M, g, false, 1, tag);
}

/** Curled up asleep, on its cushion. */
function sleeping(mb: MeshBuilder, lines: Built['lines'], root: Place, look: CatLook, cushion: boolean, g: Gesture3): void {
  const M = mats(look, 1);
  const coat = look.coat;
  const b = 1 + (g.breath ?? 0) * 1.4;
  const fur = furPaint(coat, look.seed, (l) => l[0], (_l, n) => Math.max(0, n[1] + 0.3));
  const R = (p: Place) => compose(root, p);
  const y0 = cushion ? 34 : 0;
  if (cushion) {
    ellipsoid(mb, R(place([0, 20, 0])), 168, 22, 112, { kind: Kind.Plain, gloss: 0.1 }, (_l, n) => ({ c: mixv(rgb('#8E2F2C'), rgb('#D8605A'), Math.max(0, n[1])) }), 28);
    torus(mb, R(place([0, 22, 0])), 160, 4, { kind: Kind.Plain, gloss: 0.3 }, solid(rgb('#F2C94C')), 40, 6, 104);
  }
  // The body, a loaf breathing slowly.
  ellipsoid(mb, R(place([14, y0 + 48 * b, 4])), 116, 50 * b, 84, M.fur, fur, 30);
  // Tail round the front.
  const tail = bezier3([[110, y0 + 30, 30], [140, y0 + 16, -60], [40, y0 + 14, -104], [-50, y0 + 16, -84]], 16);
  tube(mb, R(IDENTITY), tail, (t) => 16 * (1 - t * 0.3), M.fur, (t, l, n) => ({ ...fur(l, n), a: [t * 300, 0, 0.9, look.seed % 97] }));
  // The head resting on the front paws, eyes shut.
  const h = R(place([-78, y0 + 56, -46], -0.35, 0.15, 0.12));
  const small: CatLook = { ...look };
  head(mb, lines, h, small, M, { lid: 1 }, true, 0.52);
  for (const sx of [-1, 1]) ellipsoid(mb, R(place([-60 + sx * 26, y0 + 14, -92])), 22, 13, 24, M.cream, creamPaint(coat), 12);
}

// ---------- Boxes ----------
export interface BoxText {
  /** "FRAGILE" in the panel's language, as a texture made by the caller. */
  label?: Texture;
  /** The big question mark of Schrödinger's box. */
  question?: Texture;
}

const CARD: Material = { kind: Kind.Plain, gloss: 0.05 };
const cardPaint = (l: V3, n: V3) => ({ c: mixv(rgb('#A87838'), rgb('#D8A966'), 0.5 + n[1] * 0.3 + (l[0] > 100 ? -0.2 : 0)) });

/** An open cardboard box, its flaps out: walls of `w`×`h`×`d` (half sizes, `h` full height). */
function openBox(mb: MeshBuilder, root: Place, hw: number, h: number, hd: number, text: BoxText): void {
  const R = (p: Place) => compose(root, p);
  const t = 5;
  // Walls; the front one carries the label.
  const front: Material = text.label ? { kind: Kind.Texture, tex: text.label } : CARD;
  box(mb, R(place([0, h / 2, -hd])), hw, h / 2, t, [CARD, CARD, CARD, CARD, CARD, front], (l, n, f) => (f === 5 && text.label ? { c: [1, 1, 1], a: [(l[0] + hw) / (2 * hw), (h / 2 - l[1]) / h, 0, 0] } : cardPaint(l, n)));
  box(mb, R(place([0, h / 2, hd])), hw, h / 2, t, CARD, cardPaint);
  for (const sx of [-1, 1]) box(mb, R(place([sx * hw, h / 2, 0])), t, h / 2, hd, CARD, cardPaint);
  box(mb, R(place([0, 3, 0])), hw, 3, hd, CARD, cardPaint);
  // Flaps, open to the sides and to the back.
  for (const sx of [-1, 1]) box(mb, R(place([sx * (hw + 30), h + 24, 0], 0, 0, -sx * 0.85)), 42, 3, hd * 0.95, CARD, cardPaint);
  box(mb, R(place([0, h + 26, hd + 30], 0, 0.85)), hw * 0.95, 3, 40, CARD, cardPaint);
}

/** A box with a sleeping cat inside ("if it fits, it sleeps"), or the Halloween ghost. */
function boxSleeper(mb: MeshBuilder, lines: Built['lines'], root: Place, look: CatLook, text: BoxText, g: Gesture3, ghost?: { rise: number; sway: number }): void {
  openBox(mb, root, 150, 130, 95, text);
  if (ghost) {
    // A sheet with two holes, peeking out, rising for the "boo".
    const R = compose(root, place([ghost.sway * 14, 60 + ghost.rise * 70, 0], 0, 0, ghost.sway * 0.06));
    const sheet: Material = { kind: Kind.Plain, gloss: 0.05 };
    ellipsoid(mb, compose(R, place([0, 110, 0])), 104, 130, 80, sheet, (_l, n) => ({ c: mixv(rgb('#B8C0D0'), rgb('#FFFFFF'), 0.5 + n[1] * 0.5) }), 26);
    for (const sx of [-1, 1]) {
      ellipsoid(mb, compose(R, place([sx * 34, 150, -76])), 17, 21, 8, M0.dark, solid(rgb('#141018')), 12);
      ellipsoid(mb, compose(R, place([sx * 34 + 3, 152, -82])), 6, 11, 3, { kind: Kind.Emissive }, solid(rgb('#BEE678')), 8);
    }
    ellipsoid(mb, compose(R, place([0, 106, -80])), 12, 9 + ghost.rise * 7, 6, M0.dark, solid(rgb('#141018')), 10);
    return;
  }
  sleeping(mb, lines, scaled(compose(root, place([6, 92, 14])), 0.86), look, false, g);
}

const M0 = { dark: { kind: Kind.Plain, gloss: 0.3 } as Material };

/** Alive or dead? A closed box; two eyes glow in the handle hole. `lid` closes them. */
function schrodingerBox(mb: MeshBuilder, root: Place, text: BoxText, lid: number): void {
  const R = (p: Place) => compose(root, p);
  const front: Material = text.question ? { kind: Kind.Texture, tex: text.question } : CARD;
  box(mb, R(place([10, 82, 0])), 115, 82, 90, [CARD, CARD, CARD, CARD, CARD, front], (l, n, f) => (f === 5 && text.question ? { c: [1, 1, 1], a: [(l[0] + 115) / 230, (82 - l[1]) / 164, 0, 0] } : cardPaint(l, n)));
  // Tape across the lid.
  box(mb, R(place([10, 165, 0])), 14, 1.5, 91, { kind: Kind.Plain, gloss: 0.4 }, solid(rgb('#D2BE8C')));
  // The handle hole: dark, with the eyes in it.
  box(mb, R(place([0, 98, -91])), 44, 13, 1, M0.dark, solid(rgb('#1A1008')));
  const open = 1 - Math.min(1, lid);
  for (const ex of [-18, 18]) {
    if (open > 0.05) ellipsoid(mb, R(place([ex, 98, -93])), 10, 1 + 8 * open, 2, { kind: Kind.Emissive }, solid(rgb('#F2C94C')), 12);
  }
}

// ---------- Laptop ----------
const METAL: Material = { kind: Kind.Plain, gloss: 0.5 };
const SCREEN: Material = { kind: Kind.Emissive };
const DESK: Material = { kind: Kind.Plain, gloss: 0.15 };

/** A low desk with a laptop on it, its screen towards -Z... no: towards the cat, who looks at +Z. */
export function laptopDesk(mb: MeshBuilder, root: Place, halfW: number): void {
  const R = (p: Place) => compose(root, p);
  // The desk: a top and four legs, its top at 74.
  box(mb, R(place([0, 70, 150])), halfW + 25, 6, 70, DESK, (_l, n) => ({ c: mixv(rgb('#4A3424'), rgb('#7A5A3C'), 0.5 + n[1] * 0.4) }));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(mb, R(place([sx * (halfW + 10), 32, 150 + sz * 55])), 6, 32, 6, DESK, solid(rgb('#3A2A1C')));
  // The base and the keys.
  box(mb, R(place([0, 81, 150])), halfW, 5, 60, METAL, solid(rgb('#9AA3AE')));
  // The lid, open and leaning back, the screen on the cat's side.
  const lidAt = R(place([0, 86, 205], 0, -0.18));
  box(mb, compose(lidAt, place([0, 85, 0])), halfW, 85, 4, [METAL, METAL, METAL, METAL, METAL, SCREEN], (_l, _n, f) => (f === 5 ? { c: rgb('#7FB8F0') } : { c: rgb('#9AA3AE') }));
  // The fruit-less logo, on the back where you see it.
  ellipsoid(mb, compose(lidAt, place([halfW * 0.0, 95, 5])), 14, 14, 2, { kind: Kind.Emissive }, solid(rgb('#E0663A')), 12);
}

// ---------- Pairs ----------
/** Two working on the same thing: one laptop, tails in a heart, a heart above. */
function pairHeart(mb: MeshBuilder, lines: Built['lines'], root: Place, a: CatLook, b: CatLook, g: Gesture3): void {
  laptopDesk(mb, root, 250);
  for (const [look, sx] of [[a, -1], [b, 1]] as const) {
    const at = compose(root, place([sx * 98, 0, 0]));
    const M = mats(look, 0);
    const fur = furPaint(look.coat, look.seed, (l) => l[1], () => 1);
    ellipsoid(mb, compose(at, place([0, 98, 0])), 78, 100, 72, M.fur, fur, 28);
    torus(mb, compose(at, place([0, 146, 4], 0, 0.2)), 70, 10, M.collar, solid(rgb(look.collar)), 30, 8, 66);
    head(mb, lines, compose(at, place([0, 198, 16], Math.PI, -0.1)), look, M, sx > 0 ? g : {}, false, 1, sx > 0);
    // Half a heart each, on the floor in front of them.
    const pts: V3[] = [];
    for (let i = 0; i <= 24; i++) {
      const t = 0.35 + (i / 24) * (Math.PI - 0.35);
      const hx = 16 * Math.sin(t) ** 3, hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      pts.push([sx * hx * 7.5 - sx * 98, 12, -40 - hy * 5]);
    }
    tube(mb, at, pts, () => 13, M.fur, (t, l, n) => ({ ...fur(l, n), a: [t * 300, 0, 0.9, look.seed % 97] }), 10);
  }
  // The heart above them.
  const H = compose(root, place([0, 300, 0]));
  const pinkM: Material = { kind: Kind.Plain, gloss: 0.6 };
  for (const sx of [-1, 1]) ellipsoid(mb, compose(H, place([sx * 15, 6, 0])), 20, 20, 14, pinkM, solid(rgb('#FF6B8A')), 16);
  cone(mb, compose(H, place([0, 4, 0], 0, 0, Math.PI)), 34, 14, 34, pinkM, solid(rgb('#FF6B8A')), 16, 0.3);
}

// ---------- Entry ----------
export type Pose3 = 'cartel' | 'sentado' | 'portatil' | 'dormido' | 'caja' | 'schrodinger' | 'corazon' | 'amasa' | 'bufido' | 'carrera';

export interface CatSpec {
  pose: Pose3;
  looks: CatLook[];
  gesture?: Gesture3;
  /** 'soloPortatil' (the laptop alone), 'sinPortatil' (the cat alone), 'buu:rise:sway' (the ghost), '' as at rest. */
  variant?: string;
  /** The Halloween ghost instead of the sleeper. */
  ghost?: boolean;
  text?: BoxText;
  /** Of the runner: stretched (1) or gathered (0). */
  stretch?: number;
}

/** The mesh of a cat (or a pair, or a box) placed at `root`. */
export function buildCat(spec: CatSpec, root: Place): Built {
  const mb = new MeshBuilder();
  const lines: Built['lines'] = [];
  const g = spec.gesture ?? {};
  const [a, b] = spec.looks;
  const variant = spec.variant ?? '';
  switch (spec.pose) {
    case 'cartel':
    case 'sentado':
      sittingFront(mb, lines, root, a!, g);
      break;
    case 'portatil':
      if (variant !== 'sinPortatil') laptopDesk(mb, root, 165);
      if (variant !== 'soloPortatil') sittingBack(mb, lines, root, a!, g);
      break;
    case 'dormido':
      sleeping(mb, lines, root, a!, true, g);
      break;
    case 'caja': {
      const buu = /^buu:(-?[\d.]+):(-?[\d.]+)$/.exec(variant);
      boxSleeper(mb, lines, root, a!, spec.text ?? {}, g, buu ? { rise: Number(buu[1]), sway: Number(buu[2]) } : spec.ghost ? { rise: 0, sway: 0 } : undefined);
      break;
    }
    case 'schrodinger':
      schrodingerBox(mb, root, spec.text ?? {}, g.lid ?? 0);
      break;
    case 'corazon':
      pairHeart(mb, lines, root, a!, b ?? a!, g);
      break;
    case 'amasa':
      // The one working at its laptop, and the one waiting kneading its back.
      laptopDesk(mb, root, 165);
      sittingBack(mb, lines, root, a!, {}, false);
      sittingFront(mb, lines, compose(root, place([190, 0, -30], -0.5)), b ?? a!, g);
      break;
    case 'bufido':
      // Two stepping on one file: face to face, bristling.
      sittingFront(mb, lines, compose(root, place([-150, 0, 0], -0.7)), { ...a!, angry: true }, {}, false);
      sittingFront(mb, lines, compose(root, place([150, 0, 0], 0.7)), { ...(b ?? a!), angry: true }, {}, false);
      break;
    case 'carrera':
      runner(mb, lines, root, a!, spec.stretch ?? 1);
      break;
  }
  return { mb, lines };
}

/** The mad dash: the cat on all fours, stretched or gathered, going right. */
function runner(mb: MeshBuilder, lines: Built['lines'], root: Place, look: CatLook, stretch: number): void {
  const M = mats(look, 0);
  const fur = furPaint(look.coat, look.seed, (l) => l[0], (_l, n) => Math.max(0, n[1] + 0.4));
  const R = (p: Place) => compose(root, p);
  const len = stretch ? 1.25 : 0.85;
  ellipsoid(mb, R(place([0, 105, 0])), 120 * len, 52, 56, M.fur, fur, 26);
  for (const [sx, sz] of [[1, -1], [1, 1], [-1, -1], [-1, 1]] as const) {
    const reach = stretch ? sx * 60 : -sx * 20;
    tube(mb, R(IDENTITY), [[sx * 80 * len, 100, sz * 30], [sx * 90 * len + reach * 0.5, 50, sz * 32], [sx * 90 * len + reach, 12, sz * 32]], () => 15, M.fur, (t, l, n) => ({ ...fur(l, n), a: [l[1], 0, 0.5, 1] }), 10);
  }
  tube(mb, R(IDENTITY), bezier3([[-120 * len, 120, 0], [-180 * len, 150, 0], [-230 * len, 190, 0], [-260 * len, 180, 0]], 10), (t) => 14 * (1 - t * 0.3), M.fur, (t, l, n) => ({ ...fur(l, n), a: [t * 300, 0, 0.9, 1] }));
  torus(mb, R(place([105 * len, 140, 0], 0, 0, 1.2)), 40, 6, M.collar, solid(rgb(look.collar)), 24, 8, 44);
  head(mb, lines, R(place([150 * len, 170, -10], -1.25)), look, M, {}, true, 0.8);
}
