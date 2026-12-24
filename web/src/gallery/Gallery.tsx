import { useEffect, useMemo, useRef, useState } from 'react'
import { type Clip, GalleryAudio } from './audio'
import { type Graphic, PARADE, SECTIONS } from './graphics'
import { ArtReady, Picture } from './Picture'
import { MUSIC, type Sound, SOUNDS, type Tune } from './sounds'
import { type Look, loadArt, type View } from './stage'

const LOOKS: { look: Look; name: string }[] = [
  { look: 'cel', name: 'Cel' },
  { look: 'classic', name: 'Classic' },
  { look: 'terminal', name: 'Terminal' },
]
const lookName = (look: Look) => LOOKS.find((l) => l.look === look)!.name
const caption = (view: View) => (view.label ? `${lookName(view.look)}, ${view.label}` : lookName(view.look))

type Filter = Look | 'all'
interface Open {
  graphic: Graphic
  view: View
}

function Wave({ clip }: { clip?: Clip }) {
  return (
    <svg viewBox="0 0 160 32" preserveAspectRatio="none" aria-hidden="true">
      {clip?.peaks.map((p, i) => {
        const h = Math.max(1.5, p * 30)
        // biome-ignore lint/suspicious/noArrayIndexKey: bars have no identity beyond their place
        return <rect key={i} x={i * 4 + 0.75} y={16 - h / 2} width={2.5} height={h} />
      })}
    </svg>
  )
}

function SoundButton({ audio, look, sound }: { audio: GalleryAudio; look: Look; sound: Sound }) {
  const [clip, setClip] = useState<Clip>()
  const [plays, setPlays] = useState(0)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    audio.clip(look, sound.id).then(setClip, () => setFailed(true))
  }, [audio, look, sound])
  const play = () => {
    audio.effect(look, sound.id).then(
      () => setPlays((n) => n + 1),
      () => setFailed(true),
    )
  }
  const seconds = clip ? `${clip.seconds.toFixed(1)} s` : ''
  return (
    <button type="button" className="sound" onClick={play} aria-label={`Play ${sound.name}, ${lookName(look)}`}>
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

function matches(query: string, ...text: string[]) {
  const all = text.join(' ').toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => all.includes(word))
}

function Viewer({ open, onPick, onClose }: { open: Open; onPick: (view: View) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { graphic, view } = open
  const [held, setHeld] = useState<number>()
  useEffect(() => dialog.current?.showModal(), [])
  const step = (by: number) => {
    const from = held ?? view.pose ?? 0
    setHeld(view.loop ? (from + by + view.loop) % view.loop : Math.max(0, from + by))
  }
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape already closes a dialog
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && dialog.current?.close()}
      aria-labelledby="viewer-name"
    >
      <div className="viewer">
        <header>
          <div>
            <h2 id="viewer-name">{graphic.name}</h2>
            <p>{graphic.note}</p>
          </div>
          <button type="button" id="viewer-close" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </header>
        <div className="big" style={{ maxWidth: `min(100%, calc(62dvh * ${view.width / view.height}))` }}>
          <Picture view={view} tick={held} label={`${graphic.name}, ${caption(view)}`} />
        </div>
        <footer>
          <div className="choices">
            {graphic.views.map((v) => (
              <button
                key={caption(v)}
                type="button"
                aria-pressed={v === view}
                onClick={() => {
                  setHeld(undefined)
                  onPick(v)
                }}
              >
                {caption(v)}
              </button>
            ))}
          </div>
          {!view.still && (
            <div className="steps">
              <button type="button" onClick={() => setHeld(held === undefined ? (view.pose ?? 0) : undefined)}>
                {held === undefined ? 'Pause' : 'Play'}
              </button>
              <button type="button" onClick={() => step(-1)}>
                Back one frame
              </button>
              <button type="button" onClick={() => step(1)}>
                Forward one frame
              </button>
              {held !== undefined && (
                <span>
                  Frame {held + 1}
                  {view.loop ? ` of ${view.loop}` : ''}
                </span>
              )}
            </div>
          )}
        </footer>
      </div>
    </dialog>
  )
}

function GraphicRow({ graphic, filter, onOpen }: { graphic: Graphic; filter: Filter; onOpen: (open: Open) => void }) {
  const views = graphic.views.filter((v) => filter === 'all' || v.look === filter)
  return (
    <article className={`row ${graphic.shape ?? 'tiles'}`} data-graphic={graphic.id}>
      <div className="name">
        <h3>{graphic.name}</h3>
        <p>{graphic.note}</p>
      </div>
      <div className="views" data-count={views.length} data-labels={views.some((v) => v.label)}>
        {views.map((view) => (
          <button
            key={caption(view)}
            type="button"
            className={`tile ${view.look}`}
            onClick={() => onOpen({ graphic, view })}
          >
            <Picture view={view} label={`${graphic.name}, ${caption(view)}`} />
            <span className="tag">
              <span>{lookName(view.look)}</span>
              {view.label && <small>{view.label}</small>}
            </span>
          </button>
        ))}
      </div>
    </article>
  )
}

function jump(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'instant' })
}

