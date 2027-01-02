import { FISH } from '../../life/catalogue'
import type { FishInfo, KindId, Resident } from '../../life/fish/species'
import type { HonuHome, SeaLion, StingrayHome } from '../../life/large/homes'
import { edge } from '../../sim/step'
import type { Tide } from '../../sim/tide'
import type { SeaInfo } from '../../sim/waves'
import type { Mark } from '../../game/races'
import type { Area, Entry, Flight, Region, SiteInfo, WaterLook } from '../site'
import type { Town } from '../town'
import { clamp, dice, mix, seedOf, smooth } from './field'
import { cityOf } from './city'
import { houses } from './houses'
import { layLand, outline, type Lay } from './land'
import type { Names } from './names'
import { natureOf, type Nature } from './nature'
import { coordinates, type Scene } from './scenes'
import { findShore, type Shore } from './shore'
import { settle } from './sealife'
import type { Tiles } from './tiles'
import type { World } from './world'

const { abs, atan2, cos, hypot, max, min, PI, round, sin } = Math

/** All that makes up a place, as `loadSite` would have it from its files. */
export interface Built {
  info: SiteInfo
  heights: Float32Array
  far: Float32Array
  skyline: Int16Array
  town?: Town
}

interface Spot extends Mark {
  /** Metres from the shore. */
  s: number
  depth: number
  hard: number
}

const GREEN: Pick<WaterLook, 'look' | 'down' | 'glow' | 'beam'> = { look: [0.15, 0.062, 0.1], down: [0.075, 0.048, 0.06], glow: [[0.068, 0.122, 0.102], [0.03, 0.062, 0.063]], beam: [0.34, 0.5, 0.42] }
const BLUE: typeof GREEN = { look: [0.3, 0.045, 0.026], down: [0.24, 0.042, 0.027], glow: [[0.035, 0.24, 0.28], [0.009, 0.105, 0.21]], beam: [0.14, 0.54, 0.73] }
const MUD: typeof GREEN = { look: [0.19, 0.13, 0.21], down: [0.12, 0.1, 0.15], glow: [[0.105, 0.125, 0.078], [0.05, 0.064, 0.042]], beam: [0.42, 0.45, 0.3] }

function waterOf({ clear, body, swell }: Nature): WaterLook {
  const [a, b, t] = clear < 8 ? [MUD, GREEN, smooth(2.5, 8, clear)] as const : [GREEN, BLUE, smooth(8, 17, clear)] as const
  const blend = <T,>(u: T, v: T): T => (typeof u === 'number' ? mix(u, v as number, t) : (u as unknown[]).map((x, i) => blend(x, (v as unknown[])[i]))) as T
  return { clear: [round(clear * 10) / 10, round(clear * (clear < 8 ? 1.25 : 1.45) * 10) / 10], look: blend(a.look, b.look), down: blend(a.down, b.down), glow: blend(a.glow, b.glow), beam: blend(a.beam, b.beam), ripple: body === 'lake' ? 0.7 : 0.75 + 0.35 * smooth(0.05, 0.4, swell.amplitude) }
}

function seas({ swell, body }: Nature, line?: { at: Mark; to: Mark; heading: number }): SeaInfo[] {
  const { heading, period } = swell
  const day = (share: number, name: string, note: string, surf = true): SeaInfo => {
    const a = swell.amplitude * share
    const lake = body === 'lake'
    const windy = lake ? 0.5 : mix(0.55, 1.15, smooth(0.04, 0.5, a))
    const chop = ([[13, 7, 0.016], [-9, 5, 0.011], [34, 4, 0.008], [-22, 2.6, 0.005]] as const).map(([turn, length, tall], n) => ({
      heading: (heading + turn + 360) % 360, length: lake ? length / 2 : length, amplitude: tall * windy * (lake ? 0.6 : 1), phase: [0.4, 2, 4, 1][n]!,
    })) as unknown as SeaInfo['chop']
    const height = clamp(0.5 + 1.75 * a, 0.7, 3.6)
    return {
      name, note, chop,
      swells: [{ period, heading, amplitude: a, phase: 0 }, { period: max(2, period * 0.63), heading: (heading + 24) % 360, amplitude: a * 0.38, phase: 2 }],
      lap: min(0.2, 0.012 + a * 0.55), ...(a < 0.05 && { wash: 0.35 }),
      ...(line && surf && { break: { from: [line.at.x, line.at.z], to: [line.to.x, line.to.z], heading: line.heading, height, hollow: 0.1 } }),
    }
  }
  const tall = (share: number) => {
    const h = swell.amplitude * share * 3
    return h < 0.25 ? 'Hardly a wave' : h < 0.7 ? 'Small waves' : h < 1.4 ? 'Waves about a metre high' : 'Waves of a metre and a half or more'
  }
  const usual = day(1, 'Usual day', tall(1))
  return swell.amplitude < 0.12 ? [usual] : [usual, day(0.35, 'Calm day', tall(0.35), false), ...(line ? [day(1.6, 'Big day', tall(1.6))] : [])]
}

function tideFor({ tide, latitude }: Nature, longitude: number): Tide | undefined {
  if (tide < 0.02) return
  const once = abs(latitude) < 12 ? 0.18 : 0.12
  // When high water comes is a guess. How far it goes is close to the truth.
  return { gauge: `ports around ${longitude}`, zone: round(longitude / 15), approximate: true, parts: [['M2', tide * 0.74, (40 - longitude * 2 + 720) % 360], ['S2', tide * 0.25, (75 - longitude * 2 + 720) % 360], ['K1', tide * once, 200], ['O1', tide * once * 0.7, 190]] }
}

