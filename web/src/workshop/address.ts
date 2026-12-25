// What is set up in a room, as an address to share: #play?wave=16&crew=2
import { FIRST_FEEL, type FeelChoice } from './FeelRoom'
import { trickById, TRICKS } from './game/tricks'
import { FIRST_SPOT, type Spot } from './DifficultyRoom'
import { ALL_SCREENS, DEVICES, type Device } from './game/screens'
import type { From } from './game/room'
import { LOOKS } from './looks'
import { FROM, LINKS, SETUP, type Setup } from './PlayRoom'
import { FIRST_SCREEN, type ScreenChoice } from './ScreensRoom'

type Options<T> = { [K in keyof T]-?: readonly T[K][] }
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1)
const TICKED = [true, false] as const

function encode<T extends object>(room: string, now: T, first: T, options: Options<T>) {
  const changed = (Object.keys(options) as (keyof T & string)[]).filter((key) => now[key] !== first[key])
  const query = changed.map((key) => `${key}=${now[key]}`).join('&')
  return `#${room}${query && `?${query}`}`
}
/** Only what is a real choice counts. Anything else in the address is ignored. */
function decode<T extends object>(hash: string, options: Options<T>): Partial<T> {
  const found: Partial<T> = {}
  for (const [key, text] of new URLSearchParams(hash.split('?')[1])) {
    if (!Object.hasOwn(options, key)) continue
    const value = options[key as keyof T].find((option) => String(option) === text)
    if (value !== undefined) found[key as keyof T] = value
  }
  return found
}

/** The thing marked and the moment, which can be anything. A frame that finds neither ignores them. */
const MARK = /^[\p{L}\p{N}-]{1,80}$/u
const MOMENT = /^[\w-]{1,9000}$/
const add = (hash: string, key: string, value?: string) =>
  value ? `${hash}${hash.includes('?') ? '&' : '?'}${key}=${value}` : hash
function free(hash: string, key: string, like: RegExp) {
  const value = new URLSearchParams(hash.split('?')[1]).get(key) ?? ''
  return like.test(value) ? value : undefined
}

const flat = ({ match, look, device, calm, speed, link, boxes, names, autopilot }: Setup) => ({
  ...match,
  style: look,
  device,
  calm,
  speed,
  link,
  boxes,
  names,
  autopilot,
})
const PLAY: Options<ReturnType<typeof flat>> = {
  wave: upTo(32),
  crew: upTo(4),
  from: FROM.map(([from]): From => from),
  endless: TICKED,
  repeat: TICKED,
  skill: ['competent', 'novice'],
  style: ['cel', 'classic'],
  device: ['desktop', 'sideways'],
  calm: TICKED,
  speed: [0, 0.25, 0.5, 1],
  link: Object.keys(LINKS) as Setup['link'][],
  boxes: TICKED,
  names: TICKED,
  autopilot: TICKED,
}
export const playAddress = (setup: Setup) =>
  add(add(encode('play', flat(setup), flat(SETUP), PLAY), 'mark', setup.mark), 'moment', setup.moment)
export function playSetup(hash: string, was: Setup): Setup {
  const {
    style: look,
    device,
    calm,
    speed,
    link,
    boxes,
    names,
    autopilot,
    ...match
  } = {
    ...flat(SETUP),
    ...decode(hash, PLAY),
  }
  const mark = free(hash, 'mark', MARK)
  // A moment stands still.
  const moment = speed ? undefined : free(hash, 'moment', MOMENT)
  const settings = { look, device, calm, speed, link, boxes, names, autopilot }
  return { ...was, turn: was.turn + 1, match, ...settings, mark, moment }
}

const shown = ({ id, mark: _, ...choice }: ScreenChoice) => ({ show: id, ...choice })
const SCREEN: Options<ReturnType<typeof shown>> = {
  show: ALL_SCREENS.map((s) => s.id),
  style: [...LOOKS.map((l) => l.look), 'all'],
  device: Object.keys(DEVICES) as Device[],
  calm: TICKED,
  names: TICKED,
}
export const screenAddress = (choice: ScreenChoice) =>
  add(encode('screens', shown(choice), shown(FIRST_SCREEN), SCREEN), 'mark', choice.mark)
export function screenChoice(hash: string): ScreenChoice {
  const { show: id, ...choice } = { ...shown(FIRST_SCREEN), ...decode(hash, SCREEN) }
  return { id, ...choice, mark: free(hash, 'mark', MARK) }
}

const SPOT: Options<Spot> = { crew: upTo(4), wave: upTo(32), skill: ['competent', 'novice'] }
export const spotAddress = (spot: Spot) => encode('difficulty', spot, FIRST_SPOT, SPOT)
export const spotAt = (hash: string): Spot => ({ ...FIRST_SPOT, ...decode(hash, SPOT) })

const FEEL: Options<FeelChoice> = {
  trick: TRICKS.map((t) => t.id),
  style: ['cel', 'classic'],
  speed: [0, 0.25, 0.5, 1],
  amount: [...new Set(TRICKS.flatMap((t) => t.number?.options ?? []))],
}
export const feelAddress = (choice: FeelChoice) => encode('feel', choice, FIRST_FEEL, FEEL)
export function feelChoice(hash: string): FeelChoice {
  const choice = { ...FIRST_FEEL, ...decode(hash, FEEL) }
  const { number } = trickById(choice.trick)
  // Each trick has numbers of its own.
  if (!number?.options.includes(choice.amount ?? Number.NaN) || choice.amount === number.game) delete choice.amount
  return choice
}
