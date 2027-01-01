// web/src/renderer/explosions.ts
// Smooth multi-stage explosions using canvas radial gradients and circles.
//
// Previous iterations used blocky rect cells which looked pixellated and harsh.
// This version draws a fireball with a proper radial gradient (white-hot core
// fading through yellow → orange → deep red → transparent), a smooth expanding
// shockwave ring and lingering smoke. Aliens shed individual sprite pixels,
// while player and saucer explosions keep their coloured debris discs.
//
// The system remains deterministic per-origin via a seeded PRNG so the same
// explosion at the same tick always looks identical.

import { SPRITE_SIZE } from '../../../client-core/src/sprites/bitmaps'
import type { DrawCommand } from './canvasRenderer'
import type { GradientPair } from './colorSchemes'

// Local copies of CELL_W / CELL_H to avoid a circular import with canvasRenderer.
const CELL_W = 8
const CELL_H = 16

export interface ExplosionOrigin {
  x: number // cell
  y: number // cell
  width: number // cells
  height: number // cells
  color: string
  tickCreated: number
  fragments?: AlienFragment[]
  /** How much larger than a small alien's. */
  power?: number
  celRadius?: number
}

interface AlienFragment {
  x: number
  y: number
  width: number
  height: number
  vx: number
  vy: number
  fill: string
}

/** Seeded PRNG so angles/offsets for a given explosion are stable frame-to-frame. */
function mulberry32(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function seedOf(exp: ExplosionOrigin): number {
  return (((exp.x & 0xff) << 24) ^ ((exp.y & 0xff) << 16) ^ (exp.tickCreated & 0xffff) ^ 0x9e3779b9) >>> 0
}

// ─── Tuning ──────────────────────────────────────────────────────────────────
// Total lifetime and per-stage durations.
const EXPLOSION_TOTAL_LIFETIME = 28

// Fireball: the hot radial-gradient heart of the explosion.
// Peak alpha capped well below 1.0 because it's drawn with compositeOp='lighter'
// which ADDS to whatever's already on the canvas — stacked with the glow halo
// and shockwave, higher alphas saturate to white.
const FIREBALL_MAX_AGE = 8
const FIREBALL_BASE_RADIUS_CELLS = 2.2 // slightly tighter than before
const FIREBALL_PEAK_ALPHA = 0.55 // was 0.9 — reduced to avoid additive white-out

// Soft glow halo behind the fireball (low-intensity, larger radius).
const GLOW_MAX_AGE = 12
const GLOW_RADIUS_CELLS = 4
const GLOW_PEAK_ALPHA = 0.22 // was 0.35 — reduced for same reason

// Shockwave: thin expanding bright ring — drawn as two concentric circles
// using a narrow radial-gradient band so it renders as a smooth ring, not 16 dots.
const SHOCKWAVE_MAX_AGE = 10
const SHOCKWAVE_MAX_RADIUS_CELLS = 4.5
const SHOCKWAVE_PEAK_ALPHA = 0.35 // was 0.55 — reduced, 'lighter' stacks

// Debris: coloured sprite fragments or discs drifting outward with gravity.
const DEBRIS_MAX_AGE = 16
const DEBRIS_FADE = 9 // ticks. Until then it is as bright as the ship it came from.
const DEBRIS_MIN = 7
const DEBRIS_MAX = 10
const FRAGMENTS_MIN = 14 // An alien's pixels are smaller than the discs.
const FRAGMENTS_MAX = 18
const DEBRIS_RADIUS_PX = 3.5
const DEBRIS_MAX_SPEED = 0.35 // cells/tick
const DEBRIS_GRAVITY = 0.04

// Smoke: wispy grey cloud that lingers and drifts upward.
const SMOKE_START_AGE = 4
const SMOKE_MAX_AGE = 24
const SMOKE_MIN = 4
const SMOKE_MAX = 6
const SMOKE_RADIUS_PX = 9

// Embers: tiny slow-falling sparks late in the animation.
const EMBER_START_AGE = 6
const EMBER_MAX_AGE = 22
const EMBER_MIN = 3
const EMBER_MAX = 5
const EMBER_RADIUS_PX = 1.5

// The atlas reuses the same six alien bitmaps. Cache only their geometry,
// since the scheme and brightness can differ on every kill.
const litPixels = new WeakMap<number[][], number[]>()

function sampleAlien(exp: ExplosionOrigin, pixels: number[][], gradient: GradientPair): AlienFragment[] {
  const rows = pixels.length
  const cols = pixels[0].length
  let lit = litPixels.get(pixels)
  if (!lit) {
    lit = []
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if (pixels[y][x]) lit.push(y * cols + x)
      }
    }
    litPixels.set(pixels, lit)
  }

  const rand = mulberry32(seedOf(exp))
  const power = exp.power ?? 1
  const wanted = FRAGMENTS_MIN + Math.floor(rand() * (FRAGMENTS_MAX - FRAGMENTS_MIN + 1))
  const count = Math.min(lit.length, Math.round(wanted * power))
  const width = (exp.width * CELL_W) / cols
  const height = (exp.height * CELL_H) / rows
  const fragments: AlienFragment[] = []
  for (let i = 0; i < count; i++) {
    // One pick per slice of the lit pixels covers both colour bands without duplicates.
    const start = Math.floor((i * lit.length) / count)
    const end = Math.floor(((i + 1) * lit.length) / count)
    const index = lit[start + Math.floor(rand() * (end - start))]
    const col = index % cols
    const row = Math.floor(index / cols)
    const dx = (col + 0.5 - cols / 2) * width
    const dy = (row + 0.5 - rows / 2) * height
    const speed = (0.15 + rand() * DEBRIS_MAX_SPEED) * CELL_W * power
    const scale = speed / Math.max(1, Math.hypot(dx, dy))
    fragments.push({
      x: exp.x * CELL_W + col * width,
      y: exp.y * CELL_H + row * height,
      width,
      height,
      vx: dx * scale,
      vy: dy * scale,
      fill: row < rows / 2 ? gradient.bright : gradient.dark,
    })
  }
  return fragments
}