const SIZES: Partial<Record<KindId, Omit<Resident, 'id' | 'count'>>> = {}
const size = (ids: KindId[], length: number, depth: [number, number], ground: Resident['ground'], group: [number, number], range: number) => {
  for (const id of ids) SIZES[id] = { length, depth, ground, group, range }
}
size(['convict'], 0.14, [0.5, 9], 'reef', [12, 30], 12)
size(['brown'], 0.12, [0.5, 11], 'reef', [7, 20], 6)
size(['palenose'], 0.16, [1, 12], 'reef', [2, 5], 9)
size(['saddle', 'bird'], 0.14, [1, 18], 'any', [1, 3], 7)
size(['belted', 'toby'], 0.09, [0.5, 6], 'edge', [1, 4], 5)
size(['orangespine', 'ringtail'], 0.27, [1, 20], 'reef', [2, 4], 9)
size(['sergeant', 'atlanticSergeant'], 0.15, [0.6, 8], 'reef', [3, 9], 4)
size(['yellowfin'], 0.38, [2, 30], 'edge', [2, 7], 16)
size(['trevally'], 0.45, [2, 30], 'edge', [1, 4], 22)
size(['trigger'], 0.2, [0.7, 8], 'edge', [1, 1], 7)
size(['goat'], 0.22, [1, 18], 'sand', [2, 6], 10)
size(['redlip'], 0.42, [2, 18], 'reef', [1, 3], 14)
size(['blueTang'], 0.24, [0.9, 14], 'reef', [3, 8], 9)
size(['stoplight'], 0.33, [1, 12], 'reef', [1, 4], 9)
size(['bluehead'], 0.13, [0.7, 12], 'reef', [3, 7], 6)
size(['frenchGrunt'], 0.22, [1.4, 14], 'reef', [5, 11], 6)
size(['yellowtailSnapper'], 0.31, [2, 20], 'edge', [4, 8], 16)
size(['barracuda'], 1.05, [3, 16], 'edge', [1, 1], 8)
size(['blacksmith'], 0.18, [3, 22], 'reef', [8, 24], 14)
size(['senorita'], 0.16, [2, 15], 'edge', [3, 9], 11)
size(['garibaldi'], 0.25, [1, 15], 'reef', [1, 1], 3)
size(['kelp-bass', 'opaleye'], 0.3, [1.5, 16], 'reef', [1, 3], 11)
size(['sheephead'], 0.42, [3, 21], 'reef', [1, 2], 11)
size(['brownTrout', 'rainbowTrout'], 0.46, [1.2, 14], 'edge', [1, 3], 16)
size(['lakeTrout'], 0.64, [8, 60], 'any', [1, 2], 22)
size(['cod'], 0.55, [3, 40], 'any', [1, 3], 16)
size(['pollack'], 0.5, [3, 30], 'edge', [2, 6], 18)
size(['saithe'], 0.34, [3, 35], 'any', [14, 34], 30)
size(['ballan'], 0.38, [1.5, 20], 'reef', [1, 2], 10)
size(['cuckoo'], 0.28, [3, 30], 'reef', [1, 1], 7)
size(['goldsinny', 'ornateWrasse'], 0.14, [1, 20], 'reef', [2, 5], 5)
size(['polarCod'], 0.17, [1.5, 40], 'any', [10, 30], 18)
size(['sculpin'], 0.24, [1.5, 30], 'edge', [1, 1], 4)
size(['emeraldRockcod'], 0.24, [2, 40], 'any', [1, 2], 8)
size(['icefish'], 0.46, [6, 70], 'any', [1, 1], 12)
size(['silverfish'], 0.15, [8, 90], 'any', [14, 34], 22)
size(['greenling'], 0.38, [1.5, 20], 'reef', [1, 1], 7)
size(['blackRockfish'], 0.38, [3, 30], 'reef', [6, 18], 14)
size(['copperRockfish'], 0.36, [3, 30], 'reef', [1, 2], 5)
size(['stripedPerch'], 0.26, [1.5, 16], 'reef', [4, 12], 10)
size(['chromis'], 0.1, [2, 25], 'reef', [14, 40], 9)
size(['salema'], 0.26, [1, 12], 'reef', [10, 26], 20)
size(['bream', 'hottentot'], 0.24, [1.2, 18], 'edge', [3, 10], 14)
size(['groper'], 0.72, [2, 22], 'reef', [1, 1], 14)
size(['mado'], 0.15, [1, 18], 'reef', [10, 26], 8)
size(['spotty'], 0.19, [1, 15], 'any', [2, 6], 8)
size(['blueCod'], 0.34, [3, 30], 'edge', [1, 2], 9)
size(['mullet'], 0.38, [0.8, 9], 'any', [7, 18], 24)
size(['bluegill'], 0.16, [0.7, 7], 'any', [3, 9], 10)
size(['largemouthBass'], 0.42, [1, 9], 'any', [1, 2], 12)

function fishFor({ fish, coral }: Nature): FishInfo {
  return {
    density: coral > 0.5 ? 0.5 : coral > 0.15 ? 0.3 : fish.pack === 'california.bin' || fish.pack === 'mediterranean.bin' ? 0.25 : ['river.bin', 'lake.bin'].includes(fish.pack ?? '') ? 0.12 : 0.2,
    species: Object.entries(fish.kinds).map(([id, count]) => ({ id: id as KindId, count, ...SIZES[id as KindId]! })),
  }
}

/** What the notebook says of animals that live otherwise here than where the game first met them. */
function notesFor({ realm, body }: Nature): NonNullable<SiteInfo['notes']> {
  const sea = body === 'sea'
  return {
    ...(realm !== 'caribbean' && { mullet: { note: 'Swims in schools along coasts and into harbours all over the warm world, and leaps clear of the water for reasons nobody is sure of.' } }),
    brownTrout: sea ? { name: 'Sea trout', note: 'The same kind as the brown trout of rivers. It grows up in the sea, silver and quick, and goes back upriver to spawn.' } : { note: 'A wary trout that lies in the shade of a boulder and hunts at dusk.' },
    rainbowTrout: sea ? { name: 'Steelhead', note: 'A rainbow trout that grows up in the sea and goes back upriver to spawn.' } : { note: 'A trout of the Pacific side of North America, now at home in cold lakes in much of the world. Spots cover it right to the tip of its tail.' },
    largemouthBass: { note: 'Waits by a log or in weed. Its jaw reaches back past its eye.' },
    bluegill: { note: 'Fans a round nest in the sand, and the male guards it.' },
    lakeTrout: { note: 'The largest hunter of the lake. It keeps to deep water, which is cold all year.' },
    'Humpback whale': { note: 'Swims thousands of kilometres between cold water, where it feeds, and warm water, where it breeds. Only males sing.' },
  }
}

