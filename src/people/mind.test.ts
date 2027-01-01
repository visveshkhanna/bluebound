import { describe, expect, test } from 'vitest'
import { createSwimmer, createWorld, step } from '../sim/step'
import type { Creature, Intent, Vitals, World } from '../sim/types'
import { DAYS } from '../site/fixture'
import { createCast } from './cast'
import { Crowd, type Cue, type Person } from './crowd'

const day = DAYS[0]!
const STILL: Intent = { forward: 0, strafe: 0, vertical: 0, yaw: 0, pitch: 0, fast: false, stroke: 'freestyle', activity: 'swim' }
const { hypot } = Math

function beach(seed = 7, { info, env } = day) {
  const entry = info.entries[0]!
  const world = createWorld()
  const crowd = new Crowd(seed, env, entry, createCast(seed))
  const me = (world.swimmers.me = createSwimmer('me', entry, env))
  const heard: (Cue & { time: number })[] = []
  const go = (seconds: number, each?: (time: number) => boolean | void, intent: Intent = STILL) => {
    for (let k = 0; k < seconds * 60; k++) {
      crowd.think(world)
      step(world, { ...crowd.intents, me: intent }, env)
      crowd.settle()
      for (const cue of crowd.cues) heard.push({ ...cue, time: world.time })
      if (each?.(world.time)) return
    }
  }
  const wet = () => crowd.people.filter((p) => !p.away && !p.lifted && env.terrain.heightAt(p.body.position.x, p.body.position.z) < -0.3)
  return { world, crowd, me, heard, go, wet, env, entry }
}

const near = (p: Person, x: number, z: number) => hypot(p.body.position.x - x, p.body.position.z - z)

function creature(species: string, x: number, y: number, z: number): Creature {
  return { id: species, species, position: { x, y, z }, velocity: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, roll: 0, length: 4, mood: 'cruise', since: 0, health: 1, stamina: 1, jaw: 0, beat: 0 }
}

/** Puts an animal a little way off someone who is swimming. */
function among(world: World, crowd: Crowd, species: string): Creature {
  const p = crowd.people.find((o) => o.body.prone > 0.9)!
  const c = creature(species, p.body.position.x + 14, -0.6, p.body.position.z)
  world.creatures = { [c.id]: c }
  return c
}

describe('a player among people', () => {
  test('who stops beside someone is looked at, and greeted once in a while but not without end', () => {
    const { crowd, me, go, env } = beach()
    go(2)
    const p = crowd.people.find((o) => o.act === 'talk' || o.act === 'listen')!
    const { x, z } = p.body.position
    Object.assign(me.position, { x: x + 1.5 * Math.sin(p.body.yaw + 1), z: z + 1.5 * Math.cos(p.body.yaw + 1) })
    me.position.y = env.terrain.heightAt(me.position.x, me.position.z)
    let looked = 0
    const greetings = new Set<number>()
    go(25, () => {
      if (p.gaze && hypot(p.gaze.x - me.position.x, p.gaze.z - me.position.z) < 0.1) looked++
      if (p.gesture === 'nod' || p.gesture === 'hail') greetings.add(p.since)
    })
    expect(looked / 60).toBeGreaterThan(2)
    expect(looked / 60).toBeLessThan(22)
    expect(greetings.size).toBeGreaterThan(0)
    expect(greetings.size).toBeLessThan(4)
  })

  test('who walks straight at someone is let past', () => {
    const { crowd, world, me, go, env } = beach(5)
    const standing = () => crowd.people.find((o) => o.body.position.y > 0.5 && (o.doing === 'photo' || (o.tasks[0]?.kind === 'do' && !o.tasks[0].ball && o.act === 'stand' && !o.lifted)))
    go(1)
    for (let i = 0; i < 120 && !standing(); i++) go(1)
    const p = standing()!
    const { x, z } = p.body.position
    const yaw = 1.1
    Object.assign(me.position, { x: x + 4 * Math.sin(yaw), z: z + 4 * Math.cos(yaw) })
    me.position.y = env.terrain.heightAt(me.position.x, me.position.z)
    me.yaw = yaw
    let moved = 0
    go(3, () => {
      moved = Math.max(moved, near(p, x, z))
    }, { ...STILL, yaw, forward: 1 })
    expect(moved).toBeGreaterThan(0.35)
    expect(world.time).toBeGreaterThan(3)
  })
})

