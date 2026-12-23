# kiosko-plugin-cats

Your AI agent sessions as cats in a room: what needs you comes forward. From aimonitor.

A plugin for [Kiosko](https://github.com/kiosko-lcd/kiosko), the widget mosaic for small USB LCD panels.

![Cats room](docs/room.png)

## Install

In Kiosko, **Plugins → Install from npm** → `kiosko-plugin-cats`, then restart Kiosko. Or from a terminal:

```sh
npm install --prefix ~/.config/kiosko/plugins kiosko-plugin-cats
```

(macOS: `~/Library/Application Support/Kiosko/plugins`, Windows: `%APPDATA%\Kiosko\plugins`.)

## Requirements

- The `agents/sessions` source from [kiosko-plugin-agents](../kiosko-plugin-agents) (each session is a cat).
- Optional: `weather/current` from [kiosko-plugin-weather](../kiosko-plugin-weather) for the sky in the window.

## What it does on your machine

- **Runs**: `git`.

- Needs `agents/sessions` from [kiosko-plugin-agents](../kiosko-plugin-agents).
- Uses `weather/current` from [kiosko-plugin-weather](../kiosko-plugin-weather) when it is there.

## Widgets

### Cats room — `cats/room`

Each AI agent session is a cat in a room with the real sky outside: the ones that need you come forward, the ones working sit at their laptops in the back. Flat or in 3D, with light, shadows and a camera that moves now and then.

![Cats room](docs/room.png)

Uses: `agents/sessions`, `weather/current`.

| Option | Type | Default | |
|---|---|---|---|
| `view` | `2d` \| `3d` | `"2d"` | View. Flat drawings, or the same room with volume: light and shadows, the sun through the window and a camera that moves now and then. On few colours (ink) it is always drawn flat. |
| `room` | `rotate` \| `estudio` \| `cocina` \| `cabana` \| `atico` \| `oficina` \| `japonesa` \| `acuario` \| `arcade` \| `ventanal` \| `playa` \| `espacio` \| `antartida` \| `desierto` \| `bosque` | `"rotate"` | Room. Indoors or out, each with its own window, lamp and floor. |
| `rooms` | list | `[]` | Rooms to rotate through. With "A different one every day". Empty: all of them. |
| `projects` | list | `[]` | Projects. Which sessions get a cat. Empty: all. Project, repository or folder names or patterns, comma-separated: * matches anything, a leading ! leaves out (web-app, acme-*, !scratch). |
| `column` | `none` \| `right` \| `left` \| `alternate` | `"none"` | Strip without cats. Keeps a strip of the floor free, like the old card column. "Alternate" swaps sides now and then, against burn-in. |
| `shelf` | boolean | `true` | Week shelf. A cabinet at the back with a book per commit of yours this week and a binder per merged MR/PR. Read with git in the repos your sessions have been in. |
| `window` | `auto` \| `n` \| `ne` \| `e` \| `se` \| `s` \| `sw` \| `w` \| `nw` | `"auto"` | The window faces. Only in 3D. Where the sun comes in from: by the real position of the sun at the place in Settings, the patch of light on the floor leans one way in the morning and the other in the afternoon. Automatic: towards the equator (south in the northern hemisphere). |
| `camera` | `off` \| `rare` \| `often` | `"rare"` | Camera moves. Only in 3D. Now and then the camera swings slowly round the room and comes back, to show its depth. Off: it stays still. |
| `swapSidesMs` | duration (ms) | `3600000` | Swap sides every |

## Interludes

### Quarter-hour duel — `cats/duel`

Two of your sessions fight it out with laser swords in the cats room. The one with fewer uncommitted files wins. With a single session, it fights the bug. Add it in Kiosko → Screens → Interludes.

| Option | Type | Default | |
|---|---|---|---|
| `room` | `rotate` \| `estudio` \| `cocina` \| `cabana` \| `atico` \| `oficina` \| `japonesa` \| `acuario` \| `arcade` \| `ventanal` \| `playa` \| `espacio` \| `antartida` \| `desierto` \| `bosque` | `"rotate"` | Room. Indoors or out, each with its own window, lamp and floor. |
| `rooms` | list | `[]` | Rooms to rotate through. With "A different one every day". Empty: all of them. |
| `projects` | list | `[]` | Projects. Which sessions get a cat. Empty: all. Project, repository or folder names or patterns, comma-separated: * matches anything, a leading ! leaves out (web-app, acme-*, !scratch). |

### Gestures

Every now and then one cat does something short and the panel goes back to
rest: it blinks, flicks its tail, yawns, types, juggles, assembles a LEGO set,
walks to its new spot when a session changes… What it does depends on what
its session is doing (the tool it uses, git, the hour, the weather, the
room). They are animations of the tile (`animation` of the Kiosko SDK): a
gesture is asked every 15-40 s at most, at 12 fps, and new data cancels it
(a permission request, for example) and the room is repainted at once. The
screen's *max fps* caps the rate.

The same room on several screens gestures together (Kiosko 0.2.22 and
later): the same cat does the same thing at the same moment, on Kiosko on
other machines too when their clocks are synced. A walk starts together
when the screens see the change in the same half second.

Not here yet: the console game (needs the platformer of the agents plugin),
the fireman (the heat tower is another tile), the week's LEGO trophies on the
cabinet and the reactions to RAM, quota and network.

### Tall screens: the cat trees

A room is as long as a bar. On anything taller (a monitor, Full HD or 4K, a
square panel, one hung upright) the cats and everything else stay big, and
the room grows **up**: a high wall with more windows (outdoors, more sky) and
cat trees that reach the top. Cats like it high up: the ones at work take
their laptop to a platform, the ones asleep curl up on another, and with many
sessions the ones that no longer fit on the floor climb too instead of being
left out. What needs you never climbs: it stays in front, on the floor.

![Cats room on a monitor](docs/tall.webp)

Each room has its own: sisal posts indoors, palms on the beach, trees in the
forest, ice in Antarctica, rock in the desert, asteroids in space. In 2D and
in 3D, with the gestures, the camera and the duel. On a bar nothing changes.

| | |
|---|---|
| ![The forest, square](docs/tall-square.webp) | ![In 3D, at night](docs/tall-3d.webp) |

### The room in 3D — `view: 3d`

The room has two views, chosen per tile with the option `view` (in the
editor, *View*): `2d`, the flat drawings (the default, as it has always
been), or `3d`, the same room with volume: the same cats (each session keeps its coat and
its agent's collar), the same sky in the window, the same goings-on (who
comes forward, the laptops at the back, the sign boards, the bubbles, the
gestures and their props, the shelf and the trophies), with light from the
window by day and from the lamp at night, shadows on the floor, and a camera
that now and then swings slowly round the room and comes back.

![Cats room in 3D](docs/room3d.png)

![At night, in the attic](docs/room3d-night.png)

A camera move and three gestures, as the panel plays them: [docs/room3d.webm](docs/room3d.webm) (14 s).

How it is made, and what it costs:

- The cats, the boxes and the laptops are 3D models of rounded shapes,
  rendered by a small renderer of its own (no GPU, no WebGL): depth buffer,
  light per pixel, fur and stripes, eyes with their shine, soft shadows on
  the floor. The back wall is the 2D room's picture; the floor, the rug and
  the sill are rendered in 3D.
- The camera at rest is the one the 2D room was drawn from, so every cat
  stands exactly where the 2D one would, as big, and every tag, sign and
  prop the 2D scene draws lands in its place.
- Nothing is rendered twice: the floor once per light (day, dusk, night),
  each cat once per pose and spot; a new sky in the window (every ten
  minutes at most) only puts the 2D wall behind them again (about 10 ms),
  and a still frame only composes them (2-3 ms at 1920×462). A gesture
  renders only the parts that move (eyes, mouth, tail, ear), in the
  rectangle where they fall, over the rest drawn once: 2-20 ms a frame.
- A camera move does not render the room again: it is rendered once with a
  margin around, and each frame takes the wall from it as a plane and the
  floor in strips, each at its depth, and moves the cats with their spots
  (about 3 ms a frame, after ~0.5 s for the first). Four seconds at 12 fps,
  about every half hour (option `camera`: off, about every half hour, about
  every ten minutes), at the same moment on every screen. Slow, small, no
  flashes.
- The first paint of a room costs about 0.8 s at 1920×462 (0.3 s at
  800×480; the 2D room, 0.45 and 0.2 s). The renders are kept in memory:
  under 16 MB at 1920×462. In a sandboxed Kiosko with real sessions on a
  1920×462 bar, over 11 minutes with the camera every ten: the 3D room
  3-4 % of one core and 320-340 MB of Kiosko's memory, the 2D one 2.6 %
  and 311 MB (Kiosko alone, 0.3 % and 269 MB).

The light through the window: a patch on the floor with the shape of the
window and its bars, where the real sun puts it (its height and bearing at
the place in Settings, NOAA's equations; without a place, a sun that crosses
the south): long and slanting one way in the morning, short at noon, the
other way in the afternoon; warm and soft at sunrise and sunset, white at
noon; faint and diffuse with clouds, rain or fog; at night, with a clear sky
and a moon near full, a faint blue one. The cats in it are lit by it and
cast their shadow its way. Option `window`: where the window looks
(automatic: towards the equator). The room is deep and its window small:
the patch keeps the sun's order in a readable form (its slant halved, its
length stretched), not a measurement.