const TALES = {
  coral: ['Keep the sand below you and the reef ahead. Most fish stay within a few metres of shelter.', 'Look for places where the coral is cropped clean. Something feeds here.', 'Coral grows only a few centimetres a year. Keep your fins up off it.', 'Look along the edge. Hunters cruise where reef meets sand.', 'Hold still for a moment. Fish come back once you stop moving.', 'Look up. From below, the surface shows everything above it in one round window.', 'Warm colours go first as you look further. A torch brings them back.', 'Look back at the way we came, and note how the reef lies. It helps to find the way home.'],
  rock: ['We follow the rocks from here. Weed grows wherever light and hard ground meet.', 'Look into the cracks. Most animals here sit still and let the water bring their food.', 'Waves reach down to about half their length. Feel how the surge fades as it gets deeper.', 'Look at which side of the rocks is bare. That is where the swell hits hardest.', 'Sand collects in the lee of each ridge. Look for tracks across it.', 'Cold water holds more air and more food than warm water. That is why it is so green.', 'Hold still for a moment. Fish come back once you stop moving.', 'Look back at the way we came, and note how the ridges lie. It helps to find the way home.'],
  lake: ['Fresh water holds you up less than the sea. Notice how low you float.', 'Look at the stones. Their skin of algae feeds most of what lives on the bottom.', 'Move slowly here. Silt takes a long time to settle in still water.', 'In summer the warm water lies on top, and a few metres down it turns cold at once.', 'Look up. The ripples act as lenses and send bands of light over the floor.', 'Trout keep to the shade of larger stones. Look for a shape that holds still.', 'The floor falls away towards the middle. Out there no light reaches it.', 'Look back at the way we came. Without tides, things lie here as they fell.'],
}

const MADE = 40

/** Builds a place from open maps. The same scene always gives the same place. */
export async function buildScene(scene: Scene, world: World, names: Names, tiles: Tiles, report: (share: number, text: string) => void = () => {}): Promise<Built> {
  report(0.02, 'Looking for the shore')
  const shore = await findShore(scene, world, tiles, (n) => report(0.02 + n * 0.5, n < 0.3 ? 'Looking for the shore' : 'Reading the land and the sea floor'))
  const nature = natureOf(shore, world)
  const lay = layLand(shore, nature, (n) => report(0.54 + n * 0.34, 'Shaping the beach and the sea floor'))
  report(0.9, 'Finding out what lives here')
  const made = arrange(scene, shore, nature, lay, names)
  report(1, 'Ready')
  const city = nature.body === 'sea' ? cityOf(shore, names, seedOf(scene.id)) : undefined
  if (city) {
    made.info.city = city
    made.info.credits[2] = made.info.credits[2]!.replace('and where animals stay', `and where animals stay. The towers of ${city.name} on the skyline are invented too, as many as its people would need`)
  }
  return { ...made, heights: lay.heights, far: lay.wide, skyline: outline(shore) }
}

