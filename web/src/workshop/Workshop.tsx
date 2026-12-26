import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import largeActors from '../../../art/cel/actors-large.webp'
import { waveBrief } from '../../../shared/chapter'
import { CHAPTER_WAVES } from '../../../shared/types'
import {
  feelAddress,
  feelChoice,
  playAddress,
  playSetup,
  screenAddress,
  screenChoice,
  spotAddress,
  spotAt,
} from './address'
import { preloadLargeCelActors } from '../renderer/celActors'
import { WorkshopAudio } from './audio'
import { Colours } from './ColoursRoom'
import { MATRICES, PALETTES, SIGHTS, type Sight } from './colours'
import { Difficulty, FIRST_SPOT, type Spot } from './DifficultyRoom'
import { FIRST_FEEL, Feel, type FeelChoice } from './FeelRoom'
import { ALL_SCREENS } from './game/screens'
import { TRICKS } from './game/tricks'
import { PARADE, SECTIONS } from './graphics'
import { type Filter, LOOKS } from './looks'
import { pictureAt, pictureId, viewIn } from './Name'
import { Pick } from './Pick'
import { ArtReady, Picture } from './Picture'
import { Play, SETUP, type Setup, waveName } from './PlayRoom'
import { FACTS, Rules } from './RulesRoom'
import { FIRST_SCREEN, type ScreenChoice, Screens } from './ScreensRoom'
import { Loudness, Sounds } from './SoundsRoom'
import { search } from './search'
import { type Open, Sprites } from './SpritesRoom'
import { MUSIC, SOUNDS, type Tune } from './sounds'
import { type Look, loadArt } from './stage'
import { Words } from './WordsRoom'
import { WORDS } from './words'

type Link = [id: string, title: string]

/** One room for each question worth asking on its own. */
const ROOMS = {
  graphics: {
    name: 'Sprites',
    words: 'graphics art picture animation sprite sheet',
    links: SECTIONS.map((s): Link => [s.id, s.short ?? s.title]),
  },
  play: { name: 'Play', words: 'wave match fight lag slow motion hit box autopilot bot', links: [] },
  feel: { name: 'Feel', words: 'controls juice tricks compare responsive polish', links: [] },
  screens: { name: 'Screens', words: 'menu page phone mobile', links: [] },
  sounds: {
    name: 'Sounds',
    words: 'audio volume music effect',
    links: [
      ['sound-effects', 'Sound effects'],
      ['music', 'Music'],
      ['loudness', 'Loudness'],
    ],
  },
  words: {
    name: 'Words',
    words: 'text copy message writing',
    links: WORDS.map((g): Link => [g.id, g.title]),
  },
  difficulty: {
    name: 'Difficulty',
    words: 'balance curve hard easy tension',
    links: [
      ['danger', 'Ships lost'],
      ['one-wave', 'One wave'],
      ['pressure', 'What makes it hard'],
    ],
  },
  rules: {
    name: 'Rules',
    words: 'timing points score lives players keys controls cooldown shield',
    links: [
      ['timing', 'Timing'],
      ['points', 'Points'],
      ['crew-size', 'Number of players'],
      ['keys', 'Keys'],
    ],
  },
  colours: {
    name: 'Colours',
    words: 'colors palette contrast colour blind font lettering accessibility',
    links: [...PALETTES.map((p): Link => [p.id, p.short]), ['lettering', 'Lettering']],
  },
} satisfies Record<string, { name: string; words: string; links: Link[] }>
type Room = keyof typeof ROOMS
const ROOM_IDS = Object.keys(ROOMS) as Room[]

