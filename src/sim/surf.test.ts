import { beforeAll, describe, expect, test } from 'vitest'
import { gearEffects } from '../game/gear'
import { createProfile } from '../game/profile'
import { envOf, readSite } from '../site/fixture'
import { createSwimmer, createWorld, step } from './step'
import { betweenRides, BOARDS, coming, copyRide, createComing, LEASH, lineup as waiting, RIDEABLE, surferIntent, takeBoard, type Surfing } from './surf'
import type { Intent, Swimmer, World } from './types'
import { abilities, breathe, fresh } from './vitals'
import { bearings, createFace } from './waves'

const places = new Map<string, ReturnType<typeof place>>()
function place(id: string, day: number) {
  const site = readSite(id)
  const sea = [site.info.sea, ...(site.info.otherSeas ?? [])][day]!
  return { env: envOf(site, sea), entry: site.info.entries[0]!, line: sea.break!, way: bearings(sea.break!) }
}
const at = (id: string, day = 0) => {
  const key = `${id} ${day}`
  if (!places.has(key)) places.set(key, place(id, day))
  return places.get(key)!
}
type Place = ReturnType<typeof place>

beforeAll(() => {
  at('waimea-bay')
  at('waimea-bay', 1)
  at('la-jolla')
}, 60_000)

interface Plan {
  board?: string
  demand?: number
  skill?: number
  /** Seconds to wait before standing up once the wave has the board. */
  late?: number
  riding?: (t: number, r: Surfing) => Partial<Intent>
  each?: (s: Swimmer, world: World) => void
}

const face = createFace()
const still: Intent = { forward: 0, strafe: 0, vertical: 0, yaw: 0, pitch: 0, fast: false, stroke: 'freestyle', activity: 'surf' }

/** Someone in the water on a board, outside the line where waves break, in units of wave height. */
function lineup({ env, entry, line, way }: Place, { board = 'longboard', demand = 2, skill = 0 }: Plan = {}, along = 0.2, out = -4) {
  const world = createWorld()
  const s = (world.swimmers.a = createSwimmer('a', entry, env))
  const reach = way.length * along
  s.position.x = line.from[0] + way.lx * reach + way.nx * out * line.height
  s.position.z = line.from[1] + way.lz * reach + way.nz * out * line.height
  s.position.y = 0
  s.mode = 'surface'
  s.prone = 1
  s.yaw = Math.atan2(-way.nx, -way.nz)
  return { world, s, r: takeBoard(s, board, { demand, skill }), env, shore: s.yaw }
}

/** Waits for a good wave, paddles for it, stands up and rides to the end. */
function ride(where: Place, plan: Plan = {}) {
  const { world, s, r, env, shore } = lineup(where, plan)
  let going = false
  let caught = 0
  let up = 0
  const phases: string[] = [r.phase]
  // The wait is not stepped through: the world starts a few seconds before a wave worth having.
  const worth = (time: number) => env.sea.faceAt(s.position.x, s.position.z, time, face) && face.ahead > 0 && face.ahead / face.speed < 5 && face.tall > 0.72 * where.line.height
  while (!worth(world.tick / 60) && world.tick < 60 * 300) world.tick += 30
  world.time = world.tick / 60
  r.since = world.time
  for (let i = 0; i < 60 * 60; i++) {
    const { x, z } = s.position
    const near = env.sea.faceAt(x, z, world.time, face) && face.ahead > 0 ? face.ahead / face.speed : 99
    going ||= near < 2.5 && near > 0.5 && face.tall > 0.72 * where.line.height
    if (r.caught) caught ||= world.time
    if (r.phase === 'popup') up ||= world.time
    const lying = r.phase === 'paddle'
    const stands = lying && r.caught && world.time - caught >= (plan.late ?? 0) && i % 6 < 3
    step(world, { a: {
      ...still, forward: lying && going ? 1 : 0, fast: lying, vertical: stands ? 1 : 0, yaw: lying ? shore : s.yaw,
      ...(r.phase === 'stand' ? plan.riding?.(world.time - up, r) : {}),
    } }, env)
    if (phases.at(-1) !== r.phase) phases.push(r.phase)
    plan.each?.(s, world)
    if (r.done || r.phase === 'wipeout' || r.phase === 'carry') break
  }
  return { world, s, r, env, phases, done: r.done }
}

const run = (world: World, env: Place['env'], seconds: number, intent: Partial<Intent>, each?: () => void) => {
  for (let i = 0; i < seconds * 60; i++) {
    step(world, { a: { ...still, yaw: world.swimmers.a!.yaw, ...intent } }, env)
    each?.()
  }
}

