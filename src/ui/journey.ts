import { pictureOf, PLACES, type Place } from '../site/places'
import { el } from './dom'

/** How long each picture stays, in milliseconds. */
export const STAY = 2800

/** Shows one thing after another in a random order, none again before all have been seen. */
export class Journey<T> {
  private left: T[] = []
  private last?: T
  private timer?: ReturnType<typeof setTimeout>
  private over = false

  /** `show` says once it is in sight, or fails if it cannot be had. */
  constructor(private readonly all: readonly T[], private readonly show: (one: T, going: () => boolean) => Promise<void>, private readonly random = Math.random) {}

  async start(): Promise<void> {
    let missing = 0
    while (!this.over && missing < this.all.length) {
      const next = this.next()
      try {
        await this.show(next, () => !this.over)
        missing = 0
      } catch {
        missing++
        continue
      }
      if (this.over || this.all.length < 2) return
      await new Promise<void>((done) => (this.timer = setTimeout(done, STAY)))
    }
  }

  stop(): void {
    this.over = true
    clearTimeout(this.timer)
  }

  private next(): T {
    if (!this.left.length) this.left = this.all.filter((a) => a !== this.last || this.all.length < 2)
    const [one] = this.left.splice(Math.floor(this.random() * this.left.length), 1)
    return (this.last = one!)
  }
}

/** Goes round the places by their pictures, and names each in `sight`. */
export const tour = (picture: (src: string, drifts: boolean) => void, sight: HTMLElement) => new Journey<Place>(PLACES, async (at, going) => {
  const src = pictureOf(at)!
  await Object.assign(new Image(), { src }).decode()
  if (!going()) return
  picture(src, true)
  sight.replaceChildren(el('strong', {}, at.name), at.region)
})
