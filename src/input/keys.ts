import { buttonFor, scene, standIn, type PadButton } from './actions'
import { device, type Hands } from './device'

export const defaults = {
  forward: 'KeyW', left: 'KeyA', back: 'KeyS', right: 'KeyD', fast: 'ShiftLeft',
  rise: 'Space', dive: 'KeyC', stroke: 'KeyQ', activity: 'KeyZ', camera: 'KeyV',
  drone: 'KeyF', boat: 'KeyG', call: 'KeyR', skip: 'KeyK', earlier: 'KeyJ', later: 'KeyL', torch: 'KeyT',
  use: 'KeyE', recorder: 'KeyO',
  photo: 'KeyP', notebook: 'KeyN',
  inspect: 'KeyX', gear: 'KeyB', goals: 'KeyM', defend: 'KeyH', care: 'KeyY', buddy: 'KeyU',
  auto: 'Digit1', more: 'Digit2', level: 'Digit3',
  lookLeft: 'Digit7', lookRight: 'Digit8', lookUp: 'Digit9', lookDown: 'Digit0',
}
/** Held rather than pressed once. */
const HELD = [
  'forward', 'left', 'back', 'right', 'fast', 'rise', 'dive', 'boat',
  'lookLeft', 'lookRight', 'lookUp', 'lookDown',
] as const
export type Binding = keyof typeof defaults
export const bindings = Object.keys(defaults) as Binding[]
export type Keys = typeof defaults
export type Press = Exclude<Binding, (typeof HELD)[number]>
export const pressed = (k: Binding): k is Press => !(HELD as readonly Binding[]).includes(k)
/** Acts when pressed, and goes on for as long as it is held. */
export const sustained = (k: Binding): boolean => k === 'use' || k === 'care' || k === 'buddy'
export const allowed = (code: string) => /^(Key[A-Z]|Digit[0-9]|Space|ShiftLeft|Arrow(Up|Down|Left|Right))$/.test(code)
export const physical = (code: string) => code === 'ShiftRight' ? 'ShiftLeft' : code

export function assign(keys: Keys, action: Binding, code: string): void {
  if (!allowed(code)) return
  const other = bindings.find(k => keys[k] === code)
  if (other) keys[other] = keys[action]
  keys[action] = code
}

/** The keys a single hand can hold. What is missing is in the quick menu. */
const LAYOUTS: Record<'left' | 'right', Partial<Keys>> = {
  left: {
    forward: 'KeyW', back: 'KeyS', lookLeft: 'KeyA', lookRight: 'KeyD', lookUp: 'KeyR', lookDown: 'KeyF', left: 'KeyQ', right: 'KeyE',
    rise: 'Space', dive: 'KeyC', fast: 'ShiftLeft', auto: 'KeyX', more: 'KeyV', boat: 'KeyG', inspect: 'KeyZ',
    defend: 'KeyT', camera: 'KeyB', stroke: 'Digit1', activity: 'Digit2', torch: 'Digit3', photo: 'Digit4', call: 'Digit5',
  },
  right: {
    forward: 'KeyI', back: 'KeyK', lookLeft: 'KeyJ', lookRight: 'KeyL', lookUp: 'KeyP', lookDown: 'KeyH', left: 'KeyU', right: 'KeyO',
    rise: 'Space', dive: 'KeyN', fast: 'ShiftLeft', auto: 'KeyM', more: 'KeyB', boat: 'KeyY', inspect: 'Digit0',
    defend: 'Digit9', camera: 'Digit8', stroke: 'Digit7', activity: 'Digit6',
  },
}

/** Lays the keys out anew for one hand, or as they were to begin with. What one hand has no room for gets a key that is left over. */
export function layOut(keys: Keys, hands: Hands): void {
  Object.assign(keys, defaults)
  if (hands !== 'left' && hands !== 'right') return
  for (const [k, code] of Object.entries(LAYOUTS[hands]) as [Binding, string][]) assign(keys, k, code)
}

const labels = new Map<string, string>()
/** What is printed on a key. */
export function capOf(code: string): string {
  return labels.get(code) ?? (code === 'ShiftLeft' ? 'Shift' : code.replace(/^(Key|Digit)/, ''))
}

export type PadNames = 'xbox' | 'playstation' | 'nintendo'
const PAD_CAPS: Record<PadNames, readonly string[]> = {
  xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'L3', 'R3'],
  playstation: ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3'],
  nintendo: ['B', 'A', 'Y', 'X', 'L', 'R', 'ZL', 'ZR', '−', '+', 'L3', 'R3'],
}
const CAP_ORDER: readonly PadButton[] = ['south', 'east', 'west', 'north', 'lb', 'rb', 'lt', 'rt', 'view', 'menu', 'l3', 'r3']
const PAD_ARROWS: Partial<Record<PadButton, string>> = { up: 'D-pad ↑', down: 'D-pad ↓', left: 'D-pad ←', right: 'D-pad →' }
/** What is being read from now: the key map of the player and the kind of controller. */
export const names: { pad: PadNames; keys: Keys; label: (id: Binding) => string } = { pad: 'xbox', keys: { ...defaults }, label: (id) => id }
export const padCap = (button: PadButton): string => PAD_ARROWS[button] ?? PAD_CAPS[names.pad][CAP_ORDER.indexOf(button)]!

