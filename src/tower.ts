/**
 * A tall room: on a screen much taller than the bar the room was drawn for
 * (a monitor, a square panel, a bar standing up), the wall goes on upwards
 * and against it stand cat trees, as cats like it: the ones working or asleep
 * climb onto their platforms and the floor is left for those that need you.
 *
 * Every room has its own: scratching posts indoors, palms on the beach, oaks
 * in the forest, pillars of ice or of red rock, and asteroids in space.
 *
 * What is over the room as it always was is `up` design units high, at
 * negative y; the room itself doesn't change (see `roomView` in scene.ts).
 */
import { HORIZON, type Perch } from './layout.ts';
import { type X, TAU, css, ellipse, hashString, hex, linear, mix, radial, rng } from './paint.ts';
import { THEMES, type RoomName, type Sky, daylightOf, lampX, paintWindow, skyAt } from './room.ts';

type Skin = 'poste' | 'palmera' | 'arbol' | 'hielo' | 'roca' | 'asteroide';
const SKINS: Partial<Record<RoomName, Skin>> = { playa: 'palmera', bosque: 'arbol', antartida: 'hielo', desierto: 'roca', espacio: 'asteroide' };
const OUTDOORS = new Set<RoomName>(['playa', 'bosque', 'antartida', 'desierto', 'espacio']);

/** The cushion's colours of each room's cat trees: top and shade. */
const PLUSH: Partial<Record<RoomName, [string, string]>> = {
  estudio: ['#D9A066', '#A8703E'], cocina: ['#6FA8DC', '#3F78B0'], cabana: ['#C0453A', '#8A2A24'], atico: ['#B48AD0', '#7E5A9E'],
  oficina: ['#5B9BD5', '#2F6CA8'], japonesa: ['#C9574A', '#96342A'], acuario: ['#F2B84B', '#C48A22'], arcade: ['#E0459A', '#8E2A86'], ventanal: ['#8FBF9F', '#5E9474'],
};

/** Paints over the room (its origin, design units) what a tall one has more: `x0`–`x1` wide, from `-up` to the foot of the wall. */
export function paintTower(c: X, x0: number, x1: number, RW: number, up: number, s: Sky, room: RoomName, perches: readonly Perch[]): void {
  const DL = daylightOf(s);
  if (OUTDOORS.has(room)) sky(c, x0, x1, up, s, room, DL);
  else wall(c, x0, x1, RW, up, s, room, DL, perches);
  if (room !== 'espacio') {
    // The lamp's glow, on up from where the room's ends (the same one: no seam).
    const lx = lampX(RW), out = OUTDOORS.has(room), q = out ? 360 : 420, warm = room === 'arcade' ? '190,90,255' : '255,200,130';
    c.fillStyle = radial(c, lx, 70, 10, q, [[0, `rgba(${warm},${0.3 * (1 - DL) + (out ? 0.03 : 0.05)})`], [1, `rgba(${warm},0)`]]);
    c.fillRect(lx - 480, -Math.min(up, q), 960, Math.min(up, q));
  }
  const posts = new Map<number, Perch[]>();
  for (const p of perches) (posts.get(p.post) ?? posts.set(p.post, []).get(p.post)!).push(p);
  const skin = SKINS[room] ?? 'poste';
  const dim = (col: string, k = 0.55) => css(mix(hex(col), hex('#0E1428'), (1 - DL) * k));
  for (const [x, on] of posts) trunk(c, skin, room, x, Math.min(...on.map((p) => p.y)), up, dim);
  for (const p of perches) platform(c, skin, room, p, dim);
}

// ---------- What is behind ----------

