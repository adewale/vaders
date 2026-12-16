"""Rebuild the cel loops and one-shot bank with python3 -B art/cel/music.py.

Offline only. Uses the film's NumPy/SciPy synth and FFmpeg with libmp3lame.
Each row gives the bass, pad voicing and (eighth, MIDI key, eighths held).
"""

import numpy as np

from music_effects import render_effects
from music_synth import RATE, Bus, Drums, encode, master

HUNT = [
    (33, [57, 60, 64, 71], [(0, 76, 3), (3, 72, 1), (4, 74, 1), (5, 76, 1), (6, 81, 2)]),
    (29, [53, 57, 60, 64], [(0, 79, 1), (1, 76, 3), (5, 72, 1), (6, 69, 2)]),
    (38, [53, 57, 62, 65], [(0, 74, 3), (3, 72, 1), (4, 69, 1), (5, 74, 1), (6, 77, 2)]),
    (28, [52, 56, 59, 62], [(0, 76, 3), (3, 71, 2), (5, 68, 1), (6, 71, 1), (7, 76, 1)]),
]
ABDUCTION = [
    (29, [53, 57, 60, 64], [(0, 69, 2), (2, 72, 3), (5, 76, 2)]),
    (31, [55, 59, 62, 69], [(0, 74, 3), (3, 71, 2), (6, 67, 1)]),
    (28, [55, 59, 64, 67], [(0, 64, 2), (2, 67, 1), (3, 71, 1)]),
    (33, [57, 60, 64, 67], [(0, 72, 1), (1, 71, 1), (2, 69, 3), (5, 72, 1), (6, 76, 2)]),
]
FLAGSHIP = [
    (33, [57, 60, 64, 71], [(0, 81, 2), (2, 76, 1), (3, 81, 2), (5, 83, 1), (6, 84, 2)]),
    (34, [58, 62, 65, 69], [(0, 82, 2), (2, 77, 1), (3, 74, 2), (5, 77, 1), (6, 82, 2)]),
    (38, [57, 60, 62, 65], [(0, 81, 2), (2, 77, 1), (3, 74, 2), (5, 72, 1), (6, 77, 2)]),
    (28, [56, 59, 62, 64], [(0, 76, 3), (3, 71, 1), (4, 76, 1), (5, 80, 1)]),
]

# An answering phrase for each longer encounter.
ABDUCTION_REPLY = [
    [(0, 72, 2), (2, 69, 1), (3, 76, 3), (7, 72, 1)],
    [(0, 71, 3), (3, 74, 1), (4, 79, 2), (6, 74, 1)],
    [(0, 76, 2), (2, 71, 2), (4, 67, 3)],
    [(0, 69, 1), (1, 72, 1), (2, 76, 3), (5, 72, 1), (6, 69, 2)],
]
FLAGSHIP_REPLY = [
    [(0, 76, 2), (2, 81, 1), (3, 83, 2), (5, 84, 1), (6, 88, 2)],
    [(0, 86, 2), (2, 82, 1), (3, 81, 2), (5, 77, 1), (6, 74, 2)],
    [(0, 77, 3), (3, 76, 1), (4, 74, 1), (5, 77, 1), (6, 81, 2)],
    [(0, 80, 2), (2, 76, 1), (3, 71, 2), (5, 76, 1), (6, 80, 2)],
]
BASS = {0: 0, 3: 12, 4: 0, 6: 7, 8: 0, 10: 12, 11: 7, 14: 12}


def scene(score, drums, start, bars, reply=None):
    for bar, (root, chord, melody) in enumerate(bars):
        quiet = bars is ABDUCTION and bar < 3
        barrage = bars is FLAGSHIP
        kicks = [0, 6, 10] if quiet else [0, 3, 6, 8, 11, 14] if barrage else [0, 6, 8, 11]
        for key, pan in zip(chord, [-.52, .39, -.22, .54]):
            score.note(start, key, 2.22, .06 if quiet else .049, "pad", pan)

        for i in range(16):
            at = start + i * .125
            if i in kicks:
                drums.kick(at)
            if i in (4, 12):
                drums.snare(at, .78 if quiet else 1)
            if bar == 3 and i >= 13:
                drums.snare(at, (i - 10) * .145)
            if i % 2 == 0:
                drums.hat(at, 1.02 if i % 4 else .48, i in (6, 14))
            elif barrage:
                drums.hat(at, .39)
            if i % 2 == 0 or (i % 4 == 3 and not quiet):
                key = chord[[0, 2, 1, 3, 0, 2, 1, 2][i % 8]] + 12
                score.note(at, key, .24, .067 if i % 2 == 0 else .053, "keys", .67 if i % 4 > 1 else -.67)
            if i in BASS:
                key = root + BASS[i]
                score.note(at, key, .14 if i in (3, 10) else .246, .247 if key == root else .189, "low")

        for i, key, held in (reply[bar] if reply else melody):
            at = start + i * .25
            score.note(at, key, .242 * held, .108 if quiet else .149, "sail", -.08)
            if barrage:
                score.note(at, key - 12, .235 * held, .065, "sail", .24)
            if reply and i % 2 == 0:
                score.note(at, key if barrage else key + 12, .43, .06, "bell", .39)
        start += 2


def last_stand(score, drums):
    # The terminal's 160 BPM double heartbeat and Em, C, D, B line in the film's voices.
    beat = 60 / 160
    line = [64, 67, 71, 74, 72, 71, 69, 66]
    for i in range(32):
        at = i * beat
        root = [40, 36, 38, 35][i // 4 % 4]
        key = line[i // 2 % 8]
        drums.kick(at, .88)
        drums.kick(at + .13, .52)
        drums.hat(at + beat / 2, .84, i % 4 == 3)
        if i % 2:
            drums.snare(at, .8)
        score.note(at, root, beat * .95, .25, "low")
        score.note(at + beat / 2, root + 12, beat * .45, .18, "low")
        if i % 2 == 0:
            score.note(at, key, beat * 1.5, .164, "sail", -.08)
            score.note(at, key + 12, beat, .08, "keys", .52)
        elif i >= 16:
            score.note(at + beat / 2, key + 12, beat / 2, .121, "sail", .14)


def render(name, seconds, phrases=()):
    score, drums = Bus(seconds + 2), Drums(seconds + 2)
    if name == "stand":
        last_stand(score, drums)
    for index, phrase in enumerate(phrases):
        scene(score, drums, index * 8, *phrase)
    score.reflections([(.039, .096), (.074, .073), (.13, .042)])

    # Fold the release tails around the downbeat. Warm up the high-pass on
    # the preceding bar and leave cyclic audio either side for MP3 padding.
    n = seconds * RATE
    mix = score.audio + drums.audio
    loop = mix[:n]
    loop[:2 * RATE] += mix[n:]
    guard = round(.12 * RATE)
    padded = np.concatenate([loop[-2 * RATE:], loop, loop[:guard]])
    encode(name, master(padded)[2 * RATE - guard:])


if __name__ == "__main__":
    render("hunt", 24, [(HUNT,), (ABDUCTION,), (FLAGSHIP,)])
    render("abduction", 16, [(ABDUCTION,), (ABDUCTION, ABDUCTION_REPLY)])
    render("flagship", 16, [(FLAGSHIP,), (FLAGSHIP, FLAGSHIP_REPLY)])
    render("stand", 12)
    render_effects()
