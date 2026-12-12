/**
 * The cats room: every AI agent session is a cat in a room with a real sky,
 * and what needs you comes forward (a sign board for a permission, a cat
 * staring at you when it waits, a sleeper in a box when it's done, a cat at
 * its laptop, back turned, while it works). Ported from aimonitor's
 * "modo gatos".
 *
 * Plus an interlude: the quarter-hour laser-sword duel between two sessions.
 */
import { join } from 'node:path';
import { definePlugin, defineInterlude, defineWidget, t, type AnimationContext, type AnimationEndContext, type AnimationFrame, type AnimationPlan, type FetchContext, type Location, type Localized, type RenderContext, type StateContext, type Graphics } from '@kiosko/sdk';
import { sunTimes, type SunTimes, type Weather } from '@loksly/weather-astro';
import { useCanvas } from './canvas.ts';
import { useStore } from './store.ts';
import { VERSION } from './version.ts';
import { DUEL_FPS, planDuel, prerenderDuel } from './duel-egg.ts';
import { ROOMS, type RoomName } from './room.ts';
import { FORCED_KINDS, MOVE_SECONDS, candidates, gestureAt, placements, planGesture, significantMove, type GestureKind, type Placement } from './anim.ts';
import { canPaintOn, lastBuiltSet, paintScene, renderScene, sceneLayout, surroundings, type Painter, type SceneInput, type SceneOptions } from './scene.ts';
import { painter3d, type CameraMove } from './scene3d.ts';
import { FACINGS } from './sunlight.ts';
import { readShelf, type ShelfView } from './shelf.ts';
import { addTrophy, loadTrophies, thisWeek } from './trophies.ts';
import { filterProjects, sessionsOf, zombieMsOf, type SessionView } from './types.ts';
import { wordsFor } from './words.ts';

const ROOM_LABELS: Record<'rotate' | RoomName, Localized> = {
  rotate: { en: 'A different one every day', es: 'Una distinta cada día', de: 'Jeden Tag ein anderes', 'zh-Hant': '每天換一個', 'zh-Hans': '每天换一个' },
  estudio: { en: 'Study', es: 'Estudio', de: 'Arbeitszimmer', 'zh-Hant': '書房', 'zh-Hans': '书房' },
  cocina: { en: 'Kitchen', es: 'Cocina', de: 'Küche', 'zh-Hant': '廚房', 'zh-Hans': '厨房' },
  cabana: { en: 'Log cabin', es: 'Cabaña', de: 'Blockhütte', 'zh-Hant': '小木屋', 'zh-Hans': '小木屋' },
  atico: { en: 'Attic', es: 'Ático', de: 'Dachboden', 'zh-Hant': '閣樓', 'zh-Hans': '阁楼' },
  oficina: { en: 'Office', es: 'Oficina', de: 'Büro', 'zh-Hant': '辦公室', 'zh-Hans': '办公室' },
  japonesa: { en: 'Japanese room', es: 'Habitación japonesa', de: 'Japanisches Zimmer', 'zh-Hant': '和室', 'zh-Hans': '和室' },
  acuario: { en: 'Aquarium', es: 'Acuario', de: 'Aquarium', 'zh-Hant': '水族館', 'zh-Hans': '水族馆' },
  arcade: { en: 'Arcade', es: 'Recreativos', de: 'Spielhalle', 'zh-Hant': '遊樂場', 'zh-Hans': '游戏厅' },
  ventanal: { en: 'Picture window', es: 'Ventanal', de: 'Panoramafenster', 'zh-Hant': '落地窗', 'zh-Hans': '落地窗' },
  playa: { en: 'Beach', es: 'Playa', de: 'Strand', 'zh-Hant': '海灘', 'zh-Hans': '海滩' },
  espacio: { en: 'Outer space', es: 'Espacio', de: 'Weltraum', 'zh-Hant': '外太空', 'zh-Hans': '外太空' },
  antartida: { en: 'Antarctica', es: 'Antártida', de: 'Antarktis', 'zh-Hant': '南極', 'zh-Hans': '南极' },
  desierto: { en: 'Desert', es: 'Desierto', de: 'Wüste', 'zh-Hant': '沙漠', 'zh-Hans': '沙漠' },
  bosque: { en: 'Forest', es: 'Bosque', de: 'Wald', 'zh-Hant': '森林', 'zh-Hans': '森林' },
};

/** Frames per second of the gestures: what the panel takes without dropping them. */
const ANIM_FPS = 12;

/**
 * Gestures that need more than the room has: the console game (the platformer
 * of the agents plugin) and the fireman (the heat tower is another tile).
 */
