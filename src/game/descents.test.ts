import { expect, test } from 'vitest'
import { gearEffects } from './gear'
import { DAYS } from '../site/fixture'
import type { Swimmer } from '../sim/types'
import { abilities, breathe, fresh } from '../sim/vitals'
import { createSwimmer } from '../sim/step'
import { BREATHE, Descent, LEAVE, SIGN, spotFor } from './descents'
import { createProfile } from './profile'

const at = { x: 0, z: 0 }
const body = (): Swimmer => ({ activity: 'freedive', mode: 'surface', position: { x: 1, y: 0, z: 0 }, vitals: fresh() }) as Swimmer
/** Goes on for some seconds at a depth and returns all that happened. */
function pass(d: Descent, s: Swimmer, seconds: number, depth: (t: number) => number) {
  const told: string[] = []
  for (let i = 0; i < seconds * 60; i++) {
    const m = depth(i / 60)
    s.mode = m > 0.3 ? 'underwater' : 'surface'
    const turn = d.tick(s, m)
    if (turn) told.push(turn)
  }
  return told
}

test('a dive to the plate and back with the sign in time earns a white card', () => {
  const d = new Descent(at, 10), s = body()
  expect(pass(d, s, BREATHE + 0.1, () => 0)).toEqual(['go'])
  expect(d.reading(0).countdown).toBe(0)
  expect(pass(d, s, 24, (t) => Math.max(0, 10 - Math.abs(t - 11)))).toEqual(['away', 'tag', 'up'])
  expect(d.seconds).toBeGreaterThan(18)
  expect(d.seconds).toBeLessThan(21)
  expect(d.left).toBeGreaterThan(0)
  expect(d.sign()).toBe(true)
  expect(pass(d, s, 4, () => 0)).toEqual(['white'])
  expect(d.fault).toBeUndefined()
})

test('a dive is not clean without the plate, without the sign, or with the head under again', () => {
  const dive = (depth: number) => {
    const d = new Descent(at, 10), s = body()
    pass(d, s, BREATHE + 0.1, () => 0)
    pass(d, s, 2 * depth + 1, (t) => Math.max(0, depth - Math.abs(t - depth)))
    return { d, s }
  }
  const early = dive(6)
  early.d.sign()
  expect(pass(early.d, early.s, 4, () => 0)).toEqual(['short'])
  const silent = dive(10)
  expect(pass(silent.d, silent.s, SIGN + 1, () => 0)).toEqual(['red'])
  expect(silent.d.fault).toBe('silent')
  const dipped = dive(10)
  expect(pass(dipped.d, dipped.s, 1, () => 1.5)).toEqual(['red'])
  expect(dipped.d.fault).toBe('dipped')
  const out = dive(10)
  out.s.vitals!.out = { at: 0, by: 'breath' }
  expect(pass(out.d, out.s, 1, () => 0)).toEqual(['red'])
})

test('nobody has to dive, and swimming off ends it', () => {
  const late = new Descent(at, 10)
  expect(pass(late, body(), BREATHE + LEAVE + 1, () => 0)).toEqual(['go', 'late'])
  const gone = body()
  gone.position.x = 20
  expect(pass(new Descent(at, 10), gone, 0.1, () => 0)).toEqual(['left'])
})

test('a breath is held from the end of the count until the head comes up', () => {
  const d = new Descent(at), s = body()
  expect(pass(d, s, BREATHE + 20, () => 0)).toEqual(['away'])
  d.lift()
  expect(d.seconds).toBeCloseTo(20, 0)
  d.sign()
  expect(pass(d, s, 4, () => 0)).toEqual(['white'])
})

test('a held breath runs down at the surface, and slower than one under way', () => {
  const { site, env } = DAYS[0]!
  const s = createSwimmer('me', site.info.entries[0]!, env)
  const v = (s.vitals = fresh())
  Object.assign(s, { mode: 'surface', prone: 1, effort: 0 })
  const { skills } = createProfile()
  const kit = gearEffects()
  abilities(s, v, skills, kit, 3, 0)
  const work = { depth: 0, fast: false, against: 0, treading: false }
  v.holding = true
  for (let i = 0; i < 20 * 60; i++) breathe(s, v, skills, kit, 3, i / 60, work)
  expect(v.air).toBeCloseTo(v.airFull - 20, 0)
  delete v.holding
  for (let i = 0; i < 20 * 60; i++) breathe(s, v, skills, kit, 3, i / 60, work)
  expect(v.air).toBe(v.airFull)
})

test('a line hangs free in open water that is deep enough', () => {
  for (const { site } of DAYS) for (const depth of [10, 30]) {
    const spot = spotFor(site, depth)
    if (!spot) continue
    expect(site.sea.level - site.terrain.heightAt(spot.x, spot.z), site.info.id).toBeGreaterThan(depth + 1.5)
  }
  expect(spotFor(DAYS.find((d) => d.info.id === 'hanauma-bay')!.site, 30)).toBeDefined()
  expect(spotFor(DAYS.find((d) => d.info.id === 'fifty-metre-pool')!.site, 10)).toBeUndefined()
})

test('switching to scuba ends a timed breath hold', () => {
  const d = new Descent(at), s = body()
  pass(d, s, BREATHE + 2, () => 0)
  s.activity = 'scuba'
  expect(d.tick(s, 0)).toBe('left')
})
