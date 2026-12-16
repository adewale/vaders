"""Build the Vaders fleet in Blender. One Blender unit corresponds to one mask pixel.
Run via blender --background --factory-startup --python fleet.py -- OUTPUT [mode].
Front faces -Y. Z is up. Modifier stacks are kept in the .blend.
"""

import bpy
import bmesh
import math
import sys
from pathlib import Path
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
out = Path(argv[0]).resolve()
mode = argv[1] if len(argv) > 1 else "all"
for sub in ("models", "renders"):
    (out / sub).mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.name = "Vaders  /  Chapter 01"
sc.unit_settings.system = "NONE"
sc.render.engine = "CYCLES"
sc.cycles.use_denoising = False
sc.cycles.max_bounces = 4
sc.cycles.diffuse_bounces = 2
sc.cycles.glossy_bounces = 2
sc.render.resolution_percentage = 100
sc.render.image_settings.file_format = "PNG"
sc.view_settings.view_transform = "AgX"
sc.view_settings.look = "AgX - Medium High Contrast"
sc.world = bpy.data.worlds.new("Softbox")
sc.world.use_nodes = True
sc.world.node_tree.nodes["Background"].inputs[0].default_value = (0.24, 0.23, 0.37, 1)
sc.world.node_tree.nodes["Background"].inputs[1].default_value = 0.44
bpy.context.preferences.filepaths.save_version = 0
rad = math.radians
sides = (-1, 1)


def rgb(code):
    def linear(n):
        return n / 12.92 if n < 0.04045 else ((n + 0.055) / 1.055) ** 2.4

    return tuple(linear(int(code[i : i + 2], 16) / 255) for i in (0, 2, 4)) + (1,)


def finish(label, code, metal=0.28, rough=0.28, emit=0):
    m = bpy.data.materials.new(label)
    m.diffuse_color = rgb(code)
    m.metallic, m.roughness = metal, rough
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    for key, value in [
        ("Base Color", m.diffuse_color),
        ("Metallic", metal),
        ("Roughness", rough),
        ("Coat Weight", 0.24 if not emit else 0),
        ("Coat Roughness", 0.2),
    ]:
        bsdf.inputs[key].default_value = value
    if emit:
        bsdf.inputs["Emission Color"].default_value = m.diffuse_color
        bsdf.inputs["Emission Strength"].default_value = emit
    return m


ink = finish("Graphite / joints", "182032", 0.58, 0.33)
visor = finish("Obsidian / optical recess", "070c1c", 0.24, 0.18)
steel = finish("Brushed cold titanium", "64748f", 0.75, 0.32)
white = finish("Porcelain", "eff6ff", 0.28, 0.22)
gold = finish("Gilt", "ffb930", 0.69, 0.2)
glass = finish("Blue quartz", "0a427e", 0.55, 0.14)
ice = finish("Plasma / ice", "4ffaff", 0.08, 0.21, 3.7)
lamp = finish("Phosphor / warm", "fff4bb", 0.04, 0.23, 4.6)
hot = finish("Plasma / orange", "ff5012", 0.08, 0.24, 3.2)
pink = finish("Plasma / orchid", "ff69fa", 0.04, 0.22, 3.2)
mint = finish("Phosphor / green", "abff7d", 0.08, 0.2, 2.9)
# Shell, shade and raised enamel. Their hues follow the in-game role colours.
paints = {
    "Pilot": ("00dbed", "006ea8", "7bffff"),
    "Squid": ("ff3638", "ae0c28", "ff7661"),
    "Crab": ("ffab04", "d85103", "ffde4e"),
    "Octopus": ("49e841", "069649", "a3ff59"),
    "Saucer": ("ef45da", "8d169b", "fc9ef4"),
    "Diver": ("ff4f39", "b11230", "ff9364"),
    "Hunter": ("fb2664", "a30847", "ff83a4"),
    "Escort": ("559bf6", "2448bd", "a3dcff"),
    "Weaver": ("1ee5bc", "007f9d", "88ffef"),
    "Splitter": ("ad53f4", "6029b6", "eaa0ff"),
    "Shard": ("e290ff", "8140bf", "ffcbff"),
    "Commander": ("ffba12", "e25408", "fff091"),
    "Captor": ("d354ff", "6c24bd", "f8adff"),
    "Flagship": ("b6cff8", "4259a2", "e9f4ff"),
}
fleet = {}
roots = {}
positions = {}


def empty(label, loc=(0, 0, 0), owner=None):
    obj = bpy.data.objects.new(label, None)
    col.objects.link(obj)
    obj.empty_display_type = "PLAIN_AXES"
    obj.empty_display_size = 0.45
    obj.parent = owner
    obj.location = loc
    return obj


def begin(name, x, z, scale=1, pitch=0, yaw=0, bank=0):
    global col, root, parent, shell, shade, trim
    col = bpy.data.collections.new(name)
    sc.collection.children.link(col)
    root = parent = empty(name)
    roots[name], fleet[name] = root, col
    positions[name] = ((x, 0, z), (rad(pitch), rad(bank), rad(yaw)), scale)
    root["role"] = name
    shell, shade, trim = [
        finish(name + " / " + t, c) for t, c in zip(("Shell", "Undercoat", "Ridge"), paints[name])
    ]


def part(tag):
    global parent
    parent = empty(root.name + " / " + tag, owner=root)
    return parent


def mesh(label, verts, faces, mat, bevel=0.09):
    data = bpy.data.meshes.new(label)
    data.from_pydata(verts, [], faces)
    bm = bmesh.new()
    bm.from_mesh(data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(data)
    bm.free()
    data.update()
    obj = bpy.data.objects.new(label, data)
    col.objects.link(obj)
    obj.parent = parent
    data.materials.append(mat)
    if bevel:
        b = obj.modifiers.new("Edge catch", "BEVEL")
        b.width, b.segments, b.limit_method = bevel, 2, "ANGLE"
        b.angle_limit = rad(17)
        b.harden_normals = True
        b.use_clamp_overlap = True
        n = obj.modifiers.new("Broad planes", "WEIGHTED_NORMAL")
        n.keep_sharp = True
    return obj


def bridge(label, rings, mat, bevel):
    n = len(rings[0])
    k = n * (len(rings) - 1)
    faces = [list(range(n)), list(range(k, k + n))[::-1]]
    for i in range(0, k, n):
        for j in range(n):
            a, b = i + j, i + (j + 1) % n
            faces.append((a, b, b + n, a + n))
    return mesh(label, [v for r in rings for v in r], faces, mat, bevel)


def shellform(label, mat, levels, bevel=0.11, x=0):
    """Each level controls elevation, half-width, half-depth, chamfer and fore-aft offset."""
    rings = []
    for z, w, d, c, *shift in levels:
        y = shift[0] if shift else 0
        c = min(w * 0.92, d * 0.92, c)
        rings.append(
            [
                (x + a, y + b, z)
                for a, b in [
                    (-w + c, -d),
                    (w - c, -d),
                    (w, -d + c),
                    (w, d - c),
                    (w - c, d),
                    (-w + c, d),
                    (-w, d - c),
                    (-w, -d + c),
                ]
            ]
        )
    return bridge(label, rings, mat, bevel)


def plate(label, mat, points, y, depth, bevel=0.08, side=1):
    return bridge(
        label, [[(side * x, v, z) for x, z in points] for v in (y - depth / 2, y + depth / 2)], mat, bevel
    )


def box(label, mat, x, y, z, w, d, h, bevel=0.075, angle=0):
    obj = plate(label, mat, [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)], 0, d, bevel)
    obj.location = (x, y, z)
    obj.rotation_euler[1] = rad(angle)
    return obj


