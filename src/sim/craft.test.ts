import { beforeAll, describe, expect, test } from 'vitest'
import { envOf, readSite } from '../site/fixture'
import { betweenCrafts, beach, copyCrew, createCraft, CRAFTS, HULLS, onHull, pointOf, takeCraft, within, type CraftKind } from './craft'
import { launchAt, launches, refusal } from './launch'
import { createSwimmer, createWorld, step } from './step'
import type { Intent } from './types'
import { windAt, windOf } from './wind'

const IDS = ['trunk-bay', 'hanauma-bay', 'waimea-bay', 'la-jolla', 'sand-harbor'] as const
type Id = typeof IDS[number]
const places = {} as Record<Id, { site: ReturnType<typeof readSite>; env: ReturnType<typeof envOf> }>
beforeAll(() => {
  for (const id of IDS) {
    const site = readSite(id)
    places[id] = { site, env: envOf(site) }
  }
}, 240_000)

/** Deep, quiet water. */
const OPEN = { x: -350, z: 0 }
const RAD = Math.PI / 180
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const still: Intent = { forward: 0, strafe: 0, vertical: 0, yaw: 0, pitch: 0, fast: false, stroke: 'freestyle', activity: 'swim' }

function afloat(kind: CraftKind, { id = 'trunk-bay' as Id, at = OPEN, yaw = 0, demand = 3, skill = 0, byHand = false, rain = 0, seated = true } = {}) {
  const { site, env } = places[id]
  const world = createWorld()
  world.wind = windOf(site.info.sea, rain, rain)
  const s = (world.swimmers.a = createSwimmer('a', site.info.entries[0]!, env))
  const c = createCraft(kind, at.x, at.z, yaw)
  world.crafts = [c]
  if (seated) takeCraft(world, s, 0, env, { demand, skill, byHand, seated })
  const run = (seconds: number, input: Partial<Intent> = {}, each?: () => void) => {
    for (let n = Math.round(seconds * 60); n > 0; n--) {
      step(world, { a: { ...still, ...input } }, env)
      each?.()
    }
  }
  const speed = () => Math.hypot(c.vx, c.vz)
  return { world, s, c, env, run, speed, ahead: () => -c.vx * Math.sin(c.yaw) - c.vz * Math.cos(c.yaw) }
}
/** A heading so many degrees off the wind, which then comes from the right. */
const off = (degrees: number, id: Id = 'trunk-bay') => {
  const w = windOf(places[id].site.info.sea)
  return Math.atan2(w.x, w.z) + degrees * RAD
}

describe('the wind', () => {
  test('blows the way that the short waves run, harder in bad weather, and comes in gusts', () => {
    const { chop } = places['trunk-bay'].site.info.sea
    const clear = windOf({ chop }), rain = windOf({ chop }, 1, 1)
    expect(clear.x).toBeLessThan(0)
    expect(clear.z).toBeGreaterThan(0)
    expect(rain.speed).toBeGreaterThan(clear.speed * 1.2)
    const speeds = Array.from({ length: 200 }, (_, i) => {
      const { x, z } = windAt(clear, 0, 0, i * 3, { x: 0, z: 0 })
      return Math.hypot(x, z)
    })
    expect(Math.max(...speeds)).toBeGreaterThan(clear.speed * 1.12)
    expect(Math.min(...speeds)).toBeLessThan(clear.speed * 0.9)
    expect(Math.min(...speeds)).toBeGreaterThan(clear.speed * 0.6)
  })

  test('still blows a little where there are no waves to tell', () => {
    expect(windOf({ chop: [] as never }).speed).toBeGreaterThan(2)
  })
})

describe.each(['kayak', 'paddleboard'] as const)('a %s', (kind) => {
  test('is paddled on both sides, glides on, and comes to rest', () => {
    const a = afloat(kind)
    const sides = new Set<number>()
    a.run(14, { forward: 1 }, () => a.s.crew!.blade !== 'rest' && sides.add(a.s.crew!.side))
    const easy = a.ahead()
    expect(sides.size).toBe(2)
    expect(easy).toBeGreaterThan(1)
    expect(easy).toBeLessThan(1.8)
    expect(Math.abs(a.c.yaw)).toBeLessThan(0.25)
    a.run(8, { forward: 1, fast: true })
    const fast = a.ahead()
    expect(fast).toBeGreaterThan(easy * 1.15)
    expect(fast).toBeLessThan(2.7)
    a.run(2)
    expect(a.ahead()).toBeGreaterThan(0.35 * fast)
    a.run(25)
    expect(a.speed()).toBeLessThan(0.45)
  })

  test('turns to the side that is asked for, on the spot and under way', () => {
    for (const forward of [0, 1]) {
      const right = afloat(kind)
      right.run(3, { forward, strafe: 1 })
      expect(right.c.yaw).toBeLessThan(-0.5)
      const left = afloat(kind)
      left.run(3, { forward, strafe: -1 })
      expect(left.c.yaw).toBeGreaterThan(0.5)
    }
  })

  test('goes backwards when asked', () => {
    const a = afloat(kind)
    a.run(5, { forward: -1 })
    expect(a.ahead()).toBeLessThan(-0.4)
  })

  test('worked by hand, a stroke on one side turns it to the other', () => {
    const a = afloat(kind, { byHand: true })
    a.run(3, { strafe: -1 })
    expect(a.s.crew!.side).toBe(-1)
    expect(a.c.yaw).toBeLessThan(-0.3)
  })

  test('is the same on every run', () => {
    const go = () => {
      const a = afloat(kind)
      a.run(6, { forward: 1, strafe: 0.4 })
      return { c: a.c, s: a.s }
    }
    expect(go()).toEqual(go())
  })
})