function arrange(scene: Scene, shore: Shore, nature: Nature, lay: Lay, names: Names): { info: SiteInfo; town?: Town } {
  const { beach, out, sand, middle, body, altitude } = shore
  const seed = seedOf(scene.id)
  const random = dice(seed)
  const { grid, heights } = lay
  const lake = body === 'lake'
  const at = (x: number, z: number) => {
    const i = clamp(round((x - grid.x) / grid.cell), 0, grid.width - 1), j = clamp(round((z - grid.z) / grid.cell), 0, grid.height - 1)
    return heights[j * grid.width + i]!
  }
  const fine = (x: number, z: number) => abs(x) < 790 && abs(z) < 740
  const ground = (x: number, z: number) => (fine(x, z) ? at(x, z) : lay.bare(x, z))

  // Everywhere that can be swum to from the beach without going round a corner too far.
  const heart = { x: beach.x + beach.dx * 190, z: beach.z + beach.dz * 190 }
  const water: [number, number][] = []
  for (let n = 0; n < MADE; n++) {
    const a = (n / MADE) * 2 * PI
    let d = 10
    for (; d < 1500; d += 6) {
      const x = heart.x + sin(a) * d, z = heart.z + cos(a) * d
      if (out.at(x, z) > lay.berm * 11 + 14 || abs(x) > 2700 || abs(z) > 2500) break
    }
    water.push([round(heart.x + sin(a) * d), round(heart.z + cos(a) * d)])
  }
  const bounds = { water, soften: 30, maxLandHeight: round((lay.berm + 4.5) * 10) / 10 }
  const inside = (x: number, z: number, room = 25) => {
    const e = edge(water, x, z)
    return e.inside && e.distance > room
  }

  const spots: Spot[] = []
  const limit = lake ? 1.2 : 1.6
  for (let z = -730; z <= 730; z += 12) {
    for (let x = -780; x <= 780; x += 12) {
      const s = -out.at(x, z)
      if (s < 12 || !inside(x, z)) continue
      const depth = -at(x, z)
      if (depth > 0.9) spots.push({ x, z, s, depth, hard: lay.hard(x, z) })
    }
  }
  const pick = (score: (p: Spot) => number, from: readonly Mark[] = [], apart = 0): Spot | undefined => {
    let best: Spot | undefined
    let most = 0
    for (const p of spots) {
      if (from.some((q) => hypot(p.x - q.x, p.z - q.z) < apart)) continue
      const v = score(p)
      if (v > most) [most, best] = [v, p]
    }
    return best
  }
  const near = (p: Mark, q: Mark, most: number) => max(0, 1 - hypot(p.x - q.x, p.z - q.z) / most)
  const calm = (depth: number, x: number, z: number, r: number) => {
    for (let a = 0; a < 8; a++) if (-ground(x + r * sin((a * PI) / 4), z + r * cos((a * PI) / 4)) < depth) return false
    return true
  }
  /** Whether a straight swim between two points stays in water this deep. */
  const clear = (a: Mark, b: Mark, depth = limit) => {
    const n = Math.ceil(hypot(a.x - b.x, a.z - b.z) / 5)
    for (let k = 0; k <= n; k++) {
      const x = a.x + ((b.x - a.x) * k) / n, z = a.z + ((b.z - a.z) * k) / n
      if (-ground(x, z) < depth || !inside(x, z, 12)) return false
    }
    return true
  }

  /** Dry sand by the water, where somebody can walk in. */
  const land = (from: Mark, name: string, id: string): Entry | undefined => {
    const gx = out.at(from.x + 20, from.z) - out.at(from.x - 20, from.z), gz = out.at(from.x, from.z + 20) - out.at(from.x, from.z - 20)
    const g = hypot(gx, gz) || 1
    const wet = lake ? 0.62 : max(0.75, nature.tide * 0.8 + 0.55)
    for (let d = 0; d < 70; d += 1) {
      const x = from.x + (gx / g) * d, z = from.z + (gz / g) * d
      const h = at(x, z)
      if (h < wet) continue
      if (h > wet + 0.9 || h > bounds.maxLandHeight - 1) return
      for (let b = 1; b < 90; b++) if (at(x - (gx / g) * b, z - (gz / g) * b) > h + 0.5) return
      // Out to sea by the way that gets deep soonest.
      let way = atan2(-gx, -gz)
      let most = -Infinity
      for (const turn of [0, 0.15, -0.15, 0.3, -0.3, 0.45, -0.45, 0.6, -0.6]) {
        const a = atan2(-gx, -gz) + turn
        let far = 20
        while (far < 420 && -ground(x + sin(a) * far, z + cos(a) * far) < 4.5) far += 4
        if (-far - abs(turn) * 30 > most) [most, way] = [-far - abs(turn) * 30, a]
      }
      return { id, name, x: round(x * 10) / 10, z: round(z * 10) / 10, facing: [round(x + sin(way) * 60), round(z + cos(way) * 60)] }
    }
    return
  }
  const entries: Entry[] = []
  const shoreline: (Mark & { b: number })[] = []
  for (let z = -700; z <= 700; z += 10) {
    for (let x = -750; x <= 750; x += 10) if (abs(out.at(x, z)) < 5 && inside(x, z, 6)) shoreline.push({ x, z, b: sand.at(x, z) })
  }
  const main = land(beach, lake ? 'Lakeside beach' : 'The beach', 'beach') ??
    shoreline.toSorted((p, q) => hypot(p.x - beach.x, p.z - beach.z) - hypot(q.x - beach.x, q.z - beach.z)).map((p) => land(p, 'The beach', 'beach')).find(Boolean)
  if (!main) throw new Error('There is no way into the water here')
  entries.push(main)
  for (const gap of [230, 120, 60]) {
    const from = shoreline.filter((p) => hypot(p.x - main.x, p.z - main.z) > gap && p.b > 0.3).sort((p, q) => hypot(p.x - main.x, p.z - main.z) - hypot(q.x - main.x, q.z - main.z))
    for (const p of from) {
      const way = abs(p.x - main.x) > abs(p.z - main.z) ? (p.x > main.x ? 'East end' : 'West end') : p.z > main.z ? 'South end' : 'North end'
      const other = land(p, way, 'far-end')
      if (!other) continue
      entries.push({ ...other, ...(other.x < main.x && { labelLeft: true }) })
      break
    }
    if (entries.length > 1) break
  }
  const start = entries[0]!

  /** The heading with the longest run of deep water, for a boat to lie on. */
  const seaward = (p: Mark) => {
    let best = 0
    let most = -1
    for (let n = 0; n < 32; n++) {
      const a = (n * PI) / 16 - PI
      let run = 0
      while (run < 900 && inside(p.x - sin(a) * run, p.z - cos(a) * run, 15) && -ground(p.x - sin(a) * run, p.z - cos(a) * run) > min(4.5, 3 + run / 60)) run += 8
      if (run > most) [most, best] = [run, a]
    }
    return best
  }
  const mooring = pick((p) => (p.depth > 3.6 && p.s > 90 && calm(2.6, p.x, p.z, 14) ? 2 - abs(hypot(p.x - start.x, p.z - start.z) - 260) / 200 - p.hard * 0.4 : 0))
  const moorings = mooring && [{ x: mooring.x, z: mooring.z, yaw: round(seaward(mooring) * 100) / 100 }]
  if (entries.length < 2 && mooring) entries.push({ id: 'boat', name: 'From the boat', x: mooring.x, z: mooring.z, facing: [start.x, start.z], aboard: true })
  const taken: Mark[] = mooring ? [mooring] : []

  // A wave that peels: it first breaks at one end of a line, and runs off towards deeper water at the other.
  let line: { at: Mark; to: Mark; heading: number } | undefined
  if (nature.swell.amplitude > 0.17 && !lay.crest) {
    const height = clamp(0.5 + 1.75 * nature.swell.amplitude, 0.7, 2.6)
    const home = atan2(-beach.dx, beach.dz)
    const sweep = (nature.swell.heading * PI) / 180
    const turn = atan2(sin(sweep - home), cos(sweep - home))
    // Waves turn to face the beach as they reach shallow water.
    const heading = home + clamp(turn, -1.1, 1.1) * 0.3
    const go = { x: sin(heading), z: -cos(heading) }
    const side = turn > 0 ? 1 : -1
    for (const shift of [-70, -130, 0, 70, 130, -190, 190]) {
      for (let s = 30; s < 240 && !line; s += 4) {
        const from = { x: beach.x + beach.dx * s - beach.dz * shift, z: beach.z + beach.dz * s + beach.dx * shift }
        if (-ground(from.x, from.z) < height * 1.35) continue
        const to = { x: from.x + (-go.z * side * 0.8 + go.x * 0.6) * 85, z: from.z + (go.x * side * 0.8 + go.z * 0.6) * 85 }
        if (-ground(to.x, to.z) > 0.55 && inside(from.x, from.z) && inside(to.x, to.z, 8)) line = { at: { x: round(from.x), z: round(from.z) }, to: { x: round(to.x), z: round(to.z) }, heading: round((((heading * 180) / PI) + 360) % 360) }
        break
      }
      if (line) break
    }
  }

  let rip: SiteInfo['rip']
  if (!lake && nature.swell.amplitude > 0.15) {
    for (const shift of [150, -150, 220, -220, 100, -100]) {
      const foot = { x: beach.x - beach.dz * shift, z: beach.z + beach.dx * shift }
      const inner = -out.at(foot.x, foot.z)
      const from = { x: foot.x + beach.dx * (14 - inner), z: foot.z + beach.dz * (14 - inner) }
      const to = { x: from.x + beach.dx * 105, z: from.z + beach.dz * 105 }
      if (!inside(to.x, to.z) || -ground(to.x, to.z) < 1.8 || -ground(from.x, from.z) < 0.3 || sand.at(from.x, from.z) < 0.5) continue
      if (line && hypot(line.at.x - to.x, line.at.z - to.z) < 60) continue
      rip = { from: [round(from.x), round(from.z)], to: [round(to.x), round(to.z)], width: 15, speed: round((0.28 + nature.swell.amplitude * 1.1) * 100) / 100 }
      break
    }
  }

  const deepest = pick((p) => p.depth + p.s / 100, taken, 60)
  const rocky = pick((p) => (p.hard > 0.45 && p.depth > 1.8 && p.depth < 14 ? p.hard + 0.8 * near(p, start, 700) + 0.4 * smooth(1.8, 4, p.depth) : 0), taken, 45)
  const sandy = pick((p) => (p.hard < 0.08 && p.depth > 1.6 && p.depth < 9 ? 1 + near(p, start, 500) : 0), [...taken, ...(rocky ? [rocky] : [])], 70)
  const second = pick((p) => (p.hard > 0.45 && p.depth > 2.4 && p.depth < 20 ? p.hard + 0.4 * near(p, start, 900) + p.depth / 30 : 0), [...taken, ...(rocky ? [rocky] : []), ...(sandy ? [sandy] : [])], 190)
  const fish = Object.keys(nature.fish.kinds) as KindId[]
  const called = (id: KindId) => notes[id]?.name ?? FISH[id].name
  const notes = notesFor(nature)
  const kind = nature.coral > 0.25 ? 'coral' : lake ? 'lake' : 'rock'
  const { life } = nature
  const turtles = life.turtles > 0
  const words = { coral: ['Coral garden', 'Coral and sand side by side. Look under the ledges and along the edges.'], rock: ['Rocky ground', nature.kelp ? 'Rock and weed, with kelp where it is deep enough.' : 'Rock and weed, with animals in every crack.'], lake: ['Boulders', 'Stones on a pale floor, where the lake keeps most of its life.'] }[kind] as [string, string]
  const region = (name: string, about: string, p: Mark | undefined, radius: number, who: (string | false | undefined)[]): Region[] => (p ? [{ name, about, life: who.filter(Boolean) as string[], x: round(p.x), z: round(p.z), radius }] : [])
  const regions: Region[] = [
    ...region('Beach shallows', lake ? 'A pebbly floor that slopes away gently. The easiest way in.' : 'The easiest way in. Watch a few waves before you go.', { x: start.x + (start.facing[0] - start.x) * 0.75, z: start.z + (start.facing[1] - start.z) * 0.75 }, 34, [fish[1] ? called(fish[1]) : undefined]),
    ...region(words[0], words[1], rocky, 38, [...fish.slice(0, 3).map(called), turtles && 'Green turtle', life.hawksbill && 'Hawksbill turtle']),
    ...region(second && kind === 'coral' ? 'Outer reef' : kind === 'lake' ? 'Far boulders' : 'Outer rocks', 'Further out and deeper. Go with somebody.', second, 42, [...fish.slice(3, 6).map(called), life.eagleRay && 'Eagle ray', life.seaLions && 'California sea lion', nature.coldLife?.furSeals && 'Brown fur seal', nature.coldLife?.seal === 'Harbour seal' && 'Harbour seal']),
    ...region('Sand flats', lake ? 'Open floor between the stones.' : 'Open sand. Look for eyes and tracks.', sandy, 36, [life.stingrays && 'Southern stingray', life.leopardSharks && 'Leopard shark']),
    ...region('Deep water', `The floor lies about ${deepest ? round(deepest.depth) : 0} metres down here.`, deepest, 60, [nature.hunter, life.spinners && 'Spinner dolphin', ...(nature.coldLife?.pods ?? [])]),
  ]

  // Races and tours go where the water is open.
  const open = spots.filter((p) => p.depth > limit + 0.6 && p.s > 30 && !taken.some((q) => hypot(p.x - q.x, p.z - q.z) < 30))
    .sort((p, q) => Number(p.s < (line ? 150 : 45)) - Number(q.s < (line ? 150 : 45)) || hypot(p.x - start.x, p.z - start.z) - hypot(q.x - start.x, q.z - start.z))
  let course: SiteInfo['course']
  for (let n = 0; n < open.length && !course; n += 5) course = courseFrom(open[n]!, spots, clear, regions, random)
  if (!course) throw new Error('The water here is too narrow or too shallow to swim in')
  const trail = trailFrom(rocky ?? sandy ?? deepest, spots, clear, ground, kind)

  const rests: Mark[] = []
  const rest = (score: (p: Spot) => number, apart = 22) => {
    const p = pick(score, [...rests, ...taken], apart)
    if (p) rests.push(p)
    return p
  }
  const honu: HonuHome[] = []
  for (let n = 0; n < life.turtles + Number(life.hawksbill); n++) {
    const p = rest((p) => (p.depth > 2 && p.depth < 8 && p.hard > 0.15 && p.hard < 0.75 && calm(1.5, p.x, p.z, 7) ? 1 + near(p, start, 600) : 0))
    if (p) honu.push({ x: p.x, z: p.z, heading: round(random() * 60) / 10, ledge: 0.06, radius: 6, length: round((0.86 + random() * 0.22) * 100) / 100, tone: round((0.85 + random() * 0.3) * 100) / 100, offset: round(random() * 99), depth: round(min(3, p.depth * 0.7) * 10) / 10, rest: 0.12, ...(n >= life.turtles && { species: 'hawksbill' as const }) })
  }
  const stingrays: StingrayHome[] = []
  for (let n = 0; life.stingrays && n < 4; n++) {
    const p = rest((p) => (p.depth > 1.8 && p.depth < 7 && p.hard < 0.05 && calm(1.5, p.x, p.z, 9) ? 1 + near(p, start, 400) : 0), 30)
    if (p) stingrays.push({ x: p.x, z: p.z, radius: 8, width: round((0.8 + random() * 0.25) * 100) / 100, offset: round(random() * 90) })
  }
  const glide = life.eagleRay && rest((p) => (p.depth > 6 && p.depth < 22 && calm(5, p.x, p.z, 26) ? 1 + near(p, start, 700) : 0), 30)
  const gathering = life.leopardSharks && rest((p) => (p.depth > 2.4 && p.depth < 5 && p.hard < 0.1 && calm(1.7, p.x, p.z, 14) ? 1 + near(p, start, 500) : 0), 40)
  const lions = life.seaLions ? [0, 1, 2].flatMap((n) => {
    const p = rest((p) => (p.depth > 4 && p.depth < 14 && p.hard > 0.2 && calm(3, p.x, p.z, 18) ? 1 + near(p, start, 900) : 0), 34)
    return p ? [{ x: p.x, z: p.z, heading: n, length: 1.7 + n * 0.15, offset: 3 + n * 9, pose: 'swim' as const, radius: 12 }] : []
  }) as SeaLion[] : []

  // Whales and dolphins keep to deep water, away from the rest.
  const lane = (depth: number, room: number) => {
    for (let s = 420; s < 2300; s += 60) {
      const x = beach.x + beach.dx * s, z = beach.z + beach.dz * s
      if (abs(x) < 2500 && abs(z) < 2300 && calm(depth, x, z, room) && calm(depth, x, z, room / 2) && -ground(x, z) > depth) return { x: round(x), z: round(z) }
    }
    return
  }
  const runs = atan2(beach.dz, -beach.dx)
  const pod = life.spinners && lane(11, 330)
  const travels = life.humpbacks && lane(26, 420)
  const gray = life.grayWhale && lane(15, 300)
  const offshore = pod || travels ? {
    ...(pod && { spinners: { ...pod, heading: runs, depth: 4.5, run: 240, radius: 50 } }),
    ...(travels && { traveller: { ...travels, heading: runs, depth: 15, run: 260, radius: 90 } }),
  } : undefined

  const kelp = nature.kelp && kelpFrom(spots)
  const clearOf = (p: Mark, r: number) => ({ x: p.x, z: p.z, r })
  const settled = nature.coldLife && settle({
    cold: nature.coldLife, start, beach, ground, tide: nature.tide, random, inside,
    out: (x, z) => out.at(x, z),
    busy: [
      { x: start.x + beach.dx * 30, z: start.z + beach.dz * 30, r: 34 }, { x: start.x + beach.dx * 80, z: start.z + beach.dz * 80, r: 24 },
      ...(mooring ? [0, 30, 60, 90].map((d) => clearOf({ x: mooring.x - sin(moorings![0]!.yaw) * d, z: mooring.z - cos(moorings![0]!.yaw) * d }, 16)) : []),
      ...(trail?.stops ?? []).map((p) => clearOf(p, 9)), ...[course.start, course.turn, course.far, ...course.rough].map((p) => clearOf(p, 12)),
      ...lanes(course),
    ],
    quiet: shoreline.filter((p) => p.b > 0.4).sort((p, q) => abs(hypot(p.x - start.x, p.z - start.z) - 190) - abs(hypot(q.x - start.x, q.z - start.z) - 190)),
  })
  lions.push(...(settled?.lions ?? []))
  const near2 = names.near(middle)
  const people = near2 && near2.away < 9 ? near2.size - near2.away * 1.3 : 0
  const town = houses(shore, lay, nature, people, seed)
  const { berm } = lay
  const grassy = nature.rain > 230
  const zone: Area = { west: -760, east: 760, north: -710, south: 710 }
  const wide: Area = { west: -1300, east: 1300, north: -1250, south: 1250 }
  const none: Area = { west: 0, east: 0, north: 0, south: 0 }
  const white = nature.coral > 0.5
  const hue = random() - 0.5
  const icy = nature.realm === 'polar'
  const cold = !lake && nature.cold < 18.5
  const usual = seas(nature, line)
  const mean = (nature.cold + nature.warm) / 2
  const season = (nature.warm - nature.cold) / 2
  const birds = nature.birds.flatMap((kind, n): Flight[] => {
    const [count, height, radius] = FLOCKS[kind]
    const s = { merganser: 55, gull: 10, skua: -20, tern: 45 }[kind as 'gull'] ?? 130
    const shift = (n - 1) * 130
    const nests = settled?.frost?.colony?.nests[0]
    if (kind === 'sheathbill') return nests ? [{ kind, count, x: nests.x, z: nests.z, radius, height }, { kind: 'skua', count: 2, x: nests.x, z: nests.z, radius: 12, height: 0, ashore: true }] : []
    return [{ kind, count, x: round(beach.x + beach.dx * s - beach.dz * shift), z: round(beach.z + beach.dz * s + beach.dx * shift), radius, height }]
  })
  const corner = (v: number, room: number, half: number) => clamp(v, -half + room, half - room)
  const mid = { x: corner(beach.x + beach.dx * 210, 470, 799), z: corner(beach.z + beach.dz * 210, 430, 749) }
  const tide = tideFor(nature, middle.longitude)
  const info: SiteInfo = {
    id: scene.id, name: scene.name, region: scene.region, latitude: round(middle.latitude * 1e4) / 1e4, longitude: round(middle.longitude * 1e4) / 1e4,
    approximate: true, grid, far: lay.far, skyline: true, bounds, entries, regions, credits: creditsFor(nature, scene, middle, !!town),
    fish: fishFor(nature), fishPack: nature.fish.pack, notes, seasons: nature.seasons, ...(tide && { tide }), ...(trail && { trail }), course,
    sea: usual[0]!, ...(usual.length > 1 && { otherSeas: usual.slice(1) }),
    chart: { west: round(mid.x - 465), east: round(mid.x + 465), north: round(mid.z - 425), south: round(mid.z + 425) },
    surf: { x: round(corner(heart.x, 675, 799)), z: round(corner(heart.z, 675, 749)), size: 1350 },
    sands: sandsFrom(shore), water: waterOf(nature), air: nature.green < 0.3 || lake || mean < 14 ? 26000 : 16000,
    waters: { body, density: lake ? 1 : 1.025, altitude: round(altitude), warmth: { top: round(mean * 10) / 10, deep: round(min(mean - 0.5, lake ? max(4.5, nature.cold) : nature.deep) * 10) / 10, from: lake ? 5 : 12, to: lake ? 18 : 50 } },
    land: {
      grass: icy ? [900, 901] : grassy ? [berm + 0.5, berm + 1.9] : [berm + 30, berm + 60], lush: round(smooth(0.05, 0.75, nature.green) * 100) / 100,
      rock: icy ? [0.5, 0.47, 0.46] : nature.conifers ? [0.72, 0.74, 0.76] : [1.02 + hue * 0.24, 0.94 + hue * 0.08, 0.84 - hue * 0.1],
      sand: icy ? [0.42, 0.42, 0.43] : white ? [1.22, 1.39, 1.52] : nature.cold < 10 ? [0.82, 0.8, 0.78] : nature.rain < 300 ? [1.16, 1.02, 0.84] : [1.03 + hue * 0.1, 0.99, 0.92],
      ...(nature.conifers && !icy && { litter: [[0.5, 0.58, 0.36], [1.1, 1.08, 0.9]] as SiteInfo['land']['litter'] & {} }),
      ...(nature.snow !== undefined && { snow: { from: round(nature.snow * 10) / 10 } }),
      ...((lake || icy || nature.conifers) && { pictures: { rock_face_03: 'granite', coral_ground_02: 'granite', coral_gravel: 'lake_pebbles', ...(icy && { dense_sand: 'lake_pebbles' }), ...(nature.conifers && { withered_grass: 'pine_floor' }) } }),
    },
    plants: {
      from: berm + 0.9, to: icy ? 0 : lake || !cold ? 420 : 300, steep: 1,
      wood: { ...wide, tries: icy || nature.conifers ? 0 : round(mix(1500, 62000, smooth(0.02, 0.8, nature.green))), trees: nature.green > 0.12 && !icy ? 260 : 0, size: round(mix(1.1, 1.85, nature.green) * 100) / 100, uplands: !icy },
      hedge: icy ? { ...none, tries: 0 } : { ...zone, tries: round(mix(700, 15000, nature.green)) },
      palms: nature.palms ? zone : none, ...(nature.realm === 'caribbean' && nature.palms && { shrub: 'sea-grape' as const }),
    },
    ...(nature.conifers && !icy && {
      pines: {
        from: berm + 1.3, to: nature.snow ? max(120, nature.snow * 0.72) : 900, steep: 2.8, near: { west: -700, east: 700, north: -650, south: 650 }, spacing: 9, slopes: [1300, 3000] as [number, number],
        clear: [{ west: round(start.x - 45), east: round(start.x + 45), north: round(start.z - 45), south: round(start.z + 45) }, ...(town ? town.buildings.map((b) => around(b.outline, 7)) : []), ...(town ? town.roads.flatMap((r) => r.line.slice(1).map((p, i) => around([r.line[i]!, p], 5))) : [])],
      },
    }),
    reef: {
      cover: nature.coral ? round(mix(0.15, 0.68, nature.coral) * 100) / 100 : 0,
      corals: nature.realm === 'caribbean' ? ['#d5aa60', '#d0954d', '#dbb987', '#a8ad63', '#b59c62'] : nature.coral ? ['#c9a46a', '#b98a63', '#9a8f5f', '#a67f86', '#d8c6a2', '#8f86a8'] : ['#8f7d55'],
      ...(lake || icy ? { growth: 'granite' as const } : nature.coral < 0.15 ? { growth: 'cold' as const } : {}),
      ...(nature.realm === 'caribbean' && nature.coral && { garden: 'caribbean' as const }),
      stones: icy || lake ? [1.3, 1.25, 1.2] : [1.55 + hue * 0.3, 1.42, 1.26],
    },
    ...(kelp && { kelp }), ...(town && { town: { utm: 0, origin: [0, 0] as [number, number] } }), ...(birds.length && { birds }),
    ...(moorings && { moorings }), ...(rip && { rip }), ...(honu.length && { honu }), ...(stingrays.length && { stingrays }),
    ...(glide && { eagleRay: { x: glide.x, z: glide.z, radius: 17, depth: round(min(5, glide.depth * 0.5)) } }),
    ...(settled?.seals.length && { seals: settled.seals }), ...(settled?.pods.length && { pods: settled.pods }), ...(settled?.small && { small: settled.small }), ...(settled?.frost && { frost: settled.frost }),
    ...(gathering && { leopardSharks: [{ x: gathering.x, z: gathering.z, heading: 0.4, radius: 10, count: 6 }] }), ...(lions.length && { seaLions: lions }),
    ...(gray && { grayWhale: { ...gray, run: 300, depth: 8 } }), ...(offshore && { offshore }), ...(nature.hunter && { hunter: nature.hunter }),
    ...(fish.includes('barracuda') && { barracuda: true as const }),
    ...(({ 'fish.bin': 'trevally', 'caribbean.bin': 'yellowtailSnapper', 'california.bin': 'blacksmith' } as Record<string, KindId>)[nature.fish.pack ?? ''] && { school: ({ 'fish.bin': 'trevally', 'caribbean.bin': 'yellowtailSnapper', 'california.bin': 'blacksmith' } as Record<string, KindId>)[nature.fish.pack!]! }),
  }
  if (settled) info.seasons!.visitors.push(...settled.visitors)
  if (season < 0.4) info.seasons!.warmth = 0.4 * Math.sign(nature.seasons.warmth || 1)
  return { info, ...(town && { town }) }
}

