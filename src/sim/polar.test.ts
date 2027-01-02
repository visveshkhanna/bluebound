import { describe, expect, test } from 'vitest'
import { destination, goals, goalsAt } from '../game/goals'
import { Herd } from '../life/minds/herd'
import { DAYS } from '../site/fixture'
import { REFUGE } from '../site/refuge'
import { refusal } from './launch'
import { fall, frontAt, heardAfter, latest, waveAfter, WAVES } from './calving'
import { chill, limber } from './cold'
import { createSwimmer, createWorld, step } from './step'
import type { Intent, Swimmer } from './types'
import { fresh } from './vitals'

const { info, env, site } = DAYS.find((d) => d.info.polar)!
const plan = info.polar!, ice = env.ice!
const { hole, halfway, line } = plan.sheet
const intent = (more: Partial<Intent>): Intent => ({ forward: 0, strafe: 0, vertical: 0, yaw: 0, pitch: 0, fast: false, stroke: 'freestyle', activity: 'freedive', ...more })

function swimmer(x: number, y: number, z: number, more: Partial<Swimmer> = {}) {
  const world = createWorld()
  const s = (world.swimmers.me = createSwimmer('me', info.entries[0]!, env))
  Object.assign(s.position, { x, y, z })
  Object.assign(s, { prone: 1, mode: y < -0.5 ? 'underwater' : 'surface', grounded: false, activity: 'freedive' }, more)
  const wait = (until: number) => (world.tick = Math.round(until * 60))
  const run = (seconds: number, input: Partial<Intent>) => {
    for (let i = 0; i < seconds * 60; i++) step(world, { me: intent(input) }, env)
  }
  return { s, run, wait }
}

test('following the compass uphill reaches Penguin rocks on foot before the steep ground', () => {
  const goal = goals.find(g => g.id === 'colony')!
  const rocks = destination(goal.steps[0]!, info)!
  const world = createWorld()
  const s = world.swimmers.me = createSwimmer('me', info.entries[0]!, env)
  const p = s.position
  const yaw = Math.atan2(p.x - rocks.x, p.z - rocks.z)
  const forward = intent({ forward: 1, yaw, fast: true })
  for (let i = 0; i < 60 * 60 && Math.hypot(p.x - rocks.x, p.z - rocks.z) > rocks.radius; i++) {
    step(world, { me: forward }, env)
  }
  expect(s.mode).toBe('walk')
  expect(Math.hypot(p.x - rocks.x, p.z - rocks.z)).toBeLessThanOrEqual(rocks.radius)
})

describe('the sea beneath the ice', () => {
  ice.sea = env.sea
  const at = (level: number, check: () => void) => {
    env.sea.level = level
    check()
    env.sea.level = 0
  }

  test('the sheet, the floes and what they carry rise and fall with the tide', () => {
    const x = hole.x + 7, z = hole.z + 5, floe = plan.floes[0]!
    const sway = { y: 0, x: 0, z: 0 }
    const top = ice.topAt(x, z), under = ice.underAt(x, z), deck = ice.deckAt(floe.x, floe.z), floats = ice.sway(floe, 0, sway).y
    at(-0.8, () => {
      expect(ice.topAt(x, z)).toBeCloseTo(top - 0.8)
      expect(ice.underAt(x, z)).toBeCloseTo(under - 0.8)
      expect(ice.sway(floe, 0, sway).y).toBeCloseTo(floats - 0.8)
      expect(ice.deckAt(floe.x, floe.z)).toBeCloseTo(deck!)
    })
  })

  test('the hole can be breathed in at low and at high water', () => {
    for (const level of [-0.9, 0.8]) at(level, () => {
      for (const h of [hole, halfway]) {
        const { s, run } = swimmer(h.x, level - 2.2, h.z)
        run(8, { vertical: 1 })
        expect(s.position.y).toBeGreaterThan(level - 0.4)
      }
    })
  })

  test('the wave of a fall lifts a swimmer, more so close to the front, and then passes', () => {
    const n = [0, 1, 2, 3, 4, 5, 6, 7].sort((a, b) => fall(plan.falls, b).size - fall(plan.falls, a).size)[0]!
    const f = fall(plan.falls, n)
    const rocks = (x: number, z: number) => {
      const { s, run, wait } = swimmer(x, -0.17, z)
      wait(waveAfter(f, x, z) + f.at)
      let low = Infinity, high = -Infinity
      for (let i = 0; i < 100; i++) {
        run(0.1, {})
        low = Math.min(low, s.position.y)
        high = Math.max(high, s.position.y)
      }
      return high - low
    }
    const near = rocks(-20, -270), far = rocks(-60, -60)
    expect(near).toBeGreaterThan(0.3)
    expect(far).toBeLessThan(near)
    expect(Math.abs(env.sea.heave(-60, -60, f.at + waveAfter(f, -60, -60) + WAVES.last + 1))).toBe(0)
  })

  test('the front is measured from its nearest part', () => {
    const [[a, b], [c, d]] = plan.falls as [[number, number], [number, number]]
    expect(frontAt(plan.falls, (a + c) / 2, (b + d) / 2)).toBeCloseTo(0)
    expect(frontAt(plan.falls, 0, 0)).toBeGreaterThan(200)
  })
})

