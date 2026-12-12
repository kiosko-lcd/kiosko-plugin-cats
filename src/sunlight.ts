/**
 * The light that comes in through the window of the 3D room: where the sun
 * (or the full moon) is, what colour and how strong its light is with the
 * weather, and the patch it throws on the floor with the shape of the
 * window and its bars.
 *
 * The sun's position is NOAA's (the same equations as the sunrise and
 * sunset of @loksly/weather-astro, which has no position yet): a fraction
 * of a degree at mid latitudes, plenty for a patch of light on a floor.
 * Without a place, a sun that rises in the east at sunrise, crosses the
 * south at noon 50° high and sets in the west.
 *
 * Nothing here paints: scene3d.ts draws the patch into the room it keeps,
 * and lights the cats that sit in it.
 */
import { moonPhase } from '@loksly/weather-astro';
import { GLASS, WINDOW, type RoomName, type Sky } from './room.ts';

const RAD = Math.PI / 180;

/** Where the sun is: degrees above the horizon, and compass bearing (0 north, 90 east). */
export interface SunPos {
  alt: number;
  az: number;
}

/** The sun's position at an instant from a place (NOAA's solar position). */
export function sunPosition(now: number, lat: number, lon: number): SunPos {
  const d = new Date(now);
  const start = Date.UTC(d.getUTCFullYear(), 0, 1);
  const day = Math.floor((now - start) / 86_400_000);
  const hourUtc = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
  const g = ((2 * Math.PI) / 365) * (day + (hourUtc - 12) / 24);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  // True solar time, minutes; the hour angle, 0 at solar noon.
  const tst = hourUtc * 60 + eq + 4 * lon;
  const ha = (tst / 4 - 180) * RAD;
  const la = lat * RAD;
  const sinAlt = Math.sin(la) * Math.sin(decl) + Math.cos(la) * Math.cos(decl) * Math.cos(ha);
  const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
  const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(la) - Math.tan(decl) * Math.cos(la)) / RAD + 180;
  return { alt: alt / RAD, az: ((az % 360) + 360) % 360 };
}

/** Without a place: up at sunrise in the east, 50° in the south at noon, down at sunset in the west. */
export function sunByHour(hour: number, rise = 7.4, set = 20.2): SunPos {
  const t = (hour - rise) / (set - rise);
  return { alt: 50 * Math.sin(Math.PI * t), az: 90 + 180 * t };
}