/** How many of each bird, how high and how wide it flies. */
const FLOCKS: Record<Flight['kind'], [count: number, height: number, radius: number]> = {
  pelican: [6, 3.4, 150], gull: [9, 14, 65], osprey: [1, 30, 120], merganser: [6, 0, 14], skua: [3, 15, 48], sheathbill: [6, 0, 20], giantPetrel: [3, 9, 120], snowPetrel: [7, 9, 45], tern: [6, 7, 30],
}

/** Spots all along the ways that races take. */
function lanes({ start, turn, far, rough }: NonNullable<SiteInfo['course']>): (Mark & { r: number })[] {
  const list = [[start, turn], [start, far], ...[start, ...rough, start].slice(1).map((p, n, all) => [n ? all[n - 1]! : start, p])] as [Mark, Mark][]
  return list.flatMap(([a, b]) => {
    const n = Math.ceil(hypot(a.x - b.x, a.z - b.z) / 14)
    return Array.from({ length: n }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n, r: 6 }))
  })
}

function around(points: readonly (readonly [number, number])[], room: number): Area {
  const xs = points.map((p) => p[0]), zs = points.map((p) => p[1])
  return { west: round(min(...xs) - room), east: round(max(...xs) + room), north: round(min(...zs) - room), south: round(max(...zs) + room) }
}

