import { useState } from 'react'
import { Name } from './Name'
import { slug } from './slug'
import { Tick } from './Pick'
import { differs, type Lines, WORDS } from './words'

/** Fixed words in full strength, and the parts that change in another colour. */
function Said({ text }: { text: string }) {
  return (
    <q>
      {text.split(/(\{.*?\})/).map((part, i) =>
        // biome-ignore lint/suspicious/noArrayIndexKey: the parts of a fixed sentence never move
        part.startsWith('{') ? <var key={i}>{part.slice(1, -1)}</var> : part,
      )}
    </q>
  )
}

const plain = (text = '') => text.replace(/[{}]/g, '')
const asText = () =>
  WORDS.map(({ title, list }) =>
    [
      title.toUpperCase(),
      ...list.map((line) =>
        differs(line)
          ? `${line.when}: ${plain(line.browser)}  (terminal: ${plain(line.terminal)})`
          : `${line.when}: ${plain(line.browser ?? line.terminal)}`,
      ),
    ].join('\n'),
  ).join('\n\n')

export function Words({ groups, tools = true }: { groups: Lines[]; tools?: boolean }) {
  const [only, setOnly] = useState(false)
  const [copied, setCopied] = useState('')
  const count = WORDS.flatMap((g) => g.list).filter(differs).length
  const copy = () =>
    navigator.clipboard.writeText(asText()).then(
      () => setCopied('Copied'),
      () => setCopied('Your browser would not copy'),
    )
  const shown = groups
    .map((g) => ({ ...g, list: only ? g.list.filter(differs) : g.list }))
    .filter((g) => g.list.length > 0)
  return (
    <>
      {tools && (
        <div className="lead with-tools">
          <p>
            Everything the game says to a player. Parts in <var>this colour</var> change from match to match.
          </p>
          <Tick name={`Only the ${count} the browser and terminal word differently`} on={only} onChange={setOnly} />
          <button type="button" onClick={copy}>
            {copied || 'Copy all as text'}
          </button>
        </div>
      )}
      {shown.map((group) => (
        <section key={group.id} id={group.id} className="words">
          <h2>
            <Name id={group.id}>{group.title}</Name>
          </h2>
          {group.note && <p className="lead">{group.note}</p>}
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Browser</th>
                <th>Terminal</th>
              </tr>
            </thead>
            <tbody>
              {group.list.map((line) => (
                <tr key={line.when} id={`${group.id}-${slug(line.when)}`} data-differs={differs(line)}>
                  <th scope="row">
                    <Name id={`${group.id}-${slug(line.when)}`}>{line.when}</Name>
                  </th>
                  {differs(line) ? (
                    <>
                      <td data-l="Browser">
                        <Said text={line.browser!} />
                      </td>
                      <td data-l="Terminal">
                        <Said text={line.terminal!} />
                      </td>
                    </>
                  ) : (
                    <td colSpan={2}>
                      <Said text={(line.browser ?? line.terminal)!} />
                      {!line.terminal && <small>Browser only</small>}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </>
  )
}
