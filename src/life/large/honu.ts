import type { Terrain } from '../../sim/types'
import type { Sea } from '../../sim/waves'

export interface HonuHome {
  species?: 'hawksbill'
  x: number
  z: number
  heading: number
  /** Height of the feeding shelf above the surveyed bed. */
  ledge: number
  /** Extra clearance for the shell and paddles on sloping ground. */
  rest: number
  radius: number
  length: number
  tone: number
  offset: number
  depth: number
}

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))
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
  const { radius, length, heading } = home
  const phase = seed * GOLDEN_ANGLE + home.offset
  const period = 16 * radius + 40
  const clock = time + home.offset + 5 * sin(time * 0.019 + phase)
  const visit = Math.floor(clock / period)
  const t = clock - visit * period
  const choice = phase + visit * GOLDEN_ANGLE
  const swim = period - 32 + 9 * sin(choice)
  const depth = home.depth * (1 + 0.085 * sin(choice * 1.73))
  const width = radius * (1 + 0.074 * sin(choice * 3.83))
  const reach = radius * (2 / 3 + 0.079 * cos(choice))
  // Lift clear of the ledge before pulling forward.
  const a = (2 * PI * (travel(t - 3) - travel(t - swim + 9))) / (swim - 12)
  const dx = width * (cos(a) - 1)
  const dz = reach * sin(a)
  const x = home.x + dx * cos(heading) + dz * sin(heading)
  const z = home.z - dx * sin(heading) + dz * cos(heading)
  const yaw = heading + Math.atan2(-width * sin(a), reach * cos(a))
  const level = sea.height(x, z, time, terrain.heightAt(x, z))
  const moving = ramp(t / 6) * ramp((swim - t) / 6)
  const cruising = ramp(t / 10) * ramp((swim - t) / 10)
  const feeding = home.ledge > 0 && sin(choice * 1.48) > -0.63
  const grazing = feeding ? ramp((t - swim) / 3) * ramp((swim + 14 + 5 * cos(choice) - t) / 3) : 0
  const bite = grazing * (0.5 + 0.5 * cos((1.95 + 0.32 * sin(choice)) * t + phase))
  const ascent = t - swim * (0.5 + 0.09 * cos(choice * 1.31))
  const breath = ramp((8 + depth * 3 - Math.abs(ascent)) / (6 + depth * 3))
  const lift = ramp((4 - Math.abs(ascent)) / 2)
  const stroke = time * (1.64 + 0.12 * sin(phase)) + phase + 0.23 * sin(time * 0.53 + phase)
  const effort = cruising * (1 - 0.82 * lift) * (0.12 + 0.88 * ramp(1.2 + 1.6 * sin(time * 0.35 + phase)))
  const resting = (1 - grazing) * (1 - moving)
  const rise = home.rest + (home.ledge - home.rest) * grazing
  const bed = terrain.heightAt(home.x, home.z) + rise
  const cruise = min(-depth + 0.07 * sin(time * 0.46 + phase), level - 0.49 * length)
  const submerged = bed + 0.15 * length
  const y = submerged + (cruise - submerged) * cruising + (level - 0.192 * length - cruise) * breath
  const pitch =
    0.095 * resting -
    0.065 * grazing +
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
    bank: moving * (0.055 + 0.09 * cos(a) ** 2 + 0.045 * sin(stroke * 0.5)) * (1 - breath),
    neck: 0.16 * resting + 0.42 * lift - 0.16 * grazing - 0.23 * bite + 0.027 * sin(time * 1.8 + phase),
    look: (0.09 + 0.12 * grazing) * sin(time * 0.67 + phase),
  }
}

export type Pose = ReturnType<typeof honu>