| | |
|---|---|
| ![Morning](docs/room3d-sun-morning.png) | ![Noon](docs/room3d-sun-noon.png) |
| ![Evening](docs/room3d-sun-evening.png) | ![Overcast](docs/room3d-sun-cloudy.png) |

The light changes slowly: it is drawn again when the sun has moved 2°
(every few minutes), over the floor already rendered (about 45 ms at
1920×462; the cats in it, when it has moved 6°, about 150 ms), never in a
still frame.

Sizes: from 160×160 up, in either view. On a small narrow panel it shows the cat
that matters and counts the rest, as the 2D room does when cropped. On a
few-colour theme (`ink`) the light has nothing to say: it paints the 2D
drawings instead. The options `window` and `camera` count only in 3D. The
template *Cats room in 3D* starts a page with the room in this view.

| | |
|---|---|
| ![800×480](docs/room3d-middle.png) | ![320×240](docs/room3d-small.png) ![172×320](docs/room3d-esp32.png) |

## Development

```sh
npm install
npm test          # node:test
npm run check     # TypeScript
npm run build     # dist/index.js, what Kiosko loads
```

To try it in a running Kiosko without publishing: `kiosko plugins link .` and restart Kiosko.

The 3D room's pictures and clip (`docs/room3d*`), with the sample data:
`node --conditions=source scripts/screenshots.ts` (see its header). End to end
with your real sessions in a sandboxed Kiosko, read only (the frames it saves
hold your project names: keep them private):
`scripts/e2e-sandbox.sh <kiosko checkout> <port>`. The room at the shapes
screens have, side by side: `node --conditions=source scripts/sizes.ts <folder> [2d|3d] [room] [WxH…]`.

Working on Kiosko and its plugins together: clone them side by side
(`kiosko/` and `kiosko-plugins/kiosko-plugin-cats/`) and run `npm install` in
`kiosko/`; its workspaces link every plugin found in `../kiosko-plugins`.

## License

MIT
