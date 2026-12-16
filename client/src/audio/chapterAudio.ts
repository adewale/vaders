import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { type ChapterEffect, renderChapterAudio, SAMPLE_RATE } from '../../../client-core/src/audio/chapter'

let directory: string | undefined

export function clearChapterAudio(): void {
  if (!directory) return
  try {
    rmSync(directory, { recursive: true, force: true })
  } catch {
    // Best-effort cleanup on exit.
  }
  directory = undefined
}
process.once('exit', clearChapterAudio)

function monoWav(samples: Float32Array, gain: number): Buffer {
  const dataSize = samples.length * 2
  const wav = Buffer.alloc(44 + dataSize)
  wav.write('RIFF', 0)
  wav.writeUInt32LE(36 + dataSize, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20) // PCM
  wav.writeUInt16LE(1, 22) // mono
  wav.writeUInt32LE(SAMPLE_RATE, 24)
  wav.writeUInt32LE(SAMPLE_RATE * 2, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(dataSize, 40)
  for (let i = 0; i < samples.length; i++) {
    wav.writeInt16LE(Math.round(samples[i] * 32767 * gain), 44 + i * 2)
  }
  return wav
}

// afplay and the Linux players can all take a path. Render only on first
// unmuted use, in a private temporary directory shared by effects and music.
export function chapterAudioPath(sound: ChapterEffect | 'last_stand'): string {
  try {
    directory ??= mkdtempSync(join(tmpdir(), 'vaders-audio-'))
    const path = join(directory, `${sound}.wav`)
    if (!existsSync(path)) {
      // The packaged effects are quieter than the background track.
      const gain = sound === 'last_stand' ? 1 : 0.5
      writeFileSync(path, monoWav(renderChapterAudio(sound), gain))
    }
    return path
  } catch {
    // Use the regular missing-file fallback on read-only systems.
    return ''
  }
}
