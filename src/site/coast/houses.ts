import type { Town } from '../town'
import { bumps, clamp, dice } from './field'
import type { Lay } from './land'
import type { Nature } from './nature'
import type { Shore } from './shore'

const { atan2, cos, hypot, max, min, sin, round } = Math

/** Streets and houses behind the beach, as many as suit the nearest town. They are made up: no map of real ones is asked. */
export function houses(shore: Shore, lay: Lay, nature: Nature, people: number, seed: number): Town | undefined {
  // `people` is ten times the logarithm of how many live in the town.
  const wanted = round(clamp((people - 24) * 7, 0, 210))
  if (wanted < 12) return
  const random = dice(seed ^ 0x70a7)
  const choice = bumps(seed ^ 0x3c)
  const { out, beach } = shore
  const ground = lay.bare
  const town: Town = { buildings: [], roads: [], lawns: [], rails: [], lamps: [], palms: [] }
  /** The way straight inland. */
  const inland = (x: number, z: number) => {
    const gx = out.at(x + 20, z) - out.at(x - 20, z), gz = out.at(x, z + 20) - out.at(x, z - 20)
    const g = max(0.01, hypot(gx, gz))
    return { x: gx / g, z: gz / g }
  }
  /** Follows the shore at a fixed distance, from behind the beach, one way or the other. */
  const along = (away: number, way: number): [number, number][] => {
    const line: [number, number][] = []
    let x = beach.x - beach.dx * away, z = beach.z - beach.dz * away
    for (let n = 0; n < 90; n++) {
      const up = inland(x, z)
      const off = away - out.at(x, z)
      x += up.x * off * 0.7
      z += up.z * off * 0.7
      const flat = Math.abs(ground(x + 7, z) - ground(x - 7, z)) + Math.abs(ground(x, z + 7) - ground(x, z - 7))
      if (Math.abs(x) > 770 || Math.abs(z) > 720 || flat > 4.5 || Math.abs(out.at(x, z) - away) > 14) break
      line.push([x, z])
      x += -up.z * way * 14
      z += up.x * way * 14
    }
    return line
  }
  const tall = people > 52 ? 5 : people > 46 ? 3 : people > 40 ? 2 : 1
  const rows = wanted > 120 ? 4 : wanted > 60 ? 3 : wanted > 25 ? 2 : 1
  const boxes: { x: number; z: number; r: number }[] = []
  for (let row = 0; row < rows; row++) {
    const away = 86 + row * 62
    const street = [...along(away, -1).toReversed(), ...along(away, 1).slice(1)]
    if (street.length < 5) break
    town.roads.push({ way: row ? 1 : 0, half: row ? 2.3 : 3.2, line: street })
    for (let i = 1; i < street.length - 1; i++) {
      const [x, z] = street[i]!
      const [nx, nz] = street[i + 1]!
      const up = inland(x, z)
      if (i % 2 === 0 && row < 2) town.lamps.push({ x: x - up.x * 4.4, z: z - up.z * 4.4, turn: atan2(up.z, up.x) })
      if (nature.palms && i % 2 && !row) town.palms.push([x - up.x * 6, z - up.z * 6])
      if (town.buildings.length >= wanted) continue
      for (const [side, set] of [[1, 15], ...(row ? [[-1, 15] as const] : [])] as const) {
        if (random() > 0.55 + 0.4 * choice(x / 130, z / 130) + (people - 40) / 60) continue
        const wide = 8 + random() * 6, deep = 7 + random() * 4
        const back = set + deep / 2 + random() * 3
        const cx = x + up.x * back * side, cz = z + up.z * back * side
        const r = hypot(wide, deep) / 2
        if (Math.abs(cx) > 760 || Math.abs(cz) > 710 || out.at(cx, cz) < 70 || boxes.some((b) => hypot(b.x - cx, b.z - cz) < b.r + r + 1.5)) continue
        const turn = atan2(nz - z, nx - x)
        const [c, s] = [cos(turn), sin(turn)]
        const corner = (u: number, v: number): [number, number] => [cx + u * c - v * s, cz + u * s + v * c]
        const outline = [corner(-wide / 2, -deep / 2), corner(wide / 2, -deep / 2), corner(wide / 2, deep / 2), corner(-wide / 2, deep / 2)]
        const levels = outline.map(([a, b]) => ground(a, b))
        if (max(...levels) - min(...levels) > 2.6 || min(...levels) < lay.berm) continue
        boxes.push({ x: cx, z: cz, r })
        const storeys = 1 + Math.floor(random() ** 1.6 * tall)
        const u = cx * c + cz * s, v = -cx * s + cz * c
        const flat = storeys > 2 || (nature.rain < 350 && random() < 0.8)
        town.buildings.push({ storeys, use: !row && random() < 0.35 ? (storeys > 2 ? 2 : 1) : 0, turn, outline, roofs: flat ? [] : [[u - wide / 2, v - deep / 2, u + wide / 2, v + deep / 2]] })
      }
    }
  }
  if (!town.roads.length || town.buildings.length < 6) return
  // A way down to the sand.
  const top: [number, number] = [beach.x - beach.dx * 86, beach.z - beach.dz * 86]
  town.roads.push({ way: 2, half: 1.3, line: [top, [beach.x - beach.dx * 62, beach.z - beach.dz * 62], [beach.x - beach.dx * 40, beach.z - beach.dz * 40]] })
  town.lamps = town.lamps.filter((l) => boxes.every((b) => hypot(b.x - l.x, b.z - l.z) > b.r + 0.8))
  town.palms = town.palms.filter(([x, z]) => boxes.every((b) => hypot(b.x - x, b.z - z) > b.r + 1.5))
  return town
}
