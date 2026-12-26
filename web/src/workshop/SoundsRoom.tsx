import { useEffect, useMemo, useRef, useState } from 'react'
import { type Clip, SLICES, type WorkshopAudio } from './audio'
import { type Filter, LOOKS, lookName } from './looks'
import { loudness } from './loudness'
import { Name } from './Name'
import { slug } from './slug'
import { type Scale, type Single, type Sound, type SoundId, SOUNDS, type Tune } from './sounds'
import type { Look } from './stage'

function Wave({ clip }: { clip?: Clip }) {
  const edge = (side: 0 | 1) => clip?.shape.map((slice, x) => `${x},${(16 - slice[side] * 14).toFixed(1)}`) ?? []
  return (
    <svg viewBox={`0 0 ${SLICES} 32`} preserveAspectRatio="none" aria-hidden="true">
      {clip && <polygon points={[...edge(1), ...edge(0).reverse()].join(' ')} />}
    </svg>
  )
}

const length = (seconds: number) =>
  seconds < 0.1 ? `${Math.round(seconds * 1000)}\u00a0ms` : `${seconds.toFixed(1)}\u00a0s`

interface SoundButtonProps {
  audio: WorkshopAudio
  look: Look
  sound: Single
  onPlay: (id: string) => void
}
export const soundId = (sound: Sound) => `sound-${slug(sound.id)}`
export const tuneId = (tune: Tune) => `music-${tune.id}`

function SoundButton({ audio, look, sound, onPlay }: SoundButtonProps) {
  const id = `${soundId(sound)}-${look}`
  const [clip, setClip] = useState<Clip>()
  const [plays, setPlays] = useState(0)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    audio.clip(look, sound.id).then(setClip, () => setFailed(true))
  }, [audio, look, sound])
  const play = () => {
    onPlay(id)
    audio.effect(look, sound.id).then(
      () => setPlays((n) => n + 1),
      () => setFailed(true),
    )
  }
  // A blank keeps the button's height while the sound loads, so the page can't shift.
  const seconds = clip ? length(clip.seconds) : '\u00a0'
  return (
    <button id={id} type="button" className="sound" onClick={play} aria-label={`Play ${sound.name}, ${lookName(look)}`}>
      <span className="tag">
        <i className="play" />
        {lookName(look)}
        <small>{failed ? 'Could not load' : look === 'cel' && sound.shared ? 'same as Classic' : seconds}</small>
      </span>
      <Wave clip={clip} />
      {plays > 0 && <b key={plays} style={{ animationDuration: `${clip?.seconds ?? 0.5}s` }} />}
    </button>
  )
}

/** The height of each note. The lowest is still tall enough to hold its name. */
const heights = ({ notes }: Scale) => {
  const [low, high] = [notes[0].hz, notes[notes.length - 1].hz].map(Math.log2)
  return notes.map(({ hz }) => 0.36 + (0.64 * (Math.log2(hz) - low)) / (high - low))
}