function wall(c: X, x0: number, x1: number, RW: number, up: number, s: Sky, room: RoomName, DL: number, perches: readonly Perch[]): void {
  const T = THEMES[room], w = x1 - x0, r = rng(hashString(`torre:${room}`));
  const night = (col: string, k = 0.45) => css(mix(hex(rgbHex(col)), hex('#141828'), (1 - DL) * k));
  const high = css(mix(hex(T.wall[0]), hex('#0C1020'), 0.16));
  c.fillStyle = linear(c, 0, -up, 0, 0, [[0, night(high)], [1, night(T.wall[0])]]);
  c.fillRect(x0, -up, w, up);
  // The wall's own pattern, going on from where the room's ends.
  const from = (step: number) => Math.floor(x0 / step) * step;
  if (room === 'cabana') {
    for (let y = -34; y > -up - 34; y -= 34) {
      c.fillStyle = 'rgba(0,0,0,0.22)';
      c.fillRect(x0, y + 30, w, 4);
      c.fillStyle = 'rgba(255,220,170,0.05)';
      c.fillRect(x0, y + 2, w, 8);
      for (let i = 0; i < 6; i++) {
        c.fillStyle = 'rgba(40,24,10,0.35)';
        ellipse(c, x0 + r() * w, y + 16, 4 + r() * 5, 3 + r() * 3);
        c.fill();
      }
    }
  } else if (room === 'atico') {
    c.fillStyle = 'rgba(255,255,255,0.06)';
    for (let x = from(36); x < x1; x += 36) c.fillRect(x, -up, 14, up);
  } else if (room === 'oficina') {
    c.fillStyle = 'rgba(0,0,0,0.05)';
    for (let x = from(240); x < x1; x += 240) c.fillRect(x, -up, 2, up);
    for (let y = -170; y > -up; y -= 170) c.fillRect(x0, y, w, 2);
  } else if (room === 'japonesa') {
    c.strokeStyle = 'rgba(90,58,34,0.55)';
    c.lineWidth = 3;
    c.beginPath();
    for (let x = from(60); x < x1; x += 60) c.moveTo(x, -up), c.lineTo(x, 0);
    for (let y = -68; y > -up; y -= 68) c.moveTo(x0, y), c.lineTo(x1, y);
    c.stroke();
  } else if (room === 'acuario') {
    for (let i = 0; i < up / 6; i++) {
      c.fillStyle = `rgba(160,230,240,${0.03 + r() * 0.05})`;
      ellipse(c, x0 + r() * w, -r() * up, 30 + r() * 60, 6 + r() * 8, r());
      c.fill();
    }
  } else if (room === 'arcade') {
    for (let y = -172, i = 0; y > -up + 20; y -= 190, i++) {
      const col = i % 2 ? '255,60,200' : '60,220,255';
      c.fillStyle = `rgba(${col},0.18)`;
      c.fillRect(x0, y - 8, w, 18);
      c.fillStyle = `rgba(${col},0.95)`;
      c.fillRect(x0, y, w, 3);
    }
  } else if (room !== 'cocina') {
    c.fillStyle = 'rgba(255,255,255,0.035)';
    for (let y = -20; y > -up; y -= 40) for (let x = from(40) + (Math.round((y + 20) / 40) % 2 ? 0 : 20); x < x1; x += 40) {
      ellipse(c, x, y, 3, 3);
      c.fill();
    }
  }
  // The ceiling's edge, and what hangs from it: the lamp's cable all the way down.
  c.fillStyle = night(room === 'arcade' ? '#14121E' : css(mix(hex(T.frame), hex(T.wall[0]), 0.35)));
  c.fillRect(x0, -up, w, 16);
  c.fillStyle = 'rgba(0,0,0,0.18)';
  c.fillRect(x0, -up + 16, w, 5);
  if (T.lamp !== 'aplique') {
    c.strokeStyle = '#222';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(lampX(RW), -up + 14);
    c.lineTo(lampX(RW), 2);
    c.stroke();
  }
  // Round windows and pictures, where no platform is.
  const spots: { x: number; y: number }[] = [];
  const clear = (x: number, y: number, q: number) =>
    x - q > x0 + 10 && x + q < x1 - 10 && y - q > -up + 26 && y + q < -14 && Math.abs(x - lampX(RW)) > q + 12
    && !perches.some((p) => Math.abs(p.x - x) < p.half + q + 4 && p.y - 128 < y + q && p.y + 40 > y - q) && !perches.some((p) => Math.abs(p.post - x) < q + 16)
    && !spots.some((o) => Math.hypot(o.x - x, o.y - y) < 190);
  for (let i = 0, n = 0; i < 900 && n < (w * up) / 90_000; i++) {
    const x = x0 + r() * w, y = -r() * up, q = n % 3 === 0 ? 62 : 44;
    if (!clear(x, y, q)) continue;
    spots.push({ x, y });
    if (n % 3 === 0) roundWindow(c, x, y, 54, s, night(T.frame), night(T.sill));
    else picture(c, x, y, n + hashString(room), night);
    n++;
  }
  if (DL < 1) {
    c.fillStyle = `rgba(10,14,30,${0.3 * (1 - DL)})`;
    c.beginPath();
    c.rect(x0, -up, w, up);
    // Not the glass: the sky has its own light.
    spots.forEach((o, i) => i % 3 === 0 && (c.moveTo(o.x + 54, o.y), c.arc(o.x, o.y, 54, 0, TAU)));
    c.fill('evenodd');
  }
}

