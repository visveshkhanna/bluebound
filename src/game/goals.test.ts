import { expect, test } from 'vitest'
import { AFLOAT, createSwimmer, within } from '../sim/step'
import { DAYS } from '../site/fixture'
import { advance, destination, goals, rewards, type Observation } from './goals'
import { createProfile } from './profile'
import { readProfile } from './store'
import { Race, distance, races, type Mark } from './races'
import { logDive, logRide, Swim } from './records'

const site = DAYS.find(d => d.info.id === 'hanauma-bay')!.site
function water(): Observation {
  const { info, sea, terrain } = site
  const swimmer = createSwimmer('me', info.entries[0]!, { sea, terrain, bounds: info.bounds })
  swimmer.mode = 'surface'
  return { info, swimmer, profile: createProfile(), cave: false }
}

test('wading through the shallow centre of Cable channel counts as finding the gap', () => {
  const goal = goals.find(g => g.id === 'gaps')!
  const o = water()
  const channel = destination(goal.steps[1]!, o.info)!
  Object.assign(o.swimmer.position, { x: channel.x, z: channel.z })
  o.swimmer.mode = 'wade'
  expect(advance(goal, 1 / 3, o)).toBe(2 / 3)
  o.swimmer.mode = 'walk'
  expect(advance(goal, 1 / 3, o)).toBe(1 / 3)
})

test('a meeting must follow the descent and a photo must contain the right species', () => {
  const goal = goals.find(g => g.id === 'trigger')!
  const o = water()
  expect(advance(goal, 0, { ...o, seen: 'trigger' })).toBe(0)
  o.swimmer.mode = 'underwater'
  Object.assign(o.swimmer.position, { x: -222, z: -238 })
  const seen = advance(goal, 0, o)
  expect(seen).toBeCloseTo(1 / 3)
  // One that was in view before the step began counts as well.
  expect(advance(goal, seen, { ...o, watching: (s) => s === 'trigger' })).toBeGreaterThan(seen)
  const ready = advance(goal, seen, { ...o, seen: 'trigger' })
  expect(ready).toBeCloseTo(2 / 3)
  expect(advance(goal, ready, { ...o, photo: ['convict'] })).toBe(ready)
  expect(advance(goal, ready, { ...o, photo: ['trigger'] })).toBe(1)
  expect(advance(goal, ready, { ...o, info: { ...o.info, id: 'waimea-bay' }, photo: ['trigger'] })).toBe(ready)
})

test('scuba counts in the log but not toward a freedive or a breath hold', () => {
  const o = water()
  const p = o.profile
  const d = { at: 1, site: site.info.id, depth: 22, seconds: 800 }
  logDive(p, { ...d, activity: 'scuba' })
  logDive(p, { ...d, activity: 'freedive', depth: 6, seconds: 18, at: 2 })
  expect(p.dives?.[0]?.seconds).toBe(18)
  expect(p.records.duration?.value).toBe(800)
  expect(p.records.breath?.value).toBe(18)
  expect(p.records.freedive?.value).toBe(6)
  expect(advance(goals.find(g => g.id === 'blue')!, 0, o)).toBeCloseTo(0.6)
  logRide(p, { seconds: 4, metres: 31, topSpeed: 9, waveHeight: 2 }, site.info.id, 100)
  expect(advance(goals.find(g => g.id === 'ride')!, 0, o)).toBe(1)
  expect(rewards.every(r => goals.some(g => g.id === r.unlock))).toBe(true)
})

test('a rest ends the continuous swim, and a drone drop adds no distance', () => {
  const { profile, swimmer: s } = water()
  const swim = new Swim()
  s.effort = 1
  const tick = () => swim.tick(s, profile.totals)
  tick()
  for (let i = 0; i < 100; i++) { s.position.x += 0.03; tick() }
  expect(profile.totals.metres).toBeCloseTo(3)
  s.effort = 0
  for (let i = 0; i < 65; i++) tick()
  expect(tick()).toBe(0)
  s.effort = 1
  s.position.x += 150
  expect(tick()).toBe(0)
  expect(profile.totals.metres).toBeCloseTo(3)
})

