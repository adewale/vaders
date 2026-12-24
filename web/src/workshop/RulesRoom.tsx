import { useState } from 'react'
import { CONTROLS } from '../components/ControlsCheatsheet'
import { SECTIONS } from './graphics'
import { Picture } from './Picture'
import { CREW_FACTS, CREWS, howLong, prizes, TIMINGS, type Timing } from './rules'
import type { View } from './stage'

const PRIZES = prizes()
/** Every rule as one line, for the search. */
export const FACTS = [
  ...TIMINGS.flatMap((group) => group.list).map(({ name, seconds, note, words }) => ({
    name,
    value: howLong(seconds),
    at: 'timing',
    words: `${words ?? ''} time rule`,
    note,
  })),
  ...PRIZES.map(({ name, points, note }) => ({ name, value: points, at: 'points', words: 'points score worth', note })),
  ...CREW_FACTS.map(({ name, values }) => ({
    name,
    value: values.join(', '),
    at: 'crew-size',
    words: 'players crew',
    note: 'With 1, 2, 3 and 4 players.',
  })),
  ...CONTROLS.flatMap(({ rows }) => rows).map(([key, what]) => ({
    name: what,
    value: key,
    at: 'keys',
    words: `${key} key control`,
    note: '',
  })),
]
const pictures = new Map(SECTIONS.flatMap((s) => s.list).map((g) => [g.id, g]))
const small = (id: string): View | undefined => pictures.get(id)?.views.find((v) => v.look === 'cel')

const FULL = 4 // Seconds across the chart. Anything longer runs off the edge.

/** Press it to feel how long it is. */
function Bar({ timing: { name, note, seconds } }: { timing: Timing }) {
  const [runs, setRuns] = useState(0)
  return (
    <article className="timing">
      <div className="name">
        <h3>{name}</h3>
        <p>{note}</p>
      </div>
      <button type="button" onClick={() => setRuns(runs + 1)} aria-label={`${name}: ${howLong(seconds)}. Play it.`}>
        <span
          className="bar"
          data-long={seconds > FULL}
          style={{ '--part': Math.min(1, seconds / FULL) } as React.CSSProperties}
        >
          {runs > 0 && <i key={runs} style={{ animationDuration: `${seconds}s` }} />}
        </span>
        <b>{howLong(seconds)}</b>
      </button>
    </article>
  )
}

export function Rules() {
  return (
    <>
      <section id="timing">
        <h2>Timing</h2>
        <p className="lead">Press a bar to feel how long it lasts. The full width is {FULL} seconds.</p>
        {TIMINGS.map((group) => (
          <div key={group.title}>
            <h3 className="kind">{group.title}</h3>
            {group.list.map((timing) => (
              <Bar key={timing.name} timing={timing} />
            ))}
          </div>
        ))}
      </section>
      <section id="points">
        <h2>Points</h2>
        <div className="prizes">
          {PRIZES.map(({ name, picture, points, note }) => {
            const view = small(picture)
            return (
              <article key={name}>
                {view ? <Picture view={view} label={name} /> : <span className="blank" />}
                <strong>{points}</strong>
                <h3>{name}</h3>
                {note && <p>{note}</p>}
              </article>
            )
          })}
        </div>
      </section>
      <section id="crew-size">
        <h2>What changes with the number of players</h2>
        <table className="numbers crew-facts">
          <thead>
            <tr>
              <th>Players</th>
              {CREWS.map((crew) => (
                <th key={crew}>{crew}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {CREW_FACTS.map(({ name, values }) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                {values.map((value, i) => (
                  <td key={CREWS[i]}>{value}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section id="keys">
        <h2>Keys</h2>
        <p className="lead">In the browser. The in-game help reads from this same list.</p>
        <div className="keys">
          {CONTROLS.map(({ title, rows }) => (
            <div key={title}>
              <h3 className="kind">{title[0] + title.slice(1).toLowerCase()}</h3>
              <dl>
                {rows.map(([key, what]) => (
                  <div key={key}>
                    <dt>{key}</dt>
                    <dd>{what}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      </section>
    </>
  )
}
