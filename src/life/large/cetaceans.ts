import type { Sea } from '../../sim/waves'
import type { Terrain } from '../../sim/types'

interface Range {
  x: number
  z: number
  /** Metres below mean sea level. */
  depth: number
  /** Radians from +z towards +x. */
  heading: number
}

/** Two straight runs joined by semicircles. x,z is the centre of the circuit. */
interface Passage extends Range {
  run: number
  radius: number
}

export interface Offshore {
  nursery: Range
  singer: Range
  traveller: Passage
  spinners: Passage
}

interface Water {
  terrain: Pick<Terrain, 'heightAt'>
  sea: Pick<Sea, 'height'>
}

export const whales = ['mother', 'calf', 'traveller', 'singer'] as const
export type Whale = (typeof whales)[number]
const profiles = {
  mother: { length: 15, phase: 3, firstBreath: 190 },
  calf: { length: 4.8, phase: 2, firstBreath: 190 },
  traveller: { length: 14.2, phase: 0, firstBreath: 15 },
  singer: { length: 13.4, phase: 1, firstBreath: 327 },
}
export const podSize = 12
const { sin, cos, PI, min, max, abs } = Math
const turn = 2 * PI
const CIRCLE = 34
const mod = (t: number, period: number) => t - Math.floor(t / period) * period

function ramp(t: number) {
  const a = max(0, min(1, t))
  return a * a * (3 - 2 * a)
}

function offset(home: { x: number; z: number }, yaw: number, side: number, along: number) {
  return {
    x: home.x + cos(yaw) * side + sin(yaw) * along,
    z: home.z - sin(yaw) * side + cos(yaw) * along,
  }
}

function pass(lane: Passage, distance: number, side = 0) {
  const { run, radius, heading } = lane
  const half = run + PI * radius
  const d = mod(distance + run / 2, 2 * half)
  const t = d % half
  const reversed = d >= half ? PI : 0
  const bend = max(0, (t - run) / radius)
  const yaw = heading + reversed + bend
  const centre = offset(lane, heading + reversed, 0, min(run, t) - run / 2)
  return { ...offset(centre, yaw, side - radius, 0), yaw }
}

function level(water: Water, x: number, z: number, time: number) {
  return water.sea.height(x, z, time, water.terrain.heightAt(x, z))
}

// Whales that stay in one place swim slowly round a wide circle.
function linger(home: Range, time: number, t: number, pace: number, calf: boolean) {
  const a = (pace * time + 1.4 * sin(time * 0.17)) / CIRCLE
  const yaw = home.heading + a
  const at = offset(home, home.heading, CIRCLE * (1 - cos(a)), CIRCLE * sin(a))
  if (!calf) return { ...at, yaw }
  const b = turn * ramp((t - 270) / 100)
  return { ...offset(at, yaw, 2.8 + 7 * (1 - cos(b)), 4.8 + 7 * sin(b)), yaw: yaw + b }
}