/** Strips of beach that are kept clear of loose rock. */
function sandsFrom({ out, sand }: Shore): Area[] {
  const areas: Area[] = []
  const STEP = 50
  for (let z = -750; z < 750; z += STEP) {
    let open: Area | undefined
    for (let x = -800; x < 800; x += STEP) {
      const cx = x + STEP / 2, cz = z + STEP / 2
      const on = out.at(cx, cz) > -55 && out.at(cx, cz) < 95 && sand.at(cx, cz) > 0.6
      if (!on) open = undefined
      else if (open) open.east = x + STEP
      else areas.push((open = { west: x, east: x + STEP, north: z, south: z + STEP }))
    }
  }
  return areas
}

function kelpFrom(spots: readonly Spot[]): SiteInfo['kelp'] {
  let good = spots.filter((p) => p.hard > 0.3 && p.depth > 5 && p.depth < 17)
  const forests: [number, number][][] = []
  while (forests.length < 2) {
    let best: Spot | undefined
    let most = 25
    for (const p of good) {
      const n = good.filter((q) => hypot(p.x - q.x, p.z - q.z) < 130).length
      if (n > most) [most, best] = [n, p]
    }
    if (!best) break
    const { x, z } = best
    forests.push(Array.from({ length: 12 }, (_, n) => {
      const a = (n * PI) / 6
      const r = 125 + 28 * sin(n * 2.3 + forests.length)
      return [round(x + sin(a) * r), round(z + cos(a) * r)]
    }))
    good = good.filter((p) => hypot(p.x - x, p.z - z) > 290)
  }
  return forests.length ? { forests, depth: [5, 18], spacing: 2.9 } : undefined
}