test('a whale that leaps is pointed out, and heads turn one after another', () => {
  const { world, crowd, go, entry } = beach()
  go(3)
  const sea = crowd.beach.seaward(entry.x, entry.z)
  const whale = creature('Humpback whale', entry.x - 500 * Math.sin(sea), 3, entry.z - 500 * Math.cos(sea))
  world.creatures = { whale }
  const turned = new Map<string, number>()
  let pointed = 0
  go(8, (time) => {
    for (const p of crowd.people) {
      if (p.gaze && hypot(p.gaze.x - whale.position.x, p.gaze.z - whale.position.z) < 1 && !turned.has(p.id)) turned.set(p.id, Math.round(time * 10))
      if (p.gesture === 'point') pointed++
    }
  })
  expect(turned.size).toBeGreaterThan(8)
  expect(new Set(turned.values()).size).toBeGreaterThan(6)
  expect(pointed).toBeGreaterThan(0)
})

describe('danger in the water', () => {
  test('empties the water, and people go back in only after the all-clear', () => {
    const { world, crowd, heard, go, wet } = beach()
    go(5)
    const swimming = wet().length
    expect(swimming).toBeGreaterThan(3)
    const shark = among(world, crowd, 'Tiger shark')
    go(20, () => crowd.alarm.phase === 'alarm')
    expect(crowd.alarm.phase).toBe('alarm')
    const began = world.time
    go(95, () => wet().length === 0)
    expect(wet().length).toBe(0)
    expect(world.time - began).toBeLessThan(90)
    go(6)
    expect(heard.some((c) => c.kind === 'whistle')).toBe(true)
    expect(heard.some((c) => c.kind === 'shout')).toBe(true)
    expect(heard.some((c) => c.kind === 'laugh' && c.time > began)).toBe(false)
    const guard = crowd.people.find((p) => p.member.guard)!
    expect(guard.act).toBe('stand')
    expect(crowd.people.filter((p) => p.doing === 'gather' || p.doing === 'flee').length).toBeGreaterThan(8)

    delete world.creatures![shark.id]
    let early = 0
    go(50, () => {
      early += wet().length
    })
    expect(early).toBe(0)
    go(25, () => crowd.alarm.phase === 'clear')
    const cleared = world.time
    go(25)
    expect(heard.some((c) => c.kind === 'shout' && c.time > cleared)).toBe(false)
    expect(crowd.alarm.phase).toBe('calm')
    go(260, () => wet().length > 1)
    expect(wet().length).toBeGreaterThan(1)
  })

  test('is not over while a shark is beside a player at the surface, and is over once it has gone', () => {
    const { world, crowd, me, go } = beach()
    go(1)
    const spot = crowd.beach.find(crowd.entry, (h, d) => h < -2 && d < -60)[0]!
    Object.assign(me.position, { ...spot, y: -0.1 })
    Object.assign(me, { prone: 1, mode: 'surface', grounded: false })
    const shark = creature('White shark', spot.x + 10, -0.6, spot.z)
    world.creatures = { shark }
    go(25, () => crowd.alarm.phase === 'alarm')
    expect(crowd.alarm.phase).toBe('alarm')
    const beside = () => {
      me.position.y = -0.1
      Object.assign(shark.position, { x: me.position.x + 10, z: me.position.z })
      return crowd.alarm.phase !== 'alarm'
    }
    go(110, beside)
    expect(crowd.alarm.phase).toBe('alarm')
    delete world.creatures.shark
    go(70, () => crowd.alarm.phase === 'clear')
    expect(crowd.alarm.phase).toBe('clear')
  })

  test('is not seen in animals that do no harm', () => {
    const { world, crowd, heard, go, wet } = beach()
    go(5)
    among(world, crowd, 'Leopard shark')
    go(20)
    expect(crowd.alarm.phase).toBe('calm')
    expect(heard.some((c) => c.kind === 'whistle')).toBe(false)
    expect(wet().length).toBeGreaterThan(2)
  })
})