function roundWindow(c: X, x: number, y: number, q: number, s: Sky, frame: string, sill: string): void {
  c.save();
  c.beginPath();
  c.arc(x, y, q, 0, TAU);
  c.clip();
  paintWindow(c, s, x - q, y - q, q * 2, q * 2);
  c.fillStyle = 'rgba(255,255,255,0.07)';
  c.beginPath();
  c.moveTo(x - q, y - 4);
  c.lineTo(x + 8, y - q);
  c.lineTo(x + 34, y - q);
  c.lineTo(x - q, y + 26);
  c.fill();
  c.restore();
  c.strokeStyle = frame;
  c.lineWidth = 4;
  c.beginPath();
  c.moveTo(x - q, y);
  c.lineTo(x + q, y);
  c.moveTo(x, y - q);
  c.lineTo(x, y + q);
  c.stroke();
  c.lineWidth = 10;
  c.beginPath();
  c.arc(x, y, q + 2, 0, TAU);
  c.stroke();
  c.strokeStyle = sill;
  c.lineWidth = 2;
  c.beginPath();
  c.arc(x, y, q + 7, 0, TAU);
  c.stroke();
}

/** A picture on the wall: a fish, a cat, a ball of wool or a mouse, in a frame. */
function picture(c: X, x: number, y: number, seed: number, night: (col: string) => string): void {
  const k = seed % 4, w = 62, h = k % 2 ? 50 : 70;
  c.fillStyle = 'rgba(0,0,0,0.22)';
  c.fillRect(x - w / 2 + 4, y - h / 2 + 5, w, h);
  c.fillStyle = night('#6A4A2E');
  c.fillRect(x - w / 2, y - h / 2, w, h);
  c.fillStyle = night(['#F3E6CF', '#CFE4EE', '#F4D9D2', '#DCE8D0'][seed % 4]!);
  c.fillRect(x - w / 2 + 5, y - h / 2 + 5, w - 10, h - 10);
  c.fillStyle = c.strokeStyle = night(['#3A3F55', '#E0784A', '#C2456A', '#6B7080'][k]!);
  c.lineWidth = 2;
  c.beginPath();
  if (k === 0) {
    // A sitting cat, from behind.
    c.ellipse(x, y + 14, 13, 16, 0, 0, TAU);
    c.moveTo(x + 10, y - 9);
    c.arc(x, y - 9, 10, 0, TAU);
    c.moveTo(x - 10, y - 12);
    c.lineTo(x - 8, y - 24);
    c.lineTo(x - 1, y - 17);
    c.moveTo(x + 10, y - 12);
    c.lineTo(x + 8, y - 24);
    c.lineTo(x + 1, y - 17);
    c.fill();
  } else if (k === 1) {
    c.ellipse(x - 3, y, 15, 8, 0, 0, TAU);
    c.moveTo(x + 9, y);
    c.lineTo(x + 21, y - 8);
    c.lineTo(x + 21, y + 8);
    c.fill();
  } else if (k === 2) {
    c.arc(x, y + 2, 15, 0, TAU);
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.55)';
    c.beginPath();
    for (const d of [-7, 0, 7]) c.moveTo(x - 12, y + d + 5), c.quadraticCurveTo(x, y + d - 7, x + 12, y + d + 3);
    c.stroke();
  } else {
    c.ellipse(x + 2, y + 3, 14, 8, 0, 0, TAU);
    c.moveTo(x - 6, y - 5);
    c.arc(x - 9, y - 5, 5, 0, TAU);
    c.fill();
    c.beginPath();
    c.moveTo(x + 15, y + 5);
    c.quadraticCurveTo(x + 24, y + 6, x + 20, y - 7);
    c.stroke();
  }
}