function courseFrom(start: Mark, spots: readonly Spot[], clear: (a: Mark, b: Mark, depth?: number) => boolean, regions: readonly Region[], random: () => number): SiteInfo['course'] {
  let turn: Mark | undefined
  for (let n = 0; n < 24 && !turn; n++) {
    const a = (n % 2 ? 1 : -1) * Math.ceil(n / 2) * (PI / 12) + 0.3
    const p = { x: round(start.x + 100 * sin(a)), z: round(start.z + 100 * cos(a)) }
    if (clear(start, p)) turn = p
  }
  if (!turn) return
  const reach = (least: number, most: number, from: Mark, also: readonly Mark[] = []) => {
    for (let n = 0; n < 400; n++) {
      const p = spots[Math.floor(random() * spots.length)]!
      const d = hypot(p.x - from.x, p.z - from.z)
      if (d > least && d < most && clear(from, p, 1.9) && also.every((q) => hypot(p.x - q.x, p.z - q.z) > least && clear(p, q, 1.9))) return { x: p.x, z: p.z }
    }
    return
  }
  const named = regions.filter((r) => hypot(r.x - start.x, r.z - start.z) > 130 && hypot(r.x - start.x, r.z - start.z) < 420).find((r) => clear(start, r, 1.9))
  const far = named ? { x: named.x, z: named.z } : reach(150, 420, start) ?? turn
  const one = reach(90, 320, start)
  const two = one && reach(90, 320, start, [one])
  return { from: 'The beach', start: { x: start.x, z: start.z }, turn, point: named?.name ?? 'the far buoy', far, rough: one && two ? [one, two] : [far] }
}