const UNSUPPORTED = new Set<GestureKind>(['consola', 'espuma']);

const COLUMN = { none: 'none', right: 'derecha', left: 'izquierda', alternate: 'alternar' } as const;

const roomOptions = t.object({
  view: t.enum(['2d', '3d'] as const, {
    default: '2d',
    label: { en: 'View', es: 'Vista', de: 'Ansicht', 'zh-Hant': '視角', 'zh-Hans': '视图' },
    help: {
      en: 'Flat drawings, or the same room with volume: light and shadows, the sun through the window and a camera that moves now and then. On few colours (ink) it is always drawn flat.',
      es: 'Dibujos planos, o la misma habitación con volumen: luz y sombras, el sol por la ventana y una cámara que se mueve de vez en cuando. Con pocos colores (tinta) siempre se dibuja plana.',
      de: 'Flache Zeichnungen oder dasselbe Zimmer mit Volumen: Licht und Schatten, die Sonne durchs Fenster und eine Kamera, die sich ab und zu bewegt. Bei wenigen Farben (Tinte) immer flach.',
      'zh-Hant': '平面插畫，或同一個房間的立體版：有光影、從窗戶照進來的陽光，鏡頭還會不時移動。色彩較少時（墨水）一律以平面繪製。',
      'zh-Hans': '平面插画，或同一个房间的立体版：有光影、从窗户照进来的阳光，镜头还会不时移动。颜色较少时（墨水）一律以平面绘制。',
    },
    labels: {
      '2d': { en: '2D', es: '2D', de: '2D', 'zh-Hant': '2D', 'zh-Hans': '2D' },
      '3d': { en: '3D', es: '3D', de: '3D', 'zh-Hant': '3D', 'zh-Hans': '3D' },
    },
  }),
  room: t.enum(['rotate', ...ROOMS] as const, {
    label: { en: 'Room', es: 'Habitación', de: 'Zimmer', 'zh-Hant': '房間', 'zh-Hans': '房间' },
    help: { en: 'Indoors or out, each with its own window, lamp and floor.', es: 'Dentro o fuera, cada una con su ventana, su lámpara y su suelo.', de: 'Drinnen oder draußen, jedes mit eigenem Fenster, eigener Lampe und eigenem Boden.', 'zh-Hant': '室內或戶外，各有自己的窗戶、燈和地板。', 'zh-Hans': '室内或户外，各有自己的窗户、灯和地板。' },
    labels: ROOM_LABELS,
  }),
  rooms: t.list(t.enum(ROOMS, { labels: ROOM_LABELS }), {
    label: { en: 'Rooms to rotate through', es: 'Habitaciones por las que rotar', de: 'Zimmer im Wechsel', 'zh-Hant': '輪流使用的房間', 'zh-Hans': '轮换的房间' },
    help: { en: 'With "A different one every day". Empty: all of them.', es: 'Con «Una distinta cada día». Vacío: todas.', de: 'Mit „Jeden Tag ein anderes“. Leer: alle.', 'zh-Hant': '搭配「每天換一個」使用。留空：全部。', 'zh-Hans': '配合“每天换一个”使用。留空：全部。' },
  }),
  projects: t.filter({
    label: { en: 'Projects', es: 'Proyectos', de: 'Projekte', 'zh-Hant': '專案', 'zh-Hans': '项目' },
    help: {
      en: 'Which sessions get a cat. Empty: all. Project, repository or folder names or patterns, comma-separated: * matches anything, a leading ! leaves out (web-app, acme-*, !scratch).',
      es: 'Qué sesiones tienen gato. Vacío: todas. Nombres o patrones de proyecto, repositorio o carpeta, separados por comas: * vale por cualquier cosa y un ! delante excluye (web-app, acme-*, !pruebas).',
      de: 'Welche Sitzungen eine Katze bekommen. Leer: alle. Namen oder Muster von Projekten, Repositorys oder Ordnern, durch Kommas getrennt: * passt auf alles, ein ! davor schließt aus (web-app, acme-*, !test).',
      'zh-Hant': '哪些工作階段會有貓。留空：全部。填入專案、儲存庫或資料夾的名稱或模式，以逗號分隔：* 代表任意字元，開頭加 ! 則排除（web-app, acme-*, !scratch）。',
      'zh-Hans': '哪些会话会有猫。留空：全部。填写项目、仓库或文件夹的名称或模式，用逗号分隔：* 匹配任意内容，开头加 ! 表示排除（web-app, acme-*, !scratch）。',
    },
  }),
  column: t.enum(['none', 'right', 'left', 'alternate'] as const, {
    label: { en: 'Strip without cats', es: 'Franja sin gatos', de: 'Streifen ohne Katzen', 'zh-Hant': '無貓區', 'zh-Hans': '无猫区' },
    help: {
      en: 'Keeps a strip of the floor free, like the old card column. "Alternate" swaps sides now and then, against burn-in.',
      es: 'Deja libre una franja del suelo, como la antigua columna de tarjetas. «Alternar» cambia de lado cada cierto tiempo, contra el quemado.',
      de: 'Hält einen Streifen des Bodens frei, wie die alte Kartenspalte. „Abwechselnd“ wechselt ab und zu die Seite, gegen Einbrennen.',
      'zh-Hant': '在地板上留出一條空白區，就像以前的卡片欄。「交替」會不時換邊，防止烙印。',
      'zh-Hans': '在地板上留出一条空白带，就像以前的卡片栏。“交替”会不时换边，防止烧屏。',
    },
    labels: {
      none: { en: 'None', es: 'Ninguna', de: 'Keiner', 'zh-Hant': '無', 'zh-Hans': '无' },
      right: { en: 'Right', es: 'Derecha', de: 'Rechts', 'zh-Hant': '右側', 'zh-Hans': '右侧' },
      left: { en: 'Left', es: 'Izquierda', de: 'Links', 'zh-Hant': '左側', 'zh-Hans': '左侧' },
      alternate: { en: 'Alternate', es: 'Alternar', de: 'Abwechselnd', 'zh-Hant': '交替', 'zh-Hans': '交替' },
    },
  }),
  shelf: t.boolean({
    default: true,
    label: { en: 'Week shelf', es: 'Estantería de la semana', de: 'Wochenregal', 'zh-Hant': '本週書架', 'zh-Hans': '本周书架' },
    help: {
      en: 'A cabinet at the back with a book per commit of yours this week and a binder per merged MR/PR. Read with git in the repos your sessions have been in.',
      es: 'Un mueble al fondo con un libro por cada commit tuyo de esta semana y un archivador por MR/PR fusionada. Se lee con git en los repos donde han estado tus sesiones.',
      de: 'Ein Schrank im Hintergrund mit einem Buch pro Commit von dir in dieser Woche und einem Ordner pro gemergtem MR/PR. Gelesen mit git in den Repos, in denen deine Sitzungen waren.',
      'zh-Hant': '後方的書櫃：本週你的每個提交是一本書，每個已合併的 MR/PR 是一個資料夾。透過 git 讀取你的工作階段待過的儲存庫。',
      'zh-Hans': '后方的书柜：本周你的每个提交是一本书，每个已合并的 MR/PR 是一个文件夹。通过 git 读取你的会话待过的仓库。',
    },
  }),
  window: t.enum(FACINGS, {
    default: 'auto',
    label: { en: 'The window faces', es: 'La ventana da al', de: 'Das Fenster zeigt nach', 'zh-Hant': '窗戶朝向', 'zh-Hans': '窗户朝向' },
    help: {
      en: 'Only in 3D. Where the sun comes in from: by the real position of the sun at the place in Settings, the patch of light on the floor leans one way in the morning and the other in the afternoon. Automatic: towards the equator (south in the northern hemisphere).',
      es: 'Solo en 3D. Por dónde entra el sol: con la posición real del sol en el lugar de Ajustes, la luz en el suelo se inclina hacia un lado por la mañana y hacia el otro por la tarde. Automático: hacia el ecuador (al sur en el hemisferio norte).',
      de: 'Nur in 3D. Woher die Sonne hereinkommt: Nach dem echten Sonnenstand am Ort aus den Einstellungen neigt sich der Lichtfleck auf dem Boden morgens zur einen und nachmittags zur anderen Seite. Automatisch: zum Äquator hin (im Norden nach Süden).',
      'zh-Hant': '僅限 3D。陽光從哪裡照進來：依照「設定」中地點的真實太陽位置，地板上的光斑早上斜向一邊，下午斜向另一邊。自動：朝向赤道（北半球朝南）。',
      'zh-Hans': '仅限 3D。阳光从哪里照进来：按照“设置”中地点的真实太阳位置，地板上的光斑上午斜向一边，下午斜向另一边。自动：朝向赤道（北半球朝南）。',
    },
    labels: {
      auto: { en: 'Automatic', es: 'Automático', de: 'Automatisch', 'zh-Hant': '自動', 'zh-Hans': '自动' },
      n: { en: 'North', es: 'Norte', de: 'Norden', 'zh-Hant': '北', 'zh-Hans': '北' },
      ne: { en: 'Northeast', es: 'Noreste', de: 'Nordosten', 'zh-Hant': '東北', 'zh-Hans': '东北' },
      e: { en: 'East', es: 'Este', de: 'Osten', 'zh-Hant': '東', 'zh-Hans': '东' },
      se: { en: 'Southeast', es: 'Sureste', de: 'Südosten', 'zh-Hant': '東南', 'zh-Hans': '东南' },
      s: { en: 'South', es: 'Sur', de: 'Süden', 'zh-Hant': '南', 'zh-Hans': '南' },
      sw: { en: 'Southwest', es: 'Suroeste', de: 'Südwesten', 'zh-Hant': '西南', 'zh-Hans': '西南' },
      w: { en: 'West', es: 'Oeste', de: 'Westen', 'zh-Hant': '西', 'zh-Hans': '西' },
      nw: { en: 'Northwest', es: 'Noroeste', de: 'Nordwesten', 'zh-Hant': '西北', 'zh-Hans': '西北' },
    },
  }),
  camera: t.enum(['off', 'rare', 'often'] as const, {
    default: 'rare',
    label: { en: 'Camera moves', es: 'Movimientos de cámara', de: 'Kamerafahrten', 'zh-Hant': '鏡頭移動', 'zh-Hans': '镜头移动' },
    help: {
      en: 'Only in 3D. Now and then the camera swings slowly round the room and comes back, to show its depth. Off: it stays still.',
      es: 'Solo en 3D. De vez en cuando la cámara gira despacio por la habitación y vuelve, para que se vea su fondo. Apagado: se queda quieta.',
      de: 'Nur in 3D. Ab und zu schwenkt die Kamera langsam durch das Zimmer und kehrt zurück, damit man seine Tiefe sieht. Aus: Sie bleibt stehen.',
      'zh-Hant': '僅限 3D。鏡頭偶爾會緩緩繞房間轉一圈再回來，顯出房間的縱深。關閉：鏡頭保持不動。',
      'zh-Hans': '仅限 3D。镜头偶尔会缓缓绕房间转一圈再回来，显出房间的纵深。关闭：镜头保持不动。',
    },
    labels: {
      off: { en: 'Off', es: 'Apagado', de: 'Aus', 'zh-Hant': '關閉', 'zh-Hans': '关闭' },
      rare: { en: 'About every half hour', es: 'Cada media hora o así', de: 'Etwa jede halbe Stunde', 'zh-Hant': '大約每半小時', 'zh-Hans': '大约每半小时' },
      often: { en: 'About every ten minutes', es: 'Cada diez minutos o así', de: 'Etwa alle zehn Minuten', 'zh-Hant': '大約每十分鐘', 'zh-Hans': '大约每十分钟' },
    },
  }),
  swapSidesMs: t.duration({ default: 60 * 60_000, min: 60_000, label: { en: 'Swap sides every', es: 'Cambiar de lado cada', de: 'Seite wechseln alle', 'zh-Hant': '換邊間隔', 'zh-Hans': '换边间隔' }, advanced: true }),
});