describe('riding a wave', () => {
  test('a beginner is carried in by the small waves of La Jolla', () => {
    const { phases, done } = ride(at('la-jolla'), { board: 'softtop', demand: 1 })
    expect(phases.slice(0, 3)).toEqual(['paddle', 'popup', 'stand'])
    expect(done!.seconds).toBeGreaterThan(8)
    expect(done!.metres).toBeGreaterThan(25)
    expect(done!.waveHeight).toBeGreaterThan(0.5)
  })

  test('the board stays on the water that is drawn', () => {
    const where = at('waimea-bay')
    let worst = 0
    ride(where, { each: (s, world) => {
      if (s.ride!.phase !== 'stand' || s.ride!.airborne) return
      const { x, y, z } = s.ride!.at
      // The world has moved on by a step since the board was put down.
      worst = Math.max(worst, Math.abs(y - where.env.sea.height(x, z, world.time - 1 / 60, where.env.terrain.heightAt(x, z))))
    } })
    expect(worst).toBeLessThan(0.3)
  })

  test('the wave outpaces arms, and the face outpaces the wave', () => {
    const { done } = ride(at('waimea-bay', 1), { board: 'gun', demand: 1 })
    expect(done!.topSpeed).toBeGreaterThan(9)
    expect(done!.topSpeed).toBeLessThan(18)
    expect(done!.waveHeight).toBeGreaterThan(4.5)
  })

  test('left alone, the board runs along the open face and not straight in', () => {
    const where = at('waimea-bay')
    const { r, s } = lineup(where)
    const from = { ...s.position }
    const { done, s: after } = ride(where)
    expect(done!.seconds).toBeGreaterThan(8)
    const along = (after.position.x - from.x) * where.way.lx + (after.position.z - from.z) * where.way.lz
    expect(along).toBeGreaterThan(25)
    expect(r.phase).toBe('paddle')
  })

  test('A and D turn the board to either side', () => {
    const turned = (strafe: number) => {
      let yaw = 0
      let from = 0
      let begun = 0
      ride(at('waimea-bay'), { board: 'shortboard', riding: (t, r) => {
        if (t > 1.5 && !begun) { begun = t; from = r.yaw }
        if (!begun || t > begun + 0.5) return {}
        yaw = r.yaw - from
        return { strafe }
      } })
      return yaw
    }
    expect(turned(-1)).toBeGreaterThan(0.3)
    expect(turned(1)).toBeLessThan(-0.3)
  })

  test('Space kicks out over the back of the wave', () => {
    const { done, phases } = ride(at('waimea-bay', 1), { board: 'gun', riding: (t) => ({ vertical: t > 3 && t < 3.2 ? 1 : 0 }) })
    expect(done!.how).toBe('out')
    expect(done!.seconds).toBeLessThan(8)
    expect(phases.at(-1)).toBe('paddle')
  })

  test('a slower line lets the lip of the big wave fall over the rider', () => {
    const under = (low: boolean) => Math.max(...[1, 2, 3].map((demand) => {
      const { done, r } = ride(at('waimea-bay', 1), { board: 'gun', demand, riding: (t) => (t > 1.5 ? { strafe: Math.sin(t * 2.62) > 0 ? 1 : -1, vertical: low ? -1 : 0 } : {}) })
      return done?.tube ?? r.tally?.tube ?? 0
    }))
    expect(under(true)).toBeGreaterThan(0.5)
    expect(under(true)).toBeGreaterThan(under(false))
  })

  test('a wave that nobody paddles for goes by', () => {
    const { world, s, r, env } = lineup(at('la-jolla'), { board: 'softtop', demand: 1 })
    const from = { ...s.position }
    run(world, env, 30, {})
    expect(r.phase).toBe('paddle')
    expect(Math.hypot(s.position.x - from.x, s.position.z - from.z)).toBeLessThan(20)
    expect(r.sit).toBeGreaterThan(0.9)
  })

  test('the same hands give the same ride', () => {
    const plan: Plan = { riding: (t) => ({ strafe: Math.sin(t * 3) }) }
    expect(ride(at('waimea-bay'), plan).s).toEqual(ride(at('waimea-bay'), plan).s)
  })
})