def drum(label, mat, x, y, z, r, depth, axis="Y", n=12, bevel=0.045, end=None):
    def ring(v, radius):
        verts = []
        for j in range(n):
            a = (j + 0.5) * math.tau / n
            u, w = radius * math.cos(a), radius * math.sin(a)
            xyz = (u, v, w) if axis == "Y" else (u, w, v) if axis == "Z" else (v, u, w)
            verts.append(tuple(Vector((x, y, z)) + Vector(xyz)))
        return verts

    return bridge(label, [ring(-depth / 2, r), ring(depth / 2, end or r)], mat, bevel)


def spar(label, mat, a, b, width, depth, bevel=0.08):
    x, z = b[0] - a[0], b[2] - a[2]
    return box(
        label,
        mat,
        (a[0] + b[0]) / 2,
        (a[1] + b[1]) / 2,
        (a[2] + b[2]) / 2,
        math.hypot(x, z) + width * 0.55,
        depth,
        width,
        bevel,
        -math.degrees(math.atan2(z, x)),
    )


def hinge(s, x, y, z, r=0.48):
    drum("Bearing", ink, s * x, y, z, r, 1.1)
    drum("Hub", steel, s * x, y - 0.55, z, r * 0.72, 0.13)
    drum("Hex socket", visor, s * x, y - 0.63, z, r * 0.35, 0.06, n=6, bevel=0.018)


def optics(width, z, y, spacing, lum=lamp, height=1.48, size=1.28, cant=0):
    w, h = width / 2, height / 2
    shape = [
        (-w + 0.42, h),
        (w - 0.42, h),
        (w, h - 0.38),
        (w - 0.35, -h + 0.22),
        (w - 0.65, -h),
        (-w + 0.65, -h),
        (-w + 0.35, -h + 0.22),
        (-w, h - 0.38),
    ]
    for factor, mat, v in [(1.085, shade, y + 0.08), (1, visor, y - 0.13)]:
        plate(
            "Optic surround" if mat == shade else "Visor",
            mat,
            [(x * factor, z + u * factor) for x, u in shape],
            v,
            0.36,
            0.105,
        )
    for s in sides:
        box("Lens socket", ink, s * spacing, y - 0.32, z, size + 0.29, 0.2, h * 1.37, 0.08, -s * cant)
        box("Eye", lum, s * spacing, y - 0.433, z, size, 0.16, h * 0.99, 0.07, -s * cant)


def vents(s, x, y, z, count=3, angle=0, space=0.38, height=0.46, mat=ink):
    for i in range(count):
        box("Vent", mat, s * (x + i * space), y, z, 0.18, 0.16, height, 0.035, s * angle)


def engine(x, y, z, radius, glow=ice):
    drum("Ceramic nozzle", ink, x, y, z, radius, 0.84, "Z", 12, 0.06, radius * 0.86)
    drum("Lip", steel, x, y, z - 0.36, radius * 1.03, 0.2, "Z")
    drum("Recess", visor, x, y, z - 0.49, radius * 0.84, 0.09, "Z")
    drum("Emitter", glow, x, y, z - 0.545, radius * 0.59, 0.08, "Z")


def foot(s, x, z, end, y, width, enamel):
    # The shins sit in the shadow of the hull. Carry the lit colour down to the toes.
    xe, ze = end
    spar("Link", shade, (s * x, y, z), (s * xe, y, ze), width, 0.92)
    spar("Greave", enamel, (s * x, y - 0.15, z), (s * xe, y - 0.15, ze), width * 0.9, 1.01)
    box("Toe", shell, s * xe, y - 0.21, ze, width * 1.22, 1.24, width * 0.81, 0.13)
    hinge(s, x, y - 0.26, z, width * 0.5)


# The ship retains the three raised points at its nose and the two exhaust gaps.
begin("Pilot", 0, -21.8, 1.43, -15, -9, -5)
part("Keel")
shellform(
    "Fuselage",
    shell,
    [(-3.34, 2.5, 1.7, 0.5), (-1.5, 2.9, 2.35, 0.83), (1.3, 2.32, 1.82, 0.67), (3.85, 1.31, 1.12, 0.38)],
    0.17,
)
shellform(
    "Cockpit seal",
    ink,
    [
        (-2.13, 1.86, 1.09, 0.46, -1.74),
        (-1.16, 1.83, 1.34, 0.52, -1.85),
        (1.85, 1.18, 0.8, 0.37, -1.52),
        (2.65, 0.61, 0.4, 0.21, -1.35),
    ],
)
shellform(
    "Canopy",
    glass,
    [
        (-1.57, 1.55, 1.03, 0.49, -2.14),
        (-0.55, 1.46, 1.21, 0.49, -2.29),
        (1.63, 1.01, 0.68, 0.31, -1.85),
        (2.34, 0.52, 0.41, 0.18, -1.51),
    ],
    0.13,
)
box("Cockpit sill", white, 0, -3.06, -1.78, 2.82, 0.38, 0.24, 0.08)
box("Canopy reflection", ice, -0.61, -3.41, -0.48, 0.7, 0.08, 0.16, 0.028)
box("Nose", white, 0, 0, 3.86, 2.56, 2.14, 0.45, 0.15)
box("Beacon", ice, 0, -1.08, 3.88, 0.83, 0.09, 0.2, 0.04)
box("Intake", ink, 0, -1.97, -2.85, 3.16, 0.52, 0.87, 0.12)
for x in range(-3, 4):
    box("Grille", steel, x * 0.38, -2.27, -2.86, 0.17, 0.13, 0.59, 0.02)