export function humpback(range: Offshore, role: Whale, water: Water, time: number) {
  const calf = role === 'calf'
  const travelling = role === 'traveller'
  const singer = role === 'singer'
  const home = travelling ? range.traveller : singer ? range.singer : range.nursery
  const { length, phase, firstBreath } = profiles[role]
  const scale = length / 14.2
  const clock = time - firstBreath
  const cycle = mod(clock + 80, 600) - 80
  const t = calf ? mod(cycle - 4 + 80, 300) - 80 : cycle
  const at = travelling ? pass(range.traveller, 1.77 * time + 1.2 * sin(time * 0.19)) : linger(home, time, cycle, singer ? 0.75 : 1.05, calf)
  const { x, z, yaw } = at
  const age = t - 20 * max(0, min(2, Math.round(t / 20)))
  const shallow = ramp((t + 27) / 21) * ramp((68 - t) / 22)
  const breathe = ramp((age + 3.6) / 3.6) * ramp((6.2 - age) / 3.4)
  const roll = ramp((age - 0.4) / 2.5)
  const arch = 0.145 * ramp((age - 0.32) / 1.5) * ramp((4.8 - age) / 2.1)
  const dive = ramp((t - 40) / 5) * ramp((55 - t) / 8)
  const active = travelling ? 1 : 0.55 + 0.45 * ramp((t + 38) / 13) * ramp((78 - t) / 13)
  const blowhole = offset(at, yaw, 0, 5.06 * scale)
  const headWater = shallow ? level(water, blowhole.x, blowhole.z, time) : 0
  const midWater = shallow ? level(water, x, z, time) : 0
  const surface = midWater + (headWater - midWater) * (1 - roll) * breathe
  const depth = home.depth + (calf ? 1.32 : 0) + (travelling ? 1.6 : 0.22) * sin(time * 0.087 + phase)
  const cruise = -depth + shallow * (depth - 3.1 * scale + surface)
  const stroke = time * turn * (calf ? 0.36 : 0.229) + phase + 0.28 * sin(time * 0.59)
  const push = 0.34 + 0.66 * ramp(1.1 + 1.5 * sin(time * 0.213 + phase))
  const effort = active * push * (1 - 0.92 * breathe)
  const rising = ramp((t + 29) / 9) * ramp((-t - 3) / 11)
  const descending = ramp((t - 43) / 8) * ramp((70 - t) / 12)
  const pitch = (singer ? -0.42 : 0) * (1 - active) + (rising - descending) * 0.47 +
    breathe * (0.245 - 0.39 * roll) - 0.66 * dive + 0.026 * effort * sin(stroke)
  const bank = (0.06 + 0.09 * active) * sin(time * 0.18 + phase) * (1 - shallow) + breathe * (0.08 - 0.19 * roll)
  // Free fall in air, with drag once submerged.
  const leap = mod(time - 180 + 20, 1200) - 20
  const jumping = travelling ? ramp((leap + 5) / 4) * ramp((7 - leap) / 6) : 0
  const away = abs(leap)
  const fall = away < 1 ? 4.9 * away ** 2 : 4.9 + 5.88 * (1 - Math.exp((1 - away) / 0.6))
  const air = jumping ? level(water, x, z, time) + 2.55 - fall : 0
  // The blowholes clear the crest first. The highest point then travels aft to the dorsal fin.
  const back = ramp((age - 0.31) / 1.32)
  const y = cruise + (1.18 + 0.94 * back) * scale * breathe
  return {
    ...at, length, stroke, age, surface, dive, arch,
    blowhole: { ...blowhole, y: y + scale * (0.88 * cos(pitch - arch) + 5.45 * sin(pitch - arch)) },
    y: y + jumping * (air - y),
    pitch: pitch + jumping * (1.07 - 1.66 * ramp((leap + 0.45) / 1.9) - pitch),
    bank: bank + jumping * 2.45 * ramp((leap + 0.9) / 1.75),
    effort: effort * (1 - jumping) + jumping * ramp(-leap - 0.5),
    impact: travelling ? leap - 0.55 : Infinity,
  }
}

export function spinner(lane: Passage, index: number, water: Water, time: number) {
  const phase = index * 2.4
  const row = Math.floor(index / 3)
  const side = (index % 3 - 1) * 3.2 + 0.85 * sin(time * 0.41 + phase)
  const d = time * 3.45 + 2 * sin(time * 0.24) - row * 4.35 + 1.18 * sin(phase)
  const at = pass(lane, d, side)
  const clock = time - 9 - row * 0.28 - 0.48 * sin(phase)
  const age = mod(clock + 10, 22) - 10
  const breathe = ramp((age + 5) / 5) * ramp((5 - age) / 5)
  const surface = breathe ? level(water, at.x, at.z, time) : 0
  const spin = mod(Math.round(clock / 22) * 5 + index, 17) === 1
  const air = spin ? max(0, 1 - (age / 0.58) ** 2) : 0
  const depth = lane.depth + 0.73 * sin(time * 0.51 + phase)
  return {
    ...at, age, surface,
    y: -depth + breathe * (depth + surface - 0.05) + 1.65 * air,
    length: 1.9 + 0.17 * cos(phase),
    pitch: -0.4 * sin(PI * age / 5) * Math.sqrt(breathe) - (spin ? 0.96 * sin(PI * age / 1.25) * ramp((1.25 - abs(age)) / 0.7) : 0),
    bank: 0.14 * sin(time * 0.87 + phase) + (spin ? turn * 2 * ramp((age + 0.52) / 1.04) : 0),
    stroke: time * (6.1 + 0.31 * sin(phase)) + phase,
    effort: (0.55 + 0.22 * sin(time * 0.8 + phase)) * (1 - air),
    dive: 0, arch: 0,
    impact: spin ? age - 0.55 : Infinity,
  }
}

export type CetaceanPose = ReturnType<typeof humpback> | ReturnType<typeof spinner>