const sticks = () => (scene.hands === 'right' ? ['Right stick', 'Right stick'] : scene.hands === 'left' ? ['Left stick', 'Left stick'] : ['Left stick', 'Right stick']) as [string, string]
const MOVES: readonly (Binding | undefined)[] = ['forward', 'left', 'back', 'right']

/** The key, controller button or touch button for something, as the player would name it. */
export function buttonName(id: Binding, keys: Keys = names.keys): string {
  const onScreen = device.now === 'touch' || (device.now === 'keys' && scene.hands === 'mouse')
  if (onScreen) return MOVES.includes(id) && !scene.open.includes(id) ? 'Stick' : `“${names.label(id)}”`
  if (device.now === 'keys') return capOf(keys[id])
  if (MOVES.includes(id)) return sticks()[0]
  // Anything without a button of its own is in the quick menu.
  const button = buttonFor(id) ?? buttonFor('more')
  return button ? padCap(button) : capOf(keys[id])
}

/** As `buttonName`, from the code of the key that is set for it. */
export function nameOf(code: string): string {
  const id = device.now === 'keys' && scene.hands !== 'mouse' ? undefined : bindings.find((k) => names.keys[k] === code)
  return id ? buttonName(id) : capOf(code)
}

const hintKeys = new Map(bindings.map(k => [capOf(defaults[k]), k]))
/** The things to do that a hint names, such as 'G / Space'. */
export const named = (hint: string): Binding[] => hint.split(' ').flatMap((part) => hintKeys.get(part) ?? [])

/** Buttons that mean something else while a camera flies. */
const ALOFT: Readonly<Record<string, readonly PadButton[]>> = { Space: ['rt'], C: ['lt'], Shift: ['l3'], Wheel: ['lb', 'rb'], Enter: ['south'], F: ['east'], J: ['view'], L: ['view'] }

/** Whether what a hint names is only in the quick menu of a controller. */
export const tucked = (hint: string): boolean => device.now === 'pad' && named(hint).some((id) => !MOVES.includes(id) && !buttonFor(id))

/** Turns a hint written for the default keys into what the player has in hand. `aloft` is for the drone and the camera. */
export function describe(keys: Keys, hint: string, aloft?: 'drone' | 'photo'): string {
  const parts = hint.split(' ').flatMap(part => {
    if (device.now === 'pad') {
      if (part === 'Mouse' || part === 'Drag') return sticks()[1]
      if (part === 'Esc') return padCap(aloft === 'photo' ? standIn('east', 'aloft') : buttonFor('pause') ?? 'menu')
      if (aloft && ALOFT[part]) return ALOFT[part].map((b) => padCap(standIn(b, 'aloft')))
    }
    const key = hintKeys.get(part)
    return key ? buttonName(key, keys) : part
  })
  return device.now === 'keys' ? parts.join(' ') : parts.filter((p, i) => p !== parts[i - 1]).join(' ')
}

/** How to keep moving, for a sentence. */
export function onward(keys: Keys): string {
  if (device.now === 'pad') return `the ${sticks()[0].toLowerCase()} forward`
  return device.now === 'touch' || scene.hands === 'mouse' ? 'the stick forward' : capOf(keys.forward)
}

/** What the caps in menus are called, by the key they stand for. */
export function menuCap(key: string): string {
  if (device.now === 'touch') return key === 'Enter' ? 'Tap again' : key
  if (device.now !== 'pad') return key
  const button = ({ Enter: 'south', Esc: 'east', Q: 'lb', E: 'rb', Z: 'north' } as Record<string, PadButton>)[key]
  return button ? padCap(standIn(button, 'menu')) : key === 'Drag' ? sticks()[1] : key
}

export function watchLayout(refresh: () => void): void {
  device.changed(refresh)
  const keyboard = (navigator as Navigator & {
    keyboard?: EventTarget & { getLayoutMap?(): Promise<Map<string, string>> }
  }).keyboard
  const read = async () => {
    const map = await keyboard?.getLayoutMap?.().catch(() => undefined)
    if (!map) return
    for (const [code, key] of map) if (allowed(code) && key.trim()) labels.set(code, key.toUpperCase())
    refresh()
  }
  void read()
  keyboard?.addEventListener?.('layoutchange', read)
  window.addEventListener('keydown', e => {
    if (e.metaKey || e.altKey || e.ctrlKey || e.shiftKey || !allowed(e.code) || !e.key.trim() || e.key.length !== 1) return
    if (capOf(e.code) === e.key.toUpperCase()) return
    labels.set(e.code, e.key.toUpperCase())
    refresh()
  }, true)
}