engine(0, 0, -3.52, 1.37)
for s in sides:
    part("Port" if s < 0 else "Starboard")
    plate("Wing spar", shade, [(1.5, 2.34), (6.94, -1.98), (6.94, -3.33), (1.5, -2.85)], 0.05, 2.25, 0.14, s)
    plate("Wing", shell, [(1.76, 2.97), (6.9, -1.71), (6.9, -2.51), (2.15, -2.31)], -0.77, 1.48, 0.13, s)
    plate(
        "Racing stripe", white, [(3.28, 1.45), (3.84, 0.94), (5.69, -1.73), (4.76, -1.73)], -1.53, 0.11, 0.03, s
    )
    plate(
        "Shoulder",
        trim,
        [(1.07, 3.56), (2.05, 3.03), (3.58, 1.52), (3.11, -0.67), (2.23, -1.57)],
        -1.21,
        1.49,
        0.11,
        s,
    )
    shellform(
        "Wingtip pod",
        shell,
        [(-3.8, 0.96, 1.48, 0.48), (-1.47, 0.96, 1.44, 0.35), (-0.32, 0.57, 0.81, 0.25)],
        0.12,
        s * 6.06,
    )
    box("Marker", ice, s * 6, -1.49, -2.5, 1.12, 0.2, 0.27, 0.05)
    engine(s * 4.12, 0.22, -2.93, 1.09)
    plate(
        "Intake rake",
        ink,
        [(2.47, -0.65), (3.64, 0.13), (4.19, -0.9), (3.1, -2.39), (2.47, -1.82)],
        -1.63,
        0.78,
        0.12,
        s,
    )
    vents(s, 2.96, -2.055, -1.12, 3, 22, 0.36, 0.76, steel)
    box("Rear access", shade, s * 1.68, 1.73, -1.23, 1.33, 1.11, 2.96, 0.15)
    vents(s, 1.31, 2.32, -1.46, 3, 0, 0.34, 0.9)

begin("Squid", -24, 12.1, 1, 2, 10, 4)
part("Mantle")
coral = finish("Squid / Coral", "ff312b", 0.22, 0.33, 0.38)
shellform(
    "Mantle",
    shell,
    [(-0.61, 5.85, 2.52, 1.18), (0.63, 6.1, 2.83, 1.37), (1.86, 4.28, 2.51, 1.11), (4.09, 1.38, 1.6, 0.62)],
    0.17,
)
shellform("Lower band", coral, [(-0.98, 4.33, 2.12, 0.92), (-0.45, 5.66, 2.54, 1.2)])
shellform("Crest", trim, [(1.93, 0.82, 2.62, 0.33), (4.28, 0.61, 1.67, 0.32)], 0.08)
optics(8.22, 0.67, -2.78, 1.96, height=2.07, size=1.56)
plate("Nose guard", shell, [(-0.88, 1.83), (0.88, 1.83), (0.47, 0.15), (-0.47, 0.15)], -2.85, 0.94)
for s in sides:
    box("Temple", coral, s * 5.08, -1.53, 0.32, 1.48, 1.82, 1.45, 0.23)
    vents(s, 4.86, -2.45, 0.32, 2, -10, 0.4, 0.78, shade)
# The inner toes meet on the first beat. Each fork fans out on the second.
for s in sides:
    part("Left tendrils" if s < 0 else "Right tendrils")
    foot(s, 2.97, -0.56, (4.82, -3.78), -0.12, 1.27, coral)
    foot(s, 2.27, -0.36, (0.68, -3.02), -1.2, 1.07, coral)

begin("Crab", -8, 12.1, 1, 0, 4, -3)
part("Thorax")
amber = finish("Crab / Amber", "ffa205", 0.22, 0.31, 0.36)
shellform(
    "Thorax",
    shell,
    [(-1.57, 3.72, 1.88, 0.71), (-0.75, 4.39, 2.53, 0.86), (0.63, 4.02, 2.59, 0.9), (1.46, 3.11, 1.77, 0.71)],
    0.19,
)
optics(7.34, 0.01, -2.53, 2.25, ice, 1.8, 1.31, 12)
for s in sides:
    spar("Feeler", amber, (s * 0.97, 0, 1.12), (s * 2.36, 0, 3.67), 0.81, 0.91)
    box("Feeler cap", trim, s * 2.43, 0, 3.78, 1.23, 1.23, 1.1, 0.17)
    foot(s, 3.53, -1.03, (4.46, -3.02), 0.54, 1.03, amber)
    foot(s, 1.22, -1.17, (1.82, -3.76), -0.48, 1.28, amber)
    hinge(s, 4.13, -1.01, -0.46, 0.75)
for s in sides:
    part("Left claw" if s < 0 else "Right claw")
    plate(
        "Pincer",
        shell,
        [
            (3.73, -0.12),
            (5.08, 0.45),
            (5.95, 3.77),
            (6.94, 4.12),
            (6.94, -0.42),
            (6.28, -1.83),
            (3.64, -1.17),
        ],
        0.04,
        1.98,
        0.15,
        s,
    )
    plate(
        "Thumb",
        trim,
        [(4.83, 0.02), (4.26, 2.39), (4.74, 2.16), (5.94, 0.41), (5.67, -0.51)],
        -0.51,
        1.39,
        0.09,
        s,
    )
    box("Cuff", shade, s * 6.01, -1.04, -0.65, 1.39, 0.29, 0.67, 0.12)
    box("Claw inlay", amber, s * 6.01, -1.21, -0.65, 0.86, 0.1, 0.29, 0.03)

begin("Octopus", 8, 12.1, 1, 2, -4, 3)
part("Bell")
lime = finish("Octopus / Lime", "56ec32", 0.2, 0.34, 0.28)
shellform(
    "Bell",
    shell,
    [
        (0.02, 4.94, 2.34, 1.01),
        (0.91, 6.17, 2.73, 1.1),
        (2.42, 6.01, 2.86, 1.55),
        (3.78, 4.55, 2.44, 1.24),
        (4.14, 3.48, 1.92, 0.72),
    ],
    0.33,
)
shellform("Skirt", shade, [(-0.58, 4.07, 2.14, 1.03), (0.12, 5.13, 2.37, 0.95), (0.52, 5.22, 2.31, 1)])
optics(8.53, 1.78, -2.79, 2.08, mint, 2.12, 1.72, -9)
for s in sides:
    vents(s, 0.44, -2.6, 3.39, 3, -14, 0.42, 0.42, shade)
    box("Cheek", trim, s * 5.03, -2.15, 1.74, 0.93, 1.08, 1.65, 0.22)
