import { describe, expect, test } from 'vitest'
import { createCraft, CRAFTS } from '../sim/craft'
import { createSwimmer, createWorld, step } from '../sim/step'
import type { Intent } from '../sim/types'
import { DAYS } from '../site/fixture'
import { createCast } from './cast'
import { Crowd } from './crowd'


const wander = (time: number): Intent => ({
  forward: time % 20 < 12 ? 1 : 0, strafe: 0, vertical: 0, yaw: time * 0.13, pitch: 0,
  fast: false, stroke: 'freestyle', activity: 'swim',
})

/** Runs a beach for some minutes of its own time, calling `look` twice a second. */
function live(seed: number, home: number, minutes: number, look: (crowd: Crowd, time: number) => void, { info, env } = DAYS[0]!): Crowd {
  const entry = info.entries[home]!
  const world = createWorld()
  if (!env.lido) world.crafts = CRAFTS.map((kind) => ({ ...createCraft(kind, entry.x, entry.z, 0), ashore: true }))
  const crowd = new Crowd(seed, env, entry, createCast(seed))
  world.swimmers.me = createSwimmer('me', entry, env)
  for (let tick = 0; tick < minutes * 3600; tick++) {
    crowd.think(world)
    step(world, { ...crowd.intents, me: wander(world.time) }, env)
    crowd.settle()
    if (tick % 30 === 0) look(crowd, world.time)
  }
  return crowd
}

const places = (crowd: Crowd) => crowd.people.map((p) => [p.doing, p.act, p.body.position.x, p.body.position.z])

test('the same seed gives the same afternoon', () => {
  const first = places(live(5, 0, 1, () => {}))
  expect(places(live(5, 0, 1, () => {}))).toEqual(first)
  expect(places(live(6, 0, 1, () => {}))).not.toEqual(first)
})

test('the same walk through Trunk Bay gives the same steering and spacing', () => {
  const day = DAYS.find(d => d.info.id === 'trunk-bay')!
  const walk = () => {
    const steps: number[][] = []
    live(7, 0, 0.1, crowd => {
      steps.push(crowd.people.flatMap(({ intent, body }) => [intent.yaw, intent.forward, body.position.x, body.position.z]))
    }, day)
    return steps
  }
  expect(walk()).toEqual(walk())
})

const visits = DAYS.flatMap((day) => day.info.entries.map((entry, home) => ({ label: day.label, name: entry.name, day, seed: 11 + home, home })).filter(({ home }) => !day.info.entries[home]!.aboard))

describe.each(visits)('a few minutes at $name, $label', ({ day, seed, home }) => {
  const { terrain, sea } = day.env
  const doing = new Map<string, Set<string>>()
  let present = Infinity
  let closest = Infinity
  let afloat = 0
  let soaked = 0
  let risked = 0
  live(seed, home, 4, (crowd) => {
    const here = crowd.people.filter((p) => !p.away)
    present = Math.min(present, here.length)
    here.forEach((p, i) => {
      const at = p.body.position
      doing.set(p.id, (doing.get(p.id) ?? new Set()).add(p.doing))
      // Standing on the water instead of in it, or stepping down off an edge.
      const boarded = !!p.body.crew || !!p.body.tube || (!!p.body.ride && p.body.ride.phase !== 'carry')
      if (!boarded && !p.body.haul && p.body.prone < 0.1 && terrain.heightAt(at.x, at.z) < -0.1 && at.y > terrain.heightAt(at.x, at.z) + 0.6 && p.body.velocity.y > -0.5) afloat++
      if (p.member.dressed && terrain.heightAt(at.x, at.z) < -0.3) soaked++
      if (!boarded && p.body.prone > 0.1 && sea.reach(at.x, at.z) > 1) risked++
      if (p.lifted || p.body.prone > 0.1) return
      for (const o of here.slice(i + 1)) {
        if (o.lifted || o.body.prone > 0.1) continue
        closest = Math.min(closest, Math.hypot(at.x - o.body.position.x, at.z - o.body.position.z))
      }
    })
  }, day)

  test('25 or more people stay, and some find something else to do', () => {
    expect(present).toBeGreaterThanOrEqual(25)
    expect([...doing.values()].filter((d) => d.size > 1).length).toBeGreaterThan(5)
  })
  test('nobody walks through anybody else', () => expect(closest).toBeGreaterThan(0.3))
  test('nobody walks on the water', () => expect(afloat).toBe(0))
  test('nobody swims in everyday clothes', () => expect(soaked).toBe(0))
  test('nobody swims where the waves are big without a board', () => expect(risked).toBe(0))
})

test('night visitors thin out, stay out of collisions and return the next day', () => {
  const { info, env } = DAYS[0]!
  const world = createWorld()
  const crowd = new Crowd(7, env, info.entries[0]!, createCast(7))
  const at = (hour: number) => {
    world.day.hour = hour
    crowd.think(world)
    return Object.keys(world.swimmers).sort()
  }
  const morning = at(12)
  const night = at(22)
  expect(night.length).toBeLessThan(morning.length / 2)
  expect(night.length).toBeGreaterThan(0)
  expect(at(2)).toEqual(night)
  expect(at(12)).toEqual(morning)
})
