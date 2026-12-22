"""Take the three background paintings apart so the browser can move them.

  python3 art/cel/backdrop.py            rebuild art/cel/layers
  python3 art/cel/backdrop.py --planets  rebuild only the turning surfaces
  python3 art/cel/backdrop.py --preview  also write magenta-backed mattes to /tmp

Needs numpy, scipy and opencv-python. The paintings stay untouched. Browsers
without WebGL still show them whole. All measurements below are in painting
pixels (1672 x 941).

A planet is unrolled along its limb. Depth below the limb becomes the row and
distance along it, divided by the perspective scale, becomes the column. Moving
that strip sideways turns the planet: clouds slide faster near the viewer and
crawl at the horizon, while the light and the atmosphere stay where they were
painted. The cloud decks themselves are repainted from each painting's palette.
"""
import json
import pathlib
import sys
from concurrent.futures import ProcessPoolExecutor

import cv2
import numpy as np
from scipy import ndimage as ndi

HERE = pathlib.Path(__file__).parent
OUT = HERE / 'layers'
W, H = 1672, 941
PERIOD = 2048  # columns before the clouds repeat
FINE = 1.5  # surface texels per column, because near clouds are magnified
RATIO = 2.6  # a delit texel stores colour / light / RATIO

# Circle through the painted limb (least squares, 0.7 to 1.2 px residual).
# `sun` marks the glare, which hides the clouds and so is never repainted.
# `near` is the depth in pixels at which clouds pass twice as fast as at the limb.
PLANETS = {
    'blue': dict(cx=1713.5, cy=9166.5, r=8433.3, near=330.0, depth=224, ground=440, sun=(58, 902)),
    'station': dict(cx=1030.1, cy=5650.6, r=4854.5, near=210.0, depth=160, ground=330, sun=(1614, 858)),
}
CENTRE = W / 2


def load(name):
    image = cv2.imread(str(HERE / f'sky-{name}.webp')).astype(np.float32)
    assert image.shape == (H, W, 3), image.shape
    return image


def ellipse(n):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n))


def polygon(points):
    mask = np.zeros((H, W), np.uint8)
    cv2.fillPoly(mask, [np.array(points, np.int32)], 1)
    return mask


def at_least(mask, pixels):
    labels, _ = ndi.label(mask, np.ones((3, 3)))
    keep = np.bincount(labels.ravel()) >= pixels
    keep[0] = False
    return keep[labels].astype(np.uint8)


def feather(mask):
    """Antialias a hard matte, pulled in a little to lose the painted halo."""
    return np.clip(cv2.GaussianBlur(mask.astype(np.float32), (0, 0), 0.9) * 1.6 - 0.45, 0, 1)


def limb_height(planet):
    y, x = np.mgrid[:H, :W].astype(np.float32)
    return np.hypot(x - planet['cx'], y - planet['cy']) - planet['r']


# ---------------------------------------------------------------- planets


def warp(image, planet, border):
    """Painting -> strip. Columns are world distance, rows are depth."""
    rows, cols = np.mgrid[: planet['depth'], :PERIOD].astype(np.float32)
    world = cols - PERIOD / 2
    along = world * (1 + rows / planet['near'])
    # Arc length zero sits under the middle of the frame, not the planet's axis.
    angle = along / planet['r'] + np.arcsin((CENTRE - planet['cx']) / planet['r'])
    radius = planet['r'] - rows
    x = planet['cx'] + radius * np.sin(angle)
    y = planet['cy'] - radius * np.cos(angle)
    strip = cv2.remap(image, x.astype(np.float32), y.astype(np.float32), cv2.INTER_CUBIC, borderMode=border)
    inside = (x > 2) & (x < W - 3) & (y > 0) & (y < H - 2)
    return strip, inside, x, y


def blur_inside(image, mask, sx, sy):
    m = mask.astype(np.float32)
    weight = cv2.GaussianBlur(m, (0, 0), sx, sigmaY=sy) + 1e-4
    return np.dstack([cv2.GaussianBlur(image[..., c] * m, (0, 0), sx, sigmaY=sy) / weight for c in range(3)])


