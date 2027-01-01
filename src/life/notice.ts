/** An animal that might be in view. */
export interface Candidate {
  id: string
  x: number
  y: number
  z: number
  /** Length in metres. */
  size: number
}

/** Where a point falls in the picture, from -1 to 1 each way, and how many metres away it is. */
export interface Seen {
  u: number
  v: number
  away: number
}

export interface Glimpse extends Seen {
  id: string
  /** Share of a radian that the animal fills. */
  width: number
}

/** Radians an animal must fill to be told apart from its neighbours. */
const CLEAR = 0.042
const MARGIN = 0.86
/** Seconds in view before it counts. */
export const LINGER = 0.5
/** Metres of sight through air. */
const AIR = 160

/** Decides when an animal has been properly looked at, and not merely passed. */
export class Attention {
  private readonly held = new Map<string, number>()

  /** `murk` is how many metres a small fish shows through the water. */
  constructor(private readonly murk: number) {}

  /** The best view of each kind held long enough, widest first. */
  look(candidates: Iterable<Candidate>, seconds: number, eyeY: number, project: (c: Candidate) => Seen | undefined, open: (c: Candidate) => boolean): Glimpse[] {
    const best = new Map<string, Glimpse>()
    for (const c of candidates) {
      const at = project(c)
      if (!at || Math.abs(at.u) > MARGIN || Math.abs(at.v) > MARGIN) continue
      const width = c.size / Math.max(0.1, at.away)
      const wet = eyeY < 0 || c.y < -0.3
      // Ripples break up anything small seen from above the water.
      if (wet && eyeY > 0 && c.size < 0.8) continue
      if (width < CLEAR || at.away > (wet ? this.murk * (1 + c.size / 6) : AIR) || width <= (best.get(c.id)?.width ?? 0) || !open(c)) continue
      best.set(c.id, { ...at, id: c.id, width })
    }
    for (const id of this.held.keys()) if (!best.has(id)) this.held.delete(id)
    const seen: Glimpse[] = []
    for (const [id, glimpse] of best) {
      const held = (this.held.get(id) ?? 0) + seconds
      this.held.set(id, held)
      if (held >= LINGER) seen.push(glimpse)
    }
    return seen.sort((a, b) => b.width - a.width)
  }

  reset(): void {
    this.held.clear()
  }
}