/** Eight stops over good ground, forty metres apart. */
function trailFrom(start: Spot | undefined, spots: readonly Spot[], clear: (a: Mark, b: Mark, depth?: number) => boolean, ground: (x: number, z: number) => number, kind: keyof typeof TALES): SiteInfo['trail'] {
  if (!start) return
  const begin = [start, ...spots.filter((p) => p.depth > 2.4 && p.depth < 12).sort((a, b) => b.hard - a.hard || a.s - b.s).filter((_, n) => n % 9 === 0).slice(0, 60)]
  for (const first of begin) {
    for (let turn = 0; turn < 8; turn++) {
      const stops: Mark[] = [{ x: first.x, z: first.z }]
      let way = (turn * PI) / 4
      while (stops.length < 8) {
        const last = stops.at(-1)!
        let best: (Mark & { a: number }) | undefined
        let most = -Infinity
        for (const off of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05]) {
          const a = way + off
          const p = { x: round(last.x + 41 * sin(a)), z: round(last.z + 41 * cos(a)), a }
          if (!clear(last, p, 2) || stops.slice(0, -1).some((q) => hypot(p.x - q.x, p.z - q.z) < 60)) continue
          const deep = -ground(p.x, p.z)
          const rough = abs(ground(p.x + 2, p.z) - ground(p.x, p.z)) + abs(ground(p.x, p.z + 2) - ground(p.x, p.z))
          const score = min(1, rough * 2) - abs(deep - 6) * 0.14 - abs(off) * 0.2
          if (score > most) [most, best] = [score, p]
        }
        if (!best) break
        way = best.a
        stops.push({ x: best.x, z: best.z })
      }
      if (stops.length === 8) return { name: { coral: 'Along the reef', rock: 'Along the rocks', lake: 'Along the lake floor' }[kind], stops: stops.map((p, n) => ({ ...p, story: TALES[kind][n]! })) }
    }
  }
  return
}

function creditsFor(nature: Nature, scene: Scene, middle: Shore['middle'], town: boolean): string[] {
  const lake = nature.body === 'lake'
  return [
    `This is an approximate scene near ${scene.name}, about ${coordinates(middle)}. It is not a survey. Never use it to plan a swim or a dive.`,
    `Real: the line of the shore to about 30 metres, the hills and mountains, ${lake ? 'the height of the lake' : 'the depth of the open sea to about 2 kilometres'}, the climate, and which animals of the game live in these waters.`,
    `Invented: the beach, the ${lake ? 'lake' : 'sea'} floor near the shore, rocks${nature.coral ? ', reefs' : ''} and currents, plants one by one${town ? ', streets and houses' : ''}, and where animals stay. Waves${lake ? '' : ', tides'} and clarity are estimates. The same place is always invented the same way.`,
    'Elevation and sea floor: Terrain Tiles on the AWS Open Data registry, managed by Mapzen, a Linux Foundation project, https://registry.opendata.aws/terrain-tiles. The full list of sources is in Credits.',
    ...(nature.coldLife?.ice ? [`The ice is invented. How much there is changes from day to day and year to year, and real ${nature.latitude < 0 ? 'Antarctic' : 'Arctic'} water kills within minutes without the right suit.`] : []),
    'Sea temperatures: World Ocean Atlas 2018, NOAA. Rain: Global Precipitation Climatology Centre, Deutscher Wetterdienst. Shorelines for the search: Natural Earth. Towns: GeoNames, CC BY 4.0.',
  ]
}