type RoomOptions = (typeof roomOptions)['default'];

/**
 * The scene's settings. The zombie threshold is the `agents/sessions`
 * source's (`zombieMs`): a working session silent for half of it turns into
 * Schrödinger's box, and at all of it the source drops it.
 */
function sceneOptions(o: RoomOptions, zombieMs: number): SceneOptions {
  return { room: o.room, rooms: o.rooms, column: COLUMN[o.column], swapSidesMs: o.swapSidesMs, zombieMs };
}

/** Sunrise and sunset for the sky: the user's place, or the weather reading's if none is set. */
export function sunFor(now: number, weather: Weather | undefined, location: Location | undefined): SunTimes | null {
  const lat = location?.latitude ?? weather?.latitude;
  const lon = location?.longitude ?? weather?.longitude;
  return lat === undefined || lon === undefined ? null : sunTimes(new Date(now), lat, lon);
}

// ---------- Demo ----------
const MIN = 60_000;

function demoSession(now: number, id: string, project: string, state: SessionView['state'], sinceMin: number, extra: Partial<SessionView> = {}): SessionView {
  return {
    schemaVersion: 1,
    session_id: id,
    provider: 'claude',
    state,
    detail: '',
    project,
    cwd: `/home/dev/src/${project}`,
    repo: `/home/dev/src/${project}`,
    since: now - sinceMin * MIN,
    started: now - (sinceMin + 30) * MIN,
    updated: now - Math.min(sinceMin * MIN, 20_000),
    event: 'PreToolUse',
    ...extra,
  };
}