# Stagger the eight arms in depth. Pair the short curls and the long sweeps
# in projection, leaving daylight between the four groups at sprite size.
for s in sides:
    part("Left arms" if s < 0 else "Right arms")
    for mat, y, xe, ze, contour in (
        (shade, 1.45, 1.74, -2.49, [(1.09, 0.29), (2.27, 0.29), (2.14, -2.61), (1.27, -2.61)]),
        (
            shell,
            -1.32,
            0.99,
            -2.32,
            [
                (1.44, 0.37),
                (2.51, 0.37),
                (2.12, -1.78),
                (1.31, -2.59),
                (0.53, -2.46),
                (0.52, -1.72),
                (1.18, -1.32),
            ],
        ),
        (
            shade,
            1.06,
            4.42,
            -3.63,
            [(2.84, 0.51), (4.16, 0.51), (4.12, -1.52), (5.01, -3.79), (3.98, -3.92), (3.01, -2.78)],
        ),
        (
            lime,
            -0.46,
            5.49,
            -3.18,
            [
                (3.28, 0.33),
                (4.92, 0.42),
                (4.67, -1.08),
                (5.01, -2.47),
                (6.09, -2.6),
                (5.97, -3.86),
                (4.29, -4.09),
                (3.39, -2.31),
            ],
        ),
    ):
        plate("Arm", mat, contour, y, 1.21, 0.16, s)
        drum("Sucker", trim, s * xe, y - 0.59, ze, 0.57, 0.36, n=10, bevel=0.08)
        drum("Contact", shade, s * xe, y - 0.79, ze, 0.31, 0.13, n=8)

begin("Saucer", 24, 12.1, 1, 0, -10, -6)
part("Cabin")
drum("Cabin", shell, 0, 0, 2.27, 5.15, 2.47, "Z", 16, 0.12, 2.41)
drum("Top window", glass, 0, 0, 3.43, 2.42, 1.08, "Z", 16, 0.11, 1.53)
drum("Aerial", pink, 0, 0, 3.92, 1.65, 0.24, "Z", 16)
drum("Hull", shade, 0, 0, -0.61, 4.65, 1.74, "Z", 16, 0.15, 6.82)
drum("Equator", shell, 0, 0, 0.24, 6.93, 0.83, "Z", 16, 0.13, 6.19)
drum("Belt", visor, 0, 0, 0.92, 6.03, 0.79, "Z", 16, 0.08, 5.29)
for i in range(16):
    a = i * math.tau / 16
    o = box(
        "Porthole",
        lamp if i % 2 == 0 else pink,
        5.51 * math.sin(a),
        -5.51 * math.cos(a),
        0.98,
        1.28,
        0.48,
        0.45,
        0.12,
    )
    o.rotation_euler.z = a
drum("Lift ring", pink, 0, 0, -1.46, 4.68, 0.23, "Z", 16)
drum("Belly", ink, 0, 0, -1.93, 2.09, 0.8, "Z", 16, 0.13, 4.81)
engine(0, 0, -2.5, 1.65, pink)
for s in sides:
    spar("Landing strut", steel, (s * 3.66, -1, -1.32), (s * 2.42, -1, -3.39), 0.52, 1)
    box("Skid", shell, s * 2.46, -1, -3.49, 1.48, 1.64, 0.79, 0.12)

# Raiders. Each fork, feeler and wing is a separate assembly for posing.
begin("Diver", -24, 1.2, 1, -6, 10, -9)
part("Nose")
shellform(
    "Dive bell",
    shell,
    [
        (-3.95, 0.63, 1, 0.23, -0.42),
        (-1.62, 2.74, 2.09, 0.95),
        (0.31, 4.29, 2.41, 0.86),
        (2.05, 3.31, 2, 0.78),
        (2.96, 1.66, 1.61, 0.59),
    ],
)
optics(6.48, 0.04, -2.32, 1.63, lamp, 1.62, 1.49, 16)
plate("Keel", trim, [(-1.98, -1.14), (0, -1.8), (1.98, -1.14), (0, -3.66)], -1.96, 0.56)
for s in sides:
    part("Left vane" if s < 0 else "Right vane")
    plate(
        "Sweep",
        shell,
        [(2.06, 0.66), (4.65, 1.49), (6.66, 3.91), (7, 3.72), (6.35, 0.17), (4.56, -1.34), (2.23, -1.95)],
        0.07,
        2.31,
        0.13,
        s,
    )
    plate(
        "Leading edge",
        shade,
        [(2.06, -1.37), (4.53, -0.84), (6.65, 0.8), (6.12, -0.48), (3.15, -2.52)],
        -0.09,
        1.72,
        0.09,
        s,
    )
    plate("Chevron", trim, [(4.18, 1.25), (5.54, 2.64), (5, 0.29), (4.04, -0.36)], -1.12, 0.23, 0.06, s)
    hinge(s, 3.51, -1.1, 0.16, 0.51)
    drum("Exhaust", ink, s * 1.63, 0.47, 2.62, 1.02, 1.25, "Z")
    drum("Burner", hot, s * 1.63, 0.47, 3.27, 0.73, 0.21, "Z")

begin("Hunter", -8, 1.2, 1, -3, 8, 5)
part("Head")
shellform(
    "Brow",
    shell,
    [(-2.4, 2.41, 1.41, 0.56), (-0.9, 4.74, 2.16, 0.9), (1.38, 4.37, 2.34, 1.11), (2.37, 2.04, 1.68, 0.64)],
)
optics(8.05, 0.09, -2.19, 2.14, hot, 1.81, 1.59, 18)
plate("Snout", shade, [(-1.64, -1.01), (0, -0.66), (1.64, -1.01), (0.83, -2.87), (-0.83, -2.87)], -1.71, 1.28)
for s in sides:
    part("Left talon" if s < 0 else "Right talon")
    spar("Antenna", ink, (s * 3.12, 0, 1.55), (s * 5.38, 0.17, 3.56), 0.55, 0.86)
    box("Antenna light", shell, s * 5.47, 0.16, 3.56, 1.02, 1.18, 0.83, 0.1, -s * 20)
    plate(
        "Pauldron",
        shell,
        [(2.83, 1.68), (5.39, 1.46), (6.86, -0.48), (6.78, -2.89), (5.47, -1.63), (3.07, -1.61)],
        0,
        3.41,
        0.21,
        s,
    )
    plate("Stripe", trim, [(4.25, 1.39), (5.35, 1.31), (6.21, 0.16), (5.68, 0.16)], -1.68, 0.22, 0.046, s)
    vents(s, 4.85, -1.73, -0.61, 3, -26, 0.45, 0.77)
    plate("Fang", trim, [(1.31, -0.78), (3.01, -0.96), (2.23, -3.87), (1.68, -3.31)], -1.43, 1.18, 0.08, s)
    box("Snout vent", ink, s * 0.49, -2.38, -1.92, 0.39, 0.15, 1.13, 0.07, s * 11)

