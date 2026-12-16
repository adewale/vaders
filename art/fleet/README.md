# Vaders fleet

Open **Vaders.blend** in Blender 4.3 or later. Press Space to see the march. Frames 1 and 11 hold poses A and B. F12 renders the fleet with the studio lights. Each model has its own collection, with separate meshes for parts such as the hunter’s fangs and the captor’s hooks.

![The five-section flagship above three ranks of aliens and the cyan pilot](Fleet.jpg)

## What to look for

The models follow the silhouettes and colours in Vaders’ 14 × 8 masks. The most useful test is to shrink the art until a ship is 56 × 32 pixels. The pilot’s canopy should stay centred, the hunter should stand apart from its two escorts, and the splitter’s lenses should still resemble individual shards.

- **Contrast** comes from the dark visor and bright lenses. The diver points down. The captor folds its hooks inward. Shape still identifies the threat when colours are hard to distinguish.
- **Repetition** ties the invaders together. The same rim, lens and hinge shapes recur across the fleet. The colour of a wing stays consistent on both sides of the flagship.
- **Alignment** keeps the player on the firing axis and the flagship on five adjacent sprite slots. Each of its five groups carries a zero-based column number, with the reactor in column 2.
- **Proximity** groups each emitter with its own housing. Removing one section takes that section’s lights, vents and fittings with it.

## Testing the art in Vaders

The sheets are candidates for the browser. The game does not load them. The most conservative first use for the full models is in the wave introduction or a fleet guide, where there is room to see the joints. To try the sprites in play, draw the PNG tiles with the existing canvas loop and formation clock. Keep projectiles, danger markers, player numbers and shields on their existing layers. Keep the original masks for terminal rendering and the current hitboxes on both clients.

| File | Contents |
| --- | --- |
| `fleet.png` | Transparent 448 × 192 sheet with 56 × 32 cells |
| `fleet@2x.png` | The same layout with 112 × 64 cells |
| `fleet.json` | Tile size, row order, pose offsets and flagship sections |
| `Vaders.blend` | Editable fleet, materials, motion, lights and camera |
| `Fleet.jpg` | Compact preview of the scene |

Read the sheets from the top left. Pose A occupies rows 0–2, pose B occupies rows 3–5. The four pilot colours repeat because the pilot does not march. The last row of each pose has five adjacent flagship tiles, ordered left tip, left wing, core, right wing and right tip. In the game, Pilot maps to player and Saucer maps to UFO.

## Rebuild

Run these commands from the directory containing the scripts. They use Blender’s bundled Python, NumPy, Cycles and glTF exporter. Tested in Blender 4.3.2 on CPU. Use a fresh output folder to preserve hand edits.

```sh
blender --background --factory-startup --python-exit-code 1 --python fleet.py -- ./build
blender --background --factory-startup --python-exit-code 1 --python atlas.py -- ./build
blender --background ./build/Vaders.blend --python-exit-code 1 --python verify.py
```

Append `models`, `poster` or `renders` after `./build` on the first command to build only that part. The default builds all three. The model export includes one arranged fleet, fourteen individual GLBs and five standalone flagship sections. Section origins are shared so the parts line up when loaded together. The GLBs include the march on moving parts. The four player colour variants are in the sprite sheets. The 3D pilot uses cyan.

The generator constructs the scene from scratch. Save hand-edited scenes separately. The geometry check looks for open edges and disconnected details at five points in the march. It expects exactly five connected assemblies on the flagship. The atlas check rejects empty renders and cropped edges.
