import type { Look, View } from './stage'

export const LOOKS: { look: Look; name: string }[] = [
  { look: 'cel', name: 'Cel' },
  { look: 'classic', name: 'Classic' },
  { look: 'terminal', name: 'Terminal' },
]
export const lookName = (look: Look) => LOOKS.find((l) => l.look === look)!.name
export const caption = (view: View) => (view.label ? `${lookName(view.look)}, ${view.label}` : lookName(view.look))
export type Filter = Look | 'all'
