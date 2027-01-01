import type { HeightGrid } from '../site/site'

/** Where giant kelp grows. */
export interface KelpInfo {
  /** Outlines of the forests, as x and z. */
  forests: [number, number][][]
  /** Shallowest and deepest water it stands in. */
  depth: [number, number]
  /** Metres between neighbours where it is thickest. */
  spacing: number
}

/** One plant: a bundle of fronds from a single holdfast. */
export interface Kelp {
  x: number
  /** Height of the rock it holds on to. */
  y: number
  z: number
  /** How many fronds reach for the surface. */
  fronds: number
  /** A lasting random number, 0 to 1. */
  quirk: number
}

/** What the plants need to know about the bottom. */
export interface Rock {
  readonly site: Pick<HeightGrid, 'heightAt'>
  /** 0 on clean sand, 1 on broken rock. */
  brokenAt(x: number, z: number): number
}

const { floor, sin, min, max } = Math

const ramp = (a: number, b: number, v: number) => min(1, max(0, (v - a) / (b - a)))

function inside(area: readonly [number, number][], x: number, z: number): boolean {
  let within = false
  area.forEach(([a, b], i) => {
    const [c, d] = area[(i + 1) % area.length]!
    if (b > z !== d > z && x < a + ((z - b) * (c - a)) / (d - b)) within = !within
  })
  return within
}

function chance(i: number, j: number) {
  let seed = Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ 0x51ed27
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

/** How thick the forest is, 0 to 1. Winding lanes and a few clearings stay open. */
function thick(x: number, z: number): number {
  const a = sin(x * 0.071 + 1.9 * sin(z * 0.043)) * sin(z * 0.089 + 1.4 * sin(x * 0.037 + 2))
  const lane = Math.abs(sin(x * 0.041 - z * 0.055 + 1.6 * sin(z * 0.031 + x * 0.019)))
  return ramp(-0.75, 0.1, a) * ramp(0.07, 0.3, lane)
}

/** Every plant of a place, always the same ones. */
export function growKelp({ forests, depth, spacing }: KelpInfo, rock: Rock): Kelp[] {
  const plants: Kelp[] = []
  for (const area of forests) {
    const xs = area.map((p) => p[0])
    const zs = area.map((p) => p[1])
    for (let i = floor(min(...xs) / spacing); i * spacing < max(...xs); i++) {
      for (let j = floor(min(...zs) / spacing); j * spacing < max(...zs); j++) {
        const rand = chance(i, j)
        for (let n = 0; n < 4; n++) rand()
        const x = (i + 0.1 + rand() * 0.8) * spacing
        const z = (j + 0.1 + rand() * 0.8) * spacing
        const luck = rand()
        const quirk = rand()
        if (!inside(area, x, z)) continue
        const y = rock.site.heightAt(x, z)
        // Thins out towards the deepest and the shallowest places.
        const fits = ramp(depth[0], depth[0] + 1.5, -y) * ramp(depth[1], depth[1] - 3, -y)
        if (luck > fits * thick(x, z) * ramp(0.3, 0.5, rock.brokenAt(x, z))) continue
        plants.push({ x, y, z, quirk, fronds: 7 + floor(rand() * 9) })
      }
    }
  }
  return plants
}
