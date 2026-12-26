// The quick kill at other levels, and as it used to be, to compare in the
// workshop. The game plays only the first of them.
import { isStreakSound } from '../../../../client-core/src/audio/chapter'
import { type Note, SONGS, type Song, streakKey } from '../../adapters/killLine'
import { WebAudioAdapter } from '../../adapters/WebAudioAdapter'

export const BELLS = {
  now: [
    'As in the game',
    'A quiet line that keeps the music’s beat, fills the gaps in its arpeggio and harmonises with its tune. A longer streak fills more gaps, and the ninth kill rolls a chord.',
  ],
  soft: ['Twice as loud', 'The same line, easy to hear if you listen for it.'],
  along: ['At full volume', 'The same line, as loud as the old bell. Use it to hear what the line plays.'],
  before: [
    'The old bell',
    'Eight notes at full volume that took no notice of the music. From the ninth kill the top one repeated.',
  ],
} as const satisfies Record<string, [name: string, note: string]>
export type Bell = keyof typeof BELLS
export const BELL_IDS = Object.keys(BELLS) as Bell[]

/**
 * Have the game play the chosen bell. `heard` gets every note, even while the
 * sound is off. Returns what the tune has played since it was last asked.
 */
export function swapBells(choice: () => Bell, heard: (notes: Note[]) => void) {
  const { play, playNotes, place } = WebAudioAdapter.prototype
  let game: WebAudioAdapter | undefined
  let asked = 0

  WebAudioAdapter.prototype.play = function (sound, opts) {
    game = this
    if (choice() !== 'before' || !isStreakSound(sound)) return play.call(this, sound, opts)
    const key = streakKey(Number(sound.slice('kill_streak_'.length)))
    this.playNotes([{ after: 0, key, loud: 1, seconds: 0.24, pan: 0, main: true }], opts?.panX ?? 0)
  }
  WebAudioAdapter.prototype.playNotes = function (notes, panX, rate) {
    heard(notes)
    const { quickKillLevel: quiet } = this
    playNotes.call(this, notes, panX, rate, { now: quiet, soft: quiet * 2, along: 1, before: 1 }[choice()])
  }

  return (): Note[] => {
    const now = game?.now ?? 0
    const at = game && place.call(game)
    if (!at) return []
    const since = Math.min(now - asked, 0.25)
    asked = now
    const { bar, tune }: Song = SONGS[at.song]
    const size = bar / 8
    const notes: Note[] = []
    for (let i = Math.floor(at.seconds / size); i * size > at.seconds - since * at.rate; i--) {
      const phrase = tune?.at(Math.floor(i / 8) % tune.length)
      const note = phrase?.find(([from]) => from === ((i % 8) + 8) % 8)
      if (!note) continue
      const after = (i * size - at.seconds) / at.rate
      notes.push({ after, key: note[1], loud: 0, seconds: (note[2] * size) / at.rate, pan: 0, tune: true })
    }
    return notes
  }
}