test('the refuge is entered by its steps and its door, and not through its walls', () => {
  const refuge = env.terrain.refuge!, { door } = REFUGE
  const walk = (a: number) => {
    const [x, z] = refuge.world(a, -6), [u, v] = refuge.world(a, 0)
    const { s, run } = swimmer(x, env.terrain.heightAt(x, z), z, { mode: 'walk', prone: 0, grounded: true })
    run(8, { forward: 1, yaw: Math.atan2(x - u, z - v) })
    return s.position
  }
  const guest = walk(door.x)
  expect(refuge.inside(guest.x, guest.z)).toBe(true)
  expect(guest.y).toBeCloseTo(refuge.floor, 1)
  const wall = walk(1)
  expect(refuge.inside(wall.x, wall.z)).toBe(false)
})

describe('sea ice', () => {
  test('the sheet covers the line but not the holes along it', () => {
    for (const h of [hole, halfway]) expect(ice.cover(h.x, h.z)).toBeLessThan(-0.9)
    for (const t of [0.25, 0.35, 0.7, 0.85]) {
      const x = line[0]![0] + (line[1]![0] - line[0]![0]) * t, z = line[0]![1] + (line[1]![1] - line[0]![1]) * t
      expect(ice.cover(x, z)).toBeGreaterThan(0)
      expect(ice.underAt(x, z)).toBeLessThan(-0.3)
    }
  })

  test('someone beneath it cannot come up through it, and someone in the hole can', () => {
    const under = swimmer(hole.x + 6, -2.2, hole.z + 4)
    under.run(8, { vertical: 1 })
    expect(under.s.position.y).toBeLessThan(plan.sheet.under + 0.05)
    const open = swimmer(hole.x, -2.2, hole.z)
    open.run(8, { vertical: 1 })
    expect(open.s.position.y).toBeGreaterThan(-0.4)
  })

  test('it can be climbed onto from the hole, and then bears weight', () => {
    const yaw = Math.PI / 2
    const { s, run } = swimmer(hole.x - hole.r + 0.35, -0.17, hole.z)
    run(1, { yaw })
    run(4, { yaw, vertical: 1, forward: 1 })
    run(2, { yaw })
    expect(s.mode).toBe('walk')
    expect(s.position.y).toBeCloseTo(plan.sheet.top, 1)
  })

  test('nobody swims through an iceberg', () => {
    const berg = [...plan.bergs].sort((a, b) => b.size - a.size)[0]!
    const x = berg.x, z = berg.z + berg.size * 1.5
    const { s, run } = swimmer(x, -0.17, z)
    run(60, { forward: 1, yaw: 0 })
    expect(ice.nearest(s.position, 5)).toBeGreaterThan(0.2)
  })
})

