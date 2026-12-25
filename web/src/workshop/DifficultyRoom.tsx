import { useMemo } from 'react'
import { waveTitle } from '../../../shared/chapter'
import measured from './measured.json'
import { Name } from './Name'
import { slug } from './slug'
import { Pick } from './Pick'
import { waveName } from './PlayRoom'
import { CREWS, hull, pressure, shipsOwned } from './rules'
import { contrast } from './colours'

export interface Spot {
  crew: number
  wave: number
  skill: 'competent' | 'novice'
}
export const FIRST_SPOT: Spot = { crew: 1, wave: 5, skill: 'competent' }

const WAVES = measured.competent[0].map((_, i) => i + 1)
const crewName = (crew: number) => (crew === 1 ? '1 player' : `${crew} players`)
const TOP = 10 // From this many on, every square is as light as it gets.

const SHIPS = CREWS.map(shipsOwned)
const CHAPTERS = ['First chapter', 'Second chapter', 'Third chapter', 'Fourth chapter and after']

/** Dark for nothing lost to light for the most. The square root spreads the small numbers out. */
function shade(losses: number) {
  const heat = Math.sqrt(Math.min(1, losses / TOP))
  const background = `#${[1, 3, 5]
    .map((at) => {
      const [cold, hot] = ['#2c2a63', '#70f6fb'].map((hex) => Number.parseInt(hex.slice(at, at + 2), 16))
      return Math.round(cold + (hot - cold) * heat)
        .toString(16)
        .padStart(2, '0')
    })
    .join('')}`
  const [color] = ['#fffef1', '#100e25'].sort((a, b) => contrast(b, background) - contrast(a, background))
  return { background, color }
}

interface Panel {
  title: string
  note: string
  value: (wave: number) => number
  /** A second, higher mark. */
  reach?: (wave: number) => number
  say: (n: number) => string
}

function Bars({ panel, spot, onSpot }: { panel: Panel; spot: Spot; onSpot: (spot: Spot) => void }) {
  const { title, note, value, reach, say } = panel
  const top = Math.max(...WAVES.map((w) => Math.max(value(w), reach?.(w) ?? 0)), 1e-9)
  return (
    <figure id={`pressure-${slug(title)}`} className="bars">
      <figcaption>
        <h3>
          <Name id={`pressure-${slug(title)}`}>{title}</Name>
        </h3>
        <p>{note}</p>
      </figcaption>
      <div>
        <small>{say(top)}</small>
        {WAVES.map((wave) => {
          const [low, high] = [value(wave), reach?.(wave) ?? 0]
          const words = high > low ? `${say(low)}, then ${say(high)}` : say(low)
          return (
            <button
              key={wave}
              type="button"
              tabIndex={-1}
              aria-hidden="true"
              data-here={wave === spot.wave}
              onClick={() => onSpot({ ...spot, wave })}
            >
              {high > low && <i className="reach" style={{ height: `${(100 * high) / top}%` }} />}
              <i style={{ height: `${(100 * low) / top}%` }} />
              <span role="tooltip">
                Wave {wave}: {words}
              </span>
            </button>
          )
        })}
      </div>
    </figure>
  )
}

