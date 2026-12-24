import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { type Clip, GalleryAudio, SLICES } from './audio'
import { type Graphic, PARADE, SECTIONS } from './graphics'
import { ArtReady, Picture, reduced } from './Picture'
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
  const edge = (side: 0 | 1) => clip?.shape.map((slice, x) => `${x},${(16 - slice[side] * 14).toFixed(1)}`) ?? []
  return (
    <svg viewBox={`0 0 ${SLICES} 32`} preserveAspectRatio="none" aria-hidden="true">
      {clip && <polygon points={[...edge(1), ...edge(0).reverse()].join(' ')} />}
    </svg>
  )
}

const length = (seconds: number) =>
  seconds < 0.1 ? `${Math.round(seconds * 1000)}\u00a0ms` : `${seconds.toFixed(1)}\u00a0s`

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
  // A blank keeps the button's height while the sound loads, so the page can't shift.
  const seconds = clip ? length(clip.seconds) : '\u00a0'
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

/** Names and keywords first. Descriptions count only when nothing has the word in its name. */
function search<T extends { name: string }>(
  query: string,
  list: T[],
  keys: (item: T) => string,
  notes: (item: T) => string,
) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const having = (text: (item: T) => string) =>
    list.filter((item) => words.every((word) => text(item).toLowerCase().includes(word)))
  const named = having((item) => `${item.name} ${keys(item)}`)
  return named.length ? named : having((item) => `${item.name} ${keys(item)} ${notes(item)}`)
}