/** Simplified Chinese reads mainland China, where Claude and Gemini are not offered: its demo shows agents used there. */
const MAINLAND = /^zh-(hans|cn|sg)\b/i;

export function demoSessions(now: number, locale = 'en'): SessionView[] {
  if (MAINLAND.test(locale) || /^zh$/i.test(locale)) {
    return [
      demoSession(now, 'demo-api-7f3a', 'api', 'permission', 2, { provider: 'qwen', detail: 'run_shell_command: npm publish', event: 'PermissionRequest' }),
      demoSession(now, 'demo-web-1c9e', 'web-app', 'waiting', 6, { provider: 'kimi', event: 'Stop' }),
      demoSession(now, 'demo-infra-8c07', 'infra', 'active', 18, { provider: 'qwen', detail: 'edit: modules/network/main.tf', duck: true }),
      demoSession(now, 'demo-docs-9d11', 'docs', 'ready', 9, { provider: 'iflow', event: 'Stop' }),
    ];
  }
  return [
    demoSession(now, 'demo-api-7f3a', 'api', 'permission', 2, { detail: 'Bash: npm publish', event: 'PermissionRequest' }),
    demoSession(now, 'demo-web-1c9e', 'web-app', 'waiting', 6, { provider: 'codex', event: 'Stop' }),
    demoSession(now, 'demo-infra-8c07', 'infra', 'active', 18, { detail: 'Edit: modules/network/main.tf', duck: true }),
    demoSession(now, 'demo-docs-9d11', 'docs', 'ready', 9, { provider: 'gemini', event: 'Stop' }),
  ];
}

