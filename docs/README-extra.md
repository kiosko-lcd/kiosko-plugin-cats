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