function Viewer({ open, onPick, onClose }: { open: Open; onPick: (view: View) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { graphic, view } = open
  const [held, setHeld] = useState(() => (reduced() ? (view.pose ?? 0) : undefined))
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
            {graphic.note && <p>{graphic.note}</p>}
          </div>
          <button type="button" id="viewer-close" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </header>
        <div
          className={`big ${graphic.shape ?? ''}`}
          style={{ '--shape': view.width / view.height } as React.CSSProperties}
        >
          <Picture view={view} tick={held} play label={`${graphic.name}, ${caption(view)}`} />
        </div>
        <footer>
          <div className="choices">
            {graphic.views.map((v) => (
              <button
                key={caption(v)}
                type="button"
                aria-pressed={v === view}
                onClick={() => {
                  if (!reduced()) setHeld(undefined)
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
    <article className={`row ${graphic.shape ?? 'tiles'}`} data-graphic={graphic.id} data-place={graphic.id}>
      <div className="name">
        <h3>{graphic.name}</h3>
        {graphic.note && <p>{graphic.note}</p>}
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

/** The section or row at the top of the window, so a change of style can put it back. */
function place() {
  const top = (document.querySelector('nav')?.getBoundingClientRect().bottom ?? 0) + 8
  const rows = [...document.querySelectorAll<HTMLElement>('main [data-place]')]
  const from = rows.findIndex((el) => el.getBoundingClientRect().bottom > top)
  // The first row that starts in view is the one being read, unless a tall one still fills the window.
  const next = rows.findIndex((el) => el.getBoundingClientRect().top > top - 24)
  const at = next >= 0 && rows[next].getBoundingClientRect().top < window.innerHeight * 0.6 ? next : from
  // Nothing to keep while the header is still in view.
  if (at < 0 || (at === 0 && rows[0].getBoundingClientRect().top > top)) return
  // This row may not exist in the new style. Then the next one that does will do.
  return { names: rows.slice(at).map((el) => el.dataset.place), y: rows[at].getBoundingClientRect().top }
}

function jump(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'instant' })
}

/** The section links, with the one being read marked and kept in view. */
function Links({ links }: { links: string[][] }) {
  const [here, setHere] = useState('')
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let frame = 0
    const look = () => {
      frame = 0
      const line = (strip.current?.getBoundingClientRect().bottom ?? 0) + 40
      const passed = [...document.querySelectorAll('main section')].filter((s) => s.getBoundingClientRect().top < line)
      setHere(passed.at(-1)?.id ?? '')
    }
    const soon = () => {
      frame ||= requestAnimationFrame(look)
    }
    soon()
    window.addEventListener('scroll', soon, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', soon)
    }
  }, [])
  useEffect(() => {
    const box = strip.current
    const link = box?.querySelector<HTMLElement>(`[href="#${here}"]`)
    if (box) box.scrollLeft = link ? link.offsetLeft - (box.clientWidth - link.offsetWidth) / 2 : 0
  }, [here])
  return (
    <div className="links" ref={strip}>
      {links.map(([id, title]) => (
        <a key={id} href={`#${id}`} aria-current={here === id ? 'location' : undefined}>
          {title}
        </a>
      ))}
    </div>
  )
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

  // "cel diver" means the diver, in Cel.
  const typed = query
    .toLowerCase()
    .split(/\s+/)
    .find((word) => LOOKS.some((l) => l.look === word)) as Look | undefined
  const shown: Filter = typed ?? filter
  const words = typed ? query.toLowerCase().replace(typed, '') : query

  const kept = useRef<ReturnType<typeof place>>(undefined)
  const pickStyle = (look: Filter) => {
    kept.current = place()
    if (typed) setQuery(words.trim())
    setFilter(look)
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once the new style is laid out
  useLayoutEffect(() => {
    const was = kept.current
    kept.current = undefined
    if (!was) return
    for (const name of was.names) {
      const row = document.querySelector(`[data-place="${name}"]`)
      if (!row) continue
      window.scrollBy({ top: row.getBoundingClientRect().top - was.y, behavior: 'instant' })
      return
    }
  }, [filter])

  const find = (text: string) => {
    setQuery(text)
    // Bring the first result to the top of the window.
    const main = document.querySelector('main')
    const bar = document.querySelector('nav')
    if (main && bar && main.getBoundingClientRect().top < bar.getBoundingClientRect().bottom) {
      requestAnimationFrame(() => main.scrollIntoView({ behavior: 'instant' }))
    }
  }

  const looks = LOOKS.filter(({ look }) => shown === 'all' || look === shown)
  const { sounds, music, sections } = useMemo(() => {
    const heard = new Set(
      search(
        words,
        SOUNDS.flatMap((g) => g.list),
        (s) => `${s.id} ${s.words ?? ''} sound effect`,
        (s) => s.when,
      ),
    )
    const seen = new Set(
      search(
        words,
        SECTIONS.flatMap((s) => s.list.map((g) => ({ ...g, of: s.words ?? '', graphic: g }))),
        (g) => `${g.words ?? ''} ${g.of}`,
        (g) => g.note ?? '',
      ).map((g) => g.graphic),
    )
    return {
      sounds: SOUNDS.map((g) => ({ ...g, list: g.list.filter((s) => heard.has(s)) })).filter((g) => g.list.length),
      music: search(
        words,
        MUSIC,
        () => 'music tune song',
        (t) => t.when,
      ),
      sections: SECTIONS.map((s) => ({
        ...s,
        list: s.list.filter((g) => seen.has(g) && (shown === 'all' || g.views.some((v) => v.look === shown))),
      })).filter((s) => s.list.length),
    }
  }, [words, shown])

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
  const currentLook = LOOKS.find((l) => playing.startsWith(`${l.look} `))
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
                aria-pressed={shown === look}
                onClick={() => pickStyle(look)}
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
            onChange={(e) => find(e.target.value)}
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
              Stop music: {current.name}, {currentLook?.name}
            </button>
          )}
        </div>
        <Links links={links} />
      </nav>

      <main data-filter={shown}>
        {!links.length && <p className="none">Nothing here is called “{query}”.</p>}

        {sounds.length > 0 && (
          <section id="sounds">
            <h2>Sound effects</h2>
            {sounds.map((group) => (
              <div key={group.title} className="group">
                <h3 className="kind">{group.title}</h3>
                {group.list.map((sound) => (
                  <article key={sound.id} className="row sounds" data-sound={sound.id} data-place={`s-${sound.id}`}>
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
              <article key={tune.id} className="row sounds" data-tune={tune.id} data-place={`t-${tune.id}`}>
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
                <GraphicRow key={graphic.id} graphic={graphic} filter={shown} onOpen={setOpen} />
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