interface ScaleRowProps {
  audio: WorkshopAudio
  looks: typeof LOOKS
  scale: Scale
  onPlay: (id: string) => void
}
/** One sound at several pitches: the whole climb in each style, and every note with its own link. */
function ScaleRow({ audio, looks, scale, onPlay }: ScaleRowProps) {
  const [on, setOn] = useState<SoundId>()
  const [failed, setFailed] = useState(false)
  const id = soundId(scale)
  const tall = heights(scale)
  const play = (look: Look, notes: SoundId[], from: string) => {
    onPlay(from)
    audio.climb(look, notes, setOn).catch(() => setFailed(true))
  }
  return (
    <article id={id} className="row sounds" data-place={id}>
      <div className="name">
        <h3>
          <Name id={id}>{scale.name}</Name>
        </h3>
        <p>{scale.when}</p>
        <p>
          <a href={scale.more.at}>{scale.more.text}</a>
        </p>
      </div>
      {looks.map(({ look }) => (
        <button
          key={look}
          id={`${id}-${look}`}
          type="button"
          className="sound"
          aria-label={`Play every note of ${scale.name}, ${lookName(look)}`}
          onClick={() =>
            play(
              look,
              scale.notes.map((n) => n.id),
              `${id}-${look}`,
            )
          }
        >
          <span className="tag">
            <i className="play" />
            {lookName(look)}
            <small>
              {failed ? 'Could not load' : look === 'cel' && scale.shared ? 'same as Classic' : `${tall.length} notes`}
            </small>
          </span>
          <svg viewBox={`0 0 ${tall.length} 1`} preserveAspectRatio="none" aria-hidden="true">
            {tall.map((h, i) => (
              <rect key={h} x={i + 0.1} y={1 - h} width="0.8" height={h} stroke="none" />
            ))}
          </svg>
        </button>
      ))}
      <ol className="notes">
        {scale.notes.map((note, i) => (
          <li key={note.id} id={`sound-${slug(note.id)}`} data-on={on === note.id || undefined}>
            <button
              type="button"
              aria-label={`Play ${note.pitch}, ${note.kill}`}
              onClick={() => play(looks[0].look, [note.id], `sound-${slug(note.id)}`)}
            >
              <i style={{ height: `${tall[i] * 100}%` }} />
              <b>{note.pitch}</b>
            </button>
            <span>
              <Name id={`sound-${slug(note.id)}`}>{note.kill}</Name>
            </span>
          </li>
        ))}
      </ol>
    </article>
  )
}

interface SoundsProps {
  audio: WorkshopAudio
  groups: typeof SOUNDS
  music: Tune[]
  filter: Filter
  playing: string
  onToggle: (look: Look, tune: Tune) => void
  /** With the address of what was played. */
  onPlay: (id: string) => void
}

export function Sounds({ audio, groups, music, filter, playing, onToggle, onPlay }: SoundsProps) {
  const looks = LOOKS.filter(({ look }) => filter === 'all' || look === filter)
  return (
    <>
      {groups.length > 0 && (
        <section id="sound-effects">
          <h2>
            <Name id="sound-effects">Sound effects</Name>
          </h2>
          {groups.map((group) => (
            <div key={group.title} id={`sound-group-${slug(group.title)}`} className="group">
              <h3 className="kind">
                <Name id={`sound-group-${slug(group.title)}`}>{group.title}</Name>
              </h3>
              {group.list.map((sound) =>
                sound.notes ? (
                  <ScaleRow key={sound.id} audio={audio} looks={looks} scale={sound} onPlay={onPlay} />
                ) : (
                  <article key={sound.id} id={soundId(sound)} className="row sounds" data-place={soundId(sound)}>
                    <div className="name">
                      <h3>
                        <Name id={soundId(sound)}>{sound.name}</Name>
                      </h3>
                      <p>{sound.when}</p>
                    </div>
                    {looks.map(({ look }) =>
                      look === 'terminal' && sound.browserOnly ? (
                        <p key={look} className="same">
                          Not in the terminal
                        </p>
                      ) : (
                        <SoundButton key={look} audio={audio} look={look} sound={sound} onPlay={onPlay} />
                      ),
                    )}
                  </article>
                ),
              )}
            </div>
          ))}
        </section>
      )}

      {music.length > 0 && (
        <section id="music">
          <h2>
            <Name id="music">Music</Name>
          </h2>
          {music.map((tune) => (
            <article key={tune.id} id={tuneId(tune)} className="row sounds" data-place={tuneId(tune)}>
              <div className="name">
                <h3>
                  <Name id={tuneId(tune)}>{tune.name}</Name>
                </h3>
                <p>{tune.when}</p>
              </div>
              {looks.map(({ look }) => {
                const same = look !== 'classic' && tune.same?.[look]
                if (same) {
                  return (
                    <p key={look} className="same">
                      <span>{lookName(look)}</span> {same}
                    </p>
                  )
                }
                const on = playing === `${look} ${tune.id}`
                return (
                  <button
                    key={look}
                    id={`${tuneId(tune)}-${look}`}
                    type="button"
                    className="sound tune"
                    aria-pressed={on}
                    aria-label={`${on ? 'Stop' : 'Play'} ${tune.name}, ${lookName(look)}`}
                    onClick={() => {
                      onPlay(`${tuneId(tune)}-${look}`)
                      onToggle(look, tune)
                    }}
                  >
                    <span className="tag">
                      <i className={on ? 'halt' : 'play'} />
                      {lookName(look)}
                      <small>{on ? 'Playing' : 'loops'}</small>
                    </span>
                  </button>
                )
              })}
            </article>
          ))}
        </section>
      )}
    </>
  )
}