/** The part of an address before any settings. */
const idIn = (hash: string) => hash.slice(1).split('?')[0]
/** The room an address points to: its own name, or anything inside it. */
function roomAt(hash: string): Room {
  const id = idIn(hash)
  if (pictureAt(id)) return 'graphics'
  if (id.startsWith('sound-')) return 'sounds'
  // Everything else begins with the name of its section.
  const within = (link: string) => link === id || id.startsWith(`${link}-`)
  return ROOM_IDS.find((room) => room === id || ROOMS[room].links.some(([link]) => within(link))) ?? 'graphics'
}
/** The sprite an address names, held at one frame if it says so. */
function openAt(hash: string): Open | undefined {
  const { graphic, view } = pictureAt(idIn(hash)) ?? {}
  if (!graphic) return
  const frame = Number(new URLSearchParams(hash.split('?')[1]).get('frame'))
  const held = view && frame > 0 && !view.still ? Math.min(Math.floor(frame), view.loop || 999) : undefined
  return { graphic, view, frame: held }
}
/** Keep the address up to date without adding a step for the Back button. */
function readdress(hash: string) {
  try {
    if (hash !== location.hash) history.replaceState(null, '', hash)
  } catch {
    // Some hosts keep the address to themselves.
  }
}

const forget = () => {
  for (const was of document.querySelectorAll('[data-found]')) was.removeAttribute('data-found')
}
/** What has this id. Where a part has gone since someone kept its link, the thing it was part of. */
const nearest = (id: string): HTMLElement | null =>
  document.getElementById(id) ?? (id.includes('-') ? nearest(id.slice(0, id.lastIndexOf('-'))) : null)
const jump = (id: string, clicked: boolean) => {
  forget()
  const found = nearest(pictureAt(id)?.graphic.id ?? id)
  if (!found) return
  const section = found.tagName === 'SECTION'
  if (!section) found.setAttribute('data-found', 'true')
  // Whoever clicked a name is looking at it already, so the page stays where it is.
  const seen = (clicked && found.querySelector('a.to')) || found
  const { top, bottom } = seen.getBoundingClientRect()
  const bar = document.querySelector('nav')?.getBoundingClientRect().bottom ?? 0
  if (top >= bar && bottom <= window.innerHeight && (clicked || !section)) return
  const tall = found.offsetHeight > window.innerHeight - bar
  found.scrollIntoView({ behavior: 'instant', block: section || tall ? 'start' : 'center' })
}
/** Back to the start of a room, with the page's own header left out of view. */
function toTop() {
  forget()
  const header = document.querySelector<HTMLElement>('header.top')?.offsetHeight ?? 0
  if (window.scrollY > header) window.scrollTo({ top: header, behavior: 'instant' })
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

/** The section links, with the one being read marked and kept in view. */
function Links({ links }: { links: Link[] }) {
  const [here, setHere] = useState('')
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let frame = 0
    const look = () => {
      frame = 0
      const line = (strip.current?.getBoundingClientRect().bottom ?? 0) + 40
      // What was linked to counts first, while it can be seen.
      const found = document.querySelector('[data-found]')
      const { top = 0, bottom = 0 } = found?.getBoundingClientRect() ?? {}
      const its = bottom > line - 40 && top < window.innerHeight && found?.closest('section')?.id
      const passed = links.filter(([id]) => (document.getElementById(id)?.getBoundingClientRect().top ?? 1e9) < line)
      setHere((links.some(([id]) => id === its) ? its : passed.at(-1)?.[0]) || '')
    }
    const soon = () => {
      frame ||= requestAnimationFrame(look)
    }
    soon()
    // The link is followed in the next frame.
    const later = () => requestAnimationFrame(soon)
    later()
    window.addEventListener('scroll', soon, { passive: true })
    window.addEventListener('hashchange', later)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', soon)
      window.removeEventListener('hashchange', later)
    }
  }, [links])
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

/** One filter for each kind of sight, for every picture and colour on the page. */
function Lenses() {
  return (
    <svg width="0" height="0" aria-hidden="true" className="lenses">
      {Object.entries(MATRICES).map(([sight, m]) => (
        <filter key={sight} id={`see-${sight}`} colorInterpolationFilters="linearRGB">
          <feColorMatrix
            values={`${m.slice(0, 3).join(' ')} 0 0 ${m.slice(3, 6).join(' ')} 0 0 ${m.slice(6).join(' ')} 0 0 0 0 0 1 0`}
          />
        </filter>
      ))}
    </svg>
  )
}

/** Everything on the page that a few typed words could mean. */
function find(words: string) {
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
      list: s.list.filter((g) => seen.has(g)),
    })).filter((s) => s.list.length),
  }
}

