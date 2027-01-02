import type { SeaLion } from '../../life/large/homes'
import type { Mark } from '../../game/races'
import type { Cycle } from '../seasons'
import type { Frost, PodHome, SealHome, SmallLife } from '../sealife'
import type { ColdLife } from './ranges'

const { atan2, cos, hypot, max, min, PI, round, sin, sqrt } = Math

/** What a place needs to know to settle its animals. */
export interface Ground {
  cold: ColdLife
  /** Where everyone walks in, and the way out to sea. */
  start: Mark
  beach: { x: number; z: number; dx: number; dz: number }
  /** Places to keep clear of ice, and how far. */
  busy: (Mark & { r: number })[]
  /** Landing places far enough from people. */
  quiet: Mark[]
  ground(x: number, z: number): number
  /** Metres from the shore, positive over land. */
  out(x: number, z: number): number
  inside(x: number, z: number, room?: number): boolean
  random(): number
  tide: number
}

export interface Settled {
  seals: SealHome[]
  lions: SeaLion[]
  pods: PodHome[]
  small?: SmallLife
  frost?: Frost
  visitors: Cycle['visitors']
}

const tenth = (v: number) => round(v * 10) / 10

/** Puts cold-water animals, and drifting ice, where a place has room for them. */
export function settle(g: Ground): Settled {
  const { cold, start, beach, busy, quiet, ground, out, inside, random, tide } = g
  const between = (a: number, b: number) => a + (b - a) * random()
  const runs = atan2(beach.dz, -beach.dx)
  const deepBy = (depth: number, x: number, z: number, room: number) => {
    for (let n = 0; n < 8; n++) if (-ground(x + room * sin((n * PI) / 4), z + room * cos((n * PI) / 4)) < depth) return false
    return -ground(x, z) >= depth
  }
  const free = (x: number, z: number, room: number) => busy.every((b) => hypot(b.x - x, b.z - z) > b.r + room)
  /** A spot `from` to `to` metres off the beach, tried at random. */
  const find = (from: number, to: number, wide: number, fits: (x: number, z: number) => boolean, tries = 260): Mark | undefined => {
    for (let n = 0; n < tries; n++) {
      const s = between(from, to), t = between(-wide, wide)
      const x = tenth(beach.x + beach.dx * s - beach.dz * t), z = tenth(beach.z + beach.dz * s + beach.dx * t)
      if (inside(x, z, 20) && fits(x, z)) return { x, z }
    }
    return
  }
  const made: Settled = { seals: [], lions: [], pods: [], visitors: [] }

  // Seals ashore lie by the water's edge, heads inland, and go in and out by the shortest way.
  const beds: Mark[] = []
  if (cold.seal === 'Harbour seal') {
    for (const q of quiet) {
      if (beds.length === 4) break
      if (hypot(q.x - start.x, q.z - start.z) < 110 || beds.some((b) => hypot(b.x - q.x, b.z - q.z) < 3.4) || (beds[0] && hypot(beds[0].x - q.x, beds[0].z - q.z) > 26)) continue
      const e = 8
      const gx = out(q.x + e, q.z) - out(q.x - e, q.z), gz = out(q.x, q.z + e) - out(q.x, q.z - e), long = hypot(gx, gz) || 1
      const dry = tide * 0.8 + 0.35
      let bed: Mark | undefined, door: Mark | undefined
      for (let d = 30; d > -2; d -= 0.5) {
        const x = q.x + (gx / long) * d, z = q.z + (gz / long) * d
        if (ground(x, z) > dry && ground(x, z) < dry + 0.5) bed = { x: tenth(x), z: tenth(z) }
      }
      if (!bed) continue
      for (let d = 0; d < 34 && !door; d += 0.5) {
        const x = bed.x - (gx / long) * d, z = bed.z - (gz / long) * d
        if (ground(x, z) > ground(bed.x, bed.z) + 0.3) break
        if (-ground(x, z) > 1.8 + tide * 0.5) door = { x: tenth(x), z: tenth(z) }
      }
      if (!door || !inside(door.x, door.z, 8)) continue
      beds.push(bed)
      const heading = atan2(gx, gz) + between(-0.7, 0.7)
      made.seals.push({ species: 'Harbour seal', on: 'shore', ...bed, heading: tenth(heading), length: tenth(between(1.35, 1.75)), door, radius: 45, depth: 3 })
    }
    for (let n = 0; n < 2; n++) {
      const p = find(50, 190 + n * 190, 150 + n * 150, (x, z) => deepBy(2.6, x, z, 12) && -ground(x, z) < 16)
      if (p) made.seals.push({ species: 'Harbour seal', on: 'sea', ...p, heading: n, length: tenth(between(1.4, 1.75)), radius: 40, depth: 3 })
    }
  }
  if (cold.furSeals) {
    for (let n = 0; n < 3; n++) {
      const p = find(70, 460, 400, (x, z) => deepBy(3, x, z, 18) && -ground(x, z) < 15)
      if (p) made.lions.push({ ...p, heading: n, length: tenth(1.6 + n * 0.2), offset: 3 + n * 9, pose: 'swim', radius: 12, species: 'Brown fur seal' })
    }
  }

  // Groups at sea keep to a lane, each species further out than the last.
  const lane = (depth: number, from: number, room: number) => {
    for (let s = from; s < 2300; s += 50) for (const t of [0, 180, -180, 360, -360]) {
      const x = round(beach.x + beach.dx * s - beach.dz * t), z = round(beach.z + beach.dz * s + beach.dx * t)
      if (Math.abs(x) > 2500 || Math.abs(z) > 2300 || !inside(x, z, 40)) continue
      const clear = [-1, -0.5, 0, 0.5, 1].every((k) => -ground(x + sin(runs) * room * k, z + cos(runs) * room * k) > depth && inside(x + sin(runs) * room * k, z + cos(runs) * room * k, 20))
      if (clear) return { x, z }
    }
    return
  }
  const HABITS = { 'Harbour porpoise': [5.5, 170, 3, 4, 110], Beluga: [7, 260, 5, 4.5, 130], 'Killer whale': [11, 430, 4, 8, 190] } as const
  for (const species of cold.pods) {
    const [depth, from, count, keep, room] = HABITS[species]
    const p = lane(depth, from, room) ?? lane(depth, from, room / 2)
    if (p) made.pods.push({ species, ...p, heading: runs, run: room * 1.6, radius: 26, depth: keep, count })
  }

  const small: SmallLife = {}
  const jellies: NonNullable<SmallLife['jellies']> = []
  if (cold.moons) for (let n = 0; n < 2; n++) {
    const p = find(45 + n * 90, 150 + n * 270, 90 + n * 150, (x, z) => deepBy(3, x, z, 14))
    if (p) jellies.push({ kind: 'moon', ...p, radius: 26, depth: min(5, -ground(p.x, p.z) * 0.5), count: 26 })
  }
  if (cold.manes) for (let n = 0; n < 2; n++) {
    const p = find(90 + n * 60, 240 + n * 180, 130 + n * 170, (x, z) => deepBy(4.5, x, z, 16))
    if (p) jellies.push({ kind: 'mane', ...p, radius: 60, depth: 3, count: 3 })
  }
  if (jellies.length) small.jellies = jellies
  if (cold.crab) small.crab = cold.crab
  if (cold.floor.length) small.floor = cold.floor
  const rafts: NonNullable<SmallLife['rafts']> = []
  for (const [kind, has, count, from] of [['eider', cold.eiders, 9, 60], ['puffin', cold.puffins, 14, 150]] as const) {
    const p = has && find(from, from + 130, 130, (x, z) => deepBy(3.4, x, z, 24) && free(x, z, 10))
    if (p) rafts.push({ kind, ...p, radius: 22, count })
  }
  if (rafts.length) small.rafts = rafts
  if (rafts.some((r) => r.kind === 'puffin')) made.visitors.push({ species: 'Atlantic puffin', first: 4, last: 8, residents: 0, note: 'Puffins are here April to August.' })
  if (cold.manes && !cold.ice) made.visitors.push({ species: 'Lion’s mane jellyfish', first: 5, last: 10, residents: 0, note: 'Lion’s mane jellyfish drift in May to October.' })
  if (Object.keys(small).length) made.small = small
  if (cold.ice) freeze(g, made, { between, deepBy, free, find })
  return made
}