describe('a dinghy', () => {
  test('sails fastest across the wind, and not at all straight into it', () => {
    const at = (degrees: number) => {
      const a = afloat('sail', { yaw: off(degrees) })
      a.run(16, { forward: 1 })
      return a.ahead()
    }
    const [into, close, beam, run] = [0, 50, 100, 178].map(at) as [number, number, number, number]
    expect(into).toBeLessThan(0.8)
    expect(close).toBeGreaterThan(1.5)
    expect(beam).toBeGreaterThan(close)
    expect(beam).toBeGreaterThan(run)
    expect(beam).toBeGreaterThan(2.2)
  })

  test('works its way to windward by tacking', () => {
    const a = afloat('sail', { yaw: off(52) })
    const w = a.world.wind!
    const upwind = () => -(a.c.x * w.x + a.c.z * w.z)
    const from = upwind()
    a.run(15, { forward: 1 })
    expect(a.c.boom).toBeGreaterThan(0)
    let turning = 0
    while (wrap(a.c.yaw - off(-50)) > 0 && turning < 8) {
      a.run(0.1, { forward: 1, strafe: 1 })
      turning += 0.1
    }
    expect(turning).toBeLessThan(5)
    a.run(15, { forward: 1 })
    expect(a.c.boom).toBeLessThan(0)
    expect(a.s.crew!.tack).toBeLessThan(-0.5)
    expect(upwind() - from).toBeGreaterThan(22)
  })

  test('swings its boom across with a bang when it gybes', () => {
    const a = afloat('sail', { yaw: off(155) })
    a.run(10, { forward: 1 })
    a.run(1.3, { forward: 1, strafe: -1 })
    a.run(2, { forward: 1 })
    expect(a.c.gybed).toBeGreaterThan(9)
    expect(a.c.boom).toBeLessThan(-0.6)
  })

  test('lets its sail flap until it is asked to go, and stops again', () => {
    const a = afloat('sail', { yaw: off(90) })
    a.run(6)
    expect(a.c.luff).toBeGreaterThan(0.5)
    expect(a.ahead()).toBeLessThan(0.7)
    a.run(8, { forward: 1 })
    a.run(4)
    expect(a.c.luff).toBeLessThan(0.3)
    expect(a.ahead()).toBeGreaterThan(1.8)
    a.run(1, { forward: -1 })
    a.run(9)
    expect(a.ahead()).toBeLessThan(0.9)
  })

  test('goes over when the sheet is kept in and nobody leans out, and can be righted', () => {
    const a = afloat('sail', { id: 'hanauma-bay', at: { x: 100, z: 200 }, yaw: off(85, 'hanauma-bay'), byHand: true, rain: 1 })
    a.run(20, { forward: 1 })
    expect(a.c.over).not.toBe(0)
    expect(a.s.crew).toBeUndefined()
    a.run(3)
    expect(Math.abs(a.c.roll)).toBeGreaterThan(1)
    Object.assign(a.s.position, onHull(a.c, 1, 0), { y: -0.2 })
    expect(within(a.world, a.s)).toBe(0)
    takeCraft(a.world, a.s, 0, a.env)
    a.run(8)
    expect(a.s.crew?.phase).toBe('ride')
    expect(Math.abs(a.c.roll)).toBeLessThan(0.4)
  })

  test('never goes over for those who want it easy', () => {
    const a = afloat('sail', { id: 'hanauma-bay', at: { x: 100, z: 200 }, yaw: off(85, 'hanauma-bay'), byHand: true, rain: 1, demand: 2 })
    a.run(20, { forward: 1 })
    expect(a.s.crew?.phase).toBe('ride')
  })

  test('tells how it meets the wind', () => {
    const at = (d: number) => pointOf(afloat('sail', { yaw: off(d) }).world, createCraft('sail', OPEN.x, OPEN.z, off(d)))
    expect(at(0).name).toBe('Into the wind')
    expect(at(95).name).toBe('Beam reach')
    expect(at(95).from).toBeGreaterThan(0)
    expect(at(-95).from).toBeLessThan(0)
    expect(at(175).name).toBe('Running')
  })
})

