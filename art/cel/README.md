# Vaders cel artwork

The browser paints the original Vaders cel concept from live game snapshots.
The art is local to the browser. The terminal, simulation, messages and
collision rules are shared with Classic.

## Assets

- `actors-double.webp` and `actors-large.webp` are the same drawings, painted
  again at two and four times the size. The game loads the first only where a
  dense screen can show it. The workshop uses the second for close-ups.
- `actors.png` contains 56 drawings in 112 × 64 tiles. `actors.json` maps
  poses, player colours, the five independently destructible hull sections
  and the 16 reactor frames to their cells. The browser uses the shared
  formation pose and paints each ship inside its ordinary logical rectangle.
  While the sheet loads, the original bitmaps remain playable.
- `heroes.webp` holds the large cast for the launch, lobby and results screens,
  from the same drawings.
- Our side is pale metal, theirs is solid colour. Keep a new enemy clear of the
  four player colours, and give it a face of its own.
- The three `sky-*.webp` paintings are the background plates from the concept
  film. The blue planet spans waves 1–5, the red system 6–7 and the orbital
  station wave 8. The cycle repeats. Only the current painting and a new one
  needed for the next wave are requested.
- `layers/` holds the same paintings taken apart, so planets turn, rocks float
  and near things shift as you steer. `layers.json` says where each piece goes.
  [celSky.ts](../../web/src/renderer/celSky.ts) puts them together with WebGL2.
  A browser without a GPU shows the still painting instead.
- `type/` holds the lettering, Exo 2, with its licence and our two changes.
- The [cel renderer](../../web/src/renderer/celScene.ts) draws the other layers
  in the same 960 × 576 logical space. Shelter art is clipped against live
  barrier segments and torn at the edge of a missing one. Shots and flying
  ships are drawn between grid cells, within half a cell of the hull or shot
  that counts. A beam lights the entire unsafe lane. Returning pilots,
  captives and shields use the authoritative player state.
- Four music loops cover the hunt, abduction, flagship and last stand.
  `web/src/adapters/celAudioCues.json` indexes the short effects in a single
  audio file. They follow the same game events as the terminal. **M** controls
  effects and **N** controls music.

## Rebuilding

The PNG, WebP and MP3 files are shipped in the checkout. A normal game build
needs no art tools. From the repository root, with Node and
`@napi-rs/canvas` 0.1.100 available, run

```sh
node art/cel/actors.cjs
node art/cel/actors.cjs --check
node art/cel/actors.cjs --double         # for dense screens
node art/cel/actors.cjs --double --check
node art/cel/actors.cjs --large          # the workshop's copy
node art/cel/actors.cjs --large --check
node art/cel/heroes.cjs
node art/cel/heroes.cjs --check
```

To regenerate the MP3 files and cue table, use Python with NumPy and SciPy,
plus FFmpeg with the libmp3lame encoder.

```sh
python3 -B art/cel/music.py
```

To take the paintings apart again, use Python with NumPy, SciPy and
OpenCV. It takes about half a minute.

```sh
python3 art/cel/backdrop.py
```

To test the art and sound paths without launching a room, run

```sh
cd web
bun run test -- src/renderer/cel src/adapters/celAudio src/components/ArtStyle
```
