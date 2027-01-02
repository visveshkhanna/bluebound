export const defaults = {
  forward: 'KeyW', left: 'KeyA', back: 'KeyS', right: 'KeyD', fast: 'ShiftLeft',
  rise: 'Space', dive: 'KeyC', stroke: 'KeyQ', activity: 'KeyZ', camera: 'KeyV',
  drone: 'KeyF', boat: 'KeyG', call: 'KeyR', skip: 'KeyK', earlier: 'KeyJ', later: 'KeyL', torch: 'KeyT',
  use: 'KeyE', recorder: 'KeyO',
  photo: 'KeyP', notebook: 'KeyN',
  inspect: 'KeyX', gear: 'KeyB', goals: 'KeyM', defend: 'KeyH', care: 'KeyY', buddy: 'KeyU',
}
/** Held rather than pressed once. */
const HELD = ['forward', 'left', 'back', 'right', 'fast', 'rise', 'dive', 'boat'] as const
export type Binding = keyof typeof defaults
export const bindings = Object.keys(defaults) as Binding[]
export type Keys = typeof defaults
export type Press = Exclude<Binding, (typeof HELD)[number]>
export const pressed = (k: Binding): k is Press => !(HELD as readonly Binding[]).includes(k)
export const allowed = (code: string) => /^(Key[A-Z]|Digit[0-9]|Space|ShiftLeft|Arrow(Up|Down|Left|Right))$/.test(code)
export const physical = (code: string) => code === 'ShiftRight' ? 'ShiftLeft' : code

export function assign(keys: Keys, action: Binding, code: string): void {
  if (!allowed(code)) return
  const other = bindings.find(k => keys[k] === code)
  if (other) keys[other] = keys[action]
  keys[action] = code
}

const labels = new Map<string, string>()
export function nameOf(code: string): string {
  return labels.get(code) ?? (code === 'ShiftLeft' ? 'Shift' : code.replace(/^(Key|Digit)/, ''))
}

const hintKeys = new Map(bindings.map(k => [nameOf(defaults[k]), k]))

export function describe(keys: Keys, hint: string): string {
  return hint.split(' ').map(part => {
    const key = hintKeys.get(part)
    return key ? nameOf(keys[key]) : part
  }).join(' ')
}

export function watchLayout(refresh: () => void): void {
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
    if (nameOf(e.code) === e.key.toUpperCase()) return
    labels.set(e.code, e.key.toUpperCase())
    refresh()
  }, true)
}