// ─── Loudness ────────────────────────────────────────────────────────────────

const [LOW, HIGH] = [-40, 15]
const across = (db: number) => `${(100 * (Math.max(LOW, Math.min(HIGH, db)) - LOW)) / (HIGH - LOW)}%`
const said = (db: number) => (Math.abs(db) < 0.5 ? '0 dB' : `${db > 0 ? '+' : '−'}${Math.abs(db).toFixed(0)} dB`)

/** Every effect against the music of its style, so a quiet one stands out. */
export function Loudness({ audio, filter }: { audio: WorkshopAudio; filter: Filter }) {
  const [levels, setLevels] = useState<Partial<Record<Look, Map<SoundId, number>>>>({})
  const [failed, setFailed] = useState(false)
  const section = useRef<HTMLElement>(null)
  const list = useMemo(
    () =>
      SOUNDS.flatMap((group) => group.list).map((s) => ({ ...s, row: slug(s.id), id: s.notes ? s.notes[0].id : s.id })),
    [],
  )
  const looks = LOOKS.filter(({ look }) => filter === 'all' || look === filter)

  useEffect(() => {
    // Measuring takes a second or two, so wait until someone comes to look.
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return
        seen.disconnect()
        void (async () => {
          for (const { look } of LOOKS) {
            const ids = list.filter((s) => look !== 'terminal' || !s.browserOnly).map((s) => s.id)
            const found = await loudness(look, ids, audio.terminalFile)
            setLevels((was) => ({ ...was, [look]: found }))
          }
        })().catch(() => setFailed(true))
      },
      { rootMargin: '300px' },
    )
    if (section.current) seen.observe(section.current)
    return () => seen.disconnect()
  }, [audio, list])

  return (
    <section id="loudness" ref={section}>
      <h2>
        <Name id="loudness">Loudness</Name>
      </h2>
      <p className="lead">
        How loud each effect is beside the music of its own style. On the line, the two are equally loud. Far to the
        left, the music covers the effect.
      </p>
      <p className="legend">
        {looks.map(({ look, name }) => (
          <span key={look}>
            <i className={`dot ${look}`} /> {name}
          </span>
        ))}
      </p>
      {failed && <p>The sounds could not be measured in this browser.</p>}
      {!failed && !levels.terminal && <p className="lead">Measuring every sound. This takes a few seconds.</p>}
      <div className="levels" aria-busy={!failed && !levels.terminal}>
        <div className="scale" aria-hidden="true">
          {[-40, -30, -20, -10, 0, 10].map((db) => (
            <span key={db} style={{ left: across(db) }}>
              {db === 0 ? 'Music' : said(db)}
            </span>
          ))}
        </div>
        {list.map((sound) => (
          <div key={sound.id} id={`loudness-${sound.row}`} className="level">
            <h3>
              <Name id={`loudness-${sound.row}`}>{sound.name}</Name>
            </h3>
            <div className="track">
              <u style={{ left: across(0) }} />
              {looks.map(({ look, name }) => {
                const db = levels[look]?.get(sound.id)
                if (db === undefined) return null
                return (
                  <button
                    key={look}
                    type="button"
                    className={`dot ${look}`}
                    style={{ left: across(db) }}
                    aria-label={`Play ${sound.name}, ${name}, ${said(db)}`}
                    onClick={() => void audio.effect(look, sound.id)}
                  >
                    <span role="tooltip">
                      {name} {said(db)}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>
      <details>
        <summary>Show the numbers</summary>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Effect</th>
                {looks.map(({ look, name }) => (
                  <th key={look}>{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map((sound) => (
                <tr key={sound.id}>
                  <th scope="row">{sound.name}</th>
                  {looks.map(({ look }) => {
                    const db = levels[look]?.get(sound.id)
                    return <td key={look}>{db === undefined ? '–' : said(db)}</td>
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  )
}