begin("Escort", 8, 1.2, 1, 2, -7, -5)
part("Hull")
shellform(
    "Visor fairing",
    shell,
    [(-1.27, 4.81, 2.18, 0.96), (0.03, 5.81, 2.29, 1.04), (1.56, 4.52, 1.98, 0.86), (2.65, 2.55, 1.52, 0.53)],
)
optics(8.54, 0.03, -2.28, 2.48, ice, 1.43, 1.37)
for s in sides:
    part("Left skid" if s < 0 else "Right skid")
    plate(
        "Wing",
        shell,
        [(3.09, 1.98), (5.14, 1.18), (6.92, 0.26), (6.6, -0.91), (4.34, -1.69), (2.13, -1.41)],
        0.09,
        2.82,
        0.16,
        s,
    )
    plate(
        "Leg",
        shade,
        [(1.52, -1.03), (3.36, -0.55), (5.69, -3.67), (4.64, -3.87), (2.51, -2.18)],
        0.02,
        1.96,
        0.14,
        s,
    )
    plate("Foot", shell, [(3.68, -1.72), (4.74, -1.42), (5.88, -3.98), (4.33, -3.81)], -0.57, 1.24, 0.1, s)
    box("Running light", ice, s * 5.67, -1.38, -0.21, 1.39, 0.19, 0.25, 0.04, -s * 9)
    box("Fin", trim, s * 2.59, 0.52, 2.81, 1.02, 1.69, 2.03, 0.17, s * 13)
    hinge(s, 3.13, -1.19, -1.37, 0.46)
part("Engine")
engine(0, 0.11, -1.6, 1.16)

begin("Weaver", 24, 1.2, 1, 2, -10, 10)
part("Hull")
shellform(
    "Saddle",
    shell,
    [(-2.2, 1.89, 1.52, 0.7), (-0.31, 3.47, 2.53, 0.83), (1.86, 2.73, 1.99, 0.72), (3.87, 1.12, 0.95, 0.32)],
)
optics(5.22, 0.43, -2.38, 1.19, lamp, 1.41, 1.02, -12)
for s in sides:
    part("Left foil" if s < 0 else "Right foil")
    plate(
        "Foil",
        shell,
        [(1.55, -0.5), (3.85, 0.09), (6.93, 2.9), (6.36, -0.53), (4.53, -1.65), (2.06, -2.29)],
        0.34,
        1.94,
        0.12,
        s,
    )
    plate(
        "Return foil",
        shade,
        [(1.71, 0.15), (3.96, -0.33), (5.79, -3.82), (4.74, -3.94), (2.55, -2.36)],
        0.41,
        1.5,
        0.12,
        s,
    )
    plate("Streak", trim, [(2.19, -1.19), (4.97, 0.39), (4.42, -0.8), (2.51, -1.87)], -0.64, 0.26, 0.07, s)
    drum("Gyro", gold, s * 3.08, -0.73, -0.73, 0.71, 0.69, n=8)
    drum("Pilot light", ice, s * 3.08, -1.1, -0.73, 0.39, 0.12, n=8)
part("Engine")
engine(0, 0.13, -2.49, 1.09)

# Keep the link thin so the two tapered halves read as separate shards.
begin("Splitter", -24, -9.6, 1, -4, 9, 3)
part("Link")
box("Lock", shade, 0, 0, 0, 4.69, 1.78, 1.12, 0.21)
box("Coupler", pink, 0, -0.89, 0, 3.88, 0.33, 0.58, 0.1)
for s in sides:
    part("Left half" if s < 0 else "Right half")
    plate(
        "Carapace",
        shell,
        [(1.16, 0.87), (3.93, 4.22), (4.77, 4.08), (6.95, 0.44), (6.52, -0.92), (3.77, -4.09), (1.16, -0.82)],
        0,
        3.59,
        0.16,
        s,
    )
    plate(
        "Fork",
        shade,
        [(4.98, 2.11), (6.94, 0.58), (6.69, -1.46), (3.75, -4.29), (2.71, -2.08)],
        0.27,
        2.88,
        0.15,
        s,
    )
    plate("Split rim", trim, [(1.13, 0.89), (3.97, 4.23), (3.44, 2.41), (1.11, 0.01)], -1.71, 0.51, 0.09, s)
    drum("Socket", shade, s * 4.04, -1.66, 0, 2.09, 0.88, n=8, bevel=0.17)
    plate("Iris", visor, [(1.95, -0.15), (4.04, 2.23), (6.13, 0.15), (4.04, -2.23)], -2.12, 0.55, 0.2, s)
    box("Pupil", pink, s * 4.04, -2.48, 0, 2.14, 0.36, 0.99, 0.12, -s * 34)

begin("Shard", -8, -9.6, 1, 3, 7, -10)
part("Fragment")
shellform(
    "Diamond",
    shell,
    [(-3.36, 0.55, 0.87, 0.37), (-0.52, 3.48, 2.05, 0.97), (0.35, 3.61, 2.07, 1.09), (2.93, 0.92, 0.83, 0.39)],
    0.11,
)
drum("Socket", shade, 0, -1.71, -0.07, 1.97, 0.84, n=8)
drum("Iris", visor, 0, -2.14, -0.07, 1.58, 0.47, n=8)
box("Pupil", pink, 0, -2.38, -0.07, 1.22, 0.32, 1.22, 0.16, 45)
for s in sides:
    plate("Flake", trim, [(1.74, 1.28), (3.51, 1.11), (4.21, -1.48), (2.49, -0.69)], 0, 1.83, 0.12, s)

begin("Commander", 8, -9.6, 1, 1, -6, 0)
part("Bridge")
shellform(
    "Crown base",
    shell,
    [(-2.06, 4.09, 1.99, 0.77), (-0.91, 5.07, 2.54, 1.09), (1.57, 5.15, 2.54, 1.18), (2.07, 4.23, 2.03, 0.71)],
    0.14,
)
optics(8.31, -0.28, -2.56, 2.03, hot, 1.84, 2.24, 10)
plate("Diadem", gold, [(-1.03, 1.61), (0, 3.83), (1.03, 1.61), (0, 0.49)], -1.99, 1.37, 0.15)
box("Jewel", hot, 0, -2.73, 1.87, 0.89, 0.32, 0.89, 0.09, 45)
for s in sides:
    part("Left guard" if s < 0 else "Right guard")
    for x, z, r in [(2.39, 2.62, 12), (5.19, 2.35, 22)]:
        box("Crown point", shell, s * x, 0.03, z, 1.01, 1.73, 2.39, 0.12, s * r)
        box("Insignia", trim, s * (x + 0.21), -0.15, z + 0.94, 1.28, 1.94, 0.82, 0.15, s * r)
    plate(
        "Guard",
        shell,
        [(3.72, 1.61), (5.97, 1.21), (5.79, -0.23), (6.97, -2.51), (4.06, -1.95)],
        -0.22,
        3.29,
        0.13,
        s,
    )
    vents(s, 4.35, -1.92, -0.28, 3, 0, 0.48, 1.06, shade)
    plate("Boot", shade, [(1.13, -1.55), (4.41, -1.39), (3.43, -3.74), (2.38, -3.76)], 0.12, 2.37, 0.13, s)
    box("Boot rim", gold, s * 3.01, -0.31, -3.39, 1.47, 2.24, 0.5, 0.1)
