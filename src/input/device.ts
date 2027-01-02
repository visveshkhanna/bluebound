/** What the player has in their hands at the moment, which decides the prompts and whether there are buttons on screen. */
export type Device = 'keys' | 'pad' | 'touch'
/** `mouse` plays with the pointer alone, `left` and `right` with one hand on whatever is in use. */
export type Hands = 'both' | 'left' | 'right' | 'mouse'

const matches = (query: string) => typeof matchMedia === 'function' && !!matchMedia(query)?.matches
/** A phone or a tablet: a finger is how it is usually pointed at. */
export const handheld = matches('(pointer: coarse)') && matches('(hover: none)')
/** A screen that fits in a pocket. */
export const phone = handheld && Math.min(screen.width, screen.height) < 600

let now: Device = handheld ? 'touch' : 'keys'
const listeners = new Set<() => void>()

export const device = {
  get now() { return now },
  /** Call for input that came from this kind of device. */
  use(next: Device): void {
    if (next === now) return
    now = next
    for (const told of listeners) told()
  },
  changed(listener: () => void): void {
    listeners.add(listener)
  },
}