export function demoWeather(now: number): Weather {
  return {
    place: 'Madrid', latitude: 40.4168, longitude: -3.7038, temp: 17, feels: 16, code: 2, humidity: 58, wind: 12, night: false,
    days: [{ date: new Date(now).toISOString().slice(0, 10), code: 2, min: 9, max: 19, rain: 10 }],
    hours: [], fetched: now - 5 * MIN,
  };
}

/** The scene's gesture or walk for a frame of the animation (see `animation`). */
export function animationOf(a: AnimationFrame | undefined): Pick<SceneInput, 'anim' | 'move'> {
  if (!a) return {};
  const p = a.plan.params as { kind: string; id?: string; from?: Record<string, Placement> };
  if (p.kind === 'walk') return { move: { from: p.from ?? {}, t: a.t } };
  // The 3D room's camera move (see `cameraOf`): the scene stays as it is.
  if (p.kind === 'camera') return {};
  return { anim: gestureAt({ id: p.id ?? '', kind: p.kind as GestureKind }, a.i, a.plan.frames) };
}

/** What the room keeps of its own: the week's shelf and LEGO sets. */
interface RoomData {
  shelf: ShelfView | null;
  trophies: string[];
}

async function fetchRoom({ options, sources, now, dataDir, cacheDir, signal }: FetchContext<RoomOptions>): Promise<RoomData> {
  // The week's LEGO sets, noted when each build ends (see `animationEnded`).
  const trophies = thisWeek(loadTrophies(join(dataDir, 'trophies.json')), now);
  if (!options.shelf) return { shelf: null, trophies };
  const repos = filterProjects(sessionsOf(sources), options.projects).map((s) => s.repo);
  return { shelf: await readShelf(join(cacheDir || dataDir, 'shelf.json'), repos, now, signal), trophies };
}

function roomAnimationEnded({ plan, completed, dataDir, log }: AnimationEndContext<RoomOptions, RoomData>): void {
  // A set that got built to the end is a trophy for the week.
  if (!completed || (plan.params as { kind?: string } | undefined)?.kind !== 'montaje') return;
  const id = lastBuiltSet();
  if (!id) return;
  try {
    addTrophy(join(dataDir, 'trophies.json'), id, Date.now());
  } catch (err) {
    log(`could not note the trophy: ${err instanceof Error ? err.message : String(err)}`);
  }
}

const roomIdle = ({ sources, options }: StateContext<RoomOptions, RoomData>): boolean => !filterProjects(sessionsOf(sources), options.projects).some((s) => s.startsAt === undefined);

