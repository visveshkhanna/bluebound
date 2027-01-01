import { describe, expect, test } from 'vitest'
import { leopardShark, seaLion } from '../life/large/cove'
import { createCast } from '../people/cast'
import { Crowd } from '../people/crowd'
import { createWorld, step } from '../sim/step'
import { DAYS } from './fixture'

describe.each(DAYS.filter((day) => day.info.seaLions))('sea lions and sharks at $label', ({ info, env }) => {
  const { terrain, sea } = env
  const resting = info.seaLions!.filter((a) => a.pose !== 'swim')
  const swimming = info.seaLions!.filter((a) => a.pose === 'swim')

  test('resting animals lie on dry and fairly level ground', () => {
    for (const a of resting) {
      const p = seaLion(a, env, 0)
      for (let t = 0; t < 120; t += 0.5) expect(p.y).toBeGreaterThan(sea.height(a.x, a.z, t, p.y) + 0.3)
      expect(Math.hypot(p.pitch, p.bank)).toBeLessThan(0.45)
    }
  })

  test('swimming animals stay off the seabed', () => {
    for (const a of swimming)
      for (let t = 0; t < 280; t += 0.5) {
        const p = seaLion(a, env, t)
        for (let k = 0; k < 6; k++) expect(p.y - terrain.heightAt(p.x + 0.9 * Math.cos(k), p.z + 0.9 * Math.sin(k))).toBeGreaterThan(0.3)
      }
    for (const home of info.leopardSharks ?? [])
      for (let i = 0; i < home.count; i++)
        for (let t = 0; t < 400; t += 2) {
          const p = leopardShark(home, i, terrain, t)
          const depth = -terrain.heightAt(p.x, p.z)
          expect(depth).toBeGreaterThan(1.5)
          expect(depth).toBeLessThan(4)
          for (const d of [-0.7, 0.7]) expect(p.y - terrain.heightAt(p.x + d * Math.sin(p.yaw), p.z + d * Math.cos(p.yaw))).toBeGreaterThan(0.2)
        }
  })

  test('the people on the beach keep away from resting animals', () => {
    const world = createWorld()
    const crowd = new Crowd(11, env, info.entries[0]!, createCast(11))
    let near = Infinity
    for (let tick = 0; tick < 2 * 3600; tick++) {
      crowd.think(world)
      step(world, crowd.intents, env)
      crowd.settle()
      if (tick % 30) continue
      for (const { body, away } of crowd.people)
        for (const a of away ? [] : resting) near = Math.min(near, Math.hypot(body.position.x - a.x, body.position.z - a.z))
    }
    for (const prop of crowd.props) for (const a of resting) near = Math.min(near, Math.hypot(prop.x - a.x, prop.z - a.z))
    expect(near).toBeGreaterThan(4)
  })
})