describe('the sea', () => {
  test('carries a kayak in on a wave, faster than it can be paddled', () => {
    const { env, site } = places['waimea-bay']
    const line = site.info.sea.break!
    const way = Math.atan2(-Math.sin(line.heading * RAD), Math.cos(line.heading * RAD))
    const a = afloat('kayak', { id: 'waimea-bay', at: { x: line.from[0] - 12, z: line.from[1] + 30 }, yaw: way, demand: 1 })
    let fastest = 0, least = 9
    a.run(40, { forward: 1, fast: true }, () => {
      fastest = Math.max(fastest, a.ahead())
      least = Math.min(least, -env.terrain.heightAt(a.c.x, a.c.z))
    })
    expect(fastest).toBeGreaterThan(3.5)
    expect(least).toBeLessThan(0.6)
  })

  test('turns over a kayak that lies side on to breaking waves, but not for those who want it easy', () => {
    const line = places['waimea-bay'].site.info.sea.break!
    const yaw = Math.atan2(-Math.sin(line.heading * RAD), Math.cos(line.heading * RAD)) + Math.PI / 2
    const lie = (demand: number) => {
      const a = afloat('kayak', { id: 'waimea-bay', at: { x: line.from[0] + 30, z: line.from[1] + 100 }, yaw, demand })
      let over = false
      a.run(40, {}, () => (over ||= !!a.c.over))
      return over
    }
    expect(lie(5)).toBe(true)
    expect(lie(1)).toBe(false)
  })

  test('shakes someone who stands more than someone who kneels', () => {
    const shaken = (kneels: boolean) => {
      const a = afloat('paddleboard', { id: 'hanauma-bay', at: { x: 100, z: 200 }, yaw: 1.2, demand: 3 })
      let most = 0
      a.run(3, { vertical: kneels ? -1 : 1 })
      a.run(25, { forward: 1, vertical: kneels ? -1 : 0 }, () => (most = Math.max(most, Math.abs(a.s.crew?.wobble ?? 1))))
      return most
    }
    expect(shaken(true)).toBeLessThan(0.6 * shaken(false))
  })

  test('carries away what nobody holds, unless it lies at anchor', () => {
    const drift = (anchored: boolean) => {
      const a = afloat('kayak', { id: 'trunk-bay', at: { x: -250, z: 120 } })
      a.run(1, { anchor: anchored })
      a.run(0.1, { board: true })
      const { x, z } = a.c
      a.run(150)
      expect(a.s.crew).toBeUndefined()
      return Math.hypot(a.c.x - x, a.c.z - z)
    }
    const loose = drift(false), held = drift(true)
    expect(loose).toBeGreaterThan(12)
    expect(held).toBeLessThan(loose)
    expect(held).toBeLessThan(18)
  })
})