function sky(c: X, x0: number, x1: number, up: number, s: Sky, room: RoomName, DL: number): void {
  const w = x1 - x0, r = rng(hashString(`cielo:${room}`)), bad = s.code >= 45, space = room === 'espacio';
  const top = space ? '#03040C' : skyAt(s)[0];
  c.fillStyle = space ? top : linear(c, 0, -up, 0, 0, [[0, css(mix(hex(rgbHex(top)), hex('#0A1840'), 0.4))], [1, top]]);
  c.fillRect(x0, -up, w, up + 1);
  if (bad && !space) {
    c.fillStyle = `rgba(110,118,130,${0.35 + DL * 0.3})`;
    c.fillRect(x0, -up, w, up + 1);
  }
  if (space) {
    const hue = ['140,70,200', '40,150,200', '200,60,120'];
    for (let i = 0; i < 2 + up / 350; i++) {
      const x = x0 + r() * w, y = -r() * up, q = 240 + r() * 160;
      c.fillStyle = radial(c, x, y, 10, q, [[0, `rgba(${hue[i % 3]},0.2)`], [1, `rgba(${hue[i % 3]},0)`]]);
      c.fillRect(x - q, Math.max(-up, y - q), q * 2, Math.min(0, y + q) - Math.max(-up, y - q));
    }
    // The room's own nebulae, on up from where it ends.
    for (const [x, y, q, col] of [[520, 120, 380, hue[0]], [1250, 90, 320, hue[1]], [900, 260, 260, hue[2]]] as const) {
      c.fillStyle = radial(c, x, y, 10, q, [[0, `rgba(${col},0.22)`], [1, `rgba(${col},0)`]]);
      c.fillRect(x - q, Math.max(-up, y - q), q * 2, Math.max(0, q - y));
    }
    // A ringed planet, far away.
    const x = x0 + w * 0.36, y = -up * 0.72, q = 46;
    ring(c, x, y, q, Math.PI, TAU);
    c.fillStyle = radial(c, x, y, 2, q, [[0, '#F0CFA0'], [0.7, '#C98A5A'], [1, '#6E4430']], x - 16, y - 18);
    ellipse(c, x, y, q, q);
    c.fill();
    ring(c, x, y, q, 0, Math.PI);
  }
  const stars = space ? 1 : (1 - DL) * (bad ? 0.2 : 1);
  if (stars > 0.02) for (let i = 0; i < (w * up) / 3800; i++) {
    const big = r() < 0.06;
    c.fillStyle = `rgba(${r() < 0.25 ? '200,220,255' : '255,255,255'},${(stars * (0.25 + r() * 0.7)).toFixed(3)})`;
    ellipse(c, x0 + r() * w, -r() * up, big ? 1.9 : 1, big ? 1.9 : 1);
    c.fill();
  }
  if (space) return;
  if (room === 'bosque') crowns(c, up, DL);
  const n = s.code === 0 ? 0 : s.code === 1 ? 2 : s.code === 2 ? 4 : 8, white = mix(hex('#3A4260'), hex(bad ? '#B8C0CC' : '#FFFFFF'), 0.25 + DL * 0.75);
  for (let i = 0; i < Math.round((n * up) / 500 + (n ? 1 : 0)); i++) {
    const cx = x0 + r() * w, cy = -40 - r() * (up - 60), k = 0.9 + r() * 0.9;
    for (const [dx, dy, q] of [[-26, 6, 20], [0, 0, 26], [26, -10, 30], [56, 2, 22], [28, 10, 24]] as const) {
      c.fillStyle = radial(c, cx + dx * k, cy + dy * k, 2, q * k, [[0, css(white)], [1, css(mix(white, hex('#8090A8'), 0.3))]], cx + (dx - 6) * k, cy + (dy - 8) * k);
      ellipse(c, cx + dx * k, cy + dy * k, q * k, q * k * 0.78);
      c.fill();
    }
  }
  if (room === 'antartida' && DL < 0.4 && !bad) {
    // The aurora, over the ice.
    for (let b = 0; b < 3; b++) {
      const base = -up * (0.25 + b * 0.22), a = (0.4 - DL) * 0.75;
      for (let x = x0; x < x1; x += 6) {
        const y = base + Math.sin(x * 0.006 + b * 2) * 34 + Math.sin(x * 0.017 + b) * 12, l = 70 + Math.sin(x * 0.05 + b * 3) * 26;
        c.fillStyle = linear(c, 0, y - l, 0, y, [[0, 'rgba(120,90,255,0)'], [0.6, `rgba(70,230,170,${a * 0.5})`], [1, `rgba(120,255,190,${a})`]]);
        c.fillRect(x, y - l, 6, l);
      }
    }
  }
  if ((s.code >= 51 && s.code < 70) || (s.code >= 80 && s.code < 90) || s.code >= 95) {
    c.strokeStyle = 'rgba(190,210,235,0.6)';
    c.lineWidth = 1.5;
    c.beginPath();
    for (let i = 0; i < (w * up) / 5500; i++) {
      const x = x0 + r() * w, y = -r() * up;
      c.moveTo(x, y);
      c.lineTo(x - 4, y + 12);
    }
    c.stroke();
  } else if (s.code >= 71 && s.code < 78) {
    c.fillStyle = 'rgba(255,255,255,0.9)';
    for (let i = 0; i < (w * up) / 5500; i++) {
      ellipse(c, x0 + r() * w, -r() * up, 2.2, 2.2);
      c.fill();
    }
  }
}

