import { useMemo } from 'react'
import { CEL_SKY, closest, contrast, PALETTES, type Palette, SIGHTS } from './colours'
import { Name } from './Name'
import { slug } from './slug'

/** Under 6 two colours pass for one at a glance. From 12 they never do. */
const verdict = (n: number) => (n < 6 ? 'Look the same' : n < 12 ? 'Easy to confuse' : 'Clearly different')

function Likenesses({ palette }: { palette: Palette }) {
  const found = useMemo(() => closest(palette), [palette])
  return (
    <div className="scroll">
      <table className="alike">
        <thead>
          <tr>
            <th>Eyesight</th>
            <th colSpan={2}>The two most alike</th>
            <th>Verdict</th>
          </tr>
        </thead>
        <tbody>
          {found.map(({ sight, pair, apart }) => (
            <tr key={sight} data-poor={apart < 12}>
              <th scope="row">{SIGHTS[sight]}</th>
              <td className="chips" data-sight={sight}>
                {pair.map(({ name, hex }) => (
                  <i key={name} style={{ background: hex }} />
                ))}
              </td>
              <td>
                {pair[0].name} and {pair[1].name.replace(/^Player /, '')}
              </td>
              <td>{verdict(apart)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const TYPE = [
  { name: 'Exo 2 Black Italic', where: 'Cel titles, score and buttons', css: "italic 900 52px/1.1 'Exo 2'" },
  { name: 'Exo 2', where: 'Cel text and panels', css: "600 24px/1.4 'Exo 2'" },
  { name: 'Press Start 2P', where: 'Classic titles', css: "28px/1.6 'Press Start 2P'" },
  { name: 'VT323', where: 'Classic text and score line', css: '30px/1.2 VT323' },
  { name: 'Your terminal’s own font', where: 'Everything in the terminal', css: '20px/1.4 ui-monospace, monospace' },
]

export function Colours() {
  return (
    <>
      <p className="lead">
        The number under each colour is its contrast with the ground it sits on. Shapes need 3 or more, and small text
        4.5 or more. Use “See as” at the top to view the whole page the way other people see it.
      </p>
      {PALETTES.map((palette) => (
        <section key={palette.id} id={palette.id}>
          <h2>
            <Name id={palette.id}>{palette.title}</Name>
          </h2>
          <p className="lead">
            {palette.note} On {palette.ground.name}.
          </p>
          <ul className="swatches" style={{ background: palette.ground.hex }}>
            {palette.list.map(({ name, hex }) => {
              const ratio = contrast(hex, palette.ground.hex)
              const small = palette.id === 'colours-words' && name !== 'Frames'
              return (
                <li key={name} id={`${palette.id}-${slug(name)}`}>
                  <i style={{ background: hex }} />
                  <strong>
                    <Name id={`${palette.id}-${slug(name)}`}>
                      {name}
                      {palette.compare && `, ${palette.ground === CEL_SKY ? 'Cel' : 'Classic'}`}
                    </Name>
                  </strong>
                  <code>{hex}</code>
                  <span data-poor={ratio < (small ? 4.5 : 3)}>
                    {ratio.toFixed(1)}
                    {ratio < (small ? 4.5 : 3) && ', too low'}
                  </span>
                </li>
              )
            })}
          </ul>
          {palette.compare && <Likenesses palette={palette} />}
        </section>
      ))}
      <section id="lettering">
        <h2>
          <Name id="lettering">Lettering</Name>
        </h2>
        {TYPE.map(({ name, where, css }) => (
          <article key={name} id={`lettering-${slug(name)}`} className="type">
            <div className="name">
              <h3>
                <Name id={`lettering-${slug(name)}`}>{name}</Name>
              </h3>
              <p>{where}</p>
            </div>
            <p style={{ font: css }}>Wave 08 Flagship 0123456789</p>
          </article>
        ))}
      </section>
    </>
  )
}
