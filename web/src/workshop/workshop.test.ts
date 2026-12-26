// The workshop promises every sound and picture. These fail when the game gains one
// that the workshop doesn't name.
import { readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { streakSound } from '../../../client-core/src/audio/chapter'
import actors from '../../../art/cel/actors.json'
import cues from '../adapters/celAudioCues.json'
import { MUSIC_FILE, SAMPLE_FILES } from '../adapters/WebAudioAdapter'
import { SECTIONS } from './graphics'
import { ALIASES, MUSIC, SOUNDS } from './sounds'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const sounds = SOUNDS.flatMap((group) => group.list)
const named = new Set<string>([
  ...sounds.flatMap((s) => [s.id, ...(s.notes ?? []).map((n) => n.id)]),
  ...Object.keys(ALIASES),
])
const pictures = SECTIONS.flatMap((section) => section.list)
const ids = new Set(pictures.map((p) => p.id))

describe('Sounds and Graphics', () => {
  it('names every sound the browser can play', () => {
    for (const id of [...Object.keys(SAMPLE_FILES), ...Object.keys(cues)]) expect(named).toContain(id)
  })

  it('shows each note of the quick kill, up to the one it holds', () => {
    const notes = sounds.flatMap((s) => s.notes ?? [])
    const rung = new Set(Array.from({ length: 40 }, (_, i) => streakSound(i + 2)))
    expect(notes.map((n) => n.id)).toEqual([...rung])
    expect(notes.map((n) => n.kill).slice(0, 3)).toEqual(['2nd kill', '3rd kill', '4th kill'])
    expect(notes[0].pitch).toBe('C5')
  })

  it('reaches every sound file', () => {
    const played = new Set([...sounds.map((s) => SAMPLE_FILES[s.id]), MUSIC_FILE, 'cel-effects.mp3'])
    for (const theme of ['hunt', 'abduction', 'flagship', 'stand']) played.add(`cel-${theme}.mp3`)
    for (const file of readdirSync(join(root, 'web/public/sounds'))) expect(played).toContain(file)
  })

  it('gives each Cel theme a tune that says when it plays', async () => {
    const { celTheme } = await import('../adapters/celAudio')
    const themes = new Set(MUSIC.filter((t) => !t.same?.cel).map((t) => celTheme(t.wave, t.track)))
    expect(themes).toEqual(new Set(['hunt', 'abduction', 'flagship', 'stand']))
  })

  it('names every alien and every flagship section', () => {
    for (const kind of [...Object.keys(actors.aliens), 'saucer']) expect(ids).toContain(`alien-${kind}`)
    for (const col of actors.flagship.keys()) expect(ids).toContain(`flagship-${col}`)
    for (const slot of actors.pilots.keys()) expect(ids).toContain(`ship-${slot + 1}`)
  })

  it('keeps names and versions distinct', () => {
    // A sound and its picture may share a name: both are the dive warning.
    for (const list of [sounds, MUSIC, pictures]) {
      expect(new Set(list.map((x) => x.name)).size).toBe(list.length)
    }
    expect(ids.size).toBe(pictures.length)
    for (const { views } of pictures) {
      expect(views.length).toBeGreaterThan(0)
      expect(new Set(views.map((v) => `${v.look} ${v.label ?? ''}`)).size).toBe(views.length)
    }
  })

  it('stages every picture for its whole loop', () => {
    // A canvas that accepts anything: this proves the staging, not the pixels.
    const accept: unknown = new Proxy(vi.fn(), {
      get: (_, key) => (key === 'canvas' ? undefined : key === Symbol.toPrimitive ? () => 0 : accept),
      apply: () => accept,
      set: () => true,
    })
    vi.stubGlobal('Path2D', function Path2D() {
      return accept
    })
    for (const { id, views } of pictures.filter((p) => !/^(lettering|heroes|sky)-/.test(p.id))) {
      for (const view of views) {
        const ticks = view.loop ? [0, view.pose ?? 1, view.loop - 1, view.loop] : [0, 1, 40]
        for (const t of ticks) {
          expect(() => view.paint(accept as CanvasRenderingContext2D, t), `${id} ${view.look} at ${t}`).not.toThrow()
        }
      }
    }
    vi.unstubAllGlobals()
  })
})