/** The forest's own two trees, that the room cuts at its top. */
function crowns(c: X, up: number, DL: number): void {
  const r = rng(211), leaf = (i: number) => css(mix(hex('#0E1A10'), hex(['#2E5A2E', '#3E6E36', '#264E28'][i % 3]!), DL)), top = Math.max(-up + 30, -150);
  c.fillStyle = css(mix(hex('#1E1612'), hex('#5E432C'), DL));
  for (const [a, b] of [[78, 124], [1388, 1418]] as const) {
    c.beginPath();
    c.moveTo(a, 1);
    c.lineTo(a + 8, top);
    c.lineTo(b - 8, top);
    c.lineTo(b, 1);
    c.fill();
  }
  for (const [x, w] of [[120, 300], [1403, 170]] as const) for (let i = 0; i < 26; i++) {
    c.fillStyle = leaf(i);
    ellipse(c, x + (r() - 0.5) * w, top + (r() - 0.35) * 90, 34 + r() * 26, 22 + r() * 16);
    c.fill();
  }
}

const ring = (c: X, x: number, y: number, q: number, a: number, b: number): void => {
  c.strokeStyle = 'rgba(235,215,180,0.75)';
  c.lineWidth = 7;
  c.beginPath();
  c.ellipse(x, y, q * 1.8, q * 0.42, -0.25, a, b);
  c.stroke();
};
/** `rgb(…)` as the palette's hex (the sky's colours come as CSS). */
const rgbHex = (col: string): string => (col.startsWith('#') ? col : `#${(col.match(/[\d.]+/g) ?? []).slice(0, 3).map((v) => Math.round(Number(v)).toString(16).padStart(2, '0')).join('')}`);

// ---------- The cat trees ----------

type Dim = (col: string, k?: number) => string;
/** Where they stand: against the wall, at its foot. */
const FOOT = HORIZON + 3;