test('the lifeguard climbs down, swims out to a player in trouble, and goes back to the tower', () => {
  const { world, crowd, me, heard, go } = beach()
  go(1)
  const guard = crowd.people.find((p) => p.member.guard)!
  const tower = crowd.props.find((p) => p.kind === 'tower')!
  const spot = crowd.beach.find(tower, (h, d) => h < -1.7 && d < -12)[0]!
  Object.assign(me.position, { ...spot, y: -0.15 })
  Object.assign(me, { prone: 1, mode: 'surface', grounded: false })
  me.vitals = { health: 0, air: 0, airFull: 60, stamina: 0, out: { at: world.time, by: 'shark' } } satisfies Vitals
  let highest = 0
  let steps = 0
  let last = { ...guard.body.position }
  go(75, () => {
    const at = guard.body.position
    highest = Math.max(highest, hypot(at.x - last.x, at.y - last.y, at.z - last.z))
    last = { ...at }
    steps++
    return heard.some((c) => c.kind === 'rescued')
  })
  expect(heard.filter((c) => c.kind === 'rescued')).toMatchObject([{ by: 'lifeguard' }])
  expect(near(guard, me.position.x, me.position.z)).toBeLessThan(3)
  // Never jumps from one place to another.
  expect(highest).toBeLessThan(0.15)
  expect(steps).toBeGreaterThan(60)
  delete me.vitals
  Object.assign(me.position, { x: day.info.entries[0]!.x, z: day.info.entries[0]!.z, y: 1 })
  go(170, () => guard.act === 'chair' && guard.lifted > 2)
  expect(guard.act).toBe('chair')
})

test('a player who blacked out wakes up on the sand with the lifeguard beside them, who then goes back', () => {
  const { crowd, me, go, env } = beach()
  go(1)
  const guard = crowd.people.find((p) => p.member.guard)!
  const { x, z } = crowd.beach.find(crowd.entry, (h) => h > 1.2)[0]!
  Object.assign(me.position, { x, z, y: env.terrain.heightAt(x, z) })
  crowd.wake(me)
  expect(near(guard, x, z)).toBeLessThan(2)
  go(5)
  expect(near(guard, x, z)).toBeLessThan(3.5)
  go(170, () => guard.act === 'chair' && guard.lifted > 2)
  expect(guard.act).toBe('chair')
})

describe('weather and nightfall', () => {
  const here = (crowd: Crowd) => crowd.people.filter((p) => !p.away).length

  test('heavy rain sends most people home or under umbrellas, and the sun brings them back', () => {
    const { crowd, go } = beach()
    go(5)
    const fair = here(crowd)
    const before = crowd.props.filter((p) => p.kind === 'umbrella' && p.out).length
    crowd.rain = 1
    let most = 0
    let sheltered = 0
    go(220, () => {
      most = Math.max(most, crowd.props.filter((p) => p.kind === 'umbrella' && p.out && p.since > 0).length)
      sheltered = Math.max(sheltered, crowd.people.filter((p) => p.doing === 'shelter').length)
    })
    expect(before).toBeGreaterThan(2)
    expect(most).toBeGreaterThan(0)
    expect(sheltered).toBeGreaterThan(3)
    expect(here(crowd)).toBeLessThan(fair * 0.55)
    crowd.rain = 0
    go(230, () => here(crowd) > fair * 0.8)
    expect(here(crowd)).toBeGreaterThan(fair * 0.8)
  })

  test('at dusk people walk off the beach instead of vanishing from it', () => {
    const { world, crowd, me, go } = beach()
    world.day.hour = 17
    go(2)
    world.day.speed = 60
    const gone = new Set<string>()
    let closest = Infinity
    go(170, () => {
      for (const p of crowd.people) {
        if (!p.away || gone.has(p.id)) continue
        gone.add(p.id)
        closest = Math.min(closest, near(p, me.position.x, me.position.z))
      }
    })
    expect(gone.size).toBeGreaterThan(8)
    expect(closest).toBeGreaterThan(55)
  })
})

test('a ball goes from hand to hand', () => {
  let passes = 0
  let caught = 0
  for (const seed of [7, 3]) {
    const { crowd, go } = beach(seed)
    let held: string | undefined
    go(70, () => {
      for (const { ball } of crowd.games) {
        if (ball.flight && held) passes++
        if (ball.holder && ball.holder !== held && held === undefined) caught++
        held = ball.holder
      }
    })
  }
  expect(passes).toBeGreaterThan(6)
  expect(caught).toBeGreaterThan(5)
})