part("Engine")
engine(0, 0, -2.21, 1.21, hot)

begin("Captor", 24, -9.6, 1, -7, -9, -4)
part("Generator")
shellform(
    "Dome",
    shell,
    [(-0.01, 5.77, 2.55, 1.37), (0.62, 5.76, 2.79, 1.26), (2.81, 3.52, 2.68, 1.14), (3.89, 1.48, 1.73, 0.68)],
    0.16,
)
shellform("Brim", shade, [(-1.08, 5.48, 2.19, 0.82), (-0.36, 6.91, 2.82, 1.18), (0.44, 5.99, 2.56, 1.13)], 0.14)
optics(8.98, 0.93, -2.71, 2.43, pink, 1.42, 1.7)
drum("Collector", steel, 0, 0, -1.25, 1.66, 1.01, "Z")
engine(0, 0, -1.75, 2.03, pink)
drum("Focus", pink, 0, 0, -2.44, 1.18, 0.47, "Z", 12, 0.06, 0.84)
for s in sides:
    vents(s, 4.58, -2.76, -0.21, 3, 24, 0.42, 0.52, trim)
for s in sides:
    part("Left hook" if s < 0 else "Right hook")
    plate(
        "Grapple",
        shell,
        [(3.86, -0.82), (5.82, -0.26), (5.61, -2.94), (3.29, -3.91), (2.87, -3.32), (4.28, -2.21)],
        -0.29,
        2.26,
        0.14,
        s,
    )
    hinge(s, 4.91, -1.15, -1.11, 0.71)
    box("Magnet", pink, s * 3.69, -0.61, -3.39, 1.38, 1.86, 0.49, 0.09, -s * 24)

# Each section owns exactly fourteen columns. The attachment points sit at
# x = -21, -7, 7 and 21, matching the colour boundaries in the shared art.
begin("Flagship", 0, 23.6, 0.87, -2, 0, 0)
part("02 Core")["column"] = 2
shellform(
    "Reactor casing",
    gold,
    [(-3.21, 5.51, 3.36, 1.01), (-1.03, 6.98, 4.32, 1.08), (2.71, 6.98, 4.17, 1.13), (3.75, 5.14, 3.59, 0.66)],
    0.21,
)
shellform("Bridge", ink, [(2.27, 4.96, 3.77, 0.95), (3.68, 3.64, 3.28, 1.06), (4.08, 2.86, 2.81, 0.63)], 0.13)
box("Bridge window", lamp, 0, -3.49, 3.32, 4.18, 0.33, 0.36, 0.1)
for i, (r, y, z, d, mat) in enumerate(
    [
        (3.72, -4.09, 0.06, 1.32, ink),
        (3.34, -4.71, 0.06, 0.6, gold),
        (2.98, -5.02, 0.06, 0.45, visor),
        (2.23, -5.26, 0.06, 0.26, hot),
        (1.98, -5.4, 0.06, 0.26, shade),
        (1.62, -5.57, 0.06, 0.31, visor),
    ]
):
    drum("Reactor ring %02d" % i, mat, 0, y, z, r, d, n=12, bevel=0.09)
box("Reactor slit", hot, 0, -5.81, 0.06, 2.91, 0.26, 1.28, 0.16)
box("Core light", lamp, 0, -5.96, 0.06, 2.07, 0.15, 0.59, 0.08)
for s in sides:
    plate(
        "Core shield",
        gold,
        [(3.32, 2.51), (6.86, 2.89), (6.86, -1.49), (4.37, -3.03), (3.18, -1.02)],
        -3.9,
        1.38,
        0.17,
        s,
    )
    vents(s, 4.19, -4.64, 0.45, 5, -12, 0.49, 1.28, visor)
    box("Core edge", hot, s * 5.49, -4.51, -1.27, 2.01, 0.23, 0.38, 0.05, -s * 11)
    box("Drive", ink, s * 3.97, 3.39, 0.32, 4.66, 2.14, 4.42, 0.45)
    drum("Rear turbine", steel, s * 3.97, 4.51, 0.32, 1.97, 0.41)
    drum("Rear plasma", hot, s * 3.97, 4.76, 0.32, 1.49, 0.13)
for x in (-5.72, 0, 5.72):
    engine(x, -0.69, -3.42, 1.08, hot)

