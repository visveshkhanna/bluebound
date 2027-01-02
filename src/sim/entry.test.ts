import { expect, test } from 'vitest'
import { DAYS } from '../site/fixture'
import { Ground } from '../view/ground'
import { beach, CRAFTS, createCraft, onHull, takeCraft } from './craft'
import { launchAt, refusal } from './launch'
import { createSwimmer, createWorld, step } from './step'
import type { Intent } from './types'

test.each(DAYS)('$label has room to walk in and launch a craft slightly off course', ({ env, info }) => {
  const ground = info.entries.some(e => e.sandChannel) && new Ground(env.terrain, info)
  for (const e of info.entries.filter(e => !e.aboard)) {
    const launch = launchAt(env, info.entries, e, CRAFTS.length)
    for (const angle of [-5, 0, 5]) {
      const turn = angle * Math.PI / 180
      const world = createWorld()
      const s = world.swimmers.me = createSwimmer('me', e, env)
      const input: Intent = { forward: 1, strafe: 0, yaw: s.yaw + turn, pitch: 0, vertical: 0, fast: false, stroke: 'freestyle', activity: 'swim' }
      const where = e.name + ' ' + angle
      let rough = 0
      for (let i = 0; i < 15000 && s.mode !== 'surface'; i++) {
        step(world, { me: input }, env)
        const { x, z } = s.position
        if (ground && e.sandChannel && s.mode === 'wade' && env.sea.level - env.terrain.heightAt(x, z) > 0.25)
          rough = Math.max(rough, ground.brokenAt(x, z))
      }
      expect.soft(s.mode, where).toBe('surface')
      expect.soft(rough, where).toBeLessThanOrEqual(0.52)
      CRAFTS.forEach((kind, i) => {
        if (refusal(env, kind)) return
        const spot = launch!.spots[i]!
        const c = createCraft(kind, spot.x, spot.z, spot.yaw + turn)
        const w = createWorld()
        const rider = w.swimmers.me = createSwimmer('me', e, env)
        w.crafts = [c]
        beach(c, env, spot.x, spot.z, spot.yaw + turn)
        Object.assign(rider.position, { ...onHull(c, 1, 0), y: c.y })
        takeCraft(w, rider, 0, env)
        const intent = { ...input, forward: 0, yaw: c.yaw, activity: kind }
        for (let n = 0; n < 3600 && rider.crew?.phase !== 'ride'; n++) step(w, { me: intent }, env)
        expect.soft(rider.crew?.phase, where + ' ' + kind).toBe('ride')
      })
    }
  }
}, 60000)