test('a race needs a countdown, turn and return, without skipping water', () => {
  const { swimmer: s } = water()
  const course = races[site.info.id]![0]!
  const race = new Race(course, 35)
  Object.assign(s.position, course.marks[0])
  expect(race.reading(s.position).countdown).toBe(3)
  for (let i = 0; i <= 180; i++) expect(race.tick(s)).toBeUndefined()
  const swim = (dz: number) => {
    for (let i = 0; i < 1000; i++) {
      s.position.z += dz
      const result = race.tick(s)
      if (result) return result
    }
  }
  expect(swim(0.03)).toBe('split')
  expect(race.reading(s.position)).toMatchObject({ countdown: 0, next: 'Finish' })
  expect(race.reading(s.position).lead).toBeGreaterThan(0)
  expect(swim(-0.03)).toBe('finish')
  expect(race.splits).toHaveLength(2)
  const skip = new Race(course)
  Object.assign(s.position, course.marks[1])
  expect(skip.tick(s)).toBe('cancel')
})

for (const [id, courses] of Object.entries(races)) {
  test(id + ' has swimmable routes and reachable waypoints', () => {
    const { info, terrain } = DAYS.find(d => d.info.id === id)!.site
    for (const course of courses) {
      if (!course.walls) continue
      const start = course.marks[0]!
      expect(-terrain.heightAt(start.x, start.z)).toBeGreaterThan(AFLOAT * 1.8)
    }
    for (const { id: entry } of info.entries) {
      const visit = { site: id, entry, activity: 'swim' }
      expect(readProfile({ version: 1, visit }).visit).toEqual(visit)
    }
    function check(name: string, marks: Mark[], limit: number) {
      for (const [i, to] of marks.slice(1).entries()) {
        const from = marks[i]!
        const n = Math.ceil(distance(from, to))
        let high = -Infinity
        for (let j = 0; j <= n; j++) {
          const x = from.x + (to.x - from.x) * j / n, z = from.z + (to.z - from.z) * j / n
          high = Math.max(high, terrain.heightAt(x, z))
          if (within(info.bounds, x, z).x !== x) throw Error('Outside ' + name)
        }
        expect(high, name + ' leg ' + i).toBeLessThan(limit)
      }
    }
    expect(courses.find(c => c.id.endsWith('/sprint'))!.metres).toBe(200)
    for (const course of courses) check(course.name, course.marks, info.pool ? -1.3 : -1.65)
    for (const g of goals.filter(g => g.site === id)) {
      const marks: Mark[] = []
      for (const s of g.steps) {
        const to = destination(s, info)
        if (s.region) expect(to, s.region).toBeDefined()
        if (!to) continue
        // Somewhere to climb to, and not to swim to.
        if (g.id === 'platform' || g.id === 'colony' || g.id === 'stove') continue
        expect(within(info.bounds, to.x, to.z).x).toBe(to.x)
        // A deep cave lies under dry land.
        expect(terrain.deep?.caves?.section(to.x, to.z)?.floor ?? terrain.heightAt(to.x, to.z), s.text).toBeLessThan(0)
        marks.push(to)
      }
      if (g.id === 'circle' || g.id === 'trail') check(g.name, marks, -0.9)
    }
  })
}

test('visiting Whale waters by swimming does not count as taking the boat there', () => {
  const o = water()
  o.info = DAYS.find(d => d.info.id === 'waimea-bay')!.info
  const goal = goals.find(g => g.id === 'song')!
  Object.assign(o.swimmer.position, destination(goal.steps[1]!, o.info))
  expect(advance(goal, 1 / 3, o)).toBe(1 / 3)
  o.swimmer.passage = { phase: 'helm' } as NonNullable<typeof o.swimmer.passage>
  expect(advance(goal, 1 / 3, o)).toBe(2 / 3)
})

test('Warm hands points to the refuge but also accepts warming up on the boat', () => {
  const o = water()
  o.info = DAYS.find(d => d.info.id === 'neko-harbour')!.info
  const goal = goals.find(g => g.id === 'stove')!
  const refuge = destination(goal.steps[1]!, o.info)!
  Object.assign(o.swimmer.position, { x: 20, z: -120 })
  o.swimmer.passage = { phase: 'helm' } as NonNullable<typeof o.swimmer.passage>
  expect(advance(goal, 0.5, o)).toBe(0.5)
  expect(advance(goal, 0.5, { ...o, polar: 'warmed' })).toBe(1)
  delete o.swimmer.passage
  Object.assign(o.swimmer.position, refuge)
  expect(advance(goal, 0.5, { ...o, polar: 'warmed' })).toBe(1)
})