for s, inner_col, outer_col in [(-1, 1, 0), (1, 3, 4)]:
    part("%02d Inner wing" % inner_col)["column"] = inner_col
    plate("Inner spar", ink, [(7, 2.07), (20.98, 1.79), (20.98, -1.27), (7, -1.49)], 0, 5.48, 0.18, s)
    plate(
        "Inner shoulder",
        shell,
        [(7, 3.39), (10.74, 3.39), (12.22, 2.26), (19.28, 2.26), (20.94, 1.51), (20.94, -0.48), (7, -0.8)],
        -0.04,
        6.38,
        0.19,
        s,
    )
    plate(
        "Inner skirt",
        shade,
        [
            (7.02, -0.44),
            (20.92, -0.21),
            (20.92, -1.81),
            (17.69, -1.94),
            (16.44, -3.46),
            (11.46, -3.46),
            (9.92, -1.67),
            (7.02, -1.81),
        ],
        -0.09,
        5.93,
        0.15,
        s,
    )
    box("Recess", visor, s * 14, -3.18, 0.6, 12.21, 0.54, 1.44, 0.17)
    for i in range(6):
        box("Observation window", ice, s * (9.07 + i * 1.98), -3.52, 0.62, 1.24, 0.21, 0.48, 0.09)
    box("Section boundary", ink, s * 7.73, -0.07, 0.43, 1.14, 6.91, 5.04, 0.16)
    box("Retainer", trim, s * 7.74, -3.52, 0.39, 0.74, 0.31, 3.14, 0.12)
    for x in (11.61, 16.39):
        plate(
            "Battery cheek",
            shell,
            [(x - 0.93, -0.76), (x + 0.93, -0.76), (x + 0.55, -2.75), (x - 0.55, -2.75)],
            -2.78,
            1.22,
            0.13,
            s,
        )
    box("Gunport", ink, s * 14, -2.99, -2.03, 3.22, 1.58, 2.72, 0.22)
    drum("Collar", steel, s * 14, -3.76, -2, 1.19, 0.56, n=8)
    drum("Port glass", visor, s * 14, -4.12, -2, 0.85, 0.31, n=8)
    box("Pilot light", hot, s * 14, -4.31, -2, 1.08, 0.22, 0.37, 0.06)
    engine(s * 14, 0, -3.32, 1.81, hot)
    plate("Spine", shell, [(14.89, 1.43), (15.79, 3.81), (16.94, 3.81), (17.69, 1.43)], 0.74, 3.42, 0.11, s)
    box("Aerial", ice, s * 16.38, 0.75, 3.82, 1.09, 3.26, 0.25, 0.08)
    for i in range(3):
        box("Coolant", steel, s * (10.95 + i * 1.37), 1.13, 2.59, 0.82, 3.06, 0.91, 0.11)
    part("%02d Wingtip" % outer_col)["column"] = outer_col
    plate("Tip spar", ink, [(21, 1.71), (29, 1.76), (34.94, 0.27), (34.5, -0.8), (21, -1.31)], 0, 4.08, 0.12, s)
    plate(
        "Tip",
        shell,
        [(21.01, 2.64), (26.29, 2.64), (28.62, 1.9), (34.95, 0.39), (34.92, -0.23), (21.02, -0.38)],
        0,
        5.28,
        0.14,
        s,
    )
    plate(
        "Tip skirt",
        shade,
        [
            (21.01, -0.28),
            (34.93, -0.26),
            (33.39, -1.42),
            (28.01, -2.74),
            (25.91, -2.35),
            (24.46, -1.43),
            (21.03, -1.44),
        ],
        0.07,
        4.94,
        0.13,
        s,
    )
    plate(
        "Side trim",
        trim,
        [(22.22, 2.66), (26.07, 2.66), (31.04, 1.32), (25.46, 1.51), (22.22, 1.51)],
        -2.58,
        0.58,
        0.11,
        s,
    )
    box("Seam", ink, s * 21.44, -0.18, 0.64, 0.84, 5.54, 3.71, 0.1)
    for i in range(3):
        box("Cooling slot", visor, s * (23.05 + i * 1.16), -2.68, 0.52, 0.62, 0.22, 0.97, 0.07, s * 18)
    box("Running light", ice, s * 31.97, -2.61, 0.19, 3.17, 0.26, 0.41, 0.06)
    box("Tip battery", shell, s * 28, -0.48, -1.27, 4.65, 4.83, 3.91, 0.43)
    box("Tip inset", ink, s * 28, -2.81, -1.22, 3.62, 1.02, 2.85, 0.4)
    drum("Collar", steel, s * 28, -3.36, -1.32, 1.21, 0.56, n=8)
    drum("Port glass", visor, s * 28, -3.65, -1.32, 0.88, 0.27, n=8)
    box("Pilot light", hot, s * 28, -3.84, -1.32, 1.06, 0.19, 0.36, 0.05)
    engine(s * 28, 0, -3.18, 1.64, hot)

col = bpy.data.collections.new("Studio")
sc.collection.children.link(col)


def aim(o, target):
    o.rotation_euler = (Vector(target) - o.location).to_track_quat("-Z", "Y").to_euler()


def area(label, pos, power, size, tint):
    light = bpy.data.lights.new(label, "AREA")
    light.energy = power
    light.shape = "DISK"
    light.size = size
    light.color = tint
    o = bpy.data.objects.new(label, light)
    col.objects.link(o)
    o.location = pos
    aim(o, (0, 0, 0))


area("Softbox", (-28, -48, 59), 56000, 38, (1, 0.95, 0.88))
area("Blue rim", (15, 17, 40), 82000, 34, (0.45, 0.72, 1))
area("Fill", (60, -30, 3), 27000, 32, (0.74, 0.83, 1))
area("Bounce", (-39, -18, -30), 15500, 30, (0.69, 0.82, 1))
area("Kicker", (-64, 4, 1), 46000, 23, (1, 0.66, 0.54))
cam = bpy.data.cameras.new("Orthographic")
camera = bpy.data.objects.new("Orthographic", cam)
col.objects.link(camera)
sc.camera = camera
cam.type = "ORTHO"
cam.clip_end = 500


def frame(width, height, span, center=(0, 0, 0), tilt=9, yaw=0):
    offset = (
        Vector(
            (
                math.sin(rad(yaw)) * math.cos(rad(tilt)),
                -math.cos(rad(yaw)) * math.cos(rad(tilt)),
                math.sin(rad(tilt)),
            )
        )
        * 140
    )
    cam.ortho_scale = span * max(1, height / width)
    camera.location = Vector(center) + offset
    aim(camera, center)
    sc.render.resolution_x = width
    sc.render.resolution_y = height


def pose(name, arrange):
    obj = roots[name]
    loc, rot, scale = positions[name] if arrange else ((0, 0, 0), (0, 0, 0), 1)
    obj.location, obj.rotation_euler, obj.scale = loc, rot, (scale,) * 3


def render(name, samples=10):
    sc.cycles.samples = samples
    sc.render.filepath = str(out / "renders" / f"{name}.png")
    bpy.ops.render.render(write_still=True)


for name in roots:
    pose(name, True)
sc.render.film_transparent = True
frame(2360, 2070, 68, (0, 0, 0))

if mode == "proof":
    frame(1440, 1260, 68, (0, 0, 0.4))
    render("proof", 9)
    raise SystemExit

# The scene uses a dark camera background and a separate studio fill for reflections.
tree = sc.world.node_tree
mix = tree.nodes.new("ShaderNodeMixShader")
path = tree.nodes.new("ShaderNodeLightPath")
dark = tree.nodes.new("ShaderNodeBackground")
dark.inputs[0].default_value = rgb("0a1020")
dark.inputs[1].default_value = 0.83
tree.links.new(path.outputs["Is Camera Ray"], mix.inputs[0])
tree.links.new(tree.nodes["Background"].outputs[0], mix.inputs[1])
tree.links.new(dark.outputs[0], mix.inputs[2])
tree.links.new(mix.outputs[0], next(n for n in tree.nodes if n.type == "OUTPUT_WORLD").inputs[0])
sc.render.film_transparent = False
sc.cycles.samples = 56
for screen in bpy.data.screens:
    for region in screen.areas:
        if region.type == "VIEW_3D":
            space = region.spaces.active
            space.region_3d.view_perspective = "CAMERA"
            space.region_3d.view_camera_zoom = 3
            space.overlay.show_overlays = False
            space.shading.light = "STUDIO"
            space.shading.color_type = "MATERIAL"
            space.shading.show_cavity = True
            space.shading.cavity_type = "WORLD"
            space.clip_end = 1000
            space.region_3d.view_distance = 58
            space.region_3d.view_rotation = camera.rotation_euler.to_quaternion()
