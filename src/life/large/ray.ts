export interface RayRange {
  x: number
  z: number
  radius: number
  depth: number
}

export function glide(range: RayRange, time: number, seed: number) {
  const a = (time * 0.83) / range.radius + seed
  return {
    x: range.x + range.radius * Math.cos(a),
    z: range.z + range.radius * Math.sin(a),
    y: -range.depth + 0.19 * Math.sin(a * 3),
    yaw: Math.PI / 2 - a,
    beat: time * 2.15 + seed,
  }
}
