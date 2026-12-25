import { useEffect, useMemo, useRef, useState } from 'react'
import { STANDARD_HEIGHT } from '../../../shared/types'
import { Frame } from './Frame'
import { ALL_SCREENS as ALL, type Device, DEVICES, type GameScreen, SCREENS } from './game/screens'
import type { Plan } from './game/talk'
import { lookName, LOOKS } from './looks'
import { Pick, Tick } from './Pick'
import { drawCells, type Look } from './stage'

export interface ScreenChoice {
  id: string
  style: Look | 'all'
  /** Kept from screen to screen. Some screens only exist on one device, and overrule it. */
  device: Device
  calm: boolean
  names: boolean
  /** The part of the screen a link points to. */
  mark?: string
}
export const FIRST_SCREEN: ScreenChoice = {
  id: 'main-menu',
  style: 'cel',
  device: 'desktop',
  calm: false,
  names: false,
}

interface ScreensProps {
  choice: ScreenChoice
  onChoice: (choice: ScreenChoice) => void
}

export function Screens({ choice, onChoice }: ScreensProps) {
  const [again, setAgain] = useState(0)
  const at = Math.max(
    0,
    ALL.findIndex((s) => s.id === choice.id),
  )
  const screen = ALL[at]
  // This screen's own device, until another is picked for it.
  const [other, setOther] = useState<{ id: string; device: Device }>()
  const device = other?.id === screen.id ? other.device : (screen.device ?? choice.device)
  const set = (over: Partial<ScreenChoice>) => onChoice({ ...choice, ...over })
  const go = (to: GameScreen) => {
    setOther(undefined)
    set({ id: to.id, mark: undefined })
  }
  const { names, mark } = choice
  const knobs = useMemo(() => ({ names, mark }), [names, mark])
  const onMarked = (to?: string) => set({ mark: to })
  const looks = choice.style === 'all' ? LOOKS.map((l) => l.look) : [choice.style]

  return (
    <section className="screens-room">
      <div className="list">
        {SCREENS.map((group) => (
          <div key={group.title}>
            <h3 className="kind">{group.title}</h3>
            {group.list.map((s) => (
              <button key={s.id} type="button" aria-pressed={s === screen} data-screen={s.id} onClick={() => go(s)}>
                {s.name}
              </button>
            ))}
          </div>
        ))}
      </div>
      <div className="stage">
        <header>
          <div>
            <h2>{screen.name}</h2>
            <p>{screen.note}</p>
          </div>
          <label className="menu">
            <span>Screen</span>
            <select value={screen.id} onChange={(e) => go(ALL.find((s) => s.id === e.target.value)!)}>
              {SCREENS.map((group) => (
                <optgroup key={group.title} label={group.title}>
                  {group.list.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <span className="turn">
            <button type="button" disabled={!at} onClick={() => go(ALL[at - 1])}>
              Previous
            </button>
            <button type="button" disabled={at === ALL.length - 1} onClick={() => go(ALL[at + 1])}>
              Next
            </button>
          </span>
        </header>
        <div className="deck">
          <Pick
            legend="Style"
            shown={false}
            value={choice.style}
            options={[...LOOKS.map(({ look, name }) => [look, name] as const), ['all', 'All']]}
            onPick={(style) => set({ style })}
          />
          {choice.style !== 'terminal' && (
            <>
              <Pick
                legend="Device"
                shown={false}
                value={device}
                options={(Object.keys(DEVICES) as Device[]).map((id) => [id, DEVICES[id].name] as const)}
                onPick={(value) =>
                  screen.device ? setOther({ id: screen.id, device: value }) : set({ device: value })
                }
              />
              <Tick name="Less motion" on={choice.calm} onChange={(calm) => set({ calm })} />
              <button type="button" onClick={() => setAgain(again + 1)}>
                Show again
              </button>
            </>
          )}
          <Tick name="Show names" on={choice.names} onChange={(names) => set({ names, mark: undefined })} />
        </div>
        {choice.names && (
          <p className="legend">
            <span>
              {choice.style === 'terminal'
                ? 'Click a line to mark it. The address then links to it.'
                : 'Click a thing or its name to mark it. The address then links to it.'}
            </span>
          </p>
        )}
        <div className="frames" data-count={looks.length} data-device={device}>
          {looks.map((look) => (
            <figure key={look} data-look={look}>
              {looks.length > 1 && (
                <figcaption>
                  <strong>{lookName(look)}</strong>
                  <button type="button" onClick={() => set({ style: look })}>
                    Show larger
                  </button>
                </figcaption>
              )}
              {look === 'terminal' ? (
                <Terminal screen={screen} knobs={knobs} onMarked={onMarked} />
              ) : (
                <Opened
                  run={`${screen.id} ${device} ${choice.calm} ${again} ${look}`}
                  look={look}
                  screen={screen.id}
                  name={screen.name}
                  device={device}
                  calm={choice.calm}
                  knobs={knobs}
                  onMarked={onMarked}
                />
              )}
            </figure>
          ))}
        </div>
      </div>
    </section>
  )
}

interface Marking {
  knobs: { names: boolean; mark?: string }
  onMarked: (mark?: string) => void
}
type OpenedProps = Omit<Plan, 'match'> & Marking & { run: string; name: string }

function Opened({ run, name, look, screen, device, calm, knobs, onMarked }: OpenedProps) {
  const plan = useMemo((): Plan => ({ look, device, calm, screen }), [look, device, calm, screen])
  return <Frame run={run} plan={plan} knobs={knobs} onMarked={onMarked} label={`${name}, ${lookName(look)}`} />
}

/** A picture of the terminal game, taken by `bun run capture:terminal`. */
function Terminal({ screen, knobs, onMarked }: Marking & { screen: GameScreen }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)
  const { browserOnly } = screen
  useEffect(() => {
    if (browserOnly) return
    let gone = false
    void import('./terminal.json').then(
      ({ default: { palette, screens } }) => {
        const [shot, element] = [screens[screen.id as keyof typeof screens], canvas.current]
        const ctx = element?.getContext('2d')
        if (gone || !shot || !element || !ctx) return
        // Twice the size, so the letters stay sharp.
        element.width = 2 * 8 * shot.rows[0].length
        element.height = 2 * 16 * shot.rows.length
        element.style.aspectRatio = `${element.width} / ${element.height}`
        ctx.scale(2, 2)
        drawCells(ctx, shot.rows, shot.runs, palette)
      },
      () => setFailed(true),
    )
    return () => {
      gone = true
    }
  }, [screen, browserOnly])
  if (browserOnly || failed) return <p className="nowhere">{browserOnly ?? 'The picture did not load.'}</p>
  return (
    <div className="shot" data-lines={knobs.names || !!knobs.mark}>
      <canvas ref={canvas} role="img" aria-label={`${screen.name}, Terminal`} />
      {(knobs.names || knobs.mark) && (
        <ol className="line-names" data-names={knobs.names}>
          {Array.from({ length: STANDARD_HEIGHT }, (_, i) => `line-${i + 1}`).map((line, i) => (
            <li key={line}>
              <button
                type="button"
                aria-label={`Line ${i + 1}`}
                aria-pressed={line === knobs.mark}
                onClick={() => onMarked(line === knobs.mark ? undefined : line)}
              >
                <span>{i + 1}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
