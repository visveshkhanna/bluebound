import type { Game } from '../game/game'
import type { Hands } from './device'
import type { Binding } from './keys'

/**
 * How to give something new to do a key, a controller button and a button on a touch screen.
 *
 * 1. Add its key to `defaults` in keys.ts (to `HELD` as well if it is held down), and its name to
 *    `KEY_NAMES` in ui/options.ts. It can then be set in Settings, and is listed in the quick menu,
 *    which controllers, fingers and a single hand can all open.
 * 2. Handle it as any key: a press arrives at `Feature.action`. Something held is `controls.holding(id)`.
 *    Movement comes in the `Intent` and may be anything from -1 to 1.
 * 3. Name its default key in a hint (`hintsFor` in ui/hud.ts) or in `hud.prompt('U', 'Pick up')`.
 *    Every hint has a button on a touch screen for as long as it is given, and whatever `prompt`
 *    offers is also on the controller's west button (X on an Xbox one). The text shown names the
 *    right key or button by itself.
 * 4. Only if that is not enough, call `declare` from your own module.
 *
 * In text of your own, name keys with `describe(settings.keys, 'U')` or `nameOf(settings.keys.yours)`.
 */
export interface ActionSpec {
  /** The word on its touch button, kept short. Otherwise that of the hint. */
  label?: string | ((game: Game) => string)
  /** The controller button it takes from whatever else has it, while `when` holds. */
  pad?: PadButton
  /** Whether it can be used now. It then has a touch button even without a hint. Asked several times a second. */
  when?(game: Game): boolean
}

/** In the order of the standard mapping of browsers. */
export const PAD_BUTTONS = ['south', 'east', 'west', 'north', 'lb', 'rb', 'lt', 'rt', 'view', 'menu', 'l3', 'r3', 'up', 'down', 'left', 'right'] as const
export type PadButton = (typeof PAD_BUTTONS)[number]
/** `act` is whatever is offered where the swimmer is, or else the boat. */
export type PadUse = Binding | 'act' | 'pause' | 'none'
export type PadLayout = Record<PadButton, PadUse>

export const PAD_LAYOUT: PadLayout = {
  south: 'rise', east: 'dive', west: 'act', north: 'inspect', lb: 'more', rb: 'photo', lt: 'defend', rt: 'fast',
  view: 'notebook', menu: 'pause', l3: 'auto', r3: 'camera', up: 'torch', down: 'call', left: 'stroke', right: 'activity',
}
/** What one hand can reach. */
const ONE_HANDED: Record<'left' | 'right', Partial<PadLayout>> = {
  left: { up: 'rise', down: 'dive', left: 'act', right: 'more', lb: 'fast', lt: 'inspect', l3: 'auto', view: 'pause' },
  right: { north: 'rise', south: 'dive', west: 'act', east: 'more', rb: 'fast', rt: 'inspect', r3: 'auto', menu: 'pause' },
}

const specs = new Map<Binding, ActionSpec>()
export function declare(id: Binding, spec: ActionSpec): void {
  specs.set(id, { ...specs.get(id), ...spec })
}
export const specOf = (id: Binding): ActionSpec => specs.get(id) ?? {}

/** What can be done at the moment, kept up to date by whoever handles input. */
export const scene: { offer: Binding | undefined; open: Binding[]; pad: PadLayout; hands: Hands } = { offer: undefined, open: [], pad: PAD_LAYOUT, hands: 'both' }

export function look(game: Game): void {
  let n = 0
  for (const [id, spec] of specs) if (spec.when?.(game)) scene.open[n++] = id
  scene.open.length = n
}

/** What a controller button does now. */
export function useOf(button: PadButton): Exclude<PadUse, 'act'> {
  const { hands, pad, open, offer } = scene
  const use = (hands === 'left' || hands === 'right' ? ONE_HANDED[hands][button] : undefined) ?? pad[button]
  if (use === 'pause') return use
  for (const id of open) if (specs.get(id)!.pad === button) return id
  return use === 'act' ? offer ?? 'boat' : use
}

/** The controller button for something, if it has one now. */
export const buttonFor = (id: PadUse): PadButton | undefined => PAD_BUTTONS.find((b) => useOf(b) === id)

const riding = (g: Game) => g.swimmer.ride?.phase
const loose = (g: Game) => !g.swimmer.passage && !g.swimmer.ride

declare('rise', { when: loose, label: (g) => (g.swimmer.mode === 'walk' || g.swimmer.passage ? 'Jump' : riding(g) === 'paddle' ? 'Stand up' : riding(g) ? 'Ride out' : 'Up') })
declare('dive', { when: (g) => loose(g) && g.swimmer.mode !== 'walk', label: (g) => (riding(g) === 'paddle' ? 'Duck' : riding(g) ? 'Crouch' : g.swimmer.mode === 'wade' ? 'Swim' : 'Dive') })
declare('fast', { when: loose, label: (g) => (g.swimmer.mode === 'walk' ? 'Run' : 'Faster') })
declare('defend', {
  label: 'Push away',
  when({ world, me }) {
    for (const id in world.creatures) {
      const c = world.creatures[id]!
      if (c.target === me && (c.mood === 'charge' || c.mood === 'bite' || c.mood === 'stalk')) return true
    }
    return false
  },
})
declare('skip', { pad: 'view', when: (g) => !g.hud.guide.root.hidden, label: 'Skip guide' })
declare('auto', { label: 'Go' })
declare('inspect', { label: 'Study' })
declare('camera', { label: 'View' })
declare('photo', { label: 'Photo' })
declare('more', { label: 'More' })
declare('boat', { label: 'Board' })
declare('call', { label: 'Call boat' })
declare('torch', { label: 'Torch' })
