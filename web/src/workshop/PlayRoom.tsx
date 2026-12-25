import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { chapterWave, waveBrief, waveTitle } from '../../../shared/chapter'
import { CHAPTER_WAVES } from '../../../shared/types'
import { Frame } from './Frame'
import { BOX_INKS } from './game/boxes'
import type { From, Match } from './game/room'
import { type Knobs, type Names, type Plan, type Report, STRIKES, type Strike, type ToFrame } from './game/talk'
import { Pick, Tick } from './Pick'
import { Caption, useLost } from './Plate'
import { TICK } from './rules'

export interface Setup {
  /** Goes up by one for every new game. All other changes happen in the one that is on. */
  turn: number
  match: Match
  look: Plan['look']
  /** Nothing picked means the one that suits the screen this is seen on. */
  device?: 'desktop' | 'sideways'
  calm: boolean
  speed: number
  link: keyof typeof LINKS
  boxes: boolean
  names: boolean
  /** The thing a link points to, and the paused moment it is in. */
  mark?: string
  moment?: string
  autopilot: boolean
  sound: boolean
}

export const SETUP: Setup = {
  turn: 0,
  match: { wave: 5, crew: 2, from: 'start', endless: true, repeat: true, skill: 'competent' },
  look: 'cel',
  calm: false,
  speed: 1,
  link: 'none',
  boxes: false,
  names: false,
  autopilot: true,
  sound: false,
}

export const LINKS = {
  none: { name: 'No delay', lag: 0, wobble: 0 },
  near: { name: 'Same country, 40 ms', lag: 40, wobble: 0.1 },
  far: { name: 'Across an ocean, 150 ms', lag: 150, wobble: 0.1 },
  poor: { name: 'Poor mobile signal, 150 ms and uneven', lag: 150, wobble: 0.9 },
}
export const FROM: [From, string][] = [
  ['title', 'Title card'],
  ['start', 'First shot'],
  ['half', 'Half the fleet'],
  ['last', 'Last three'],
]
const waves = Array.from({ length: CHAPTER_WAVES }, (_, i) => i + 1)
const sentence = (text: string) => text[0] + text.slice(1).toLowerCase()
export const waveName = (wave: number) => sentence(waveTitle(wave)).replace('flagship', 'Flagship')

const STATUS: Record<string, string> = {
  playing: 'Playing',
  wipe_hold: 'Title card',
  wipe_reveal: 'Fleet arriving',
  wipe_exit: 'Wave cleared',
  waiting: 'In the lobby',
  countdown: 'About to start',
  game_over: 'Match over',
  menu: 'Left the match',
}
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

/** Every figure always has a place, so nothing moves while the game runs. */
function Readouts({ report, endless }: { report?: Report; endless: boolean }) {
  const on = report && report.status !== 'menu' ? report : undefined
  const groups: [string, [string, string | number | undefined][]][] = [
    [
      'What is happening',
      [
        ['Right now', report && STATUS[report.status]],
        ['Aliens left', on?.aliens],
        ['Fleet steps in', on?.march && `${(on.march * TICK).toFixed(2)} s`],
        ['Enemy shots', on?.shots],
        endless ? ['Ships you lost', on?.lost] : ['Your ships', on?.lives],
        ['Score', on?.score],
        ['Time', on && clock(on.ticks * TICK)],
      ],
    ],
    [
      'How smoothly it runs here',
      [
        ['Frames a second', report?.frames],
        ['Longest gap', report && `${report.wait} ms`],
        ['Data for each player', on?.data ? `${Math.round(on.data / 1024)} KB/s` : undefined],
      ],
    ],
  ]
  return (
    <div className="readouts">
      {groups.map(([name, list]) => (
        <dl key={name} className="now" aria-label={name}>
          {list.map(([what, value]) => (
            <div key={what}>
              <dt>{what}</dt>
              <dd>{value ?? '–'}</dd>
            </div>
          ))}
        </dl>
      ))}
    </div>
  )
}

/** Which attacks this moment allows. Only the flagship fires volleys, and nothing dives in the bonus wave. */
function allowed(strike: Strike, report?: Report) {
  if (report?.status !== 'playing') return false
  const stage = chapterWave(report.wave)
  return strike === 'saucer' || (strike === 'volley' ? stage === 8 : stage !== 6 && stage !== 8)
}

const typing = (at: EventTarget | null) => at instanceof Element && at.matches('input:not([type="checkbox"]), select')