export class ExplosionSystem {
  private explosions: ExplosionOrigin[] = []
  private readonly MAX = 30

  spawn(
    x: number,
    y: number,
    width: number,
    height: number,
    color: string,
    tick: number,
    { celRadius, power }: Pick<ExplosionOrigin, 'celRadius' | 'power'> = {},
  ): void {
    this.add({ x, y, width, height, color, tickCreated: tick, celRadius, power })
  }

  spawnAlien(
    x: number,
    y: number,
    pixels: number[][],
    gradient: GradientPair,
    tick: number,
    power = 1,
    cel?: { celRadius: number; tint: string },
  ): void {
    const exp: ExplosionOrigin = {
      x,
      y,
      ...SPRITE_SIZE.alien,
      color: cel?.tint ?? gradient.bright,
      tickCreated: tick,
      power,
      celRadius: cel?.celRadius,
    }
    exp.fragments = sampleAlien(exp, pixels, gradient)
    this.add(exp)
  }

  private add(exp: ExplosionOrigin): void {
    if (this.explosions.length >= this.MAX) {
      this.explosions.shift()
    }
    this.explosions.push(exp)
  }

  prune(currentTick: number): void {
    this.explosions = this.explosions.filter((e) => currentTick - e.tickCreated < EXPLOSION_TOTAL_LIFETIME)
  }