function trunk(c: X, skin: Skin, room: RoomName, x: number, top: number, up: number, dim: Dim): void {
  const r = rng(hashString(`${room}:${x}`));
  c.save();
  if (skin === 'poste') {
    // Sisal rope wound round a post, on a base.
    const T = top - 4;
    c.fillStyle = 'rgba(0,0,0,0.2)';
    c.fillRect(x + 7, T, 9, FOOT - T);
    c.fillStyle = linear(c, x - 10, 0, x + 10, 0, [[0, dim('#A8885A')], [0.35, dim('#E0C594')], [1, dim('#8C6C42')]]);
    c.fillRect(x - 10, T, 20, FOOT - T);
    c.strokeStyle = dim('#8A6A40');
    c.lineWidth = 1.3;
    c.beginPath();
    for (let y = FOOT; y > T + 4; y -= 6) c.moveTo(x - 10, y), c.lineTo(x + 10, y - 3.5);
    c.stroke();
    // Where the cats have scratched it.
    c.strokeStyle = dim('#F2DEB4');
    for (let i = 0; i < 4; i++) {
      const y = T + 40 + r() * (FOOT - T - 60);
      c.beginPath();
      for (const d of [-5, -1, 3]) c.moveTo(x + d, y), c.lineTo(x + d + 2, y + 16);
      c.stroke();
    }
    const [a, b] = PLUSH[room] ?? PLUSH.estudio!;
    c.fillStyle = dim(b);
    c.beginPath();
    c.roundRect(x - 44, FOOT - 5, 88, 12, 5);
    c.fill();
    c.fillStyle = dim(a);
    c.beginPath();
    c.roundRect(x - 44, FOOT - 8, 88, 8, 4);
    c.fill();
  } else if (skin === 'palmera') {
    const T = top - 66, bend = (y: number) => Math.sin((y - T) * 0.004) * 6;
    for (let y = FOOT; y > T; y -= 12) {
      const q = 9 + ((y - T) / (FOOT - T)) * 6;
      c.fillStyle = dim(Math.round((FOOT - y) / 12) % 2 ? '#8A6A40' : '#9C7A4C');
      c.beginPath();
      c.moveTo(x + bend(y) - q, y);
      c.lineTo(x + bend(y) + q, y);
      c.lineTo(x + bend(y) + q * 0.82, y - 13);
      c.lineTo(x + bend(y) - q * 0.82, y - 13);
      c.fill();
    }
    c.lineCap = 'round';
    for (let i = 0; i < 9; i++) {
      const a = -Math.PI + 0.12 + (i / 8) * (Math.PI - 0.24), l = 88 + (i % 3) * 14, X1 = x + Math.cos(a) * l, Y1 = T + Math.sin(a) * l * 0.42 + 26;
      for (let t = 0.1; t < 1; t += 0.07) {
        const q = (1 - t) * (1 - t), m = 2 * (1 - t) * t, px = q * x + m * (x + Math.cos(a) * l * 0.55) + t * t * X1, py = q * T + m * (T + Math.sin(a) * l * 0.6) + t * t * Y1;
        c.strokeStyle = dim(i % 2 ? '#3E8A4A' : '#2F7440');
        c.lineWidth = 4;
        c.beginPath();
        c.moveTo(px, py);
        c.lineTo(px + Math.cos(a) * 8, py + 20 * (1 - t * 0.6));
        c.stroke();
      }
    }
    c.fillStyle = dim('#6A4A2A');
    for (const d of [-9, 6]) {
      ellipse(c, x + d, T + 8, 8, 8);
      c.fill();
    }
  } else if (skin === 'arbol') {
    const T = Math.max(-up, top - 96);
    c.fillStyle = linear(c, x - 18, 0, x + 18, 0, [[0, dim('#4A3422')], [0.4, dim('#7A5A3C')], [1, dim('#3E2B1C')]]);
    c.beginPath();
    c.moveTo(x - 24, FOOT + 4);
    c.quadraticCurveTo(x - 13, FOOT - 40, x - 12, T);
    c.lineTo(x + 10, T);
    c.quadraticCurveTo(x + 13, FOOT - 40, x + 26, FOOT + 4);
    c.fill();
    for (let i = 0; i < 16; i++) {
      c.fillStyle = dim(['#2E5A2E', '#3E6E36', '#4C8240', '#264E28'][i % 4]!);
      ellipse(c, x + (r() - 0.5) * 150, T + 6 + (r() - 0.5) * 56, 26 + r() * 22, 18 + r() * 14);
      c.fill();
    }
  } else if (skin === 'hielo') {
    const T = top - 2;
    c.fillStyle = linear(c, x - 22, 0, x + 22, 0, [[0, dim('#E6F4FD')], [0.45, dim('#B4D6EC')], [1, dim('#7FAACB')]]);
    c.beginPath();
    c.moveTo(x - 27, FOOT + 3);
    for (let y = FOOT - 20, i = 0; y > T; y -= 44, i++) c.lineTo(x - 15 - (i % 2) * 6, y);
    c.lineTo(x - 13, T);
    c.lineTo(x + 13, T);
    for (let y = T + 20, i = 0; y < FOOT; y += 40, i++) c.lineTo(x + 14 + (i % 2) * 6, y);
    c.lineTo(x + 28, FOOT + 3);
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.35)';
    c.fillRect(x - 9, T + 8, 5, FOOT - T - 20);
  } else if (skin === 'roca') {
    const T = top - 2, bands = ['#B8693E', '#C97E4C', '#A85A36', '#C27648'];
    for (let y = FOOT + 4, i = 0; y > T; y -= 26, i++) {
      const q = 20 + Math.sin(i * 1.3 + x) * 5 + (y > FOOT - 40 ? 7 : 0);
      c.fillStyle = dim(bands[i % 4]!);
      c.fillRect(x - q, Math.max(T, y - 27), q * 2, Math.min(27, y - T));
      c.fillStyle = 'rgba(60,24,10,0.2)';
      c.fillRect(x + q * 0.4, Math.max(T, y - 27), q * 0.6, Math.min(27, y - T));
    }
  }
  c.restore();
}

