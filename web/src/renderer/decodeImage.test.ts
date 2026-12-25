import { afterEach, describe, expect, it, vi } from 'vitest'
import { decodeImage } from './decodeImage'

const asked: (string | null)[] = []
function pretend(origin: string, permits: boolean) {
  asked.length = 0
  vi.stubGlobal('origin', origin)
  vi.stubGlobal(
    'Image',
    class {
      crossOrigin: string | null = null
      src = ''
      async decode() {
        asked.push(this.crossOrigin)
        if (this.crossOrigin && !permits) throw new Error('refused')
      }
    },
  )
}

describe('decodeImage', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('loads plainly on the game’s own site', async () => {
    pretend('https://game.example', true)
    await decodeImage('/sheet.png')
    expect(asked).toEqual([null])
  })
  it('asks for permission in a sandbox', async () => {
    pretend('null', true)
    await decodeImage('/sheet.png')
    expect(asked).toEqual(['anonymous'])
  })
  it('draws without permission when it is refused', async () => {
    pretend('null', false)
    await decodeImage('/sheet.png')
    expect(asked).toEqual(['anonymous', null])
  })
})