/** A gesture now and then (a blink, a tail, a yawn…) and a walk when a cat changes spot. */
function roomAnimation({ trigger, box, options, sources, now, location, prev, rnd }: AnimationContext<RoomOptions, RoomData>): AnimationPlan | null {
  const width = Math.max(1, Math.round(box.w)), height = Math.max(1, Math.round(box.h));
  const weather = sources['weather/current'] as Weather | undefined;
  const scene = { sessions: filterProjects(sessionsOf(sources), options.projects), now, width, height, options: sceneOptions(options, zombieMsOf(sources)) };
  const actors = sceneLayout(scene).actors;
  if (trigger === 'data') {
    // Someone moved (a session started, finished or changed what it does): the cats walk to their new spots.
    if (!prev) return null;
    const before = sceneLayout({ ...scene, sessions: filterProjects(sessionsOf(prev.sources), options.projects) }).actors;
    const from = placements(before);
    if (!significantMove(from, placements(actors))) return null;
    return { id: 'walk', frames: Math.round(MOVE_SECONDS * ANIM_FPS) + 1, fps: ANIM_FPS, params: { kind: 'walk', from: Object.fromEntries(from) } };
  }
  const around = surroundings({ ...scene, weather: weather ?? null, sun: sunFor(now, weather, location) });
  const list = candidates(actors, now, false, around).filter((c) => !UNSUPPORTED.has(c.kind));
  const pick = list[Math.floor(rnd() * list.length)];
  if (!pick) return null;
  const plan = planGesture(pick, ANIM_FPS, FORCED_KINDS.includes(pick.kind));
  // The plan says the frame to hold at; the SDK wants it as a fraction of the animation.
  return { id: plan.id, frames: plan.frames, fps: plan.fps, params: plan.params, interruptible: plan.interruptible, ...(plan.hold ? { hold: { at: plan.hold.at / (plan.frames - 1), ms: plan.hold.ms } } : {}) };
}

/** The scene of a frame: the sessions, the sky, the shelf and the gesture playing. */
function sceneInputOf(ctx: RenderContext<RoomOptions, RoomData>, width: number, height: number): SceneInput {
  const { now, options, sources } = ctx;
  const weather = sources['weather/current'] as Weather | undefined;
  return {
    sessions: filterProjects(sessionsOf(sources), options.projects),
    now,
    width,
    height,
    options: sceneOptions(options, zombieMsOf(sources)),
    words: wordsFor(ctx),
    weather: weather ?? null,
    sun: sunFor(now, weather, ctx.location),
    shelf: options.shelf ? ctx.data?.shelf ?? null : null,
    trophies: ctx.data?.trophies ?? [],
    ...animationOf(ctx.anim),
  };
}

/** Paints the room on the panel, with the 2D drawings or with `painter`. */
function paintRoomWidget(g: Graphics, ctx: RenderContext<RoomOptions, RoomData>, painter?: (width: number, height: number) => Painter | null): void {
  const { box } = ctx;
  useCanvas(ctx.canvas);
  // The cats and rooms painted, kept for the next thread (only in RAM: not where the cache falls back to the disk).
  useStore(ctx.cacheDir !== ctx.dataDir ? ctx.cacheDir : '');
  const width = Math.max(1, Math.round(box.w)), height = Math.max(1, Math.round(box.h));
  const input = sceneInputOf(ctx, width, height);
  if (painter) input.painter = painter(width, height);
  // Straight on the panel when it comes out the same (a whole-pixel box), else on a canvas of its own.
  if (width === box.w && height === box.h && canPaintOn(g, box.x, box.y)) paintScene(g, box.x, box.y, input);
  else g.drawImage(renderScene(input), box.x, box.y, box.w, box.h);
}

const roomDemo = ({ now, locale }: { now: number; locale: string }) => ({ sources: { 'agents/sessions': { sessions: demoSessions(now, locale), zombieMs: 15 * MIN }, 'weather/current': demoWeather(now) } });

// ---------- The camera, in 3D ----------
/** How often the camera moves in the 3D room: about once per period, in the first seconds of it. */
const CAMERA_EVERY = { off: 0, rare: 30 * MIN, often: 10 * MIN } as const;
/** The window at the start of each period when a gesture's turn becomes the camera's: shorter than the shortest gap, so once at most. */
const CAMERA_WINDOW_MS = 15_000;
/** How long the camera takes to swing and come back, and its frames per second. */
const CAMERA_SECONDS = 4;

/** The camera move of a frame of the 3D room's animation, if it is one. */
export function cameraOf(a: AnimationFrame | undefined): CameraMove | null {
  const p = a?.plan.params as { kind?: string; dir?: 1 | -1 } | undefined;
  return p?.kind === 'camera' ? { t: a!.t, dir: p.dir === -1 ? -1 : 1 } : null;
}

/** The camera's turn: at the start of each period (the same moment on every screen), one way and then the other. */
export function cameraPlan(now: number, every: number): AnimationPlan | null {
  if (!every || now % every >= CAMERA_WINDOW_MS) return null;
  const dir = Math.floor(now / every) % 2 ? -1 : 1;
  return { id: 'camera', frames: CAMERA_SECONDS * ANIM_FPS + 1, fps: ANIM_FPS, params: { kind: 'camera', dir } };
}