export function Difficulty({
  spot,
  onSpot,
  onPlay,
}: {
  spot: Spot
  onSpot: (spot: Spot) => void
  onPlay: (spot: Spot) => void
}) {
  const { crew, wave, skill } = spot
  const found = measured[skill][crew - 1]
  const rules = useMemo(() => WAVES.map((w) => pressure(crew, w)), [crew])
  const here = found[wave - 1]
  const now = rules[wave - 1]
  const armour = useMemo(() => hull(crew, wave), [crew, wave])

  const panels: Panel[] = [
    {
      title: 'Seconds to clear the wave',
      note: `Measured with ${skill === 'competent' ? 'skilled' : 'beginner'} bots. The middle game of ${measured.games}.`,
      value: (w) => found[w - 1].seconds,
      say: (n) => `${n} s`,
    },
    {
      title: 'Fleet speed, in steps a second',
      note: 'Solid is the full fleet. Pale is the last alien.',
      value: (w) => rules[w - 1].steps[0],
      reach: (w) => rules[w - 1].steps[1],
      say: (n) => n.toFixed(1),
    },
    {
      title: 'Unaimed shots a second',
      note: 'From the full fleet. It falls as columns are cleared.',
      value: (w) => rules[w - 1].fire,
      say: (n) => n.toFixed(1),
    },
    {
      title: 'Aimed attacks a minute',
      note: 'Dives and flagship volleys. All of them give a warning.',
      value: (w) => rules[w - 1].aimed,
      say: (n) => String(Math.round(n)),
    },
  ]

  return (
    <>
      <section id="danger">
        <h2>
          <Name id="danger">Ships lost in each wave</Name>
        </h2>
        <div className="lead with-tools">
          <p>
            Per player, measured by bots playing each wave {measured.games} times. Every game starts with whole
            barriers, and lost ships always return, so a player can lose more than they own. Press a square to look at
            that wave.
          </p>
          <Pick
            legend="Bots"
            shown={false}
            value={skill}
            options={[
              ['competent', 'Skilled'],
              ['novice', 'Beginners'],
            ]}
            onPick={(value) => onSpot({ ...spot, skill: value })}
          />
        </div>
        <div className="scroll">
          <table className="heat">
            <thead>
              <tr className="chapters">
                <td className="name" />
                {CHAPTERS.map((name) => (
                  <th key={name} colSpan={8} data-chapter="true">
                    {name}
                  </th>
                ))}
              </tr>
              <tr>
                <th className="name">Wave</th>
                {WAVES.map((w) => (
                  <th key={w} data-chapter={w % 8 === 1}>
                    {w}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {CREWS.map((c) => (
                <tr key={c}>
                  <th scope="row" className="name">
                    {crewName(c)}
                  </th>
                  {measured[skill][c - 1].map(({ losses }, i) => {
                    const w = i + 1
                    const over = losses > SHIPS[c - 1]
                    return (
                      <td key={w} data-chapter={w % 8 === 1}>
                        <button
                          type="button"
                          aria-pressed={c === crew && w === wave}
                          aria-label={`${crewName(c)}, wave ${w}: ${losses} ships lost${over ? ', more than they have' : ''}`}
                          data-over={over}
                          style={shade(losses)}
                          onClick={() => onSpot({ ...spot, crew: c, wave: w })}
                        >
                          {losses < 0.05 ? '0' : losses.toFixed(1)}
                        </button>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="legend">
          <span>
            <i className="over" /> More ships lost than a player has: {SHIPS[0]} alone, {SHIPS[1]} in a team of two,{' '}
            {SHIPS[2]} in a bigger one
          </span>
        </p>
      </section>

      <section id="one-wave" className="one-wave">
        <div>
          <h2>
            Wave {wave}, {crewName(crew)}
          </h2>
          <p className="lead">{waveName(wave)}</p>
          <button type="button" className="go" onClick={() => onPlay(spot)}>
            Play this wave
          </button>
        </div>
        <dl className="now">
          {[
            ['Ships lost per player', `${here.losses.toFixed(1)} ± ${here.error.toFixed(1)}`],
            ['Ships each player has', SHIPS[crew - 1]],
            ['Seconds to clear', here.seconds],
            ['Games lost to a landing', `${Math.round(100 * here.landed)}%`],
            ['Steps a second', `${now.steps[0].toFixed(1)} to ${now.steps[1].toFixed(1)}`],
            ['Unaimed shots a second', now.fire.toFixed(1)],
            ['Aimed attacks a minute', Math.round(now.aimed)],
            ...(armour ? [['Shots to sink the flagship', armour]] : []),
          ].map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section id="pressure">
        <h2>
          <Name id="pressure">What makes it hard, {crewName(crew)}</Name>
        </h2>
        <div className="scroll">
          <div className="panels">
            {panels.map((panel) => (
              <Bars key={panel.title} panel={panel} spot={spot} onSpot={onSpot} />
            ))}
            <div className="ticks-row" aria-hidden="true">
              {WAVES.map((w) => (
                <span key={w} data-here={w === wave}>
                  {w}
                </span>
              ))}
            </div>
          </div>
        </div>
        <details>
          <summary>Show the numbers</summary>
          <div className="scroll">
            <table className="numbers">
              <thead>
                <tr>
                  <th className="name">Wave</th>
                  {['Ships lost', 'Landings', ...panels.map((p) => p.title)].map((title) => (
                    <th key={title}>{title}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {WAVES.map((w) => (
                  <tr key={w}>
                    <th scope="row" className="name" title={waveTitle(w)}>
                      {w} {waveName(w)}
                    </th>
                    <td>{found[w - 1].losses.toFixed(2)}</td>
                    <td>{Math.round(100 * found[w - 1].landed)}%</td>
                    {panels.map(({ title, value, reach, say }) => (
                      <td key={title}>
                        {say(value(w))}
                        {reach && reach(w) > value(w) ? ` to ${say(reach(w))}` : ''}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>
    </>
  )
}
