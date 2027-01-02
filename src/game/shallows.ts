import type { CreateFeature } from './game'

/** Keep the last shallow patch as a way back even over a flat stretch of deep water. */
export const shallows: CreateFeature = game => {
  let back: { x: number; z: number } | undefined
  let warned = -Infinity
  return {
    arrive() {
      back = undefined
      warned = -Infinity
    },
    intent(input) {
      const { swimmer: s, world, settings, environment: { terrain, sea } } = game
      if (!settings.shallow || s.passage || s.ride || s.crew || s.vitals?.out) {
        back = undefined
        return input
      }
      const { x, z } = s.position
      const depth = sea.level - terrain.heightAt(x, z)
      if (depth < 4) {
        back ??= { x, z }
        back.x = x
        back.z = z
        return input
      }
      if (!back) {
        const entry = game.site.info.entries.find(e => e.id === game.choices.entry) ?? game.site.info.entries[0]!
        back = { x: entry.x, z: entry.z }
      }
      const distance = Math.hypot(back.x - x, back.z - z) || 1
      const dx = (back.x - x) / distance, dz = (back.z - z) / distance
      const mix = Math.min(1, (depth - 4) / 2)
      if (mix > 0.35 && world.time - warned > 8) {
        game.hud.say('Deep water ahead. Guiding you back to the shallows.', 4, true)
        warned = world.time
      }
      const sin = Math.sin(input.yaw), cos = Math.cos(input.yaw)
      return { ...input, fast: false, forward: input.forward * (1 - mix) - (dx * sin + dz * cos) * mix,
        strafe: input.strafe * (1 - mix) + (dx * cos - dz * sin) * mix,
        vertical: Math.max(input.vertical, s.mode === 'underwater' ? mix : 0) }
    },
  }
}