export const room = defineWidget({
  id: 'room',
  name: { en: 'Cats room', es: 'Habitación de gatos', de: 'Katzenzimmer', 'zh-Hant': '貓咪房間', 'zh-Hans': '猫咪房间' },
  description: {
    en: 'Each AI agent session is a cat in a room with the real sky outside: the ones that need you come forward, the ones working sit at their laptops in the back. Flat or in 3D, with light, shadows and a camera that moves now and then.',
    es: 'Cada sesión de un agente IA es un gato en una habitación con el cielo de verdad: los que te necesitan se acercan y los que trabajan se quedan al fondo con su portátil. Plana o en 3D, con luz, sombras y una cámara que se mueve de vez en cuando.',
    de: 'Jede Sitzung eines KI-Agenten ist eine Katze in einem Zimmer mit dem echten Himmel draußen: Wer dich braucht, kommt nach vorn; wer arbeitet, sitzt hinten am Laptop. Flach oder in 3D, mit Licht, Schatten und einer Kamera, die sich ab und zu bewegt.',
    'zh-Hant': '每個 AI 代理工作階段都是一隻貓，待在窗外是真實天空的房間裡：需要你的貓會走到前面，正在工作的則坐在後面對著筆電。可選平面或 3D，3D 有光影，鏡頭還會不時移動。',
    'zh-Hans': '每个 AI 智能体会话都是一只猫，待在窗外是真实天空的房间里：需要你的猫会走到前面，正在工作的则坐在后面对着笔记本电脑。可选平面或 3D，3D 有光影，镜头还会不时移动。',
  },
  icon: 'cat',
  category: 'scene',
  tags: ['agents', 'claude', 'gemini', 'codex', 'qwen', 'kimi', 'illustration', '3d'],
  chrome: 'bare',
  // From a phone-sized panel up, in either view: narrow, it shows the cat that matters and a count.
  size: { min: { w: 160, h: 160 }, preferred: { w: 1920, h: 462 } },
  options: roomOptions,
  sources: ['agents/sessions', 'weather/current'],
  // The wall clock moves every minute.
  redraw: 'minute',
  // The week's git log: a few minutes are plenty, a commit shows on the next read.
  intervalMs: 3 * MIN,
  fetch: fetchRoom,
  animationEnded: roomAnimationEnded,
  idle: roomIdle,
  // A gesture now and then (a blink, a tail, a yawn…) and a walk when a cat changes spot.
  animationGap: { minMs: 15_000, maxMs: 40_000 },
  animationCooldownMs: 10_000,
  // The same room on several screens: the same cat does the same at the same moment, since what it picks
  // depends on rnd, now and the sessions alone (Kiosko 0.2.22; older ones ignore it).
  animationSync: true,
  animation(ctx) {
    // In 3D, now and then the camera's turn instead of a gesture.
    if (ctx.trigger === 'idle' && ctx.options.view === '3d') {
      const cam = cameraPlan(ctx.now, CAMERA_EVERY[ctx.options.camera]);
      if (cam) return cam;
    }
    return roomAnimation(ctx);
  },
  render(g, ctx) {
    // Few colours (ink): the 3D light has nothing to say there, the 2D drawings are painted instead.
    if (ctx.options.view !== '3d' || ctx.theme.id === 'ink') return paintRoomWidget(g, ctx);
    const camera = cameraOf(ctx.anim);
    const weather = ctx.sources['weather/current'] as Weather | undefined;
    const lat = ctx.location?.latitude ?? weather?.latitude, lon = ctx.location?.longitude ?? weather?.longitude;
    const window = { facing: ctx.options.window, ...(lat !== undefined && lon !== undefined ? { lat, lon } : {}) };
    paintRoomWidget(g, ctx, (w, h) => painter3d(w, h, camera, window));
  },
  demo: roomDemo,
});

