import { beforeAll, describe, expect, test } from 'vitest'
import { createCraft, pointOf, takeCraft } from '../sim/craft'
import { createSwimmer, createWorld, step } from '../sim/step'
import type { Intent } from '../sim/types'
import { windOf } from '../sim/wind'
import { envOf, readSite } from '../site/fixture'
import { Race, races } from './races'

const IDS = ['hanauma-bay', 'waimea-bay', 'trunk-bay', 'la-jolla', 'sand-harbor'] as const
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const places = {} as Record<string, { site: ReturnType<typeof readSite>; env: ReturnType<typeof envOf> }>
beforeAll(() => {
  for (const id of IDS) {
    const site = readSite(id)
    places[id] = { site, env: envOf(site) }
  }
}, 240_000)

const cases = IDS.flatMap((id) => races[id]!.filter((c) => c.craft).map((course) => ({ id, name: course.name, course })))

describe.each(cases)('$id, $name', ({ id, course }) => {
  test('can be finished by someone steering with the usual keys', { timeout: 60_000 }, () => {
    const { site, env } = places[id]!
    const world = createWorld()
    world.wind = windOf(site.info.sea)
    const s = (world.swimmers.a = createSwimmer('a', site.info.entries[0]!, env))
    const [start, first] = course.marks as [{ x: number; z: number }, { x: number; z: number }]
    const c = createCraft(course.craft!, start.x, start.z, Math.atan2(start.x - first.x, start.z - first.z))
    world.crafts = [c]
    takeCraft(world, s, 0, env, { demand: 3, seated: true })
    const race = new Race(course)
    let tack = 1
    let result: ReturnType<Race['tick']>
    let seconds = 0
    for (; seconds < 60 * 40 && result !== 'finish' && result !== 'cancel'; seconds += 1 / 60) {
      const to = course.marks[race.next]!
      let want = Math.atan2(c.x - to.x, c.z - to.z)
      if (course.craft === 'sail') {
        const wind = wrap(c.yaw + pointOf(world, c).from)
        const off = wrap(want - wind)
        if (Math.abs(off) < 0.95) {
          if (Math.abs(off) > 0.6) tack = Math.sign(off)
          want = wind + tack * 0.95
        } else tack = Math.sign(off)
      }
      const turn = wrap(want - c.yaw)
      const strafe = Math.abs(turn) < 0.06 ? 0 : turn > 0 ? -1 : 1
      const go: Intent = { forward: race.seconds < 0 ? 0 : 1, strafe: race.seconds < 0 ? 0 : strafe, vertical: 0, yaw: 0, pitch: 0, fast: false, stroke: 'freestyle', activity: course.craft!, board: !s.crew && world.tick % 60 === 0 }
      step(world, { a: go }, env)
      result = race.tick(s)
    }
    expect({ result, next: race.next, x: Math.round(c.x), z: Math.round(c.z), phase: s.crew?.phase }).toMatchObject({ result: 'finish' })
    expect(course.metres / race.seconds).toBeGreaterThan(0.45)
  })
})
