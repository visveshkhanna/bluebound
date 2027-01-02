import type { Game } from '../game/game'
import { scene, specOf } from './actions'
import { named, sustained, type Binding } from './keys'

/** A button for a touch screen. Several things at once, such as diving off the boat, are done together. */
export interface Offer {
  does: readonly Binding[]
  label: string
  kind: 'main' | 'side' | 'here'
}

type Hint = readonly [key: string, does: string]

const MAIN: readonly Binding[] = ['rise', 'dive', 'fast']
/** The stick, the dragging finger and the row along the top do these. */
const ELSEWHERE: ReadonlySet<Binding> = new Set<Binding>(['forward', 'left', 'back', 'right', 'lookLeft', 'lookRight', 'lookUp', 'lookDown', 'camera', 'photo', 'inspect', 'more', 'auto'])
/** Words longer than this do not fit a round button. */
const SHORT = 10

const capital = (text: string) => text[0]!.toUpperCase() + text.slice(1)

export function labelOf(id: Binding, game: Game): string {
  const { label } = specOf(id)
  return (typeof label === 'function' ? label(game) : label) ?? ''
}

/**
 * What to put buttons on the screen for: all that the hints of the moment name, whatever is offered
 * here, and what has been declared as usable now. `usual` are hints that always stand there, which
 * have their place in the quick menu.
 */
export function offersFor(hints: readonly Hint[], here: Hint | undefined, usual: readonly Hint[], game: Game): Offer[] {
  const offers: Offer[] = []
  const done = new Set<Binding>()
  const add = (does: readonly Binding[], label: string, kind: Offer['kind']) => {
    if (!does.length || (does.length === 1 && done.has(does[0]!))) return
    if (does.length === 1) done.add(does[0]!)
    offers.push({ does, label, kind })
  }
  if (here) add(named(here[0]), capital(here[1]), 'here')
  const words = new Map<Binding, string>()
  for (const hint of hints) {
    if (usual.includes(hint)) continue
    const [key, does] = hint
    // Of two ways to do the same, the one with a button of its own.
    const ways = key.split(' / ').map(named)
    const ids = ways.find((w) => w.length === 1 && MAIN.includes(w[0]!)) ?? ways[0]!
    if (key.includes('+') ? ids.every((id) => ELSEWHERE.has(id) || id === 'fast') : ids.every((id) => ELSEWHERE.has(id))) {
      if (ids.includes('fast')) words.set('fast', does)
    } else if (ids.length === 1 && MAIN.includes(ids[0]!)) words.set(ids[0]!, does)
    else add(ids, ids.length === 1 && (does.length > 18 || sustained(ids[0]!)) ? labelOf(ids[0]!, game) || capital(does) : capital(does), 'side')
  }
  for (const id of MAIN) {
    const text = words.get(id)
    if (text === undefined && !scene.open.includes(id)) continue
    add([id], text && text.length <= SHORT ? capital(text) : labelOf(id, game), 'main')
  }
  for (const id of scene.open) if (!MAIN.includes(id) && id !== 'skip') add([id], labelOf(id, game), id === 'forward' ? 'main' : 'side')
  return offers
}
