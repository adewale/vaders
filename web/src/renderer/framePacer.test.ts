import { expect, it } from 'vitest'
import { createFramePacer } from './framePacer'

function monitor() {
  const sample = createFramePacer()
  let now = 0
  sample(2, now, true)
  return (gap: number, n: number, requested = 2, playing = true) => {
    let last: number | null = 0
    for (let i = 0; i < n; i++) {
      now += gap
      last = sample(requested, now, playing)
    }
    return last
  }
}

it('protects normal and high refresh displays from a short spike, hidden tab or transition', () => {
  const run = monitor()
  expect(run(8, 125)).toBe(2)
  expect(run(120, 1)).toBe(2)
  expect(run(16, 55)).toBe(2)
  expect(run(2000, 1)).toBe(2)
  expect(run(50, 100, 2, false)).toBe(2)
  expect(run(50, 19)).toBe(2)
  expect(run(50, 1)).toBe(1)
})

it('reduces only oversampling and gradually restores it after a sustained recovery', () => {
  const run = monitor()
  expect(run(25, 40)).toBe(1.5)
  expect(run(25, 40)).toBe(1)
  expect(run(50, 20)).toBe(1)
  expect(run(16, 63 * 4)).toBe(1)
  expect(run(16, 63)).toBe(1.25)
  expect(run(16, 63 * 20)).toBe(2)
  expect(run(25, 40)).toBe(1.5)
  expect(run(16, 1, 1.25)).toBe(1.25)
  expect(run(16, 630, 1)).toBe(1)
})

it('holds 30 paints per second after sustained overload and restores cadence before resolution', () => {
  const run = monitor()
  expect(run(50, 20)).toBe(1) // reduce resolution first
  expect(run(32, 32)).toBe(1)
  expect(run(16, 1)).toBe(1) // one slow second is insufficient
  expect(run(32, 31)).toBe(1)
  const paints = Array.from({ length: 60 }, () => run(1000 / 60, 1))
  expect(paints.filter(Boolean)).toHaveLength(30)
  expect(paints.slice(0, 4)).toEqual([null, 1, null, 1])
  run(1000 / 60, 250)
  expect(Array.from({ length: 8 }, () => run(1000 / 120, 1))).toEqual(Array(8).fill(1))
  expect(run(16, 63 * 5)).toBe(1.25)
})

it('never skips a 30 Hz display tick, and repaints immediately after a pause or transition', () => {
  const run = monitor()
  run(100, 20, 1)
  for (let i = 0; i < 120; i++) expect(run(1000 / 30, 1, 1)).toBe(1)
  expect(run(16, 1, 1)).toBeNull()
  expect(run(1000, 1, 1)).toBe(1)
  expect(run(8, 1, 1)).toBe(1)
  run(50, 40, 1)
  expect(run(10, 1, 1)).toBeNull()
  expect(run(8, 1, 1, false)).toBe(1)
  expect(run(8, 1, 1)).toBe(1)
})

it('settles instead of going back and forth when more detail fails as soon as it is tried', () => {
  const run = monitor()
  expect(run(25, 40)).toBe(1.5)
  expect(run(16, 63 * 6)).toBe(1.75)
  expect(run(25, 40)).toBe(1.25)
  expect(run(16, 63 * 60)).toBe(1.25)
  // A new size starts afresh.
  expect(run(16, 1, 1.5)).toBe(1.5)
})
