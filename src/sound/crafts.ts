import type { Craft, Crew } from '../sim/craft'
import { onHull } from '../sim/craft'
import type { World } from '../sim/types'
import { between, limit, type Mixer } from './mixer'

/** Nothing of a craft further off than this is heard, in metres. */
const HEARD = 55

interface Past {
  /** How far the stroke was, and whether there was one. */
  beat: number
  strokes: boolean
  over: number
  anchored: boolean
  ashore: boolean
  gybed: number
  /** World times of the next sounds of the hull, and of the sail. */
  hull: number
  sail: number
}

/** Share of a stroke with the blade in the water. */
const OUT = 0.62


/** Kayaks, paddleboards and dinghies. */
export class CraftSound {
  private readonly past: Past[] = []
  private told = 0

  constructor(private readonly m: Mixer) {}

  update(world: World, me: string, time: number, before: number, reset: boolean): void {
    const { crafts } = world
    if (!crafts) return
    for (let i = 0; i < crafts.length; i++) {
      const c = crafts[i]!
      const crew = c.rider ? world.swimmers[c.rider]?.crew : undefined
      const was = this.past[i]
      const now = (this.past[i] = was ?? { beat: 0, strokes: false, over: 0, anchored: false, ashore: true, gybed: -1, hull: 0, sail: 0 })
      if (was && !reset && this.m.distance(c) < HEARD) this.one(c, crew, was, c.rider === me, time, before, world.wind?.speed ?? 4)
      now.strokes = crew?.phase === 'ride' && crew.blade !== 'rest'
      now.beat = crew?.beat ?? 0
      now.over = c.over
      now.anchored = !!c.anchor
      now.ashore = c.ashore
      now.gybed = c.gybed ?? -1
      if (reset) now.hull = now.sail = 0
    }
  }

  private one(c: Craft, crew: Crew | undefined, was: Past, mine: boolean, time: number, before: number, wind: number): void {
    const { m } = this
    const speed = Math.hypot(c.vx, c.vz)
    const near = () => m.at(m.close, c, mine ? 60 : 9)
    if (c.splash && c.splash.time > before && c.splash.time <= time) m.splash(Math.min(1.9, c.splash.power / 2.6), near())
    if (c.over && !was.over && mine) m.caption('Capsized')
    if (!!c.anchor !== was.anchored && crew) this.anchor(c, mine)
    if ((c.gybed ?? -1) > was.gybed) this.slam(c, mine)
    if (crew?.phase === 'ride' && c.kind !== 'sail' && crew.blade !== 'rest') {
      if (!was.strokes || crew.beat < was.beat) this.dip(c, crew, mine)
      else if (was.beat < OUT && crew.beat >= OUT) this.drip(c, crew, mine)
    }

    if (time >= was.hull && (crew || speed > 0.5)) {
      const scrapes = crew && (crew.phase === 'haul' ? c.ashore && crew.elapsed > 0.8 : c.ashore && !was.ashore)
      if (scrapes) {
        was.hull = time + 0.19
        const to = near()
        m.rush(to, between(420, 720), 0.34, 0.34, 0, 0.3)
        m.rush(to, between(2100, 3400), 0.1, 0.3, 0.02, 0.3)
        if (mine) m.caption('Hull sliding over the sand')
      } else if (!c.ashore && speed > 0.35) {
        // Water running along the hull, and chuckling under a dinghy's bow.
        was.hull = time + between(0.16, 0.34)
        const to = near()
        const flow = limit(speed / 3.4)
        m.rush(to, between(620, 1100), flow * 0.2, 0.55, 0, 0.4)
        m.rush(to, between(2400, 3600), flow * flow * 0.14, 0.5, 0, 0.4)
        if (Math.random() < 0.3 + flow * 0.5) {
          const hz = between(190, 520)
          m.tone(to, hz, hz * between(1.25, 1.8), 0.02 + flow * 0.05, between(0.05, 0.12))
        }
      } else was.hull = time + 0.2
    }

    if (c.kind === 'sail' && time >= was.sail) {
      if (c.luff > 0.25 && !c.over && !c.ashore) {
        was.sail = time + between(0.1, 0.19) * (wind < 5 ? 1.3 : 1)
        const to = near()
        const hard = limit(c.luff * (0.3 + wind / 11))
        m.rush(to, between(170, 330), 0.6 * hard, 0.1, 0, 0.06, 0.7)
        m.rush(to, between(900, 2100), 0.2 * hard, 0.07, 0.01, 0.06)
        if (Math.random() < 0.12) m.tone(to, between(1500, 2100), 1480, 0.018, 0.16, 0.02, 0.02, 'triangle')
        if (mine && crew?.phase === 'ride' && c.luff > 0.5) m.caption('Sail flapping')
      } else {
        // The hum of a drawing sail.
        was.sail = time + 0.35
        if (!c.ashore && Math.abs(c.fill) > 0.3) m.rush(near(), between(210, 300), 0.1 * Math.abs(c.fill) * limit(wind / 8), 0.8, 0, 0.45, 1.6)
      }
    }
  }

  private beside(c: Craft, crew: Crew, mine: boolean) {
    const at = onHull(c, crew.side * (c.kind === 'kayak' ? 0.7 : 0.55), -0.6)
    return this.m.at(this.m.close, { ...at, y: c.y }, mine ? 60 : 9)
  }

  private dip(c: Craft, crew: Crew, mine: boolean): void {
    const { m } = this
    const to = this.beside(c, crew, mine)
    const hard = 0.5 + 0.5 * limit(crew.power)
    m.rush(to, 330, 0.3 * hard, 0.26, 0, 0.1)
    m.rush(to, 1500, 0.13 * hard, 0.3, 0.02, 0.2)
    m.rush(to, 620, 0.16 * hard, 0.7, 0.12, 0.4, 1.3)
    m.tone(to, between(210, 300), between(380, 520), 0.05 * hard, 0.1, 0.03)
    if (mine && m.context.currentTime > this.told) {
      this.told = m.context.currentTime + 40
      m.caption('Paddle dipping')
    }
  }

  /** Off the blade as it comes round. */
  private drip(c: Craft, crew: Crew, mine: boolean): void {
    const { m } = this
    const to = this.beside(c, crew, mine)
    m.rush(to, 2600, 0.05, 0.22, 0, 0.3)
    for (let i = 0; i < 4; i++) {
      const hz = between(1300, 2900)
      m.tone(to, hz, hz * 1.35, between(0.008, 0.02), 0.045, 0.1 + i * between(0.06, 0.14))
    }
  }

  private slam(c: Craft, mine: boolean): void {
    const { m } = this
    const to = m.at(m.close, { x: c.x, y: c.y + 1, z: c.z }, mine ? 60 : 12)
    m.tone(to, 148, 62, 0.4, 0.3, 0, 0.01)
    m.rush(to, 420, 0.6, 0.14, 0, 0.03)
    m.rush(to, 2300, 0.18, 0.1, 0.02, 0.05)
    m.tone(to, 1720, 1660, 0.03, 0.5, 0.05, 0.01, 'triangle')
    if (mine) m.caption('Boom swings across')
  }

  private anchor(c: Craft, mine: boolean): void {
    const { m } = this
    const to = m.at(m.close, c, mine ? 60 : 9)
    if (c.anchor) m.splash(0.55, to)
    else m.rush(to, 900, 0.12, 0.5, 0, 0.3)
    for (let i = 0; i < 9; i++) m.rush(to, between(1100, 1900), 0.06, 0.06, 0.1 + i * 0.07)
    if (mine) m.caption(c.anchor ? 'Anchor drops' : 'Anchor comes up')
  }
}
