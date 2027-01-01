/** Travelling sine waves. The simulation and the water surface both read this list, so they agree. */
export interface Wave {
  /** Unit direction of travel. */
  dx: number
  dz: number
  /** Metres from rest to crest in deep water. */
  amplitude: number
  /** Radians per metre. */
  k: number
  /** Radians per second. */
  omega: number
  phase: number
}

function wave(degreesFromNorth: number, length: number, amplitude: number, phase: number): Wave {
  const a = (degreesFromNorth * Math.PI) / 180
  const k = (2 * Math.PI) / length
  return { dx: Math.sin(a), dz: -Math.cos(a), amplitude, k, omega: Math.sqrt(9.81 * k), phase }
}

/** Swell enters from the open south-east and runs towards the beach. */
export const WAVES: readonly Wave[] = [
  wave(-48, 38, 0.12, 0),
  wave(-36, 21, 0.06, 1.7),
  wave(-62, 11, 0.03, 4.1),
  wave(-20, 6.3, 0.012, 2.6),
]

/** Waves shrink over shallow ground: 0 on dry land, 1 from 6 m depth. */
export function waveScale(groundHeight: number): number {
  const t = Math.min(1, Math.max(0, -groundHeight / 6))
  return t * t * (3 - 2 * t) * 0.8 + 0.2 * Math.min(1, t * 6)
}

export function surfaceHeight(x: number, z: number, time: number, groundHeight: number): number {
  let y = 0
  for (const w of WAVES) y += w.amplitude * Math.sin(w.k * (w.dx * x + w.dz * z) - w.omega * time + w.phase)
  return y * waveScale(groundHeight)
}