describe('what goes wrong', () => {
  test('lying on the big wave for too long buries the nose', () => {
    const { r } = ride(at('waimea-bay', 1), { board: 'gun', late: 99 })
    expect(r.phase).toBe('wipeout')
    expect(r.fall).toBe('nose')
  })

  test('a big wave holds a surfer down for longer than a small one, and they come up with their board', () => {
    const holds = [at('waimea-bay'), at('waimea-bay', 1)].map((where) => {
      const { world, s, r, env } = ride(where, { board: 'shortboard', demand: 3, riding: (t) => (t > 0.5 ? { strafe: Math.sin(t * 3) > 0 ? 1 : -1 } : {}) })
      expect(r.phase).toBe('wipeout')
      let under = 0
      let back = false
      run(world, env, r.hold + 12, {}, () => {
        back ||= r.phase === 'paddle' && r.mount === 1 && s.mode === 'surface'
        if (back || r.phase !== 'wipeout') return
        under += s.mode === 'underwater' ? 1 / 60 : 0
        const gap = Math.hypot(r.at.x - s.position.x, r.at.z - s.position.z)
        expect(gap).toBeLessThan(LEASH + 0.1)
      })
      expect(back).toBe(true)
      return under
    })
    expect(holds[0]).toBeGreaterThan(1)
    expect(holds[1]!).toBeGreaterThan(1.4 * holds[0]!)
  })

  test.each([3, 5] as const)('a big hold-down costs a beginner breath, and not all of it, at demand %i', (demand) => {
    const { world, s, r, env } = ride(at('waimea-bay', 1), { board: 'gun', demand, late: 99 })
    expect(r.phase).toBe('wipeout')
    const { skills } = createProfile()
    const v = (s.vitals = fresh())
    let least = 1
    run(world, env, r.hold + 4, {}, () => {
      const { x, y, z } = s.position
      const depth = Math.max(0, env.sea.height(x, z, world.time, env.terrain.heightAt(x, z)) - y)
      abilities(s, v, skills, gearEffects({}), demand, depth)
      breathe(s, v, skills, gearEffects({}), demand, world.time, { depth, fast: false, against: 0, treading: false })
      least = Math.min(least, v.air / v.airFull)
    })
    expect(v.out).toBeUndefined()
    expect(least).toBeLessThan(0.85)
    expect(least).toBeGreaterThan(0.3)
  })

  test('practice and an easier sea both forgive more', () => {
    const lasts = (plan: Plan) => {
      const { r, done } = ride(at('waimea-bay'), { board: 'shortboard', riding: (t) => ({ strafe: t > 0.5 ? Math.sign(Math.sin(t * 3)) : 0 }), ...plan })
      return done && done.how === 'fell' ? done.seconds : 60 + (r.tally?.seconds ?? 0)
    }
    const hard = lasts({ demand: 5 })
    expect(hard).toBeLessThan(20)
    expect(lasts({ demand: 1 })).toBeGreaterThan(hard)
    expect(lasts({ demand: 5, skill: 1 })).toBeGreaterThan(hard)
  })

  test('foam knocks off those who do not go under it', () => {
    const where = at('waimea-bay')
    const meets = (dives: boolean) => {
      const { world, s, r, env, shore } = lineup(where, { board: 'shortboard', demand: 3 }, 0.1, 5)
      let fell = 0
      let under = 0
      run(world, env, 0.1, {})
      const from = { ...s.position }
      for (let i = 0; i < 60 * 25; i++) {
        const near = env.sea.faceAt(s.position.x, s.position.z, world.time, face) && face.ahead > -3 && face.ahead < 5 && face.tall > 1
        step(world, { a: { ...still, yaw: shore + Math.PI, forward: near ? 0 : 1, vertical: dives && near ? -1 : 0 } }, env)
        if (r.phase === 'wipeout') fell++
        if (r.under > 0.9) under++
      }
      const back = (s.position.x - from.x) * where.way.nx + (s.position.z - from.z) * where.way.nz
      return { fell, under, back }
    }
    const over = meets(false)
    const below = meets(true)
    expect(over.fell).toBeGreaterThan(0)
    expect(below.fell).toBe(0)
    expect(below.under).toBeGreaterThan(20)
    expect(below.back).toBeLessThan(over.back)
  })
})

