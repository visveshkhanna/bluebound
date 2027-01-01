import { describe, expect, test } from 'vitest'
import { bay } from '../life/minds/fixture'
import { createCast } from '../people/cast'
import { Crowd } from '../people/crowd'
import { createWorld, step } from '../sim/step'
import { DAYS } from './fixture'

describe.each(DAYS.filter((day) => day.info.seaLions))('sea lions and sharks at $label', (where) => {
  const { info, env } = where
  const { terrain, sea } = env
  const resting = info.seaLions!.filter((a) => a.pose !== 'swim')

  test('resting animals lie on dry and fairly level ground', () => {
    const ashore = bay(where).herd.animals.filter((a) => a.stance)
    expect(ashore).toHaveLength(resting.length)
    for (const { position: p, pitch, roll } of ashore) {
      for (let t = 0; t < 120; t += 0.5) expect(p.y).toBeGreaterThan(sea.height(p.x, p.z, t, p.y) + 0.3)
      expect(Math.hypot(pitch, roll)).toBeLessThan(0.45)
    }
  })

  test('swimming animals stay off the seabed', () => {
    const { world, herd, live } = bay(where)
    const swimming = herd.animals.filter((a) => !a.stance)
    let low = Infinity, shallow = Infinity
    live(280, () => {
      if (world.tick % 30) return
      for (const { kind, position: p, yaw, length } of swimming) {
        for (const d of [-0.5, 0.5]) low = Math.min(low, p.y - terrain.heightAt(p.x + d * length * Math.sin(yaw), p.z + d * length * Math.cos(yaw)))
        if (kind === 'leopard') shallow = Math.min(shallow, -terrain.heightAt(p.x, p.z))
      }
    })
    expect(low).toBeGreaterThan(0.05)
    expect(shallow).toBeGreaterThan(1)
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
