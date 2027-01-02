import type { Game } from '../game/game'
import { paired } from '../people/buddy'
import { device, type Hands } from './device'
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
  /** The controller button it takes from whatever else has it, while `when` holds. With one hand it is in the quick menu. */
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

/** Which buttons one hand has in place of those out of its reach, in menus and while a camera flies. */
const STAND_INS: Record<'left' | 'right', Record<'menu' | 'aloft', Partial<Record<PadButton, PadButton>>>> = {
  left: { menu: { lt: 'south', view: 'east' }, aloft: { lb: 'rt', l3: 'south', view: 'east' } },
  right: { menu: {}, aloft: { rb: 'rt', rt: 'lt', west: 'down', r3: 'l3' } },
}
/** The button that this one counts as. */
export const standsFor = (button: PadButton, where: 'menu' | 'aloft'): PadButton =>
  (scene.hands === 'left' || scene.hands === 'right' ? STAND_INS[scene.hands][where][button] : undefined) ?? button
/** The button within reach that counts as this one. */
export const standIn = (button: PadButton, where: 'menu' | 'aloft'): PadButton =>
  (scene.hands === 'left' || scene.hands === 'right' ? PAD_BUTTONS.find((b) => STAND_INS[scene.hands as 'left'][where][b] === button) : undefined) ?? button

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
  const near = hands === 'left' || hands === 'right' ? ONE_HANDED[hands][button] : undefined
  const use = near ?? pad[button]
  if (use === 'pause') return use
  // One hand has no button to spare for anything else, and finds the rest in the quick menu.
  if (!near) for (const id of open) if (specs.get(id)!.pad === button) return id
  return use === 'act' ? offer ?? 'boat' : use
}

/** The controller button for something, if the player can reach one now. */
export function buttonFor(id: PadUse): PadButton | undefined {
  const { hands } = scene
  return PAD_BUTTONS.find((b) => useOf(b) === id && (hands === 'both' || hands === 'mouse' || b in ONE_HANDED[hands]))
}

const riding = (g: Game) => g.swimmer.ride?.phase
const loose = (g: Game) => !g.swimmer.passage && !g.swimmer.ride && !g.swimmer.crew && !g.swimmer.tube

declare('rise', { when: loose, label: (g) => (g.swimmer.mode === 'walk' || g.swimmer.passage ? 'Jump' : riding(g) === 'paddle' ? 'Stand up' : riding(g) ? 'Ride out' : 'Up') })
declare('dive', { when: (g) => loose(g) && g.swimmer.mode !== 'walk', label: (g) => (riding(g) === 'paddle' ? 'Duck' : riding(g) ? 'Crouch' : g.swimmer.mode === 'wade' ? 'Swim' : 'Dive') })
declare('fast', { when: loose, label: (g) => (g.swimmer.mode === 'walk' ? 'Run' : g.swimmer.own ? 'Kick' : 'Faster') })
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
declare('care', {
  label: (g) => (g.swimmer.vitals?.snagged ? 'Cut free' : g.swimmer.vitals?.flooded ? 'Clear' : 'Equalise'),
  pad: 'left',
  when({ swimmer: s, settings }) {
    const v = s.vitals
    return s.mode !== 'walk' && !!v && !v.out && (!!v.snagged || !!v.flooded || (s.mode === 'underwater' && settings.demand > 2))
  },
})
declare('buddy', {
  label: 'Buddy', pad: 'right',
  when: ({ swimmer: s, company }) => company?.buddy?.away === false && paired(s.activity) && !s.passage && s.mode !== 'walk' && !s.vitals?.resting && !s.vitals?.out,
})
declare('use', { label: 'Use' })
declare('recorder', { label: 'Recorder' })
declare('skip', { pad: 'view', when: (g) => !g.hud.guide.root.hidden, label: 'Skip guide' })
declare('level', { label: 'Centre', when: (g) => g.settings.tilt && device.now === 'touch' })
declare('auto', { label: 'Go' })
declare('inspect', { label: 'Study' })
declare('camera', { label: 'View' })
declare('photo', { label: 'Photo' })
declare('more', { label: 'More' })
declare('boat', { label: 'Board' })
declare('call', { label: 'Call boat' })
declare('torch', { label: 'Torch' })