export function Play({ setup, onSetup }: { setup: Setup; onSetup: (setup: Setup) => void }) {
  const { match, look, calm, speed, link, boxes, names, mark, moment, autopilot, sound } = setup
  const [touch] = useState(() => window.matchMedia('(pointer: coarse)').matches)
  const device = setup.device ?? (touch ? 'sideways' : 'desktop')
  const [full, setFull] = useState(false)
  const [latest, setLatest] = useState<{ of: string; report: Report }>()
  const [seen, setSeen] = useState<{ of: string; names: Names }>()
  const send = useRef<(message: ToFrame) => void>(undefined)
  const room = useRef<HTMLElement>(null)

  const set = (over: Partial<Setup>) => onSetup({ ...setup, ...over })
  const { wave, crew, from } = match
  const opening = `${setup.turn} ${device}`
  const found = seen?.of === opening ? seen.names : undefined
  const lost = useLost(mark, found)
  /** A new game. */
  const setMatch = (over: Partial<Match>) =>
    set({ turn: setup.turn + 1, match: { ...match, ...over }, mark: undefined, moment: undefined })
  // Once time moves on, the link is to the wave again.
  const setSpeed = (value: number) => set({ speed: value, moment: value ? undefined : moment })
  // biome-ignore lint/correctness/useExhaustiveDependencies: a plan only says how a game starts
  const plan = useMemo((): Plan => ({ look, calm, device, match, moment }), [opening])
  const { lag, wobble } = LINKS[link]
  const { endless, repeat, skill } = match
  const knobs = useMemo(
    (): Knobs => ({
      look,
      calm,
      speed,
      lag,
      wobble,
      boxes,
      names,
      mark,
      autopilot,
      sound,
      endless,
      repeat,
      skill,
      wave,
    }),
    [look, calm, speed, lag, wobble, boxes, names, mark, autopilot, sound, endless, repeat, skill, wave],
  )
  const report = latest?.of === opening ? latest.report : undefined

  // After a click the keys belong to the game. Someone moving by keyboard stays where they are.
  const handOver = useCallback(() => {
    const at = document.activeElement
    if (!room.current?.contains(at) || at?.matches(':focus-visible, select, iframe')) return
    room.current?.querySelector<HTMLElement>('iframe[data-ready="true"]')?.focus({ preventScroll: true })
  }, [])
  const ready = useCallback(
    (talk: (message: ToFrame) => void) => {
      send.current = talk
      if (!touch) setTimeout(handOver)
    },
    [handOver, touch],
  )
  const step = () => send.current?.({ step: true })
  const press = useEffectEvent((e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return
    const down = e.type === 'keydown'
    if (/^Arrow(Left|Right)$/.test(e.key) || /^[xmn?]$/.test(e.key) || (e.key === ' ' && e.target === document.body)) {
      if (!e.repeat) send.current?.({ key: e.key, down })
      e.preventDefault()
    } else if (down && !e.repeat && e.key === 'p') setSpeed(speed ? 0 : 1)
    else if (down && e.key === '.' && !speed) step()
    else if (down && e.key === 'Escape') setFull(false)
  })
  useEffect(() => {
    const hear = (e: KeyboardEvent) => press(e)
    window.addEventListener('keydown', hear)
    window.addEventListener('keyup', hear)
    return () => {
      window.removeEventListener('keydown', hear)
      window.removeEventListener('keyup', hear)
    }
  }, [])

  // The wave on screen, which moves on by itself unless it is told to repeat.
  const at = report?.wave || wave
  const chapter = Math.min(3, Math.floor((at - 1) / CHAPTER_WAVES))
  const stage = chapterWave(at)

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only moves the focus on after a control was used
    // biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard needs no help to stay where it is
    <section className="play-room" ref={room} onClick={() => !touch && setTimeout(handOver)}>
      <div className="screen">
        <div className="window" data-full={full}>
          <Frame
            run={opening}
            plan={plan}
            knobs={knobs}
            label={`Wave ${at}, ${waveName(at)}, playing in the real game`}
            onReport={(fresh) => setLatest({ of: opening, report: fresh })}
            onTookOver={() => set({ autopilot: false })}
            onPressed={(what) => {
              if (what === 'pause') setSpeed(speed ? 0 : 1)
              else if (what === 'step' && !speed) step()
              else if (what === 'escape') setFull(false)
            }}
            onMarked={(to) => set({ mark: to })}
            onNames={(fresh) => setSeen({ of: opening, names: fresh })}
            onMoment={(now) => !speed && set({ moment: now })}
            onReady={ready}
          />
          {full && (
            <button type="button" className="shut" onClick={() => setFull(false)}>
              Close
            </button>
          )}
        </div>
        {(names || mark) &&
          (speed ? (
            <p className="caption">An alien is named by its row and column. Pause the game to link to one.</p>
          ) : (
            <Caption marked={found?.marked} lost={lost} />
          ))}
        <div className="deck">
          <Pick
            legend="Speed"
            shown={false}
            value={speed}
            options={[
              [0, 'Pause'],
              [0.25, '¼×'],
              [0.5, '½×'],
              [1, '1×'],
            ]}
            onPick={setSpeed}
          />
          <button type="button" disabled={speed > 0} onClick={step}>
            One step
          </button>
          <button type="button" onClick={() => setMatch({ wave: at })}>
            Restart
          </button>
          <button type="button" onClick={() => setFull(true)}>
            Fill the window
          </button>
        </div>
        <div className="deck">
          <Tick name="Autopilot" on={autopilot} onChange={(value) => set({ autopilot: value })} />
          <Tick name="Sound" on={sound} onChange={(value) => set({ sound: value })} />
          <Tick name="Show where hits count" on={boxes} onChange={(value) => set({ boxes: value })} />
          <Tick name="Show names" on={names} onChange={(value) => set({ names: value, mark: undefined })} />
        </div>
        {boxes && (
          <p className="legend">
            {(
              [
                ['alien', 'Alien'],
                ['ship', 'Ship'],
                ['shot', 'Shot'],
                ['barrier', 'Barrier'],
              ] as const
            ).map(([key, name]) => (
              <span key={key}>
                <i className="outline" style={{ borderColor: BOX_INKS[key] }} /> {name}
              </span>
            ))}
            <span>The rules work in whole cells, so a box can be wider than the picture.</span>
          </p>
        )}
        <Readouts report={report} endless={endless} />
      </div>

      <div className="controls-side">
        <div className="wave-title">
          <h2>
            Wave {at}: {waveName(at)}
          </h2>
          <p>
            {autopilot
              ? `The autopilot is flying. ${touch ? 'Touch a button in the game' : 'Press an arrow key or Space'} to take over.`
              : touch
                ? 'You are flying. Fill the window and turn your phone sideways for bigger buttons.'
                : 'You are flying, with the arrow keys and Space. P pauses, and a full stop moves on one step.'}
          </p>
        </div>
        <fieldset className="pick named waves">
          <legend>Wave</legend>
          <div>
            {waves.map((w) => (
              <button
                key={w}
                type="button"
                aria-pressed={w === stage}
                title={sentence(waveBrief(w))}
                onClick={() => setMatch({ wave: chapter * CHAPTER_WAVES + w })}
              >
                <b>{chapter * CHAPTER_WAVES + w}</b> {waveName(w)}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset className="pick named strikes">
          <legend>Send an attack now</legend>
          <div>
            {(Object.entries(STRIKES) as [Strike, string][]).map(([strike, name]) => (
              <button
                key={strike}
                type="button"
                disabled={!allowed(strike, report)}
                title={strike === 'volley' ? 'Only the Flagship, in wave 8' : undefined}
                onClick={() => send.current?.({ strike })}
              >
                {name}
              </button>
            ))}
          </div>
        </fieldset>
        <Pick
          legend="Chapter (each is harder)"
          value={chapter}
          options={[
            [0, 'First'],
            [1, 'Second'],
            [2, 'Third'],
            [3, 'Fourth'],
          ]}
          onPick={(value) => setMatch({ wave: value * CHAPTER_WAVES + stage })}
        />
        <Pick
          legend="Players"
          value={crew}
          options={[
            [1, '1'],
            [2, '2'],
            [3, '3'],
            [4, '4'],
          ]}
          onPick={(value) => setMatch({ wave: at, crew: value })}
        />
        <Pick
          legend="Start from"
          value={from}
          options={FROM}
          onPick={(value) => setMatch({ wave: at, from: value })}
          columns={2}
        />
        <Pick
          legend="Style"
          value={look}
          options={[
            ['cel', 'Cel'],
            ['classic', 'Classic'],
          ]}
          onPick={(value) => set({ look: value })}
        />
        <Pick
          legend="Device"
          value={device}
          options={[
            ['desktop', 'Desktop'],
            ['sideways', 'Phone'],
          ]}
          onPick={(value) => set({ device: value, match: { ...match, wave: at } })}
        />
        <Pick
          legend="Autopilot and teammates"
          value={skill}
          options={[
            ['competent', 'Skilled'],
            ['novice', 'Beginners'],
          ]}
          onPick={(value) => set({ match: { ...match, skill: value } })}
        />
        <label className="menu">
          <span>Connection</span>
          <select value={link} onChange={(e) => set({ link: e.target.value as Setup['link'] })}>
            {Object.entries(LINKS).map(([id, { name }]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <div className="ticks">
          <Tick
            name="Repeat this wave"
            on={repeat}
            onChange={(value) => set({ match: { ...match, wave: at, repeat: value } })}
          />
          <Tick
            name="Ships always return"
            on={endless}
            onChange={(value) => set({ match: { ...match, endless: value } })}
          />
          <Tick name="Less motion" on={calm} onChange={(value) => set({ calm: value })} />
        </div>
      </div>
    </section>
  )
}
