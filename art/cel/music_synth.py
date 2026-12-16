"""The 48 kHz stereo instruments from the original Vaders cel film score."""

import subprocess
from pathlib import Path

import numpy as np
from numpy import exp, sin
from scipy import signal

RATE = 48_000
TAU = 2 * np.pi
SOUNDS = Path(__file__).resolve().parents[2] / "web/public/sounds"


def time(seconds):
    return np.arange(round(seconds * RATE)) / RATE


def phase(hz):
    return TAU / RATE * np.cumsum(hz)


def env(t, attack, release):
    return np.minimum(1, t / attack) * np.minimum(1, (t[-1] - t) / release)


def noise(rng, t, lo, hi):
    band = signal.butter(2, [lo, hi], btype="bandpass", fs=RATE, output="sos")
    wave = signal.sosfilt(band, rng.normal(size=len(t)))
    return wave / np.std(wave)


def master(mix):
    highpass = signal.butter(2, 32, "highpass", fs=RATE, output="sos")
    return .84 * np.tanh(signal.sosfilt(highpass, mix, axis=0) * 1.64)


def encode(name, audio):
    path = SOUNDS / f"cel-{name}.mp3"
    subprocess.run([
        "ffmpeg", "-loglevel", "error", "-y", "-f", "f32le", "-ar", str(RATE),
        "-ac", "2", "-i", "-", "-codec:a", "libmp3lame", "-q:a", "4", str(path),
    ], input=audio.astype("<f4").tobytes(), check=True)
    print(f"{path.name}  {len(audio) / RATE:.3f}s  {path.stat().st_size // 1024} KiB")


class Bus:
    def __init__(self, seconds):
        self.audio = np.zeros((round(RATE * seconds), 2))

    def add(self, at, wave, gain, pan=0):
        start = round(RATE * at)
        angle = (pan + 1) * np.pi / 4
        stereo = gain * np.array([np.cos(angle), sin(angle)])
        self.audio[start:start + len(wave)] += wave[:, None] * stereo

    def reflections(self, taps):
        for delay, gain in taps:
            n = round(RATE * delay)
            self.audio[n:] += self.audio[:-n, ::-1] * gain

    def note(self, at, key, duration, volume, kind, pan=0):
        t = time(duration)
        freq = 440 * 2 ** ((key - 69) / 12)
        q = t * TAU * freq
        if kind == "low":
            x = sin(q + .87 * exp(-11*t) * sin(2*q)) + .35*sin(2*q) + .24*sin(3*q) + .16*sin(4*q)
            y = np.tanh(x * 1.3) * env(t, .004, .064) * exp(-t * 3.8)
        elif kind == "sail":
            # Vibrato blooms after the attack. The two echoes answer across the stereo field.
            a = phase(freq * (1 + .004*sin(36*t)*np.minimum(1, 3*t) - .06*exp(-125*t)))
            x = sin(a + .58*sin(2*a)*exp(-5*t)) + .24*sin(2*a) + .21*sin(3*a) + .09*sin(4*a) + .09*sin(5*a)
            x += .55*sin(q*1.005 + .15) + .21*sin(q*.499)
            y = np.tanh(x * .86) * env(t, .011, .065) * (.74 + .35*exp(-12*t))
            self.add(at + .375, y, volume * .24, -.58)
            self.add(at + .75, y, volume * .12, .61)
        elif kind == "pad":
            y = sin(q) + .48*sin(2*q) + .33*sin(3*q) + .2*sin(5*q) + .53*sin(1.007*q) + .31*sin(q*.996)
            y *= env(t, .104, .35) * (.8 - .19*np.cos(TAU*2*t))
        elif kind == "keys":
            y = sin(q + 1.05*exp(-19*t)*sin(q*2.002)) + .24*sin(q*2) + .1*sin(q*3.98)
            y *= env(t, .003, .08) * exp(-6.5*t)
            self.add(at + .375, y, volume * .31, -pan)
        elif kind == "bell":
            y = sin(q + .75*sin(2*q)*exp(-11*t)) + .31*sin(q*2.003) + .13*sin(q*3.01)
            y *= env(t, .005, .14) * exp(-3.4*t)
            self.add(at + .188, y, volume * .3, -pan)
        else:
            raise ValueError(kind)
        self.add(at, y, volume, pan)


class Drums(Bus):
    def __init__(self, seconds):
        super().__init__(seconds)
        self.rng = np.random.default_rng(1115)

    def kick(self, at, volume=1):
        t = time(.31)
        x = sin(phase(52 + 113*exp(-32*t) + 155*exp(-125*t))) * exp(-11.5*t)
        x += .12 * noise(self.rng, t, 1300, 5000) * exp(-142*t)
        self.add(at, x * env(t, .001, .02), volume * .55)

    def snare(self, at, volume=1):
        t = time(.228)
        x = .63 * noise(self.rng, t, 1200, 8200) * exp(-16*t)
        x += .77 * sin(phase(172 + 115*exp(-57*t))) * exp(-23*t)
        x += .23 * noise(self.rng, t, 550, 2600) * exp(-12*t)
        self.add(at, x * env(t, .001, .054), .285*volume, .045)
        self.add(at + .04, x * env(t, .018, .05), .085*volume, -.31)

    def hat(self, at, volume, opened=False):
        t = time(.316 if opened else .096)
        x = noise(self.rng, t, 7200, 15900) * env(t, .002, .05) * exp(-t * (10 if opened else 39))
        self.add(at, x, .074*volume, self.rng.uniform(-.37, .37))