const WAVES = Array.from({ length: CHAPTER_WAVES }, (_, i) => ({
  wave: i + 1,
  name: `Wave ${i + 1}: ${waveName(i + 1)}`,
}))
const LINES = WORDS.flatMap((group) =>
  group.list.map((line) => ({
    line,
    group,
    name: `${line.browser ?? ''} ${line.terminal ?? ''}`.replace(/[{}]/g, ''),
  })),
)
const PLACES = ROOM_IDS.map((id) => ({
  id,
  name: ROOMS[id].name,
  words: `${ROOMS[id].words} ${ROOMS[id].links.map(([, title]) => title).join(' ')}`,
}))

export function Workshop() {
  const [audio] = useState(() => new WorkshopAudio())
  const [room, setRoom] = useState(() => roomAt(location.hash))
  const [sight, setSight] = useState<Sight>('full')
  const [filter, setFilter] = useState<Filter>('all')
  const [sheet, setSheet] = useState<Look>('cel')
  const [query, setQuery] = useState('')
  const [playing, setPlaying] = useState('')
  const [ready, setReady] = useState(false)
  // Kept here, so each room is as you left it.
  const [setup, setSetup] = useState<Setup>(SETUP)
  const [screen, setScreen] = useState<ScreenChoice>(FIRST_SCREEN)
  const [feel, setFeel] = useState<FeelChoice>(FIRST_FEEL)
  const [spot, setSpot] = useState<Spot>(FIRST_SPOT)
  const [open, setOpen] = useState<Open>()

  // The address says what is on show, so it can be shared or found again.
  const address =
    room === 'play'
      ? playAddress(setup)
      : room === 'screens'
        ? screenAddress(screen)
        : room === 'difficulty'
          ? spotAddress(spot)
          : room === 'feel'
            ? feelAddress(feel)
            : ''
  const first = useRef(true)
  // biome-ignore lint/correctness/useExhaustiveDependencies: a link to a section stays until something is set
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    if (!address || address === location.hash) return
    // Back returns to the screen before. Smaller changes would only be in the way.
    const another =
      room === 'screens' && idIn(location.hash) === 'screens' && screenChoice(location.hash).id !== screen.id
    try {
      if (another) history.pushState(null, '', location.hash)
    } catch {
      // Nothing to go back to, then.
    }
    readdress(address)
  }, [address])

  const openPicture = (to?: Open) => {
    setOpen(to)
    if (!to) return
    const { graphic, view, frame } = to
    if (frame) readdress(`#${pictureId(graphic, view ?? viewIn(graphic, look))}?frame=${frame}`)
    else readdress(`#${view ? pictureId(graphic, view) : graphic.id}`)
  }

  useEffect(() => {
    void loadArt().then(() => {
      setReady(true)
      void preloadLargeCelActors(largeActors)
    })
    const follow = (e?: Event) => {
      setQuery('')
      const { hash } = location
      const to = roomAt(hash)
      setRoom(to)
      const picked = openAt(hash)
      setOpen(picked)
      // A link to one style's picture shows the sheet in that style.
      if (picked?.view) setSheet(picked.view.look)
      if (hash.includes('?')) {
        if (to === 'play') setSetup((was) => playSetup(hash, was))
        if (to === 'screens') setScreen(screenChoice(hash))
        if (to === 'difficulty') setSpot(spotAt(hash))
        if (to === 'feel') setFeel(feelChoice(hash))
      }
      // React draws the room first. The font can move it once more.
      const id = idIn(hash)
      // Only a name sends this event itself.
      const clicked = e?.isTrusted === false
      const go = () => requestAnimationFrame(() => (id in ROOMS || !id ? toTop() : jump(id, clicked)))
      go()
      void document.fonts.ready.then(go)
    }
    if (location.hash) follow()
    window.addEventListener('hashchange', follow)
    return () => window.removeEventListener('hashchange', follow)
  }, [])

  // "cel diver" means the diver, in Cel.
  const typed = query
    .toLowerCase()
    .split(/\s+/)
    .find((word) => LOOKS.some((l) => l.look === word)) as Look | undefined
  const shown: Filter = typed ?? filter
  const words = (typed ? query.toLowerCase().replace(typed, '') : query).trim()
  const searching = query.trim() !== ''
  /** The sheet is always in one style. */
  const look: Look = typed ?? sheet

  const kept = useRef<ReturnType<typeof place>>(undefined)
  const pickStyle = (to: Filter) => {
    kept.current = place()
    if (typed) setQuery(words)
    if (room !== 'graphics' || searching) setFilter(to)
    if (to !== 'all') setSheet(to)
    // What is picked follows, unless it is the only picture of its kind.
    if (!open || to === 'all') return
    const view = viewIn(open.graphic, to)
    openPicture({ graphic: open.graphic, view: to !== 'cel' && view.look === to ? view : undefined })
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
  }, [filter, sheet])

  const found = useMemo(() => find(words), [words])
  const also = useMemo(() => {
    if (!words) return
    const lines = search(
      words,
      LINES,
      () => '',
      ({ line }) => line.when,
    )
    return {
      rooms: search(
        words,
        PLACES,
        (r) => r.words,
        () => '',
      ),
      waves: search(
        words,
        WAVES,
        () => '',
        ({ wave }) => waveBrief(wave),
      ),
      tricks: search(
        words,
        TRICKS,
        (t) => `${t.title} ${t.words} trick feel`,
        (t) => t.note,
      ),
      screens: search(
        words,
        ALL_SCREENS,
        (s) => `${s.words ?? ''} screen`,
        (s) => s.note,
      ),
      facts: search(
        words,
        FACTS,
        (f) => f.words,
        (f) => f.note ?? '',
      ),
      lines: WORDS.map((group) => ({
        ...group,
        list: lines.filter((l) => l.group === group).map((l) => l.line),
      })).filter((g) => g.list.length),
    }
  }, [words])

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

  // How much of the window the bar covers, for everything that stops beneath it.
  const bar = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const element = bar.current
    if (!element) return
    const measure = () => {
      const covered = element.offsetHeight + Number.parseFloat(getComputedStyle(element).top)
      document.documentElement.style.setProperty('--bar', `${covered}px`)
    }
    const size = new ResizeObserver(measure)
    size.observe(element)
    return () => size.disconnect()
  }, [])

  // On a phone the tabs slide. Keep the open one in view.
  const tabs = useRef<HTMLDivElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new room moves the marked tab
  useEffect(() => {
    const [box, tab] = [tabs.current, tabs.current?.querySelector<HTMLElement>('[aria-current]')]
    if (box && tab) box.scrollLeft = tab.offsetLeft - (box.clientWidth - tab.offsetWidth) / 2
  }, [room])

  const enter = useCallback((id: Room) => {
    setQuery('')
    if (idIn(location.hash) === id) {
      setRoom(id)
      toTop()
    } else location.hash = id
  }, [])
  const playWave = (over: Partial<Setup['match']>) => {
    setSetup((was) => ({ ...was, turn: was.turn + 1, autopilot: true, match: { ...was.match, ...over } }))
    enter('play')
  }

  const byStyle = searching || room === 'graphics' || room === 'sounds'
  const links = searching ? [] : (ROOMS[room].links as Link[])
  const nothing =
    searching &&
    !found.sections.length &&
    !found.sounds.length &&
    !found.music.length &&
    !(
      also &&
      (also.rooms.length ||
        also.tricks.length ||
        also.waves.length ||
        also.screens.length ||
        also.lines.length ||
        also.facts.length)
    )

  const soundRows = (
    <Sounds
      audio={audio}
      groups={found.sounds}
      music={found.music}
      filter={shown}
      playing={playing}
      onToggle={toggleTune}
      onPlay={(id) => readdress(`#${id}`)}
    />
  )

  return (
    <ArtReady value={ready}>
      <Lenses />
      <header className="top">
        <div>
          <h1>Vaders workshop</h1>
          <p>
            Every part of the game, on its own. <span>Click a name to get a link to it.</span>
          </p>
        </div>
        <Picture view={PARADE} label="Four player ships facing two rows of aliens" />
      </header>

      <nav aria-label="Page" ref={bar}>
        <div className="tools">
          <div className="rooms" ref={tabs}>
            {ROOM_IDS.map((id) => (
              <a
                key={id}
                href={`#${id}`}
                aria-current={!searching && room === id ? 'page' : undefined}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey) return
                  e.preventDefault()
                  enter(id)
                }}
              >
                {ROOMS[id].name}
              </a>
            ))}
          </div>
          <label className="menu see">
            <span>See as</span>
            <select value={sight} onChange={(e) => setSight(e.target.value as Sight)}>
              {Object.entries(SIGHTS).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <input
            id="search"
            type="search"
            placeholder="Find anything"
            aria-label="Find anything by name"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              requestAnimationFrame(toTop)
            }}
          />
        </div>
        {(byStyle || links.length > 0) && (
          <div className="second">
            {byStyle && (
              <Pick
                id="style"
                legend="Style"
                shown={false}
                value={!searching && room === 'graphics' ? sheet : shown}
                options={[
                  ...(!searching && room === 'graphics' ? [] : [['all', 'All styles'] as const]),
                  ...LOOKS.map(({ look, name }) => [look, name] as const),
                ]}
                onPick={pickStyle}
              />
            )}
            {links.length > 0 && <Links key={room} links={links} />}
          </div>
        )}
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
      </nav>

      <main
        data-filter={byStyle && room !== 'graphics' ? shown : 'all'}
        data-room={searching ? 'found' : room}
        data-sight={sight}
      >
        {nothing && <p className="none">Nothing here is called “{query.trim()}”.</p>}

        {searching &&
          also &&
          (also.rooms.length > 0 || also.tricks.length > 0 || also.waves.length > 0 || also.screens.length > 0) && (
            <section className="hits">
              <h2>Go to</h2>
              <div>
                {also.rooms.map(({ id, name }) => (
                  <button key={id} type="button" onClick={() => enter(id)}>
                    <small>Room</small> {name}
                  </button>
                ))}
                {also.tricks.map(({ id, name }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setFeel((was) => ({ ...was, trick: id, amount: undefined }))
                      enter('feel')
                    }}
                  >
                    <small>Feel</small> {name}
                  </button>
                ))}
                {also.waves.map(({ wave, name }) => (
                  <button key={wave} type="button" onClick={() => playWave({ wave })}>
                    <small>Play</small> {name}
                  </button>
                ))}
                {also.screens.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setScreen((was) => ({ ...was, id: s.id }))
                      enter('screens')
                    }}
                  >
                    <small>Screen</small> {s.name}
                  </button>
                ))}
              </div>
            </section>
          )}

        {searching && also && also.facts.length > 0 && (
          <section className="hits">
            <h2>Rules</h2>
            <div>
              {also.facts.map((f) => (
                <button key={`${f.at} ${f.name} ${f.value}`} type="button" onClick={() => (location.hash = f.at)}>
                  <small>{f.name}</small> {f.value}
                </button>
              ))}
            </div>
          </section>
        )}

        {searching ? (
          <>
            <Sprites sections={found.sections} look={look} open={open} onOpen={openPicture} plain />
            {soundRows}
            {also && <Words groups={also.lines} tools={false} />}
          </>
        ) : room === 'play' ? (
          <Play setup={setup} onSetup={setSetup} />
        ) : room === 'feel' ? (
          <Feel choice={feel} onChoice={setFeel} />
        ) : room === 'screens' ? (
          <Screens choice={screen} onChoice={setScreen} />
        ) : room === 'graphics' ? (
          <Sprites sections={found.sections} look={look} open={open} onOpen={openPicture} />
        ) : room === 'sounds' ? (
          <>
            {soundRows}
            <Loudness audio={audio} filter={shown} />
          </>
        ) : room === 'words' ? (
          <Words groups={WORDS} />
        ) : room === 'difficulty' ? (
          <Difficulty
            spot={spot}
            onSpot={setSpot}
            onPlay={({ crew, wave, skill }) => playWave({ crew, wave, skill })}
          />
        ) : room === 'rules' ? (
          <Rules />
        ) : (
          <Colours />
        )}
      </main>
    </ArtReady>
  )
}
