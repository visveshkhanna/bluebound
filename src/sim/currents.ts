export interface Rip {
  x: number
  z: number
  dx: number
  dz: number
  length: number
  width: number
  speed: number
}

/** A narrow current off a beach, in m/s. With `swell` it runs faster the bigger the waves are. */
export interface RipInfo {
  from: [number, number]
  to: [number, number]
  width: number
  speed: number
  swell?: true
}

export function ripAt({ rip }: { rip?: RipInfo }, swell: number): Rip | undefined {
  if (!rip) return
  const { from: [x, z], to: [endX, endZ], width, speed } = rip
  const length = Math.hypot(endX - x, endZ - z)
  return { x, z, dx: (endX - x) / length, dz: (endZ - z) / length, width, length, speed: rip.swell ? speed * Math.sqrt(swell) : speed }
}

const unit = (x: number) => Math.min(1, Math.max(0, x))

/** Offshore speed in m/s. The jet fans out and slows beyond the surf. */
export function offshore(r: Rip, x: number, y: number, z: number, time: number, floor: number, level = 0): number {
  y -= level
  floor -= level
  const along = (x - r.x) * r.dx + (z - r.z) * r.dz
  if (along <= 0 || along >= r.length || floor >= 0 || y < -6) return 0
  const across = (x - r.x) * r.dz - (z - r.z) * r.dx
  const width = r.width * (0.75 + along / r.length)
  const core = unit(1 - (across / width) ** 2)
  const strength = unit(along / 30) * unit((r.length - along) / (0.45 * r.length))
  const pulse = 0.85 + 0.15 * Math.sin(time * 0.14 - along * 0.03)
  // At low tide more of the flow passes through the channel.
  const tide = Math.min(1.4, Math.max(0.7, 1 - 0.3 * level))
  return tide * r.speed * strength * core ** 2 * pulse * unit(-floor / 1.1) * unit(1 + y / 6)
}