function platform(c: X, skin: Skin, room: RoomName, p: Perch, dim: Dim): void {
  const { x, y, half: q, post } = p, r = rng(hashString(`${room}:${post}:${y}`)), side = x >= post ? 1 : -1;
  c.save();
  if (skin === 'poste') {
    const [a, b] = PLUSH[room] ?? PLUSH.estudio!;
    // Its brace, its shadow on the wall, the board and the plush over it.
    c.strokeStyle = dim('#7A5A3C');
    c.lineWidth = 6;
    c.beginPath();
    c.moveTo(post, y + 62);
    c.lineTo(x + side * q * 0.3, y + 14);
    c.stroke();
    c.fillStyle = 'rgba(0,0,0,0.18)';
    c.beginPath();
    c.roundRect(x - q + 8, y + 12, q * 2, 14, 7);
    c.fill();
    c.fillStyle = dim(b);
    c.beginPath();
    c.roundRect(x - q, y - 2, q * 2, 17, 8);
    c.fill();
    c.fillStyle = dim(a);
    c.beginPath();
    c.roundRect(x - q, y - 5, q * 2, 11, 6);
    c.fill();
    // Something to bat at, hanging from its end.
    const hx = x + side * (q - 14), hl = 26 + r() * 18;
    c.strokeStyle = dim('#E8E2D4');
    c.lineWidth = 1.4;
    c.beginPath();
    c.moveTo(hx, y + 14);
    c.lineTo(hx, y + 14 + hl);
    c.stroke();
    c.fillStyle = dim(['#E8574A', '#F2C14B', '#4FB6C9', '#8ACB6A'][Math.floor(r() * 4)]!);
    ellipse(c, hx, y + 20 + hl, 7, 7);
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.4)';
    ellipse(c, hx - 2, y + 18 + hl, 2.2, 2.2);
    c.fill();
  } else if (skin === 'palmera') {
    // A deck of planks, tied to the trunk.
    c.strokeStyle = dim('#7A5A36');
    c.lineWidth = 6;
    c.beginPath();
    c.moveTo(post, y + 58);
    c.lineTo(x + side * q * 0.3, y + 10);
    c.stroke();
    for (let i = 0, n = 8; i < n; i++) {
      c.fillStyle = dim(i % 2 ? '#D9B27A' : '#C89C62');
      c.fillRect(x - q + (i * q * 2) / n, y - 4 + (i % 3 === 1 ? 1 : 0), (q * 2) / n - 1.5, 13);
    }
    c.strokeStyle = dim('#F2E6CC');
    c.lineWidth = 3;
    c.beginPath();
    for (const d of [-4, 0, 4]) c.moveTo(post - 11, y + d + 2), c.lineTo(post + 11, y + d - 2);
    c.stroke();
  } else if (skin === 'arbol') {
    const X = (v: number) => post + side * v, far = Math.abs(x - post) + q;
    c.fillStyle = dim('#64482F');
    c.beginPath();
    c.moveTo(X(0), y + 46);
    c.quadraticCurveTo(X(far * 0.4), y + 14, X(far), y + 8);
    c.lineTo(X(far), y - 2);
    c.lineTo(X(-20), y - 1);
    c.closePath();
    c.fill();
    for (let i = 0; i < 9; i++) {
      c.fillStyle = dim(i % 2 ? '#5E8E3E' : '#4A7634');
      ellipse(c, x - q + 8 + ((q * 2 - 16) * i) / 8, y, 14, 5);
      c.fill();
    }
    for (let i = 0; i < 5; i++) {
      c.fillStyle = dim(i % 2 ? '#3E6E36' : '#4C8240');
      ellipse(c, X(far + (r() - 0.6) * 24), y + 6 + r() * 14, 12 + r() * 8, 8 + r() * 5);
      c.fill();
    }
  } else if (skin === 'hielo') {
    c.fillStyle = linear(c, 0, y, 0, y + 34, [[0, dim('#D2E9F8')], [1, dim('#7FAACB')]]);
    c.beginPath();
    c.moveTo(x - q, y);
    c.lineTo(x + q, y);
    for (let i = 0; i <= 8; i++) c.lineTo(x + q - 8 - ((q * 2 - 16) * i) / 8, y + (i % 2 ? 14 : 24 + r() * 22));
    c.fill();
    c.fillStyle = dim('#FFFFFF', 0.4);
    c.beginPath();
    c.roundRect(x - q - 3, y - 6, q * 2 + 6, 12, 6);
    c.fill();
  } else if (skin === 'roca') {
    c.fillStyle = dim('#8E4A2C');
    c.beginPath();
    c.moveTo(x - q, y - 3);
    c.lineTo(x + q, y - 3);
    c.lineTo(x + q - 14, y + 14);
    c.lineTo(post + side * 14, y + 36);
    c.lineTo(post - side * 14, y + 36);
    c.lineTo(x - q + 14, y + 14);
    c.fill();
    c.fillStyle = dim('#D98C58');
    c.beginPath();
    c.roundRect(x - q, y - 6, q * 2, 9, 4);
    c.fill();
  } else {
    // An asteroid: nothing holds it.
    c.fillStyle = radial(c, x, y + 10, 4, q * 1.15, [[0, '#A39B90'], [1, '#4A4540']], x - q * 0.3, y - 8);
    c.beginPath();
    for (let i = 0; i <= 14; i++) {
      const a = (i / 14) * Math.PI, k = 0.85 + r() * 0.25;
      c.lineTo(x + Math.cos(a) * q * (i % 14 ? k : 1), y - 3 + Math.sin(a) * 34 * k);
    }
    c.closePath();
    c.fill();
    c.fillStyle = 'rgba(40,36,32,0.5)';
    for (let i = 0; i < 4; i++) {
      ellipse(c, x + (r() - 0.5) * q * 1.3, y + 6 + r() * 12, 5 + r() * 9, 3 + r() * 4);
      c.fill();
    }
  }
  c.restore();
}