  getDrawCalls(currentTick: number, reduceMotion = false, cel = false): DrawCommand[] {
    const out: DrawCommand[] = []
    for (const exp of this.explosions) {
      const age = currentTick - exp.tickCreated
      if (age < 0 || age >= EXPLOSION_TOTAL_LIFETIME) continue

      const cx = (exp.x + exp.width / 2) * CELL_W
      const cy = (exp.y + exp.height / 2) * CELL_H
      const seed = seedOf(exp)
      const reach = CELL_W * (exp.power ?? 1)

      // Reduced motion keeps just the fading hit light below, with no
      // travelling fragments.
      if (cel && !reduceMotion) {
        const radius = exp.celRadius ?? 46
        const duration = radius > 50 ? EXPLOSION_TOTAL_LIFETIME : 22
        if (age < duration) {
          out.push({
            type: 'cel',
            kind: 'burst',
            x: cx,
            y: cy,
            seed,
            radius,
            tint: exp.color,
            progress: age / duration,
          })
        }
        continue
      }

      // ─── Stage 1: soft glow halo (behind fireball) ─────────────────────
      if (age <= GLOW_MAX_AGE) {
        const t = age / GLOW_MAX_AGE
        const alpha = GLOW_PEAK_ALPHA * (1 - t)
        const radius = (GLOW_RADIUS_CELLS + (reduceMotion ? 0 : t * 1.5)) * reach
        out.push({
          type: 'radial',
          cx,
          cy,
          radius,
          stops: [
            { offset: 0, color: '#ffccaa', alpha: alpha },
            { offset: 0.4, color: '#ff6622', alpha: alpha * 0.6 },
            { offset: 1, color: '#000000', alpha: 0 },
          ],
          compositeOp: 'lighter',
          kind: 'explosion-flash',
        })
      }

      // ─── Stage 2: fireball (radial gradient from white-hot centre) ─────
      if (age <= FIREBALL_MAX_AGE) {
        const t = age / FIREBALL_MAX_AGE
        const radius = FIREBALL_BASE_RADIUS_CELLS * reach * (reduceMotion ? 0.8 : 0.6 + 0.9 * t)
        const a = 1 - t * t // Hot for most of its life, then gone.
        out.push({
          type: 'radial',
          cx,
          cy,
          radius,
          stops: [
            { offset: 0, color: '#ffffee', alpha: FIREBALL_PEAK_ALPHA * a },
            { offset: 0.25, color: '#ffdd66', alpha: 0.85 * a },
            { offset: 0.55, color: '#ff7722', alpha: 0.65 * a },
            { offset: 0.85, color: '#992200', alpha: 0.25 * a },
            { offset: 1, color: '#200000', alpha: 0 },
          ],
          compositeOp: 'lighter',
          kind: 'explosion-fireball',
        })
      }

      // Keep the fading light at the impact site without moving particles.
      if (reduceMotion) continue

      // ─── Stage 3: expanding shockwave ring ─────────────────────────────
      // Implemented as an outer bright gradient annulus: two radial commands —
      // a solid bright ring band plus a transparent core that "cuts out" the
      // middle via destination-out. But destination-out breaks with compositeOp
      // stacks, so instead we approximate with a very narrow gradient band.
      if (age <= SHOCKWAVE_MAX_AGE) {
        const t = age / SHOCKWAVE_MAX_AGE
        const outerR = t * SHOCKWAVE_MAX_RADIUS_CELLS * reach
        const innerT = outerR > 0 ? Math.max(0, outerR - CELL_W * 0.8) / outerR : 0
        const a = SHOCKWAVE_PEAK_ALPHA * (1 - t)
        out.push({
          type: 'radial',
          cx,
          cy,
          radius: outerR,
          stops: [
            { offset: 0, color: '#88ccff', alpha: 0 },
            { offset: Math.max(0, innerT - 0.05), color: '#88ccff', alpha: 0 },
            { offset: innerT, color: '#ccffff', alpha: a },
            { offset: 1, color: '#ccffff', alpha: 0 },
          ],
          compositeOp: 'lighter',
          kind: 'explosion-shockwave',
        })
      }

      // Give each stage its own random stream so smoke and embers don't
      // jump to new positions when the debris stops consuming random values.
      if (age <= DEBRIS_MAX_AGE && exp.fragments) {
        const alpha = Math.min(1, (DEBRIS_MAX_AGE + 1 - age) / DEBRIS_FADE)
        const fall = 0.5 * DEBRIS_GRAVITY * CELL_W * age * age
        for (const f of exp.fragments) {
          out.push({
            type: 'rect',
            x: f.x + Math.round(f.vx * age),
            y: f.y + Math.round(f.vy * age + fall),
            width: f.width,
            height: f.height,
            fill: f.fill,
            alpha,
            kind: 'explosion-debris',
          })
        }
      } else if (age <= DEBRIS_MAX_AGE) {
        const rand = mulberry32(seed)
        const power = exp.power ?? 1
        const debrisCount = Math.round((DEBRIS_MIN + Math.floor(rand() * (DEBRIS_MAX - DEBRIS_MIN + 1))) * power)
        const alpha = Math.min(1, (DEBRIS_MAX_AGE + 1 - age) / DEBRIS_FADE)
        for (let i = 0; i < debrisCount; i++) {
          const angle = rand() * Math.PI * 2
          const speed = (0.15 + rand() * DEBRIS_MAX_SPEED) * power
          const dx = Math.cos(angle) * speed * age
          const dy = Math.sin(angle) * speed * age + 0.5 * DEBRIS_GRAVITY * age * age
          const px = cx + dx * CELL_W
          const py = cy + dy * CELL_H
          out.push({
            type: 'circle',
            cx: px,
            cy: py,
            radius: DEBRIS_RADIUS_PX,
            fill: exp.color,
            alpha,
            kind: 'explosion-debris',
          })
        }
      }

      // ─── Stage 5: smoke cloud (drifts up, spreads out) ─────────────────
      if (age >= SMOKE_START_AGE && age <= SMOKE_MAX_AGE) {
        const rand = mulberry32(seed ^ 0x51ed270b)
        const smokeAge = age - SMOKE_START_AGE
        const smokeLife = SMOKE_MAX_AGE - SMOKE_START_AGE
        const smokeCount = SMOKE_MIN + Math.floor(rand() * (SMOKE_MAX - SMOKE_MIN + 1))
        const a = Math.max(0, 0.4 * (1 - smokeAge / smokeLife))
        for (let i = 0; i < smokeCount; i++) {
          // Puff positions drift up and spread
          const offsetAngle = (i / smokeCount) * Math.PI * 2 + rand() * 0.4
          const drift = smokeAge * 0.15 // cells
          const spread = (0.5 + rand() * 1.0) * drift
          const px = cx + Math.cos(offsetAngle) * spread * CELL_W
          const py = cy + Math.sin(offsetAngle) * spread * CELL_H - drift * CELL_H * 0.6
          const r = SMOKE_RADIUS_PX + smokeAge * 0.4
          out.push({
            type: 'radial',
            cx: px,
            cy: py,
            radius: r,
            stops: [
              { offset: 0, color: '#666666', alpha: a },
              { offset: 0.6, color: '#333344', alpha: a * 0.5 },
              { offset: 1, color: '#111122', alpha: 0 },
            ],
            kind: 'explosion-smoke',
          })
        }
      }

      // ─── Stage 6: ember sparks (tiny bright dots falling) ──────────────
      if (age >= EMBER_START_AGE && age <= EMBER_MAX_AGE) {
        const rand = mulberry32(seed ^ 0x85ebca6b)
        const emberCount = EMBER_MIN + Math.floor(rand() * (EMBER_MAX - EMBER_MIN + 1))
        const emberAge = age - EMBER_START_AGE
        const emberLife = EMBER_MAX_AGE - EMBER_START_AGE
        const fade = Math.max(0, 1 - emberAge / emberLife)
        for (let i = 0; i < emberCount; i++) {
          const spreadX = (rand() - 0.5) * 2 * exp.width
          const wobble = Math.sin(age * 0.2 + i) * 0.3
          const dy = (rand() - 0.5) * exp.height + (0.1 + rand() * 0.16) * emberAge
          const px = cx + (spreadX + wobble) * CELL_W
          const py = cy + dy * CELL_H
          const fill = i % 2 === 0 ? '#ffaa22' : '#ffdd55'
          out.push({
            type: 'circle',
            cx: px,
            cy: py,
            radius: EMBER_RADIUS_PX,
            fill,
            alpha: fade,
            kind: 'explosion-ember',
          })
        }
      }
    }
    return out
  }

  reset(): void {
    this.explosions = []
  }
}