# One frame of painting holds too little cloud to go round a planet. Repeated
# pieces read as wallpaper, so the decks are painted again: pigment is dropped
# in broad bands, then stirred by shear, eddies and a few storms. Every map
# below wraps at PERIOD, so there is no seam to hide.
MARGIN = 72
WIDE = int(PERIOD * FINE)


def noise(h, sx, sy, seed):
    """Smooth noise, periodic across, unit variance. Sizes are in columns."""
    sx, sy = sx * FINE, sy * FINE
    pad = 4 * int(sy) + 4
    raw = np.random.default_rng(seed).standard_normal((h + 2 * pad, WIDE)).astype(np.float32)
    raw = ndi.gaussian_filter1d(ndi.gaussian_filter1d(raw, sx, axis=1, mode='wrap'), sy, axis=0)[pad : pad + h]
    return (raw - raw.mean()) / raw.std()


def sample(field, x, y):
    wrapped = np.concatenate([field, field[:, :2]], 1)
    return cv2.remap(wrapped, (x % WIDE).astype(np.float32), y.astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def stir(h, seed, storms, eddy, small, shear, bands, steps):
    """Follow each pixel back through a divergence-free wind.

    Returns the trail at each requested age. Old pigment lays out the weather.
    Young pigment has only begun to smear, so it still tears and flecks.
    """
    y, x = np.mgrid[:h, :WIDE].astype(np.float32)
    # A stream function scales with length times speed.
    psi = (noise(h, 70, 34, seed) * eddy + noise(h, 26, 16, seed + 1) * small) * FINE**2
    zonal = shear * np.sin(np.arange(h) / h * bands * 2 * np.pi + 1)
    psi += FINE * np.cumsum(zonal)[:, None].astype(np.float32)
    for cx, cy, radius, spin in np.array(storms) * [FINE, FINE, FINE, FINE]:
        dx = (x - cx + WIDE / 2) % WIDE - WIDE / 2
        psi += spin * radius * np.exp(-((dx / 1.35) ** 2 + (y - cy - MARGIN) ** 2) / (2 * radius**2))
    vx = np.gradient(psi, axis=0).astype(np.float32)
    vy = (-(np.roll(psi, -1, 1) - np.roll(psi, 1, 1)) / 2).astype(np.float32)
    trail = []
    for step in range(1, max(steps) + 1):
        mx, my = x - sample(vx, x, y) / 2, y - sample(vy, x, y) / 2
        x, y = x - sample(vx, mx, my), y - sample(vy, mx, my)
        if step in steps:
            trail.append((x, y))
    return trail


def bristle(h, at, seed, longest=44, octaves=5):
    """Dry-brush noise. Each finer octave is a shorter, thinner stroke."""
    total, weight = 0, 1.0
    for i in range(octaves):
        size = longest / 1.9**i
        total = total + weight * sample(noise(h, size, max(0.7, size / 4.2), seed + i), *at)
        weight *= 0.72
    return total / total.std()


def rank(tone):
    order = np.argsort(tone.ravel(), kind='stable')
    out = np.empty(order.size, np.float32)
    out[order] = np.linspace(0, 1, order.size)
    return out.reshape(tone.shape)


def pigment(h, at, seed, recipe):
    total = sum(w * sample(noise(h, sx, sy, seed + i), *at) for i, (sx, sy, w) in enumerate(recipe))
    return total / total.std()


def smoothstep(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def cel_steps(tone, levels, soft):
    """Flat steps of paint with a brushed edge between them."""
    k = tone * levels
    base = np.floor(k)
    return (base + np.clip((k - base - (1 - soft)) / soft, 0, 1)) / levels


def palette(delit, inside, bins=18):
    """The painting's own colours, dark to light, as a (cool, warm) pair of ramps."""
    pixels = delit[inside]
    light = pixels @ np.array([0.114, 0.587, 0.299], np.float32)
    pixels = pixels[np.argsort(light)]
    ramps = []
    for warm in (False, True):
        ramp = []
        for part in np.array_split(pixels, bins):
            heat = part[:, 2] - part[:, 0]
            middle = np.median(heat)
            ramp.append(np.median(part[heat >= middle if warm else heat < middle], axis=0))
        ramps.append(ndi.gaussian_filter1d(np.array(ramp), 0.8, axis=0, mode='nearest'))
    return ramps


def tint(ramps, tone, warmth):
    at = np.clip(tone, 0, 1) * (len(ramps[0]) - 1)
    cool, warm = (np.dstack([np.interp(at, np.arange(len(r)), r[:, c]) for c in range(3)]) for r in ramps)
    warmth = np.clip(warmth, 0, 1)[..., None]
    return (cool * (1 - warmth) + warm * warmth).astype(np.float32)


def slope(tone):
    """Light rakes in from the upper left of both paintings' cloud tops."""
    soft = cv2.GaussianBlur(np.concatenate([tone[:, -8:], tone, tone[:, :8]], 1), (0, 0), 0.9)
    return (np.gradient(soft, axis=0) * 0.85 + np.gradient(soft, axis=1) * 0.3)[:, 8:-8]


def violet_clouds(ramps, h):
    storms = [(300, 250, 46, 2.4), (980, 180, 34, -2.0), (1420, 320, 52, 2.6), (1810, 130, 28, 2.0), (690, 360, 36, -2.0), (1130, 390, 30, 1.8)]
    young, mid, old = stir(h, 5, storms, eddy=36, small=6, shear=1.0, bands=2.2, steps=(6, 18, 52))
    layout = pigment(h, old, 13, [(110, 12, 1.0), (44, 7, 0.75)])
    tone = rank(layout + 0.34 * bristle(h, mid, 20) + 0.17 * bristle(h, young, 30, longest=17, octaves=5))
    steps = cel_steps(tone, 5, 0.06)
    rim = slope(steps)
    warmth = 0.5 + 0.34 * pigment(h, old, 50, [(110, 14, 1.0)]) + 0.2 * bristle(h, young, 55, longest=22)
    shade = 0.02 + 0.9 * steps + 0.08 * tone + np.clip(rim, 0, 0.1) * 4.2 - np.clip(-rim, 0, 0.1) * 2
    paint = tint(ramps, shade, warmth + np.clip(rim, 0, 0.1) * 5)
    grain = bristle(h, young, 40, longest=9, octaves=3) * 0.02 + noise(h, 1.1, 0.8, 41) * 0.012
    return paint * (1 + grain[..., None])


def ocean_clouds(ramps, h):
    storms = [(430, 170, 40, 4.2), (1130, 110, 24, 2.6), (1640, 205, 34, 3.8), (820, 260, 26, -1.8)]
    young, mid, old = stir(h, 21, storms, eddy=30, small=5, shear=1.0, bands=1.5, steps=(5, 16, 50))
    layout = pigment(h, old, 41, [(80, 11, 1.0), (30, 6, 0.85)])
    torn = 0.55 * bristle(h, mid, 50, longest=30) + 0.34 * bristle(h, young, 60, longest=14, octaves=5)
    tone = rank(layout + torn)
    cover = smoothstep(0.52, 0.56, tone)
    veil = smoothstep(0.42, 0.57, tone) * 0.26
    # Two or three flat tones per cloud: sunlit top, lilac underside.
    body = np.clip((tone - 0.54) / 0.46, 0, 1)
    lit = cel_steps(np.clip(body * 1.0 + 0.08 + np.clip(slope(tone), -0.05, 0.05) * 7, 0, 1), 3, 0.16)
    warmth = 0.5 + 0.3 * bristle(h, mid, 80, longest=60)
    swell = rank(pigment(h, old, 71, [(90, 16, 1.0)]) + 0.35 * bristle(h, young, 75, longest=24))
    water = tint(ramps, 0.06 + 0.26 * cel_steps(swell, 4, 0.5), warmth)
    # The deck floats above the sea, so it throws a shadow away from the sun.
    cast = np.roll(np.roll(cover, 4, 1), 4, 0)
    water *= 1 - 0.24 * np.clip(cast - cover, 0, 1)[..., None]
    cloud = tint(ramps, 0.58 + 0.42 * lit, warmth)
    mix = np.maximum(cover, veil)[..., None]
    grain = noise(h, 1.2, 0.8, 72) * 0.01 + bristle(h, young, 73, longest=8, octaves=3) * 0.018
    return (water * (1 - mix) + cloud * mix) * (1 + grain[..., None])


def lay_down(deck, planet):
    """Map ground distance to depth below the limb, averaging where it bunches up."""
    depth, usable = int(planet['depth'] * FINE), deck.shape[0] - 2 * MARGIN
    scale = usable / np.sqrt(depth)
    rows = np.arange(depth)
    out = np.zeros((depth, WIDE, 3), np.float32)
    taps = 12
    for t in range(taps):
        z = MARGIN + scale * np.sqrt(np.clip(rows + (t + 0.5) / taps, 0, depth))
        y = np.repeat(z[:, None], WIDE, 1)
        x = np.repeat(np.arange(WIDE, dtype=np.float32)[None], depth, 0)
        out += sample(deck, x, y) / taps
    return out


def keep_original(surface, delit, inside):
    """Set the painter's own clouds into the repainted deck.

    The first view is then the painting itself. New weather only turns in from
    beyond the frame, behind a ragged edge that follows the clouds.
    """
    h, w = surface.shape[:2]
    clouds = cv2.resize(delit, (w, h), interpolation=cv2.INTER_CUBIC)
    reach = cv2.resize(ndi.distance_transform_edt(inside, sampling=(4, 1)).astype(np.float32), (w, h))
    # The top rows are atmosphere, stretched by the unrolling. They stay repainted.
    rows = np.arange(h, dtype=np.float32)[:, None] / FINE
    ragged = reach + 26 * bristle(h, np.mgrid[:h, :w][::-1].astype(np.float32), 90, longest=60)
    alpha = smoothstep(40, 74, ragged) * smoothstep(0, 14, reach) * smoothstep(5, 14, rows)
    return surface * (1 - alpha[..., None]) + clouds * alpha[..., None]


def luma(image):
    return image @ np.array([0.114, 0.587, 0.299], np.float32)


def cloudiness(tone):
    """How much a texel belongs to cloud, not to the ground. The shader repeats this."""
    return smoothstep(0.7, 1.3, tone)


def bake_planet(name):
    planet = PLANETS[name]
    painting = load(name)
    strip, inside, x, _ = warp(painting, planet, cv2.BORDER_REPLICATE)
    if name == 'station':
        inside &= x > 236  # the wreck is painted over this corner
    inside = cv2.erode(inside.astype(np.uint8), np.ones((3, 3))).astype(bool)
    # Broad light: bright by the sun, dim elsewhere. Rows need a shorter blur
    # because the haze changes quickly close to the limb.
    level = np.maximum(luma(blur_inside(strip, inside, 190, 26)), 5)
    tone = luma(strip) / level
    # Cloud and ground take the sun differently: clouds burn orange while the
    # sea beside them stays blue. So each has its own light, equally bright.
    share = cloudiness(tone)
    lights = []
    for weight in (1 - share, share):
        colour = blur_inside(strip, inside * weight, 110, 30)
        lights.append(colour * (level / np.maximum(luma(colour), 1))[..., None])
    delit = strip / np.maximum(lights[0] * (1 - share[..., None]) + lights[1] * share[..., None], 2)
    # What is left is almost grey. Hold stray colour back, or an orange cloud
    # would arrive green under blue light.
    delit = np.clip(tone[..., None] + np.clip(delit - tone[..., None], -0.15, 0.15), 0, RATIO)
    clear = inside & (np.arange(planet['depth'])[:, None] > 24)
    paints = palette(delit, clear)
    deck = (violet_clouds if name == 'blue' else ocean_clouds)(paints, int(planet['ground'] * FINE) + 2 * MARGIN)
    surface = lay_down(deck, planet)
    # The light alone sets exposure, so every row averages what the painting did.
    surface *= delit[clear].mean(0) / surface.mean((0, 1))
    surface = keep_original(surface, delit, inside)
    write(f'{name}-surface', np.clip(surface / RATIO, 0, 1) ** 0.5 * 255, 88)

    # The same light, stored on the screen (not on the turning surface).
    # 128 columns across the frame, 32 rows of depth. Ground above, cloud below.
    lw, lh = 128, 32
    row, col = np.mgrid[:lh, :lw].astype(np.float32)
    d = (row + 0.5) / lh * planet['depth']
    along = ((col + 0.5) / lw - 0.5) * W * 1.1
    world = along / (1 + d / planet['near'])
    valid = cv2.remap(inside.astype(np.float32), world + PERIOD / 2, d, cv2.INTER_LINEAR) > 0.5
    # Continue the light smoothly below the frame, so filtering never sees a hole.
    nearest = ndi.distance_transform_edt(~valid, return_distances=False, return_indices=True)
    maps = []
    for light in lights:
        screen = cv2.remap(light, world + PERIOD / 2, d, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        maps.append(cv2.GaussianBlur(screen[nearest[0], nearest[1]], (0, 0), 1.2))
    write(f'{name}-light', np.vstack(maps), 100)
    return {k: planet[k] for k in ('cx', 'cy', 'r', 'near', 'depth', 'sun')}


# ---------------------------------------------------------------- mattes


def station_matte(image):
    b, g, r = image[..., 0], image[..., 1], image[..., 2]
    y, x = np.mgrid[:H, :W]
    metal = (((r > b * 0.86) & (r > 17)) | ((r + g + b) / 3 > 62)) & (b < r * 1.5)
    zones = [
        ([(0, 25), (20, 30), (25, 85), (118, 90), (122, 250), (110, 300), (110, 375), (200, 420), (200, 470), (135, 470),
          (120, 600), (180, 600), (222, 680), (190, 820), (150, 832), (152, 790), (135, 870), (100, 905), (0, 912)],
         [(0, 30), (12, 35), (25, 97), (112, 108), (85, 255), (62, 285), (104, 310), (95, 380), (80, 440), (70, 500),
          (38, 570), (82, 640), (80, 690), (135, 733), (142, 785), (128, 838), (113, 868), (96, 894), (60, 905), (0, 916)]),
        ([(960, 85), (1030, 75), (1015, 0), (1672, 0), (1672, 250), (1625, 360), (1560, 352), (1480, 250), (1420, 205),
          (1200, 135), (985, 160)],
         [(1075, 0), (1190, 75), (1300, 115), (1440, 155), (1445, 205), (1530, 180), (1552, 225), (1600, 238),
          (1672, 215), (1672, 0), (1455, 0), (1435, 85), (1290, 40), (1235, 0)]),
    ]
    wreck = np.zeros((H, W), np.uint8)
    for zone, core in zones:
        trace = at_least((metal & (polygon(zone) > 0)).astype(np.uint8), 14)
        solid = polygon(core)
        pad = lambda a: cv2.copyMakeBorder(a, 60, 60, 60, 60, cv2.BORDER_REPLICATE)
        crop = lambda a: a[60:-60, 60:-60]
        # Unlit bays between lit girders belong to the hull.
        hull = crop(cv2.morphologyEx(pad(trace), cv2.MORPH_CLOSE, ellipse(41))) & solid
        hull |= crop(cv2.erode(pad(solid), ellipse(9)))
        wreck |= trace | cv2.morphologyEx(hull, cv2.MORPH_OPEN, ellipse(5))
    porthole = polygon([(0, 850), (120, 850), (96, 893), (60, 905), (0, 916)])
    wreck |= porthole
    # A nebula wisp in the top corner has the same warmth as rust.
    wreck[(y < 95) & (x < 130) & (b > r * 1.25) & (b > 45)] = 0
    # The atmosphere is painted over the hull. Let it dissolve into the glow.
    height = limb_height(PLANETS['station'])
    fade = np.clip((height - 1) / 13, 0, 1)
    around = polygon(zones[0][0]) | polygon(zones[1][0])
    return feather(wreck) * fade * fade * (3 - 2 * fade), around | wreck


def grab(image, mask, rounds):
    lifted = np.clip((image / 255) ** 0.45 * 255, 0, 255).astype(np.uint8)
    cv2.setRNGSeed(1)
    cv2.grabCut(lifted, mask, None, np.zeros((1, 65)), np.zeros((1, 65)), rounds, cv2.GC_INIT_WITH_MASK)
    return ((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD)).astype(np.uint8)


def rock_matte(image):
    rough = np.zeros((H, W), np.uint8)
    for points in (
        [(1594, 0), (1672, 0), (1660, 20), (1625, 55), (1605, 45)],
        [(1642, 95), (1672, 66), (1672, 138), (1650, 136)],
        [(1524, 268), (1550, 235), (1560, 205), (1672, 164), (1672, 322), (1590, 360), (1555, 335)],
        [(1575, 625), (1592, 585), (1590, 545), (1640, 500), (1672, 482), (1672, 640), (1625, 668), (1590, 655)],
        [(1537, 795), (1560, 745), (1625, 715), (1642, 755), (1625, 800), (1575, 830), (1545, 815)],
        [(1600, 480), (1603, 452), (1635, 442), (1641, 465), (1622, 490)],
        [(1523, 570), (1528, 535), (1562, 522), (1567, 545), (1545, 574)],
        [(1526, 405), (1530, 375), (1552, 367), (1560, 380), (1545, 410)],
        [(1550, 700), (1560, 678), (1585, 673), (1588, 690), (1570, 712)],
        [(1575, 130), (1580, 108), (1600, 100), (1605, 118), (1585, 142)],
    ):
        rough |= polygon(points)
    seeds = np.full((H, W), cv2.GC_BGD, np.uint8)
    seeds[cv2.dilate(rough, np.ones((13, 13), np.uint8)) > 0] = cv2.GC_PR_BGD
    seeds[rough > 0] = cv2.GC_PR_FGD
    seeds[cv2.erode(rough, np.ones((17, 17), np.uint8)) > 0] = cv2.GC_FGD
    large = grab(image, seeds, 5)

    y, x = np.mgrid[:H, :W]
    backdrop = cv2.medianBlur(image.astype(np.uint8), 51).astype(np.float32)
    lit = (np.abs(image - backdrop).sum(2) > 30) & (image.mean(2) > 16) & (image[..., 2] > image[..., 0] * 0.9)
    lit &= (x >= 1500) & (y < 838) & ~((y < 150) & (x < 1590))
    lit = lit.astype(np.uint8)
    close = np.ones((5, 5), np.uint8)
    large = cv2.morphologyEx(large | (lit & rough), cv2.MORPH_CLOSE, close)
    pebbles = at_least(cv2.morphologyEx(lit, cv2.MORPH_CLOSE, close), 24)
    return at_least(ndi.binary_fill_holes(large | pebbles).astype(np.uint8), 24)


def ground_matte(image):
    seeds = np.full((H, W), cv2.GC_BGD, np.uint8)
    seeds[785:] = cv2.GC_PR_BGD
    seeds[905:] = cv2.GC_PR_FGD
    seeds[928:] = cv2.GC_FGD
    for points in (
        [(170, 905), (260, 835), (338, 793), (330, 880), (345, 905)],
        [(340, 915), (365, 880), (420, 866), (430, 915)],
        [(0, 890), (30, 862), (92, 852), (100, 895), (0, 910)],
        [(815, 910), (860, 880), (940, 853), (970, 905)],
        [(1130, 900), (1190, 880), (1250, 815), (1256, 860), (1275, 846), (1285, 890)],
        [(1200, 935), (1300, 870), (1455, 813), (1470, 870), (1560, 935)],
        [(570, 905), (592, 882), (600, 905)],
    ):
        area = polygon(points)
        seeds[(area > 0) & (seeds != cv2.GC_FGD)] = cv2.GC_PR_FGD
        seeds[cv2.erode(area, np.ones((9, 9), np.uint8)) > 0] = cv2.GC_FGD
    ground = np.zeros((H, W), np.uint8)
    ground[760:] = grab(image[760:], seeds[760:].copy(), 6)
    ground[:845, 1500:] = 0
    return ndi.binary_fill_holes(at_least(ground, 200)).astype(np.uint8)


# ---------------------------------------------------------------- output


def write(name, image, quality):
    OUT.mkdir(exist_ok=True)
    data = np.clip(np.round(image), 0, 255).astype(np.uint8)
    # OpenCV writes lossless WebP above 100.
    assert cv2.imwrite(str(OUT / f'{name}.webp'), data, [cv2.IMWRITE_WEBP_QUALITY, 101 if quality == 100 else quality])


def cut(image, alpha):
    # Extend colour outwards so a filtered edge never picks up background.
    solid = alpha > 0.6
    nearest = ndi.distance_transform_edt(~solid, return_distances=False, return_indices=True)
    colour = np.where(solid[..., None], image, image[nearest[0], nearest[1]])
    return np.dstack([colour, alpha * 255])


def clean_plate(image, mask, grow):
    """Paint out whatever moves. Broad fill first, then the painting's own grain."""
    hole = cv2.dilate(mask, ellipse(grow))
    small = cv2.resize(image.astype(np.uint8), (W // 4, H // 4), interpolation=cv2.INTER_AREA)
    small_hole = cv2.dilate(cv2.resize(hole, (W // 4, H // 4), interpolation=cv2.INTER_NEAREST), np.ones((3, 3), np.uint8))
    broad = cv2.inpaint(small, small_hole, 9, cv2.INPAINT_TELEA)
    broad = cv2.GaussianBlur(cv2.resize(broad, (W, H), interpolation=cv2.INTER_CUBIC).astype(np.float32), (0, 0), 6)
    soft = cv2.GaussianBlur(hole.astype(np.float32), (0, 0), 3)[..., None]
    soft = np.maximum(soft, hole[..., None])
    return image * (1 - soft) + broad * soft


def pack(cutout, boxes, width):
    """Shelf-pack sprite boxes with a two-pixel gutter."""
    order = sorted(range(len(boxes)), key=lambda i: -(boxes[i][3] - boxes[i][1]))
    spots, x, y, shelf = {}, 0, 0, 0
    for i in order:
        x0, y0, x1, y1 = boxes[i][:4]
        w, h = x1 - x0, y1 - y0
        if x + w > width:
            x, y, shelf = 0, y + shelf + 2, 0
        spots[i] = (x, y)
        x += w + 2
        shelf = max(shelf, h)
    atlas = np.zeros((y + shelf, width, 4), np.float32)
    for i, (sx, sy) in spots.items():
        x0, y0, x1, y1, only = boxes[i]
        tile = cutout[y0:y1, x0:x1].copy()
        if only is not None:
            tile[..., 3] *= cv2.dilate(only[y0:y1, x0:x1].astype(np.uint8), np.ones((3, 3), np.uint8))
        atlas[sy : sy + y1 - y0, sx : sx + x1 - x0] = tile
    return atlas, [spots[i] for i in range(len(boxes))]


def star_seats(name, blocked, count=64, seed=9):
    """Places where a star has open sky behind it. Kept clear of the painted ones."""
    painting = load(name)
    sky = painting.sum(2)
    busy = cv2.dilate((cv2.GaussianBlur(sky, (0, 0), 5) > 125).astype(np.uint8), ellipse(15))
    painted = cv2.dilate((sky - cv2.GaussianBlur(sky, (0, 0), 4) > 60).astype(np.uint8), ellipse(21))
    shut = busy | painted | cv2.dilate(blocked.astype(np.uint8), ellipse(31))
    rng = np.random.default_rng(seed)
    seats = []
    while len(seats) < count:
        x, y = rng.uniform(8, W - 8), rng.uniform(8, H - 8)
        if shut[int(y), int(x)] or any((x - a) ** 2 + (y - b) ** 2 < 46**2 for a, b in seats):
            continue
        seats.append((round(float(x), 1), round(float(y), 1)))
    return seats


def main():
    preview = '--preview' in sys.argv
    layout = {'width': W, 'height': H, 'period': PERIOD, 'ratio': RATIO, 'planets': {}, 'sprites': {}, 'stars': {}}

    with ProcessPoolExecutor(2) as pool:
        layout['planets'] = dict(zip(PLANETS, pool.map(bake_planet, PLANETS)))

    red, station, blue = load('red'), load('station'), load('blue')
    height = {name: limb_height(p) for name, p in PLANETS.items()}

    # Station: two pieces of the same wreck.
    alpha, moved = station_matte(station)
    pieces = [(0, 0, 232, 925, None), (956, 0, W, 366, None)]
    atlas, spots = pack(cut(station, alpha), pieces, 960)
    write('station-front', atlas, 90)
    above = height['station']
    sky = clean_plate(station, moved & (above > 0), 15)
    # Behind the porthole the glow follows the limb. Read it from open sky.
    rise = np.arange(-6, 330)
    x = np.broadcast_to(np.arange(W), (H, W))
    glow = np.array([np.median(station[(np.abs(above - r) < 1) & (x > 230) & (x < 420)], axis=0) for r in rise])
    glow = cv2.GaussianBlur(glow.astype(np.float32), (1, 5), 0)
    ring = np.dstack([np.interp(above, rise, glow[:, c]) for c in range(3)])
    low = (moved > 0) & (x < 400) & (np.arange(H)[:, None] > 540)
    near = cv2.GaussianBlur(cv2.dilate(low.astype(np.uint8), ellipse(25)).astype(np.float32), (0, 0), 6) * (above > -4)
    write('station-sky', sky * (1 - near[..., None]) + ring * near[..., None], 88)
    layout['sprites']['station'] = [[*b[:4], *s] for b, s in zip(pieces, spots)]

    # Red system: every rock floats on its own, the ground is one sheet.
    rocks, ground = rock_matte(red), ground_matte(red)
    labels, n = ndi.label(cv2.dilate(rocks, np.ones((3, 3), np.uint8)))
    boxes = []
    for i, where in enumerate(ndi.find_objects(labels), 1):
        y0, y1, x0, x1 = where[0].start, where[0].stop, where[1].start, where[1].stop
        boxes.append((max(0, x0 - 3), max(0, y0 - 3), min(W, x1 + 3), min(H, y1 + 3), labels == i))
    boxes.sort(key=lambda b: (b[2] - b[0]) * (b[3] - b[1]))
    top = int(np.flatnonzero(ground.any(1))[0]) - 3
    sheet = (0, top, W, H, None)
    both = cut(red, np.maximum(feather(rocks), feather(ground)))
    atlas, spots = pack(both, [*boxes, sheet], W)
    write('red-front', atlas, 88)
    write('red-sky', clean_plate(red, rocks | ground, 13), 88)
    layout['sprites']['red'] = [[*b[:4], *s] for b, s in zip([*boxes, sheet], spots)]

    y, x = np.mgrid[:H, :W]
    moons = (np.hypot(x - 1807.3, y - 315.4) < 386) | (np.hypot(x - 87, y - 375) < 46)
    layout['stars']['blue'] = star_seats('blue', moons | (height['blue'] < 14))
    ringed = (np.hypot(x + 150, y - 330) < 385) | (polygon([(180, 330), (200, 215), (430, 165), (480, 185), (380, 280), (190, 390)]) > 0)
    layout['stars']['red'] = star_seats('red', ringed | (rocks | ground > 0) | (y > 800))
    layout['stars']['station'] = star_seats('station', (moved > 0) | (height['station'] < 40))

    text = json.dumps(layout)
    (HERE / 'layers.json').write_text(text.replace('], [', '],\n[').replace(', "', ',\n"') + '\n')
    if preview:
        for name in ('station-front', 'red-front'):
            sheet = cv2.imread(str(OUT / f'{name}.webp'), cv2.IMREAD_UNCHANGED).astype(np.float32)
            a = sheet[..., 3:] / 255
            cv2.imwrite(f'/tmp/{name}.png', sheet[..., :3] * a + np.array([200, 0, 200]) * (1 - a))


if __name__ == '__main__':
    if '--planets' in sys.argv:
        with ProcessPoolExecutor(2) as workers:
            list(workers.map(bake_planet, PLANETS))
    else:
        main()
