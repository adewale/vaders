// Everything on the page has a name, and every name is a link to the thing itself.
import { type Graphic, SECTIONS } from './graphics'
import { caption } from './looks'
import { slug } from './slug'
import type { View } from './stage'

export const pictureId = (graphic: Graphic, view: View) => `${graphic.id}-${slug(caption(view))}`
interface Pictured {
  graphic: Graphic
  view?: View
}
const PICTURES = new Map<string, Pictured>()
for (const graphic of SECTIONS.flatMap(({ list }) => list)) {
  PICTURES.set(graphic.id, { graphic })
  for (const view of graphic.views) PICTURES.set(pictureId(graphic, view), { graphic, view })
}
/** The graphic an address names, and which of its pictures if it says. */
export const pictureAt = (id: string) => PICTURES.get(id)

/** Follow a link on this page without moving it. The browser would scroll even to what is already in view. */
export function visit(e: React.MouseEvent, id: string) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  try {
    if (location.hash !== `#${id}`) history.pushState(null, '', `#${id}`)
  } catch {
    return // Some hosts keep the address to themselves, but still follow a link.
  }
  e.preventDefault()
  window.dispatchEvent(new HashChangeEvent('hashchange'))
}

export function Name({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <a className="to" href={`#${id}`} onClick={(e) => visit(e, id)}>
      {children}
    </a>
  )
}