describe('boards', () => {
  test('from the sand into the water and back', () => {
    const { env, entry } = at('la-jolla')
    const world = createWorld()
    const s = (world.swimmers.a = createSwimmer('a', entry, env))
    const r = takeBoard(s, 'softtop', { demand: 1 })
    expect(r.phase).toBe('carry')
    const start = s.yaw
    let steps = 0
    while (r.phase === 'carry' && steps++ < 60 * 90) step(world, { a: { ...still, forward: 1, fast: true, yaw: start } }, env)
    expect(r.phase).toBe('paddle')
    run(world, env, 6, { forward: 1, yaw: start })
    steps = 0
    while ((s.ride!.phase as string) !== 'carry' && steps++ < 60 * 120) step(world, { a: { ...still, forward: 1, fast: true, yaw: start + Math.PI } }, env)
    expect(r.phase).toBe('carry')
    expect(s.grounded).toBe(true)
  })

  test('longer boards paddle faster, and shorter ones turn quicker', () => {
    const { gun, longboard, shortboard } = BOARDS
    expect(gun!.paddle).toBeGreaterThan(longboard!.paddle)
    expect(longboard!.paddle).toBeGreaterThan(shortboard!.paddle)
    expect(shortboard!.turn).toBeGreaterThan(longboard!.turn)
  })

  test('a bodyboard is ridden lying down', () => {
    const { phases, done } = ride(at('la-jolla'), { board: 'bodyboard', each: (s) => s.ride!.phase === 'stand' && expect(s.prone).toBe(1) })
    expect(phases).toContain('stand')
    expect(phases).not.toContain('popup')
    expect(done!.seconds).toBeGreaterThan(3)
  })
})

describe('waiting for a wave', () => {
  test.each([['waimea-bay', 0], ['waimea-bay', 1], ['la-jolla', 0]] as const)('at %s, day %d, one to take comes every few seconds, and bigger ones in sets', (id, day) => {
    const { env, line } = at(id, day)
    const spot = waiting(line)
    const told = createComing()
    const waves: { time: number; share: number }[] = []
    for (let n = 0; n < 24; n++) {
      expect(coming(env, spot.x, spot.z, 40, told, n)).toBe(true)
      waves.push({ time: told.seconds, share: told.share })
    }
    const good = waves.filter((w) => w.share >= RIDEABLE)
    const gaps = good.slice(1).map((w, i) => w.time - good[i]!.time)
    expect(Math.max(...gaps)).toBeLessThan(28)
    expect(gaps.reduce((a, b) => a + b) / gaps.length).toBeGreaterThan(13)
    expect(gaps.reduce((a, b) => a + b) / gaps.length).toBeLessThan(25)
    const shares = good.map((w) => w.share)
    expect(Math.max(...shares)).toBeGreaterThan(1.15 * Math.min(...shares))
  })
})

describe('others in the line-up', () => {
  const put = (where: Place, along: number) => {
    const held = lineup(where, { board: 'longboard', demand: 2, skill: 0.7 })
    const spot = waiting(where.line, along)
    held.s.position.x = spot.x
    held.s.position.z = spot.z
    held.s.yaw = spot.yaw
    return held
  }

  test('the next wave is foretold by where it is now', () => {
    const { env, s } = put(at('waimea-bay'), 0.2)
    const told = createComing()
    let time = 0
    while (!(coming(env, s.position.x, s.position.z, time, told) && told.seconds > 3 && told.seconds < 5) && time < 120) time += 0.5
    expect(time).toBeLessThan(120)
    const here = (t: number) => env.sea.faceAt(s.position.x, s.position.z, t, face) && face.ahead > 0
    expect(here(time + told.seconds - 1)).toBe(true)
    expect(here(time + told.seconds + 1) && face.ahead < face.tall * 3).toBe(false)
  })

  test('someone left to their own devices waits, catches waves and paddles back', () => {
    const where = at('waimea-bay')
    const { world, s, r, env } = put(where, 0.3)
    const from = { ...s.position }
    let rides = 0
    let sat = 0
    for (let i = 0; i < 60 * 240; i++) {
      step(world, { a: surferIntent(s, world, env, 0.8, 3) }, env)
      if (r.phase === 'paddle') sat = Math.max(sat, r.sit)
      if (r.done) { rides++; r.done = undefined }
    }
    expect(sat).toBeGreaterThan(0.9)
    expect(rides).toBeGreaterThanOrEqual(2)
    expect(Math.hypot(s.position.x - from.x, s.position.z - from.z)).toBeLessThan(260)
  })

  test('a ride is drawn halfway between two steps, without touching either', () => {
    const { r, s } = put(at('waimea-bay'), 0.2)
    const a = copyRide(r)
    r.at.x += 1
    r.lean = 0.5
    const b = copyRide(r)
    const out = copyRide(r)
    betweenRides(a, b, 0.5, out)
    expect(out.at.x).toBeCloseTo(a.at.x + 0.5)
    expect(out.lean).toBeCloseTo((a.lean + 0.5) / 2)
    expect(a.at.x).toBeCloseTo(b.at.x - 1)
    expect(s.ride).toBe(r)
  })
})