export const duel = defineInterlude({
  id: 'duel',
  name: { en: 'Quarter-hour duel', es: 'Duelo del cuarto de hora', de: 'Viertelstunden-Duell', 'zh-Hant': '一刻鐘決鬥', 'zh-Hans': '一刻钟决斗' },
  description: {
    en: 'Two of your sessions fight it out with laser swords in the cats room. The one with fewer uncommitted files wins. With a single session, it fights the bug.',
    es: 'Dos de tus sesiones se baten con espadas láser en la habitación de los gatos. Gana la que tiene menos ficheros sin commit. Con una sola, se bate con el bug.',
    de: 'Zwei deiner Sitzungen kämpfen im Katzenzimmer mit Laserschwertern. Wer weniger nicht committete Dateien hat, gewinnt. Mit nur einer Sitzung kämpft sie gegen den Bug.',
    'zh-Hant': '你的兩個工作階段在貓咪房間裡用光劍一決高下，未提交檔案較少的一方獲勝。只有一個工作階段時，就跟 bug 決鬥。',
    'zh-Hans': '你的两个会话在猫咪房间里用光剑一决高下，未提交文件较少的一方获胜。只有一个会话时，就跟 bug 决斗。',
  },
  icon: 'swords',
  options: t.object({ room: roomOptions.props.room, rooms: roomOptions.props.rooms, projects: roomOptions.props.projects }),
  sources: ['agents/sessions', 'weather/current'],
  fps: DUEL_FPS,
  async prepare(ctx) {
    useCanvas(ctx.canvas);
    // The cats and rooms painted, kept for the next thread (only in RAM: not where the cache falls back to the disk).
    useStore(ctx.cacheDir !== ctx.dataDir ? ctx.cacheDir : '');
    const weather = ctx.sources['weather/current'] as Weather | undefined;
    const words = wordsFor(ctx);
    const plan = planDuel(filterProjects(sessionsOf(ctx.sources), ctx.options.projects), ctx.now, words, zombieMsOf(ctx.sources));
    if (!plan) return null;
    const input = { plan, width: ctx.width, height: ctx.height, now: ctx.now, room: ctx.options.room, rooms: ctx.options.rooms, words, weather: weather ?? null, sun: sunFor(ctx.now, weather, ctx.location) };
    return prerenderDuel(input, ctx.canvas);
  },
  // Not over something that needs you: a permission or a session waiting.
  skip: ({ sources, options }) => filterProjects(sessionsOf(sources), options.projects).some((s) => s.state === 'permission' || s.state === 'waiting'),
});

export default definePlugin({
  id: 'cats',
  name: { en: 'Cats room', es: 'Habitación de gatos', de: 'Katzenzimmer', 'zh-Hant': '貓咪房間', 'zh-Hans': '猫咪房间' },
  version: VERSION,
  languages: ['en', 'es', 'de', 'zh-Hant', 'zh-Hans'],
  sdk: '^0.2.0',
  permissions: { exec: ['git'] },
  requires: ['agents/sessions'],
  optional: ['weather/current'],
  description: {
    en: 'Your AI agent sessions as cats in a room: what needs you comes forward. From aimonitor.',
    es: 'Tus sesiones de agentes IA como gatos en una habitación: lo que te reclama se acerca. De aimonitor.',
    de: 'Deine KI-Agenten-Sitzungen als Katzen in einem Zimmer: Was dich braucht, kommt nach vorn. Aus aimonitor.',
    'zh-Hant': '把你的 AI 代理工作階段變成房間裡的貓：需要你的會走到前面。來自 aimonitor。',
    'zh-Hans': '把你的 AI 智能体会话变成房间里的猫：需要你的会走到前面。来自 aimonitor。',
  },
  author: 'Kiosko',
  license: 'MIT',
  icon: 'cat',
  widgets: [room],
  interludes: [duel],
  templates: [
    {
      id: 'room',
      name: { en: 'Cats room', es: 'Habitación de gatos', de: 'Katzenzimmer', 'zh-Hant': '貓咪房間', 'zh-Hans': '猫咪房间' },
      icon: 'cat',
      wide: [
        { x: 0, y: 0, w: 7 / 10, h: 1, widgets: ['room'], chrome: 'bare' },
        { x: 7 / 10, y: 0, w: 3 / 10, h: 1, widgets: ['weather/forecast', 'mirror/countdown', 'mirror/onthisday', 'usage/rail'] },
      ],
      square: [
        { x: 0, y: 0, w: 1, h: 1, widgets: ['room'], chrome: 'bare' },
      ],
    },
    {
      // The same page with the room in 3D: the view is an option of the room, this only starts it so.
      id: 'room3d',
      name: { en: 'Cats room in 3D', es: 'Habitación de gatos en 3D', de: 'Katzenzimmer in 3D', 'zh-Hant': '3D 貓咪房間', 'zh-Hans': '3D 猫咪房间' },
      icon: 'cat',
      wide: [
        { x: 0, y: 0, w: 7 / 10, h: 1, widgets: [['room', { view: '3d' }]], chrome: 'bare' },
        { x: 7 / 10, y: 0, w: 3 / 10, h: 1, widgets: ['weather/forecast', 'mirror/countdown', 'mirror/onthisday', 'usage/rail'] },
      ],
      square: [
        { x: 0, y: 0, w: 1, h: 1, widgets: [['room', { view: '3d' }]], chrome: 'bare' },
      ],
    },
  ],
});