interface Tools {
  between(a: number, b: number): number
  deepBy(depth: number, x: number, z: number, room: number): boolean
  free(x: number, z: number, room: number): boolean
  find(from: number, to: number, wide: number, fits: (x: number, z: number) => boolean, tries?: number): Mark | undefined
}

/** Shapes of the ice pieces, in the order of the file. */
const BERGS = 6, FLOES = [8, 9]

/** Bergs, floes and brash, with the seals that rest on them, and penguins only where there are any. */
function freeze({ cold, start, beach, ground, out, inside, random }: Ground, to: Settled, { between, deepBy, free, find }: Tools): void {
  const frost: Frost = { bergs: [], floes: [], brash: [] }
  const all: { x: number; z: number; size: number }[] = []
  const apart = (x: number, z: number, size: number) => all.every((p) => hypot(p.x - x, p.z - z) > (p.size + size) * 1.7 + 4)
  const put = (list: Frost['bergs'], shape: number, size: number, from: number, until: number, wide: number, deep: number) => {
    const p = find(from, until, wide, (x, z) => -ground(x, z) > deep && deepBy(deep, x, z, size * 0.9) && free(x, z, size * 1.4) && apart(x, z, size))
    if (!p) return
    const piece = { shape, ...p, size: tenth(size), turn: tenth(random() * 6.2) }
    list.push(piece)
    all.push(piece)
    return piece
  }
  for (let n = 0; n < 13; n++) put(frost.floes, FLOES[n % 2]!, between(4.4, 7.4), 50 + n * 4, 140 + n * 30, 80 + n * 32, 2.4)
  // The larger they are, the further out they ran aground. Their feet stand in the sea floor.
  for (let n = 0; n < 30; n++) {
    const size = 3 + (cold.ice === 'south' ? 27 : 9) * (n / 30) ** 1.5
    put(frost.bergs, n % BERGS, size, 60 + size * 6, 260 + size * 32, 260 + size * 24, size * 0.55 + 1)
  }
  for (const [s, t] of [[95, 80], [150, -110], [250, 30], [330, 210]] as const) {
    const x = beach.x + beach.dx * s - beach.dz * t, z = beach.z + beach.dz * s + beach.dx * t
    frost.brash.push({ west: round(x - 90), east: round(x + 90), north: round(z - 90), south: round(z + 90), count: 1500 })
  }
  to.frost = frost
  const species = cold.seal!
  const south = cold.ice === 'south'
  for (const [n, f] of frost.floes.slice(0, 5).entries()) {
    const size = south ? between(2.25, 2.55) : between(1.15, 1.45)
    to.seals.push({ species, on: 'floe', x: f.x, z: f.z, heading: tenth(n * 1.3), length: tenth(size) })
  }
  if (south) {
    to.visitors.push({ species: 'Leopard seal', first: 11, last: 4, residents: 0, note: 'Leopard seals hunt along the shore November to April.' })
  } else {
    const p = find(60, 300, 260, (x, z) => deepBy(3, x, z, 12) && apart(x, z, 4))
    if (p) to.seals.push({ species, on: 'sea', ...p, heading: 1, length: 1.3, radius: 34, depth: 4 })
    return
  }
  const prowl = find(90, 340, 260, (x, z) => deepBy(5, x, z, 16) && apart(x, z, 5))
  if (prowl) to.seals.push({ species: 'Leopard seal', on: 'sea', ...prowl, heading: 2, length: 3.1, radius: 42, depth: 4 })
  colony({ start, beach, ground, out, inside }, to)
  if (frost.colony) to.visitors.push({ species: 'Gentoo penguin', first: 10, last: 4, residents: 10, note: 'Gentoo penguins nest October to March.' })
}

