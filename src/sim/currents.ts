export interface Rip {
  x: number
  z: number
  dx: number
  dz: number
  length: number
  width: number
  speed: number
}

function channel(x: number, z: number, endX: number, endZ: number, width: number, speed: number): Rip {
  const length = Math.hypot(endX - x, endZ - z)
  return { x, z, dx: (endX - x) / length, dz: (endZ - z) / length, width, length, speed }
}

// Return flow through Cable Channel, off the river mouth, along Shores and west of the cay.
const channels: Record<string, Rip> = {
  'hanauma-bay': channel(-382, -89, -201, -86, 14, 0.55),
  'waimea-bay': channel(228, 299, 12, 215, 23, 1.35),
  'la-jolla': channel(683, -340, 490, -357, 18, 0.65),
  'trunk-bay': channel(-114, 287, -129, 185, 12, 0.33),
}

export function ripAt(site: string, swell: number): Rip | undefined {
  const rip = channels[site]
  if (!rip) return
  const speed = site === 'waimea-bay' ? rip.speed * Math.sqrt(swell) : rip.speed
  return { ...rip, speed }
}

const unit = (x: number) => Math.min(1, Math.max(0, x))

/** Offshore speed in m/s. The jet fans out and slows beyond the surf. */
export function offshore(r: Rip, x: number, y: number, z: number, time: number, floor: number): number {
  const along = (x - r.x) * r.dx + (z - r.z) * r.dz
  if (along <= 0 || along >= r.length || floor >= 0 || y < -6) return 0
  const across = (x - r.x) * r.dz - (z - r.z) * r.dx
  const width = r.width * (0.75 + along / r.length)
  const core = unit(1 - (across / width) ** 2)
  const strength = unit(along / 30) * unit((r.length - along) / (0.45 * r.length))
  const pulse = 0.85 + 0.15 * Math.sin(time * 0.14 - along * 0.03)
  return r.speed * strength * core ** 2 * pulse * unit(-floor / 1.1) * unit(1 + y / 6)
}