describe('cold', () => {
  const at = (mode: Swimmer['mode'], immersion: number, effort = 0.3) => ({ mode, immersion, effort }) as Swimmer
  const after = (seconds: number, s: Swimmer, water: number, kit: number, shelter = false, from = 1) => {
    const v = { ...fresh(), heat: from }
    for (let i = 0; i < seconds * 60; i++) chill(v, s, { water, kit, shelter })
    return v.heat
  }
  test('creeps in over minutes in a dry suit, and much sooner without one', () => {
    const dry = after(240, at('surface', 1), 0, 0.96)
    expect(dry).toBeGreaterThan(0.45)
    expect(dry).toBeLessThan(0.75)
    expect(after(240, at('surface', 1), 0, 0.4)).toBe(0)
  })
  test('goes again, slowly in the open and fast in shelter', () => {
    expect(after(20, at('walk', 0), 0, 0.96, true, 0.3)).toBeGreaterThan(0.95)
    expect(after(20, at('walk', 0), 0, 0.96, false, 0.3)).toBeLessThan(0.5)
  })
  test('makes limbs slower only once they are numb', () => {
    expect(limber(0.6)).toBe(1)
    expect(limber(0.1)).toBeLessThan(0.8)
  })
})

test('ice falls every few minutes, always the same, and is heard after it is seen and before its wave', () => {
  let before = 0
  for (let n = 0; n < 20; n++) {
    const f = fall(plan.falls, n)
    expect(f.at - before).toBeGreaterThan(60)
    before = f.at
    expect(latest(plan.falls, f.at + 1)).toEqual({ n, fall: f })
    expect(heardAfter(f, 0, 0)).toBeGreaterThan(0.9)
    expect(waveAfter(f, 0, 0)).toBeGreaterThan(heardAfter(f, 0, 0))
  }
  expect(latest(plan.falls, 10)).toBeUndefined()
})

describe('animals', () => {
  const live = (minutes: number, each: (herd: Herd, time: number) => void, person?: { x: number; z: number; y: number }) => {
    const world = createWorld(), herd = new Herd({ ...site, ...env }, 4)
    herd.enter(world)
    if (person) Object.assign((world.swimmers.me = createSwimmer('me', info.entries[0]!, env)).position, person)
    for (let i = 0; i < minutes * 3600; i++) {
      step(world, {}, env)
      herd.tick(world, { demand: 3 })
      if (i % 6 === 0) each(herd, world.time)
    }
    return herd
  }

  test('penguins leave the water, walk home and go back to sea, and never pass through the ice', () => {
    const plans = new Set<string>()
    let inside = 0
    live(6, (herd) => {
      for (const a of herd.animals) {
        if (a.kind !== 'penguin' && a.kind !== 'seal') continue
        plans.add(`${a.kind} ${a.plan}`)
        if (!a.stance && ice.nearest(a.position, 1) < -0.5) inside++
      }
    })
    for (const p of ['penguin raft', 'penguin dive', 'penguin travel', 'penguin climb', 'penguin plunge', 'penguin sit', 'seal doze']) expect([p, plans.has(p)]).toEqual([p, true])
    expect(inside).toBe(0)
  }, 60_000)

  test('a sleeping seal minds a visitor at five metres and not at twenty', () => {
    const bed = plan.seals.find((s) => s.on === 'snow')!
    const wakes = (away: number) => {
      let most = 0
      const x = bed.x + away, y = env.terrain.heightAt(x, bed.z)
      live(1, (herd) => {
        const a = herd.animals.filter((b) => b.kind === 'seal').sort((p, q) => Math.hypot(p.position.x - bed.x, p.position.z - bed.z) - Math.hypot(q.position.x - bed.x, q.position.z - bed.z))[0]!
        most = Math.max(most, Number(a.mood === 'warn'))
      }, { x, y, z: bed.z })
      return most
    }
    expect(wakes(5)).toBe(1)
    expect(wakes(22)).toBe(0)
  }, 60_000)
})

test('goals here are ones that can be reached here', () => {
  const here = goalsAt(info).map((g) => g.id)
  for (const id of ['colony', 'line', 'fly', 'asleep', 'thunder', 'stove']) expect(here).toContain(id)
  for (const id of ['tidy', 'ring', 'field', 'release', 'sail', 'wind']) expect(here).not.toContain(id)
  for (const day of DAYS) if (!day.info.polar) expect(goalsAt(day.info).some((g) => g.site === info.id)).toBe(false)
  expect(goals.filter((g) => g.site === info.id)).toHaveLength(6)
})

test('a dinghy is refused among ice, with a reason', () => {
  expect(refusal(env, 'sail')).toMatch(/ice/)
})
