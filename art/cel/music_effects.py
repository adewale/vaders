"""Render individual event cues. The game supplies all timing and positional pan."""

import json
from pathlib import Path

import numpy as np
from numpy import exp, sin

from music_synth import RATE, Bus, encode, env, master, noise, phase, time


def impact(fx, rng, size, epic=False):
    length = (1.35 if epic else .42 * size) * rng.uniform(.92, 1.06)
    t = time(length)
    u = t / length
    base = 43 if epic else rng.uniform(51, 88) / size
    q = phase(base * (.76 + 1.65*exp(-12*u) + 2.8*exp(-130*u)))
    body = sin(q + .64*noise(rng, t, 60, 420)*exp(-6*u)) * exp(-4*u)
    thud = noise(rng, t, 48, 490) * exp(-4.3*u)
    shatter = noise(rng, t, 700, 8200) * exp(-14*u)
    mid = noise(rng, t, 290, 2400) * exp(-7*u)
    x = .98*body + .6*thud + .64*shatter + .34*mid
    volume = .76 if epic else .275 * size
    fx.add(0, env(t, .001, .1) * np.tanh(x*1.4), volume)
    fx.add(.05, env(t, .028, .1) * mid, volume * .55)


def beam(fx):
    t = time(1.89)
    u = t / 1.89
    for sign in (-1, 1):
        q = phase((149 + 64*u + 14*sin(37*t) + 43*u**4) * (1 + sign*.006))
        w = (sin(q + 2*sin(q*2.01)) + .51*sin(q*3) + .45*sin(q*.5)) * (.67 + .33*sin(41*t))
        fx.add(0, w * env(t, .033, .2), .105, .34 * sign)
    for i in range(12):
        fx.note(i * .138, [72, 76, 79, 83][i % 4] + (i // 8)*12, .17, .066, "keys")


def cues(rng):
    fx = Bus(.6)
    t = time(.133)
    q = phase(810 * (.29 + 1.92*exp(-23*t)))
    wave = sin(q + .47*sin(q*2)) + .18*sin(q*2) + .32*sin(q*.5)
    fx.add(0, wave * env(t, .002, .043) * exp(-13*t), .095)
    yield "shoot", fx

    fx = Bus(.9)
    impact(fx, rng, .77)
    yield "alien_killed", fx
    fx = Bus(2)
    impact(fx, rng, 1, epic=True)
    yield "player_died", fx

    for name, volume in [("armour_hit", .125), ("intercept", .091)]:
        fx = Bus(.6)
        t = time(.124)
        q = phase(rng.uniform(411, 625) + 1366*exp(-55*t))
        x = noise(rng, t, 1300, 9300)*.87 + sin(q)*.74 + .62*sin(2.49*q)
        fx.add(0, x * env(t, .001, .04) * exp(-35*t), volume)
        yield name, fx

    fx = Bus(1.8)
    t = time(1.33)
    u = t / 1.33
    q = phase(rng.uniform(154, 259) * (1.55 + .67*sin(u*5) + .02*sin(u*75)))
    w = (sin(2*q) + sin(q + .57*sin(q*3)) + .47*noise(rng, t, 165, 1920)) * sin(np.pi*u)**1.5
    fx.add(0, w * (1-u), .076, -.52)
    fx.add(0, w * u, .092, .52)
    # The swoop swells slowly. Give the warning the film's quick enemy zap on attack.
    t = time(.169)
    q = phase(154 + 710*exp(-21*t))
    fx.add(0, (sin(q + 1.2*sin(q*1.99)) + .23*sin(q*3)) * env(t, .008, .046) * exp(-12*t), .078)
    yield "dive_warning", fx

    fx = Bus(2.6)
    beam(fx)
    yield "beam_warning", fx
    fx = Bus(.8)
    t = time(.37)
    q = phase(165 + 1644*exp(-13*t))
    fx.add(0, sin(q + .35*sin(q*3)) * env(t, .003, .15), .149)
    yield "capture", fx
    fx = Bus(1.6)
    for j, key in enumerate([67, 71, 74, 79, 83, 86, 91]):
        fx.note(.084*j, key, .47, .162 - j*.006, "bell", -.48 + j*.148)
    yield "rescue", fx

    # Retain the gameplay signals absent from the film using the same voices.
    fx = Bus(.5)
    fx.note(0, 51, .065, .074, "low")
    yield "alien_step", fx
    fx = Bus(.8)
    fx.note(0, 81, .12, .14, "keys")
    yield "countdown_tick", fx
    fx = Bus(1.3)
    for j, key in enumerate([88, 86, 83, 79, 76]):
        fx.note(.1*j, key, .19, .096, "keys", .38 - j*.19)
    yield "ufo", fx

    for name, keys, step in [
        ("game_start", [69, 72, 76, 81], .08),
        ("wave_complete", [72, 76, 79, 84], .1),
        ("game_over", [69, 64, 59, 52], .2),
    ]:
        fx = Bus(1.7)
        for j, key in enumerate(keys):
            fx.note(j * step, key, .47, .138, "bell", -.36 + j*.24)
        yield name, fx


def render_effects():
    # Trim after the reflections. Leave room for decoder latency and pitch changes
    # so even the shortest cues never play a transient from an adjacent slot.
    clips, index = [], {}
    start = 0
    for name, fx in cues(np.random.default_rng(1115)):
        fx.reflections([(.063, .082), (.124, .047), (.168, .025)])
        audio = master(fx.audio * 1.12)
        end = np.flatnonzero(np.max(abs(audio), axis=1) > .0005)[-1]
        length = round((end / RATE + .1) * 1000)
        clips.append(np.pad(audio[:end], ((0, length * RATE // 1000 - end), (0, 0))))
        index[name] = [start / 1000, (length - 25) / 1000]
        start += length
    encode("effects", np.concatenate(clips))
    path = Path(__file__).resolve().parents[2] / "web/src/adapters/celAudioCues.json"
    rows = [f'  "{name}": {json.dumps(span)}' for name, span in index.items()]
    path.write_text("{\n" + ",\n".join(rows) + "\n}\n")
