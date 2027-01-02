import { describe, expect, test } from 'vitest'
import { envOf, readSite } from '../site/fixture'
import { Caving } from './cavern'
import { logDive, newDive, paced } from './scuba'
import { createSwimmer, createWorld, layer, step } from './step'
import { TICK, type Intent } from './types'
import { fresh } from './vitals'

const site = readSite('ginnie-springs')
const env = envOf(site)
const { info, terrain } = site
const river = env.sea.river!
const caves = terrain.deep!.caves!
const { hypot, atan2 } = Math

function someone(x: number, y: number, z: number, activity: Intent['activity'] = 'swim') {
  const world = createWorld()
  const s = createSwimmer('a', info.entries[0]!, env)
  world.swimmers.a = s
  Object.assign(s.position, { x, y, z })
  const wet = y < -0.1
  Object.assign(s, { prone: Number(wet), grounded: !wet, mode: y < -0.5 ? 'underwater' : wet ? 'surface' : 'walk' })
  const input: Intent = { forward: 0, strafe: 0, vertical: 0, yaw: s.yaw, pitch: 0, fast: false, stroke: 'freestyle', activity }
  const head = (tx: number, tz: number) => (input.yaw = atan2(s.position.x - tx, s.position.z - tz))
  return { world, s, p: s.position, input, head, tick: (i = input) => step(world, { a: i }, env) }
}

describe('the current', () => {
  test('carries a floater down the river from the landing to past the Long bend without running aground', () => {
    const { p, tick } = someone(300, -0.17, 110)
    let brown = 0
    for (let i = 0; i < 60 * 60 * 40 && p.x > -20; i++) {
      tick()
      brown = Math.max(brown, river.brownAt(p.x, p.z))
    }
    expect(p.x).toBeLessThanOrEqual(-20)
    expect(brown).toBeGreaterThan(0.8)
  })

  test('is slower by the bottom than at the surface, and hardly moves behind a log', () => {
    const speed = (x: number, y: number, z: number) => {
      const out = { x: 0, z: 0 }
      river.add(x, y, z, terrain.heightAt(x, z), out)
      return hypot(out.x, out.z)
    }
    const ground = terrain.heightAt(20, -112)
    expect(speed(20, ground + 0.15, -112)).toBeLessThan(0.75 * speed(20, -0.2, -112))
    const fastest = Math.max(...Array.from({ length: 40 }, (_, i) => speed(20, -0.2, -135 + i)))
    expect(fastest).toBeGreaterThan(0.3)
    expect(fastest).toBeLessThan(1)
  })

  test('can be swum against', () => {
    const { p, tick, input, head } = someone(20, -0.17, -112)
    input.fast = true
    for (let i = 0; i < 60 * 40; i++) {
      head(60, -108)
      input.forward = 1
      tick()
    }
    expect(p.x).toBeGreaterThan(30)
  })
})

test.each(info.entries)('from $name one can walk in, swim, and walk out again', (entry) => {
  const { s, p, input, head, tick } = someone(entry.x, terrain.heightAt(entry.x, entry.z), entry.z)
  input.forward = 1
  let swam = false
  for (let i = 0; i < 60 * 90 && !swam; i++) {
    head(...entry.facing)
    tick()
    swam = s.mode === 'surface'
  }
  expect(swam).toBe(true)
  for (let i = 0; i < 60 * 120 && hypot(p.x - entry.x, p.z - entry.z) > 1; i++) {
    head(entry.x, entry.z)
    tick()
  }
  expect(hypot(p.x - entry.x, p.z - entry.z)).toBeLessThanOrEqual(1)
  expect(s.mode).toBe('walk')
})

