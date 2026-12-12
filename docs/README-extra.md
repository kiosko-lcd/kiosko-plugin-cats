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


### The room in 3D — `view: 3d`

The room has two views, chosen per tile with the option `view` (in the
editor, *View*): `2d`, the flat drawings (the default, as it has always
been), or `3d`, the same room with volume: the same cats (each session keeps its coat and
its agent's collar), the same sky in the window, the same goings-on (who
comes forward, the laptops at the back, the sign boards, the bubbles, the
gestures and their props, the shelf and the trophies), with light from the
window by day and from the lamp at night, shadows on the floor, and a camera
that now and then swings slowly round the room and comes back.

![Cats room in 3D](room3d.png)

![At night, in the attic](room3d-night.png)

A camera move and three gestures, as the panel plays them: [room3d.webm](room3d.webm) (14 s).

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
| ![Morning](room3d-sun-morning.png) | ![Noon](room3d-sun-noon.png) |
| ![Evening](room3d-sun-evening.png) | ![Overcast](room3d-sun-cloudy.png) |

The light changes slowly: it is drawn again when the sun has moved 2°
(every few minutes), over the floor already rendered (about 45 ms at
1920×462; the cats in it, when it has moved 6°, about 150 ms), never in a
still frame.

Sizes: from 160×160 up, in either view. On a narrow panel it shows the cat
that matters and counts the rest, as the 2D room does when cropped. On a
few-colour theme (`ink`) the light has nothing to say: it paints the 2D
drawings instead. The options `window` and `camera` count only in 3D. The
template *Cats room in 3D* starts a page with the room in this view.

| | |
|---|---|
| ![800×480](room3d-middle.png) | ![320×240](room3d-small.png) ![172×320](room3d-esp32.png) |