/** On a platform with nobody: a cushion, a plant, a ball of wool or a bowl. */
export function idleThing(c: X, p: Perch, i: number, s: Sky): void {
  const DL = daylightOf(s), dim: Dim = (col, k = 0.55) => css(mix(hex(col), hex('#0E1428'), (1 - DL) * k)), { x, y } = p;
  const kind = hashString(`${p.post}:${Math.round(p.y)}:${i}`) % 5;
  c.save();
  if (kind === 0) {
    c.fillStyle = dim('#E9DFCB');
    ellipse(c, x, y - 12, 44, 13);
    c.fill();
    c.fillStyle = dim('#CDBD9E');
    ellipse(c, x, y - 15, 28, 7);
    c.fill();
  } else if (kind === 1) {
    for (let k = 0; k < 7; k++) {
      c.fillStyle = dim(k % 2 ? '#4E8F56' : '#66AC66');
      ellipse(c, x + (k - 3) * 7, y - 40 - (3 - Math.abs(k - 3)) * 5, 6, 17, (k - 3) * 0.28);
      c.fill();
    }
    c.fillStyle = dim('#C8683E');
    c.beginPath();
    c.moveTo(x - 16, y - 28);
    c.lineTo(x + 16, y - 28);
    c.lineTo(x + 11, y - 5);
    c.lineTo(x - 11, y - 5);
    c.fill();
  } else if (kind === 2) {
    c.fillStyle = dim(['#D8486A', '#4A8FD0', '#E0A23A'][i % 3]!);
    ellipse(c, x, y - 19, 15, 15);
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.45)';
    c.lineWidth = 1.5;
    c.beginPath();
    for (const d of [-7, 0, 7]) c.moveTo(x - 12, y - 17 + d), c.quadraticCurveTo(x, y - 28 + d, x + 12, y - 19 + d);
    c.moveTo(x + 13, y - 11);
    c.quadraticCurveTo(x + 32, y - 2, x + 46, y - 8);
    c.stroke();
  } else if (kind === 3) {
    c.fillStyle = dim('#B0793F');
    ellipse(c, x, y - 17, 19, 5);
    c.fill();
    c.fillStyle = dim('#4F8FC0');
    c.beginPath();
    c.moveTo(x - 23, y - 17);
    c.lineTo(x + 23, y - 17);
    c.lineTo(x + 17, y - 4);
    c.lineTo(x - 17, y - 4);
    c.fill();
  }
  c.restore();
}