/** Where the window looks out to. `auto`: the equator's side (south in the north, north in the south). */
export const FACINGS = ['auto', 'n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const;
export type Facing = (typeof FACINGS)[number];
const BEARING: Record<Exclude<Facing, 'auto'>, number> = { n: 0, ne: 45, e: 90, se: 135, s: 180, sw: 225, w: 270, nw: 315 };
export const bearingOf = (f: Facing, lat: number | undefined): number => (f === 'auto' ? ((lat ?? 1) < 0 ? 0 : 180) : BEARING[f]);

/** The place the room is in, and where its window looks. */
export interface WindowPlace {
  lat?: number;
  lon?: number;
  facing: Facing;
}

/** How much direct light the weather lets through (WMO code), and how diffuse it is (0 sharp, 1 a glow). */
export function cloudOf(code: number): { k: number; soft: number } {
  if (code <= 0) return { k: 1, soft: 0 };
  if (code === 1) return { k: 0.85, soft: 0.1 };
  if (code === 2) return { k: 0.6, soft: 0.3 };
  if (code === 3) return { k: 0.3, soft: 1 };
  if (code === 45 || code === 48) return { k: 0.18, soft: 1 };
  if (code >= 95) return { k: 0.06, soft: 1 };
  if (code >= 71 && code <= 77) return { k: 0.16, soft: 1 };
  return { k: 0.1, soft: 1 };
}

export type V3 = [number, number, number];

/** The light coming in: towards where it comes from (world, unit), its colour, strength 0..1 and softness 0..1. */
export interface Beam {
  /** Unit vector towards the sun (or moon) in the room's world: x right, y up, z towards the window. */
  toward: V3;
  color: V3;
  strength: number;
  soft: number;
  moon: boolean;
  /** Changes when the patch would change visibly: 2° of the sun, a step of strength. */
  key: string;
  /** Changes when the cats' light would: coarser. */
  catKey: string;
}

/** How the patch is made readable in the painted room (see `through`). */
export const READABLE = { slant: 0.55, stretch: 2.2, minAlt: 10 } as const;
const norm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Warm and soft at sunrise and sunset, white at noon. */
export function sunColor(alt: number): V3 {
  const low: V3 = [1, 0.6, 0.32], mid: V3 = [1, 0.84, 0.62], high: V3 = [1, 0.97, 0.9];
  return alt < 15 ? lerp3(low, mid, clamp01(alt / 15)) : lerp3(mid, high, clamp01((alt - 15) / 25));
}

/**
 * The light through a window looking towards `bearing` from a body at
 * `pos`, or null if it is behind the wall or below the horizon. Quantized:
 * the same light for the same few degrees.
 */
function through(pos: SunPos, bearing: number, color: V3, strength: number, soft: number, moon: boolean): Beam | null {
  const alt = Math.round(pos.alt / 2) * 2, az = Math.round(pos.az / 2) * 2;
  if (alt < 1) return null;
  // The bearing relative to the window: positive, to the right of someone looking out.
  const d = ((((az - bearing) % 360) + 540) % 360) - 180;
  if (Math.abs(d) > 84) return null;
  // The painted room is deep and its window high and small: the true rays would leave a sliver by the wall,
  // or run off the side. The patch keeps the true order (long and slanting in the morning and evening, short
  // at noon, longer in winter) in a readable form: the slant halved, the length stretched (see `READABLE`).
  const h = Math.max(alt, READABLE.minAlt) * RAD, dd = d * READABLE.slant * RAD;
  const toward = norm([Math.sin(dd) * Math.cos(h), Math.sin(h) / READABLE.stretch, Math.cos(dd) * Math.cos(h)]);
  // Grazing the glass, little comes in.
  const s = Math.round(strength * smooth(84, 60, Math.abs(d)) * 20) / 20;
  if (s < 0.03) return null;
  const c = color.map((x) => Math.round(x * 20) / 20) as V3;
  return {
    toward, color: c, strength: s, soft, moon,
    key: `${moon ? 'm' : 's'}${alt},${Math.round(d / 2) * 2},${s},${soft},${c.join(',')}`,
    catKey: `${moon ? 'm' : 's'}${Math.round(alt / 6) * 6},${Math.round(d / 6) * 6},${Math.round(s * 5) / 5},${c.join(',')}`,
  };
}

/** The light that comes in through the window now, if any. */
export function beamFor(sky: Sky, place: WindowPlace): Beam | null {
  const bearing = bearingOf(place.facing, place.lat);
  const at = (now: number): SunPos => (place.lat !== undefined && place.lon !== undefined ? sunPosition(now, place.lat, place.lon) : sunByHour(sky.hour + (now - sky.now) / 3_600_000, sky.rise, sky.set));
  const { k, soft } = cloudOf(sky.code);
  const sun = at(sky.now);
  if (sun.alt > 0) {
    // Faint just over the horizon, full from a few degrees up.
    return through(sun, bearing, sunColor(sun.alt), k * smooth(0, 6, sun.alt) * (0.7 + 0.3 * Math.sin(sun.alt * RAD)), soft, false);
  }
  if (sun.alt > -8) return null;
  // At night, the moon: near full it is opposite the sun, where the sun will be in twelve hours; as strong as its phase. Only with a clear sky.
  if (sky.code >= 3) return null;
  const moon = at(sky.now + 12 * 3_600_000);
  const lit = moonPhase(sky.now).illumination;
  if (lit < 0.5) return null;
  return through(moon, bearing, [0.66, 0.76, 1], 0.45 * lit * k, Math.max(soft, 0.3), true);
}

// ---------- The patch on the floor ----------
/** A rectangle of glass, in design units of the back wall. */
type Pane = { x0: number; y0: number; x1: number; y1: number };

/** The window's panes, between its bars, as the 2D room paints them. */
export function panesOf(room: RoomName): Pane[] {
  const cut = (a: number, b: number, bars: [number, number][]): [number, number][] => {
    const out: [number, number][] = [];
    let at = a;
    for (const [s, e] of [...bars].sort((p, q) => p[0] - q[0])) {
      if (s > at) out.push([at, s]);
      at = Math.max(at, e);
    }
    if (b > at) out.push([at, b]);
    return out;
  };
  let xs: [number, number][], ys: [number, number][];
  if (room === 'ventanal') {
    const { x, y, w, h } = GLASS;
    xs = cut(x, x + w, [1, 2, 3].map((i) => [x + (w * i) / 4 - 3, x + (w * i) / 4 + 3]));
    ys = [[y, y + h]];
  } else {
    const { x, y, w, h } = WINDOW;
    const gx = x + 12, gw = w - 24;
    const bars: [number, number][] = [[x + w / 2 - 4, x + w / 2 + 4]];
    if (room === 'japonesa') for (const i of [1, 3]) bars.push([gx + (gw * i) / 4 - 2, gx + (gw * i) / 4 + 2]);
    xs = cut(gx, gx + gw, bars);
    ys = cut(y + 12, y + h - 14, [[y + 98, y + 106]]);
  }
  return xs.flatMap(([x0, x1]) => ys.map(([y0, y1]) => ({ x0, y0, x1, y1 })));
}

/**
 * The patch of light on the floor: one polygon per pane, in floor
 * coordinates (x, z), cut where the floor ends near the camera (`zNear`).
 * `wallPoint` takes a point of the back wall's design to the world.
 */
export function floorPatches(panes: Pane[], beam: Beam, wallPoint: (x: number, y: number) => V3, zNear: number): [number, number][][] {
  const [sx, sy, sz] = beam.toward;
  if (sy <= 0.01 || sz <= 0) return [];
  const out: [number, number][][] = [];
  for (const p of panes) {
    const poly = ([[p.x0, p.y0], [p.x1, p.y0], [p.x1, p.y1], [p.x0, p.y1]] as const).map(([x, y]): [number, number] => {
      const w = wallPoint(x, y);
      // Along the ray away from the light, down to the floor.
      const t = w[1] / sy;
      return [w[0] - sx * t, w[2] - sz * t];
    });
    const cut = clipNear(poly, zNear);
    if (cut.length >= 3) out.push(cut);
  }
  return out;
}

/** The part of a polygon with z ≥ `zMin` (Sutherland–Hodgman on one edge). */
function clipNear(poly: [number, number][], zMin: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
    const ina = a[1] >= zMin, inb = b[1] >= zMin;
    if (ina) out.push(a);
    if (ina !== inb) {
      const t = (zMin - a[1]) / (b[1] - a[1]);
      out.push([a[0] + (b[0] - a[0]) * t, zMin]);
    }
  }
  return out;
}

/** Whether a point of the floor (x, z) is in the patch, or within `margin` of it. */
export function inPatch(patches: [number, number][][], x: number, z: number, margin = 0): boolean {
  for (const poly of patches) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, zi] = poly[i]!, [xj, zj] = poly[j]!;
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
    if (inside) return true;
    if (margin > 0) {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const [px, pz] of poly) (x0 = Math.min(x0, px)), (x1 = Math.max(x1, px)), (z0 = Math.min(z0, pz)), (z1 = Math.max(z1, pz));
      if (x >= x0 - margin && x <= x1 + margin && z >= z0 - margin && z <= z1 + margin) return true;
    }
  }
  return false;
}