for r in roots.values():
    r.asset_mark()
note = bpy.data.texts.new("Read me")
note.write(
    "VADERS   /   CHAPTER ONE\n\nF12 renders the entire fleet. Each ship has its own collection.\n"
    "Front view looks along +Y. Z points up. Disable the Studio collection to hide the light rig.\n"
    "The five Flagship empties hold their full sections, numbered from port to starboard.\n"
    "Play the timeline for the march. Frames 1 and 11 match sprite poses A and B.\n"
    "The colours in the viewport use the shell paints. Use Rendered view for the lights.\n"
)


def export_glb(path, objects):
    bpy.ops.object.select_all(action="DESELECT")
    for ob in objects:
        ob.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_extras=True,
        export_animations=True,
        export_animation_mode="ACTIVE_ACTIONS",
        export_frame_range=True,
        export_anim_slide_to_zero=True,
        export_nla_strips_merged_animation_name="March",
        export_cameras=False,
        export_lights=False,
    )


def skin(palette):
    for layer, c in zip(("Shell", "Undercoat", "Ridge"), palette):
        mat = bpy.data.materials["Pilot / " + layer]
        mat.diffuse_color = rgb(c)
        mat.node_tree.nodes.get("Principled BSDF").inputs["Base Color"].default_value = rgb(c)


def second_pose(name, collection):
    """A second march beat. Rotate appendages about their sockets, never
    the centre of an image. Contact points on the flagship stay fixed."""
    from mathutils import Matrix

    def swing(o, x, z, s, degrees, axis="Y"):
        pivot = Vector((s * x, 0, z))
        o.matrix_local = (
            Matrix.Translation(pivot)
            @ Matrix.Rotation(rad(degrees), 4, axis)
            @ Matrix.Translation(-pivot)
            @ o.matrix_local
        )

    # Reference points are in the front elevation of the parent assembly.
    joints = {
        "Squid": (2.7, -0.7, -26),
        "Crab": (4.13, -0.46, 68),
        "Octopus": (3.1, -0.1, -16),
        "Diver": (3.6, 0.35, -11),
        "Hunter": (3.41, 0, -9),
        "Escort": (3.3, -0.65, 15),
        "Weaver": (2.95, -0.74, -15),
        "Splitter": (3.55, 0, 18),
        "Captor": (4.91, -1.11, -18),
        "Commander": (3.73, 0, 7),
    }
    if name in joints:
        for p in roots[name].children:
            side = 1 if "Right" in p.name else -1 if "Left" in p.name else 0
            if side:
                x, z, angle = joints[name]
                if name == "Crab":
                    # Both pincers fold towards the viewer, exposing the feelers.
                    swing(p, x, z, side, angle, "X")
                else:
                    swing(p, x, z, side, angle * side)
    elif name == "Saucer":
        roots[name].children[0].rotation_euler.z = math.pi / 8
    elif name == "Shard":
        roots[name].children[0].rotation_euler.y = rad(18)
    elif name == "Flagship":
        for o in collection.objects:
            if o.name.startswith("Core light"):
                o.scale.x = 0.55
                o.scale.z = 1.65
            if o.name.startswith("Reactor slit"):
                o.scale.x = 0.64
                o.scale.z = 1.32


def march_cycle():
    """Key the exact same two poses used by the sprite sheet on the meshes."""
    sc.render.fps = 30
    sc.frame_start, sc.frame_end = 1, 30
    sc.timeline_markers.new("Pose A", frame=1)
    sc.timeline_markers.new("Pose B", frame=11)
    channels = ("location", "rotation_euler", "scale")
    bpy.context.view_layer.update()
    for name, collection in fleet.items():
        first = {o: [getattr(o, k).copy() for k in channels] for o in collection.objects}
        second_pose(name, collection)
        for obj, values in first.items():
            for key, orig in zip(channels, values):
                alt = getattr(obj, key).copy()
                if orig == alt:
                    continue
                for frame_nr, value in [(1, orig), (5, orig), (11, alt), (20, alt), (26, orig), (30, orig)]:
                    setattr(obj, key, value)
                    obj.keyframe_insert(data_path=key, frame=frame_nr)
    sc.frame_set(1)
    bpy.context.view_layer.update()


if mode in ("models", "all"):
    march_cycle()
    bpy.ops.wm.save_as_mainfile(filepath=str(out / "Vaders.blend"), compress=True)
    export_glb(out / "Vaders.glb", (o for c in fleet.values() for o in c.objects))
if mode in ("all", "poster"):
    render("Fleet", 64)


# The five ship sections keep common coordinates so their seams line up.
# Reset display rotations and scales before exporting the standalone assets.
for name in roots:
    pose(name, False)
    fleet[name].hide_render = True
sc.render.film_transparent = True
for name, collection in fleet.items():
    collection.hide_render = False
    if mode in ("all", "models"):
        export_glb(out / "models" / f"{name}.glb", collection.objects)
        if name == "Flagship":
            for p in roots[name].children:
                export_glb(out / "models" / f"Flagship-{p['column']}.glb", (p, *p.children_recursive))
    if mode in ("all", "renders", "test"):
        # Preserve saturated enamel and dark sockets in the crowded ranks.
        # Keep the studio look on the poster, saved scene and remaining tiles.
        view = sc.view_settings
        studio = view.view_transform, view.look, view.exposure
        if name in ("Squid", "Crab", "Octopus", "Splitter"):
            view.view_transform, view.look, view.exposure = "Standard", "High Contrast", -0.75
        if name == "Flagship":
            frame(2240, 256, 70, tilt=1)
            sc.render.pixel_aspect_y = 1.16
        else:
            frame(672, 384, 14.46, tilt=-10 if name == "Pilot" else 6)
            sc.render.pixel_aspect_y = 1.165
        samples = 5 if mode == "test" else 32
        render(name, samples)
        if name == "Pilot":
            for slot, colours in enumerate(
                [
                    ("ff8613", "ad360c", "ffbe5e"),
                    ("fb46e3", "921786", "ffacf4"),
                    ("99f323", "289637", "dfff7c"),
                ],
                2,
            ):
                skin(colours)
                render(f"Pilot-{slot}", samples)
            skin(paints["Pilot"])
        else:
            if mode == "all":
                sc.frame_set(11)
            else:
                second_pose(name, collection)
            render(name + "-b", samples)
            sc.frame_set(1)
        view.view_transform, view.look, view.exposure = studio
        sc.render.pixel_aspect_y = 1
    collection.hide_render = True
