import type { City } from '../city'
import { clamp, dice, smooth } from './field'
import type { Names } from './names'
import type { Shore } from './shore'

const { cos, hypot, min, PI, round, sin, sqrt } = Math

/** Nearest that a tower may stand, past the streets and houses of the place itself, and furthest that one could still be made out. */
const FROM = 1250, TO = 26000
const MOST = 1400

/** Towers where a city of more than half a million lies within sight. Which ones stand where is made up. */
export function cityOf(shore: Shore, names: Names, seed: number): City | undefined {
  const { middle, around, altitude } = shore
  const cities = names.cities(middle, 34).filter((c) => c.size >= 57)
  if (!cities.length) return
  const random = dice(seed ^ 0x51c1)
  const towers: number[] = []
  const land = (x: number, z: number) => around.at(x, z) - altitude
  const stand = (x: number, z: number, size: number, centre: number) => {
    const away = hypot(x, z)
    if (away < FROM || away > TO) return
    const ground = land(x, z)
    if (ground < 1.2 || ground > 160 || land(x + 90, z) < 0.8 || land(x - 90, z) < 0.8 || land(x, z + 90) < 0.8 || land(x, z - 90) < 0.8) return
    // Nobody builds towers on a steep hillside.
    if (Math.abs(land(x + 120, z) - land(x - 120, z)) + Math.abs(land(x, z + 120) - land(x, z - 120)) > 46) return
    const great = smooth(57, 72, size)
    const tall = 20 + 34 * random() + (50 + 220 * great) * (0.3 + 0.7 * centre) * random() ** 1.9
    const wide = 16 + 20 * random() + tall * 0.05
    // Near the eye they keep to the height of the houses beside them.
    const high = min(tall, 26 + Math.max(0, away - FROM) * 0.1)
    towers.push(round(x), round(z), round(wide), round(wide * (0.6 + random() * 0.6)), round(high), round(ground), round(random() * 157) / 100, round(random() * 1000) / 1000)
  }
  for (const c of cities) {
    // A million people fill a circle of about seven kilometres across.
    const wide = 3500 * 10 ** ((c.size - 60) / 24)
    const many = round(clamp((c.size - 55) * 24, 40, 640))
    for (let n = 0; n < many * 3 && towers.length < MOST * 8; n++) {
      const a = random() * 2 * PI, r = wide * sqrt(-Math.log(1 - random() * 0.97)) * 0.75
      stand(c.x + sin(a) * r, c.z + cos(a) * r, c.size, Math.exp(-((r / (wide * 0.5)) ** 2)))
    }
    // Along the water of a great city they stand in rows.
    if (hypot(c.x, c.z) > wide * 1.6 + 6000) continue
    for (let n = 0; n < many * 5 && towers.length < MOST * 8; n++) {
      const a = random() * 2 * PI, r = FROM + 7000 * random() ** 1.3
      const x = sin(a) * r, z = cos(a) * r
      const shoreside = [0, 1, 2, 3, 4, 5].some((k) => land(x + 420 * sin((k * PI) / 3), z + 420 * cos((k * PI) / 3)) <= 0)
      if (shoreside) stand(x, z, c.size, 0.4)
    }
  }
  return towers.length > 12 * 8 ? { name: cities[0]!.name, towers } : undefined
}
