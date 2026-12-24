const split = (text: string) =>
  text
    .toLowerCase()
    .replace(/[’']/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

/** Every typed word has to begin a word here, or two that belong together: "hitbox" finds "hit box". */
export function matches(query: string, text: string) {
  const words = split(text)
  return split(query).every((typed) =>
    words.some(
      (word, i) =>
        word.startsWith(typed) || (typed.length > word.length && `${word}${words[i + 1] ?? ''}`.startsWith(typed)),
    ),
  )
}

/** Names and keywords first. Descriptions count only when nothing has the word in its name. */
export function search<T extends { name: string }>(
  query: string,
  list: T[],
  keys: (item: T) => string,
  notes: (item: T) => string,
) {
  const named = list.filter((item) => matches(query, `${item.name} ${keys(item)}`))
  return named.length ? named : list.filter((item) => matches(query, `${item.name} ${keys(item)} ${notes(item)}`))
}