export function Gallery() {
  const [audio] = useState(() => new GalleryAudio())
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [playing, setPlaying] = useState('')
  const [open, setOpen] = useState<Open>()
  const [ready, setReady] = useState(false)

  useEffect(() => {
    void loadArt().then(() => setReady(true))
    // The browser looks for the section before React has drawn it, and the font moves it again.
    const id = location.hash.slice(1)
    if (id) void document.fonts.ready.then(() => requestAnimationFrame(() => jump(id)))
  }, [])

  const looks = LOOKS.filter(({ look }) => filter === 'all' || look === filter)
  const sounds = useMemo(
    () =>
      SOUNDS.map((group) => ({
        ...group,
        list: group.list.filter((s) => matches(query, s.name, s.when, s.id, group.title, 'sound')),
      })).filter((group) => group.list.length),
    [query],
  )
  const music = MUSIC.filter((t) => matches(query, t.name, t.when, 'music'))
  const sections = SECTIONS.map((section) => ({
    ...section,
    list: section.list.filter(
      (g) =>
        matches(query, g.name, g.note, section.title) && (filter === 'all' || g.views.some((v) => v.look === filter)),
    ),
  })).filter((section) => section.list.length)

  const toggleTune = (look: Look, tune: Tune) => {
    const key = `${look} ${tune.id}`
    if (playing === key) {
      audio.stop()
      setPlaying('')
      return
    }
    setPlaying(key)
    audio.music(look, tune).catch(() => setPlaying(''))
  }
  const current = MUSIC.find((t) => playing.endsWith(` ${t.id}`))
  const links = [
    ...(sounds.length ? [['sounds', 'Sound effects']] : []),
    ...(music.length ? [['music', 'Music']] : []),
    ...sections.map((s) => [s.id, s.short ?? s.title]),
  ]

  return (
    <ArtReady value={ready}>
      <header className="top">
        <Picture view={PARADE} label="Four player ships facing two rows of aliens" />
        <div>
          <h1>Vaders sounds and graphics</h1>
          <p>
            Press a sound to hear it. Press a picture to enlarge it and step through its frames. Cel and Classic are the
            two browser styles.
          </p>
        </div>
      </header>

      <nav aria-label="Page">
        <div className="tools">
          <fieldset>
            <legend>Style</legend>
            {[{ look: 'all' as const, name: 'All styles' }, ...LOOKS].map(({ look, name }) => (
              <button
                key={look}
                id={`style-${look}`}
                type="button"
                aria-pressed={filter === look}
                onClick={() => setFilter(look)}
              >
                {name}
              </button>
            ))}
          </fieldset>
          <input
            id="search"
            type="search"
            placeholder="Find by name"
            aria-label="Find a sound or picture by name"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {current && (
            <button
              type="button"
              id="stop-music"
              className="stop"
              onClick={() => {
                audio.stop()
                setPlaying('')
              }}
            >
              Stop music: {current.name}
            </button>
          )}
        </div>
        <div className="links">
          {links.map(([id, title]) => (
            <a key={id} href={`#${id}`}>
              {title}
            </a>
          ))}
        </div>
      </nav>

      <main data-filter={filter}>
        {!links.length && <p className="none">Nothing here is called “{query}”.</p>}

        {sounds.length > 0 && (
          <section id="sounds">
            <h2>Sound effects</h2>
            {sounds.map((group) => (
              <div key={group.title} className="group">
                <h3 className="kind">{group.title}</h3>
                {group.list.map((sound) => (
                  <article key={sound.id} className="row sounds" data-sound={sound.id}>
                    <div className="name">
                      <h3>{sound.name}</h3>
                      <p>{sound.when}</p>
                    </div>
                    {looks.map(({ look }) =>
                      look === 'terminal' && sound.browserOnly ? (
                        <p key={look} className="same">
                          Not in the terminal
                        </p>
                      ) : (
                        <SoundButton key={look} audio={audio} look={look} sound={sound} />
                      ),
                    )}
                  </article>
                ))}
              </div>
            ))}
          </section>
        )}

        {music.length > 0 && (
          <section id="music">
            <h2>Music</h2>
            {music.map((tune) => (
              <article key={tune.id} className="row sounds" data-tune={tune.id}>
                <div className="name">
                  <h3>{tune.name}</h3>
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
                      type="button"
                      className="sound tune"
                      aria-pressed={on}
                      aria-label={`${on ? 'Stop' : 'Play'} ${tune.name}, ${lookName(look)}`}
                      onClick={() => toggleTune(look, tune)}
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

        {sections.map((section) => (
          <section key={section.id} id={section.id}>
            <h2>{section.title}</h2>
            <div className="rows">
              {section.list.map((graphic) => (
                <GraphicRow key={graphic.id} graphic={graphic} filter={filter} onOpen={setOpen} />
              ))}
            </div>
          </section>
        ))}
      </main>

      {open && (
        <Viewer
          key={open.graphic.id}
          open={open}
          onPick={(view) => setOpen({ ...open, view })}
          onClose={() => setOpen(undefined)}
        />
      )}
    </ArtReady>
  )
}