describe('getting on and off', () => {
  test.each(CRAFTS)('a %s is dragged in from the sand, and back up it', (kind) => {
    const a = afloat(kind, { seated: false })
    const spot = launches(a.env, places['trunk-bay'].site.info.entries[1]!, 1)[0]!
    beach(a.c, a.env, spot.x, spot.z, spot.yaw)
    Object.assign(a.s.position, { ...onHull(a.c, 1, 0), y: a.c.y })
    expect(within(a.world, a.s)).toBe(0)
    takeCraft(a.world, a.s, 0, a.env)
    const seen = new Set<string>()
    a.run(16, {}, () => seen.add(a.s.crew!.phase))
    expect([...seen]).toEqual(['haul', 'mount', 'ride'])
    expect(a.c.ashore).toBe(false)
    const shore = spot.yaw + Math.PI
    let n = 0
    while (-a.env.terrain.heightAt(a.c.x, a.c.z) > 0.6 && n++ < 400) {
      a.run(0.1, { forward: 1, strafe: Math.max(-1, Math.min(1, 2 * wrap(a.c.yaw - shore))) })
    }
    a.run(0.1, { board: true })
    a.run(14)
    expect(a.s.crew).toBeUndefined()
    expect(a.c.ashore).toBe(true)
    expect(a.env.terrain.heightAt(a.c.x, a.c.z)).toBeGreaterThan(0.2)
    expect(a.s.grounded).toBe(true)
  }, 20_000)

  test('at anchor in the shallows, one steps off instead of dragging it home', () => {
    const { site } = places['trunk-bay']
    const spot = launches(places['trunk-bay'].env, site.info.entries[1]!, 1)[0]!
    let far = 0
    const at = () => ({ x: spot.x - Math.sin(spot.yaw) * far, z: spot.z - Math.cos(spot.yaw) * far })
    while (site.terrain.heightAt(at().x, at().z) > -0.65) far += 0.2
    const a = afloat('kayak', { at: at() })
    a.run(0.1, { anchor: true })
    a.run(0.1, { board: true })
    a.run(2)
    expect(a.s.crew).toBeUndefined()
    expect(a.c.ashore).toBe(false)
    expect(a.c.anchor).toBeDefined()
  })

  test('someone who steps off is a swimmer beside it, and can get on again', () => {
    const a = afloat('kayak')
    a.run(0.1, { board: true })
    a.run(2.5)
    expect(a.s.crew).toBeUndefined()
    expect(a.c.rider).toBeUndefined()
    expect(a.s.mode).toBe('surface')
    expect(Math.abs(a.s.position.y)).toBeLessThan(0.6)
    expect(within(a.world, a.s)).toBe(0)
    takeCraft(a.world, a.s, 0, a.env)
    a.run(3)
    expect(a.s.crew?.phase).toBe('ride')
    expect(a.s.position.y).toBeGreaterThan(a.c.y)
  })

  test('the anchor reaches the bottom only where it is shallow enough', () => {
    const a = afloat('kayak')
    a.run(0.1, { anchor: true })
    a.run(0.1)
    expect(!!a.c.anchor).toBe(-a.env.terrain.heightAt(a.c.x, a.c.z) < 22)
    const deep = afloat('kayak', { id: 'la-jolla', at: { x: -350, z: -900 } })
    deep.run(0.1, { anchor: true })
    expect(deep.c.anchor).toBeUndefined()
  })

  test('a hull is solid to a swimmer', () => {
    const a = afloat('kayak', { seated: false })
    Object.assign(a.s, { mode: 'surface', prone: 1 })
    Object.assign(a.s.position, onHull(a.c, 0.1, 0), { y: -0.17 })
    a.run(1.2)
    const d = Math.hypot(a.s.position.x - a.c.x, a.s.position.z - a.c.z)
    expect(d).toBeGreaterThan(HULLS.kayak.beam / 2)
  })
})

describe('launching', () => {
  test.each(IDS)('%s has dry sand to launch all three from, near every entry or the next one', (id) => {
    const { env, site } = places[id]
    for (const entry of site.info.entries) {
      const found = launchAt(env, site.info.entries, entry, 3)!
      expect(found.spots).toHaveLength(3)
      for (const { x, z } of found.spots) expect(env.terrain.heightAt(x, z)).toBeGreaterThan(0.3)
    }
  })

  test.each(IDS)('at %s it takes little over twenty seconds at most to be under way', (id) => {
    const { env, site } = places[id]
    for (const entry of site.info.entries) CRAFTS.forEach((kind, i) => {
      const spot = launchAt(env, site.info.entries, entry, 3)!.spots[i]!
      const a = afloat(kind, { seated: false, id })
      beach(a.c, a.env, spot.x, spot.z, spot.yaw)
      Object.assign(a.s.position, { ...onHull(a.c, 1, 0), y: a.c.y })
      takeCraft(a.world, a.s, 0, a.env)
      let seconds = 0
      while (a.s.crew?.phase !== 'ride' && seconds < 60) { a.run(0.5); seconds += 0.5 }
      expect(seconds, kind + ' at ' + entry.name).toBeLessThanOrEqual(22)
    })
  }, 60_000)

  test('is refused with a reason where the water is too small', () => {
    const pool = { water: [[0, 0], [25, 0], [25, 12], [0, 12]] as [number, number][], soften: 1, maxLandHeight: 2 }
    for (const kind of CRAFTS) expect(refusal({ bounds: pool }, kind)).toMatch(/too little room/)
    for (const id of IDS) for (const kind of CRAFTS) expect(refusal(places[id].env, kind)).toBe('')
    const { bounds } = envOf(readSite('fifty-metre-pool'))
    for (const kind of CRAFTS) expect(refusal({ bounds }, kind)).toMatch(/too little room/)
  })
})

test('a craft is drawn between two steps', () => {
  const a = createCraft('kayak', 0, 0, 3.1), b = createCraft('kayak', 1, 0, -3.1), out = createCraft('kayak', 0, 0, 0)
  betweenCrafts(a, b, 0.5, out)
  expect(out.x).toBe(0.5)
  expect(Math.abs(out.yaw)).toBeGreaterThan(3)
  const crew = afloat('kayak').s.crew!
  const copy = copyCrew(crew)
  expect(copy).toEqual(crew)
  expect(copy.from).not.toBe(crew.from)
})
