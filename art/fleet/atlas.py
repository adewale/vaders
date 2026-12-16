"""Bake orthographic Cycles renders into the two 56 x 32 sprite poses.
Run in Blender after fleet.py. Pass the same output directory after --.
"""

from pathlib import Path
import json
import sys
import bpy
import numpy as np

root = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
rows = [
    ["Pilot", "Pilot-2", "Pilot-3", "Pilot-4", "Squid", "Crab", "Octopus", "Saucer"],
    ["Diver", "Hunter", "Escort", "Weaver", "Splitter", "Shard", "Commander", "Captor"],
    ["Flagship"],
]


def render_sheet(scale):
    w, h = 56 * scale, 32 * scale
    canvas = np.zeros((6 * h, 8 * w, 4), dtype="f")
    for pose in (0, 1):
        for row, names in enumerate(rows):
            for col, name in enumerate(names):
                file = name + ("-b" if pose and not name.startswith("Pilot") else "")
                src = bpy.data.images.load(str(root / "renders" / f"{file}.png"), check_existing=False)
                pixels = np.empty(src.size[0] * src.size[1] * 4, dtype="f")
                src.pixels.foreach_get(pixels)
                pixels = pixels.reshape(src.size[1], src.size[0], 4)
                sw = 5 * w if name == "Flagship" else w
                assert src.size[1] % h == 0 and src.size[0] % sw == 0
                alpha = pixels[:, :, 3]
                assert alpha.max() > 0.95 and not np.any(alpha[[0, -1], :] > 0.5), file
                assert not np.any(alpha[:, [0, -1]] > 0.5), file
                # Blender buffers are bottom-up, scene-linear and premultiplied.
                block = pixels.reshape(h, src.size[1] // h, sw, src.size[0] // sw, 4)
                x, y = col * w, (5 - row - 3 * pose) * h
                canvas[y : y + h, x : x + sw] = block.mean(axis=(1, 3))
                bpy.data.images.remove(src)
    dst = bpy.data.images.new("Fleet", width=w * 8, height=h * 6, alpha=True, float_buffer=True)
    dst.pixels.foreach_set(canvas.ravel())
    # The source renders already include the studio view transform.
    scene = bpy.context.scene
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"
    scene.render.dither_intensity = 0
    file = root / ("fleet.png" if scale == 1 else "fleet@2x.png")
    dst.save_render(str(file), scene=scene)
    bpy.data.images.remove(dst)


for resolution in (1, 2):
    render_sheet(resolution)
(root / "fleet.json").write_text(
    json.dumps(
        {
            "tile": [56, 32],
            "poseRows": {"a": 0, "b": 3},
            "rows": rows,
            "flagship": ["leftTip", "leftWing", "core", "rightWing", "rightTip"],
        },
        indent=2,
    )
    + "\n"
)
