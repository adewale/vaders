import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test'
import { createAutoFire } from './autoFire'

describe('createAutoFire', () => {
  beforeEach(() => void jest.useFakeTimers())
  afterEach(() => void jest.useRealTimers())

  test('fires on the press, then on every beat until released', () => {
    const shoot = jest.fn()
    const gun = createAutoFire(shoot, () => 200)
    gun.press()
    expect(shoot).toHaveBeenCalledTimes(1)
    gun.press() // key repeat
    expect(shoot).toHaveBeenCalledTimes(1)
    jest.advanceTimersByTime(1000)
    expect(shoot).toHaveBeenCalledTimes(6)
    gun.release()
    jest.advanceTimersByTime(1000)
    expect(shoot).toHaveBeenCalledTimes(6)
  })

  test('tapping fires once a press', () => {
    const shoot = jest.fn()
    const gun = createAutoFire(shoot, () => 200)
    for (let i = 0; i < 3; i++) {
      gun.press()
      gun.release()
    }
    expect(shoot).toHaveBeenCalledTimes(3)
  })

  test('a held trigger fires as soon as the gun works again', () => {
    const shoot = jest.fn()
    const gun = createAutoFire(shoot, () => 200)
    gun.ready()
    expect(shoot).not.toHaveBeenCalled()
    gun.press()
    jest.advanceTimersByTime(150)
    gun.ready()
    expect(shoot).toHaveBeenCalledTimes(2)
    jest.advanceTimersByTime(199)
    expect(shoot).toHaveBeenCalledTimes(2)
    jest.advanceTimersByTime(1)
    expect(shoot).toHaveBeenCalledTimes(3)
    gun.release()
  })
})
