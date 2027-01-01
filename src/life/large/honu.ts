import type { Terrain } from '../../sim/types'
import type { Sea } from '../../sim/waves'

export interface HonuHome {
  x: number
  z: number
  radius: number
  length: number
  tone: number
  offset: number
  depth: number
}

const { sin, cos, min, max, PI } = Math

function ramp(t: number) {
  const u = max(0, min(1, t))
  return u * u * (3 - 2 * u)
}

// Integral of the speed ramp. The feet stay planted throughout a stop.
function travel(t: number) {
  return t < 0 ? 0 : t < 6 ? 3 * (t / 6) ** 3 * (2 - t / 6) : t - 3
}

export function honu(home: HonuHome, seed: number, terrain: Terrain, sea: Pick<Sea, 'height'>, time: number) {
  const { radius, length, depth } = home
  const phase = seed * 2.39996 + home.offset
  const swim = 16 * radius + 6
  const period = swim + 32
  const t = (time + home.offset) % period
  const a = (2 * PI * (travel(t) - travel(t - swim + 6))) / (swim - 6)
  const x = home.x + radius * cos(a)
  const z = home.z + radius * (2 / 3) * sin(a)
  const yaw = Math.atan2(-sin(a), (2 / 3) * cos(a))
  const ground = terrain.heightAt(x, z)
  const level = sea.height(x, z, time, ground)
  const moving = ramp(t / 6) * ramp((swim - t) / 6)
  const cruising = ramp(t / 14) * ramp((swim - t) / 14)
  const grazing = ramp((t - swim) / 3) * ramp((swim + 16 - t) / 3)
  const bite = grazing * (0.5 + 0.5 * cos(2.1 * t + phase))
  const ascent = t - swim * 0.5
  const breath = ramp((8 + depth * 3 - Math.abs(ascent)) / (6 + depth * 3))
  const lift = ramp((4 - Math.abs(ascent)) / 2)
  const stroke = time * (1.64 + 0.12 * sin(phase)) + phase + 0.23 * sin(time * 0.53 + phase)
  const effort = cruising * (1 - 0.82 * lift) * (0.12 + 0.88 * ramp(1.2 + 1.6 * sin(time * 0.35 + phase)))
  const bed = terrain.heightAt(home.x + radius, home.z)
  const cruise = min(-depth + 0.07 * sin(time * 0.46 + phase), level - 0.49 * length)
  const slope =
    (terrain.heightAt(home.x + radius, home.z + length * 0.45) - terrain.heightAt(home.x + radius, home.z - length * 0.45)) /
    (length * 0.9)
  const tilt = (terrain.heightAt(home.x + radius + 0.35, home.z) - terrain.heightAt(home.x + radius - 0.35, home.z)) / 0.7
  const submerged = bed + 0.15 * length
  const y = submerged + (cruise - submerged) * cruising + (level - 0.2 * length - cruise) * breath
  const pitch =
    slope * (1 - cruising) +
    moving * (0.26 * cos(a / 2) * (1 - cruising) + 0.03 * sin(stroke) * effort) +
    breath * (0.32 - 0.55 * ramp((ascent - 1.6) / 4))
  return {
    x,
    y,
    z,
    yaw,
    pitch,
    stroke,
    effort,
    moving,
    bank: tilt * (1 - cruising) + moving * (0.055 + 0.09 * cos(a) ** 2 + 0.045 * sin(stroke * 0.5)) * (1 - breath),
    neck: 0.31 * lift - 0.1 * grazing - 0.19 * bite + 0.027 * sin(time * 1.8 + phase),
    look: (0.09 + 0.12 * grazing) * sin(time * 0.67 + phase),
  }
}

export type Pose = ReturnType<typeof honu>