describe('the caves', () => {
  const ends = caves.lines.map((line, n) => ({ n, end: line.at(-1)!.along }))

  /** Swims from open water to `to` metres along a line. */
  function enter(n: number, to: number, activity: Intent['activity'] = 'scuba') {
    const first = caves.spot(n, 0)
    const all = someone(first.x, first.floor + 1.2, first.z, activity)
    const { s, p, input, head, tick } = all
    s.vitals = { ...fresh(), ...(activity === 'scuba' && { tank: 1 }) }
    input.forward = 1
    input.fast = true
    const inside = () => (caves.holds(p.x, p.y, p.z) ? caves.section(p.x, p.z) : undefined)
    for (let i = 0; i < 60 * 600 && (inside()?.along ?? 0) < to; i++) {
      const spot = caves.spot(n, Math.min(caves.lines[n]!.at(-1)!.along, (inside()?.along ?? 0) + 2))
      head(spot.x, spot.z)
      input.pitch = atan2(spot.floor + 0.45 * (spot.roof - spot.floor) - p.y, 2)
      tick()
      const at = layer(env, p).terrain
      if (p.y < at.heightAt(p.x, p.z) - 1e-6) throw Error('Below the floor')
    }
    return { ...all, inside }
  }

  test.each(ends)('cave $n can be swum to its end, and not straight up from there', ({ n, end }) => {
    const { p, input, inside, tick } = enter(n, end - 2)
    expect(inside()!.along).toBeGreaterThanOrEqual(end - 2)
    Object.assign(input, { forward: 0, vertical: 1 })
    for (let i = 0; i < 60 * 20; i++) tick()
    expect(caves.holds(p.x, p.y, p.z)).toBe(true)
    expect(p.y).toBeLessThan(-4)
  })

  test('people on the ground and in the water above do not notice them', () => {
    const { p, tick } = someone(-140, terrain.heightAt(-140, -31), -31)
    for (let i = 0; i < 60; i++) tick()
    expect(p.y).toBeCloseTo(terrain.heightAt(p.x, p.z), 1)
    expect(terrain.roofAt(159, 120)).toBe(Infinity)
  })

  test.each(ends)('whoever runs short of air in cave $n is led out and up, still breathing', ({ n, end }) => {
    const { s, p, input, tick } = enter(n, end * 0.8)
    const caving = new Caving(caves)
    const news: string[] = []
    const log = newDive()
    input.forward = 0
    s.vitals!.tank = 0.9
    let n0 = 0
    for (; n0 < 60 * 400 && !news.includes('out'); n0++) {
      if (n0 === 30) s.vitals!.tank = 0.06
      tick(caving.steer(s, input))
      const what = caving.step(s, true, 3, 0, 0)
      if (what) news.push(what)
      logDive(log, s, 0, false, 5)
      if (caving.led) paced(log)
      expect(log.ill).toBe(false)
    }
    expect(news.filter((w) => w !== 'sign')).toEqual(['in', 'led', 'rising', 'out'])
    expect(s.mode).not.toBe('underwater')
    expect(terrain.roofAt(p.x, p.z)).toBe(Infinity)
    expect(n0 * TICK).toBeLessThan(300)
  })

  test('the turn comes when a third of the air is gone, and someone without a tank is turned back by the sign', () => {
    const { s } = enter(1, caves.mouths[1]! + 4)
    const caving = new Caving(caves)
    s.vitals!.tank = 0.9
    expect(caving.step(s, true, 3, 0, 0)).toBe('in')
    expect(caving.turnAt).toBeCloseTo(0.6)
    s.vitals!.tank = 0.59
    expect(caving.step(s, true, 3, 0, 0)).toBe('turn')
    expect(caving.step(s, true, 3, 0, 0)).toBeUndefined()

    const deep = enter(1, caves.signs[1]! + 9, 'freedive')
    const free = new Caving(caves)
    deep.s.vitals!.airFull = deep.s.vitals!.air = 400
    free.step(deep.s, false, 3, 0, 0)
    expect(free.step(deep.s, false, 3, 0, 0)).toBe('led')
    expect(new Caving(caves).step(deep.s, false, 1, 0, 0)).toBe('in')
  })

  test('kicking along the floor lifts silt, a frog kick hardly does, and the flow clears it', () => {
    const stir = (stroke: Intent['stroke'], flow: number) => {
      const { s } = enter(0, 25)
      const caving = new Caving(caves)
      const at = caves.section(s.position.x, s.position.z)!
      s.position.y = at.floor + 0.3
      Object.assign(s, { stroke, effort: 1 })
      for (let i = 0; i < 600; i++) caving.step(s, true, 1, flow, 0)
      const most = caving.silt
      s.effort = 0
      for (let i = 0; i < 1200; i++) caving.step(s, true, 1, flow, 0)
      return { most, left: caving.silt }
    }
    const flutter = stir('freestyle', 0)
    expect(flutter.most).toBeGreaterThan(0.9)
    expect(flutter.left).toBeGreaterThan(0.5)
    expect(stir('breaststroke', 0).most).toBeLessThan(0.25)
    expect(stir('freestyle', 0.4).left).toBeLessThan(0.2)
  })
})
