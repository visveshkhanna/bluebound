import { Vector3 } from 'three/webgpu'

/** Direction towards the sun. */
export const SUN = new Vector3(-0.55, 0.74, 0.4).normalize()

/** Direction sunlight travels once it has bent into flat water. */
export const SUN_BELOW = (() => {
  const down = Math.sqrt(1 - (1 - SUN.y * SUN.y) / 1.333 ** 2)
  return new Vector3(-SUN.x / 1.333, -down, -SUN.z / 1.333)
})()
