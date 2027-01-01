import type { Entry } from '../site/site'
import type { Environment, Intent, Swimmer, World } from './types'

export function createWorld(): World {
  return { tick: 0, time: 0, swimmers: {} }
}

export function createSwimmer(id: string, entry: Entry, env: Environment): Swimmer {
  return {
    id,
    position: { x: entry.x, y: env.terrain.heightAt(entry.x, entry.z), z: entry.z },
    velocity: { x: 0, y: 0, z: 0 },
    yaw: Math.atan2(entry.x - entry.facing[0], entry.z - entry.facing[1]),
    pitch: 0,
    mode: 'walk',
    activity: 'swim',
    stroke: 'freestyle',
    phase: 0,
    effort: 0,
    prone: 0,
    immersion: 0,
    grounded: true,
    height: 1.8,
    abilities: {
      walkSpeed: 1.5,
      runSpeed: 4,
      swimSpeed: 1.3,
      fastSwimSpeed: 3,
      breath: Infinity,
      maxDepth: Infinity,
    },
  }
}

/** Advances the world in place by exactly one TICK. */
export function step(world: World, intents: Readonly<Record<string, Intent>>, env: Environment): void {
  void intents
  void env
  world.tick++
  world.time = world.tick / 60
}
