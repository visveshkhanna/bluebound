import type { Terrain } from '../../sim/types'

export interface StingrayHome {
  x: number
  z: number
  radius: number
  width: number
  offset: number
}

const { sin, cos, PI, atan, min, max } = Math

export function forage(home: StingrayHome, terrain: Pick<Terrain, 'heightAt'>, time: number) {
  const { radius, width, offset } = home
  const t = (time + offset) % 134
  // One circuit with a long stop on the sand and a gentle start and finish.
  const u = max(0, min(1, (t - 29) / 100))
  const angle = 2 * PI * (u - sin(2 * PI * u) / (2 * PI))
  const yaw = angle + offset
  const x = home.x + radius * (cos(offset) - cos(yaw))
  const z = home.z + radius * (sin(yaw) - sin(offset))
  const height = (a: number, b: number) => terrain.heightAt(x + a * cos(yaw) + b * sin(yaw), z + b * cos(yaw) - a * sin(yaw))
  const lift = Math.sin(PI * u) ** 2
  const y = height(0, 0) + width * (0.017 + lift * (0.37 + 0.13 * sin(0.37 * time)))
  const pitch = atan(height(0, 0.5) - height(0, -0.5))
  const roll = atan(height(0.5, 0) - height(-0.5, 0)) - lift * 0.06
  return { x, y, z, yaw, pitch, roll, lift, phase: time * 3.7 + offset }
}