/** Nests on a rise behind the far end of the beach, and a way from there down to the water. */
function colony({ start, beach, ground, out, inside }: Pick<Ground, 'start' | 'beach' | 'ground' | 'out' | 'inside'>, to: Settled): void {
  for (const side of [75, -75, 105, -105, 140, -140, 55, -55]) {
    const along = (s: number): Mark => ({ x: beach.x - beach.dx * s - beach.dz * side, z: beach.z - beach.dz * s + beach.dx * side })
    let land = -40
    while (land < 60 && ground(along(land).x, along(land).z) < 0.25) land++
    if (land >= 60) continue
    const way: [number, number][] = []
    let steep = false
    for (let s = land + 46; s >= land; s -= 8) {
      const p = along(s), q = along(s - 8)
      if (ground(p.x, p.z) - ground(q.x, q.z) > 4.5 || ground(p.x, p.z) < 0.1 && s > land + 8) steep = true
      way.push([tenth(p.x), tenth(p.z)])
    }
    const nest = along(land + 52), foot = along(land), offing = [70, 100, 130, 160, 190].find((d) => -ground(along(land - d).x, along(land - d).z) > 2.8) ?? 190, sea = along(land - offing)
    const level = ground(nest.x, nest.z)
    if (steep || level < 1.7 || out(nest.x, nest.z) < 20 || !inside(sea.x, sea.z, 15) || -ground(sea.x, sea.z) < 2.4 || hypot(nest.x - start.x, nest.z - start.z) < 40) continue
    way.push([tenth(foot.x), tenth(foot.z)])
    let wade = 4
    while (wade < 30 && -ground(along(land - wade).x, along(land - wade).z) < 0.7) wade++
    const shallow = along(land - wade)
    to.frost!.colony = {
      nests: [{ x: tenth(nest.x), z: tenth(nest.z), r: 9, count: 14 }, { x: tenth(along(land + 66).x), z: tenth(along(land + 66).z), r: 8, count: 9 }], way,
      landing: { x: tenth(shallow.x), z: tenth(shallow.z) }, sea: { x: round(sea.x), z: round(sea.z), r: round(max(20, sqrt(-ground(sea.x, sea.z)) * 12)) }, swimming: 12,
    }
    return
  }
}
