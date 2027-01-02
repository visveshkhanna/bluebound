import type { FishInfo, KindId } from '../life/fish/species'
import type { Gathering, Grazer, HonuHome, Offshore, RayRange, SeaLion, StingrayHome } from '../life/large/homes'
import type { Mooring } from '../sim/boat'
import type { RipInfo } from '../sim/currents'
import type { Species } from '../life/traits'
import type { KelpInfo } from '../life/kelp'
import type { Bounds, Environment, Terrain, Vec3 } from '../sim/types'
import { season } from './seasons'
import { Caves, type CaveInfo } from './caves'
import { lay } from './stones'
import type { PoolPlan } from './pool'
import { River, type RiverInfo } from './river'
import { readIce, type IceShapes, type PolarPlan } from './polar'
import type { Frost, PodHome, SealHome, SmallLife } from './sealife'
import { planOf } from './sealife'
import type { City } from './city'
import { Walls } from './walls'
import { readTown, type Town, type TownInfo } from './town'
import { carve, type Basin } from '../sim/pools'
import { reachOf, tideOf, type Tide } from '../sim/tide'
import type { Waters } from './waters'
import { Ice } from '../sim/ice'
import { Refuge } from './refuge'
import { buildSwell, Sea, type SeaInfo, type SwellField } from '../sim/waves'

export interface Entry {
  id: string
  name: string
  x: number
  z: number
  /** Point the swimmer looks at on arrival. */
  facing: [number, number]
  /** Length in metres of the sand channel along the entry heading. */
  sandChannel?: number
  labelLeft?: boolean
  /** Begins at the wheel of the boat moored there. */
  aboard?: true
}

/** A named part of a site, as shown from the air. */
export interface Region {
  name: string
  about: string
  life: string[]
  x: number
  z: number
  radius: number
  /** Too far out to be in the view of the whole place from above. */
  offshore?: boolean
}

/** A grid of heights. x and z are the centre of the north-west cell. */
export interface Grid {
  width: number
  height: number
  cell: number
  x: number
  z: number
  base: number
}

/** A rectangle on the map. */
export interface Area {
  west: number
  east: number
  north: number
  south: number
}

/** What grows on the land, and where. */
export interface Plants {
  /** Lowest ground with plants, and the highest that gets any. */
  from: number
  to: number
  /** Steepest ground, rise over run, that still holds plants. */
  steep: number
  /** Trees and bushes, by the number of places tried. Trees stand below the height `trees`. */
  wood: Area & { tries: number; trees: number; size?: number; uplands?: boolean }
  /** Low bushes behind the sand. */
  hedge: Area & { tries: number }
  /** Where coconut palms stand among the trees. */
  palms: Area
  shrub?: 'sea-grape'
  thickets?: (Area & { tries: number })[]
  /** Ground that is kept free of plants. */
  clear?: Area
}

/** What grows on hard ground under water. */
export interface ReefLook {
  /** Share of the reef that carries coral and weed, 0 for bare rock and 1 for a full garden. */
  cover: number
  /** Colours that the corals take, as #rrggbb. */
  corals: string[]
  /**
   * What grows between: coral rubble and grassy turf if not given, the weeds and animals of a cold rocky shore,
   * or nothing but a film of algae on the bare boulders of a lake. Not even a stone for 'none'. */
  growth?: 'cold' | 'granite' | 'none'
  /** What the colour of loose rocks along the water is multiplied by. Dark lava if not given. */
  stones?: Rgb
  garden?: 'caribbean'
  outcrops?: [number, number, number][]
  /** Beds of seagrass or eelgrass, `tall` times the height of turtle grass. */
  meadows?: { x: number; z: number; radius: number; tall?: number }[]
  trail?: { x: number; z: number; title: string; lines: string[] }[]
}

type Rgb = [number, number, number]

/** How far one sees under water, and in what colour. */
export interface WaterLook {
  /** Metres at which things disappear, by the shore and over deeper ground. */
  clear: [number, number]
  /** How much of each colour is lost per metre the eye looks through, and per metre that daylight comes down. */
  look: Rgb
  down: Rgb
  /** Colour of shallow and of deep water by itself. */
  glow: [Rgb, Rgb]
  /** Colour of sun shafts. */
  beam: Rgb
  /** How steep the small ripples of the wind are, 1 for a bay open to the trade winds. */
  ripple: number
}

/** Birds on their rounds: in a line, in a loose flock, soaring, paddling or on foot. */
export interface Flight {
  kind: 'pelican' | 'gull' | 'osprey' | 'merganser' | 'skua' | 'sheathbill' | 'giantPetrel' | 'snowPetrel' | 'tern'
  /** On its feet, pottering about, rather than on the wing. */
  ashore?: boolean
  count: number
  x: number
  z: number
  radius: number
  height: number
}

/** How the bare land of a place looks. */
export interface Land {
  /** Heights between which sand gives way to grass. */
  grass: [number, number]
  /** Metres above the sea up to which bare rock is dark lava, or none for pale rock right down to the water. */
  lava?: number
  /** 0 for dry scrub, 1 for a wet and green valley. */
  lush: number
  /** What the colours of bare rock and of sand are multiplied by. */
  rock?: Rgb
  sand?: Rgb
  /** What the ground above the sand is multiplied by, in its hollows and on its rises. Scrub or meadow if not given. */
  litter?: [Rgb, Rgb]
  /** Other pictures to use in place of the usual ones, by file name in public/ground. */
  pictures?: Readonly<Record<string, string>>
  /** Snow lies on all but steep ground from this height up. */
  snow?: { from: number }
}

/** A forest of tall pines. */
export interface Pines {
  /** Lowest and highest ground they stand on, and the steepest, rise over run. */
  from: number
  to: number
  steep: number
  /** Where every tree stands by itself, and metres between them. */
  near: Area
  spacing: number
  /** Glades, car parks and houses. */
  clear: Area[]
  /** Metres from the middle of the map up to which slopes hold single trees, and then stands of them. */
  slopes: [number, number]
}

/** A flooded forest along a river: metres between trees, and where there are none. */
export interface Woods {
  spacing: number
  clear: Area[]
}

type Mark = { x: number; z: number }
/** What the races of a place are laid out from: a start, a buoy a hundred metres off, a far one, and a round. */
export interface Course {
  from: string
  start: Mark
  turn: Mark
  point: string
  far: Mark
  rough: Mark[]
}

export interface SiteInfo {
  /** Made from open maps when somebody asked for it, with details that are invented. */
  approximate?: true
  /** Its tide, where no gauge is known by the id. */
  tide?: Tide
  /** Stops of the guided tour, and where races go, unless the game has them by the id. */
  trail?: { name: string; stops: { x: number; z: number; story: string }[] }
  course?: Course
  /** Names and notes that animals have here instead of the usual ones. */
  notes?: Readonly<Record<string, { name?: string; note?: string }>>
  /** Its fish, if they are not in fish.json. */
  fish?: FishInfo
  seasons?: import('./seasons').Cycle
  latitude: number
  longitude: number
  regions: Region[]
  moorings?: Mooring[]
  seaLions?: SeaLion[]
  leopardSharks?: Gathering[]
  /** Its file in public/life, or null where nothing lives. */
  fishPack?: string | null
  /** Fish that now and then stream past somebody on a long crossing. */
  school?: KindId
  /** Whether a big barracuda may keep a swimmer company there. */
  barracuda?: true
  /** Dangerous animal that comes by now and then. */
  hunter?: Species
  /** A whale that passes up and down the coast, over `run` metres each way. */
  grayWhale?: { x: number; z: number; run: number; depth: number }
  /** Whether whales can be heard from far outside. */
  whaleSong?: true
  /** Where box jellyfish drift in after a full moon, and metres south from each to the next. */
  jellyfish?: { x: number; z: number; row: number }
  rip?: RipInfo
  /** Whether waves break hard enough on the sand to knock somebody over. */
  shoreBreak?: true
  /** A rock to leap from, and metres around it that count. */
  leap?: { x: number; z: number; reach: number }
  /** What may be taken home from the shore. Nothing unless given, as in most protected places. */
  keepsakes?: string[]
  crayfish?: true
  honu?: HonuHome[]
  /** Manatees and river turtles. */
  grazers?: Grazer[]
  eagleRay?: RayRange
  stingrays?: StingrayHome[]
  offshore?: Offshore
  id: string
  name: string
  region: string
  grid: Grid
  /** A coarser grid of as many cells for the wider surroundings. The fine one lies inside it. */
  far?: Grid
  bounds: Bounds
  sea: SeaInfo
  /** Other days that can be chosen. */
  otherSeas?: SeaInfo[]
  /** Part of the map shown on the start screen. */
  chart: Area
  /** The square of sea that remembers its foam. */
  surf: { x: number; z: number; size: number }
  /** Beaches kept clear of loose rock. */
  sands: Area[]
  land: Land
  reef: ReefLook
  /** Warm and salt, at the height of the sea, unless the place says otherwise. */
  waters?: Partial<Waters>
  /** Warm, clear and blue unless the place says otherwise. */
  water?: Partial<WaterLook>
  kelp?: KelpInfo
  /** Present if the site pack has buildings and streets, in town.dat. */
  town?: TownInfo
  caves?: CaveInfo[]
  /** Hollows in the rock that keep their water at low tide. */
  pools?: Basin[]
  plants: Plants
  pines?: Pines
  /** A flooded forest of cypress and oak. */
  woods?: Woods
  pool?: PoolPlan
  /** Present if the site pack has the current of a river, in flow.dat. */
  river?: RiverInfo
  /** True seals, and whales and porpoises that pass in small groups. */
  seals?: SealHome[]
  pods?: PodHome[]
  /** Jellyfish, crabs, starfish and sea birds. */
  small?: SmallLife
  /** Ice adrift, where there is neither a glacier nor a station. */
  frost?: Frost
  /** Towers of a great city across the water, made up from how many people live there. */
  city?: City
  /** Glacier, icebergs and sea ice, and what lives on them. */
  polar?: PolarPlan
  /** Present if the site pack lists single boulders, in stones.dat. */
  stones?: true
  /** Present if it has an outline of the mountains past the far grid, in skyline.dat. */
  skyline?: true
  /** Metres through which the air is clear. Hazy sea air unless given. */
  air?: number
  birds?: Flight[]
  entries: Entry[]
  credits: string[]
}

export interface Site {
  info: SiteInfo
  terrain: HeightGrid
  sea: Sea
  town?: Town
  stones?: Float32Array
  skyline?: Int16Array
  /** The pieces that floating ice is made of. */
  ice?: IceShapes
}

export class HeightGrid implements Terrain {
  constructor(
    readonly grid: Grid,
    /** Metres, row by row from north to south, each row west to east. */
    readonly heights: Float32Array,
    /** Takes over outside this grid. */
    readonly far?: HeightGrid,
    /** Already cut out of `heights`, unless they are deep. */
    readonly caves?: Caves,
  ) {}

  /** The same place down in its caves, where they lie under ground and water that are used. */
  deep?: HeightGrid

  /** What people have built on it. */
  walls?: Walls
  /** What floats on the water by it. */
  ice?: Ice
  /** A hut that can be gone into. */
  refuge?: Refuge

  /** Underside of the rock overhead, if there is any. */
  roofAt(x: number, z: number): number {
    if (this.ice) return Math.min(this.ice.underAt(x, z), this.refuge?.ceilingAt(x, z) ?? Infinity)
    return this.caves && !this.deep ? this.caves.roofAt(x, z, this.heightAt(x, z)) : Infinity
  }

  /** The top of the land, over any caves. */
  landAt(x: number, z: number): number {
    return (this.caves?.land ?? this).heightAt(x, z)
  }

  /** Whether things can stand here. Against the wall of a cave the ground leaps, and they would hang in the water. */
  firm(x: number, z: number): boolean {
    const floor = this.deep ? undefined : this.caves?.floorAt(x, z)
    return floor === undefined || Math.abs(this.heightAt(x, z) - floor) < 0.2
  }

  /** Whether the finest data reaches here. */
  covers(x: number, z: number): boolean {
    const { grid: g } = this
    return x >= g.x && z >= g.z && x <= g.x + (g.width - 1.001) * g.cell && z <= g.z + (g.height - 1.001) * g.cell
  }

  heightAt(x: number, z: number): number {
    if (this.far && !this.covers(x, z)) return this.far.heightAt(x, z)
    const { width, height, cell } = this.grid
    const u = Math.min(width - 1.001, Math.max(0, (x - this.grid.x) / cell))
    const v = Math.min(height - 1.001, Math.max(0, (z - this.grid.z) / cell))
    const i = Math.floor(u)
    const j = Math.floor(v)
    const a = j * width + i
    const h = this.heights
    const north = h[a]! + (h[a + 1]! - h[a]!) * (u - i)
    const south = h[a + width]! + (h[a + width + 1]! - h[a + width]!) * (u - i)
    const ground = north + (south - north) * (v - j)
    return this.refuge ? Math.max(ground, this.refuge.deckAt(x, z)) : ground
  }

  normalAt(x: number, z: number, out: Vec3): Vec3 {
    if (this.refuge && this.refuge.deckAt(x, z) > this.heightAt(x, z) - 1e-6) return this.refuge.normalAt(x, z, out)
    const d = this.grid.cell
    const nx = this.heightAt(x - d, z) - this.heightAt(x + d, z)
    const nz = this.heightAt(x, z - d) - this.heightAt(x, z + d)
    const length = Math.hypot(nx, 2 * d, nz)
    out.x = nx / length
    out.y = (2 * d) / length
    out.z = nz / length
    return out
  }
}

export function decodeHeights(bytes: ArrayBuffer, grid: Grid): Float32Array {
  const { width, height, base } = grid
  const deltas = new Int16Array(bytes)
  if (deltas.length !== width * height) throw new Error('Height data does not match the site size')
  const heights = new Float32Array(deltas.length)
  for (let j = 0; j < height; j++) {
    let cm = 0
    for (let i = j * width, end = i + width; i < end; i++) {
      cm += deltas[i]!
      heights[i] = base + cm / 100
    }
  }
  return heights
}

/** Some hosts mark the file as gzip, so the browser has already unpacked it. */
export async function unpack(bytes: ArrayBuffer): Promise<ArrayBuffer> {
  const head = new Uint8Array(bytes, 0, 2)
  if (head[0] !== 0x1f || head[1] !== 0x8b) return bytes
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
}

async function get(url: string): Promise<Response> {
  const response = await fetch(url)
  if (!response.ok || !response.body) throw new Error(`Could not load ${url} (${response.status})`)
  return response
}

/** The land and the sea of a place, from its unpacked files. Heights may come as metres already. */
export function buildSite(info: SiteInfo, heights: ArrayBuffer | Float32Array, far?: ArrayBuffer | Float32Array, town?: Town, stones?: Float32Array, flow?: ArrayBuffer, ice?: IceShapes, swellSize = 1): Site {
  const read = (from: ArrayBuffer | Float32Array, grid: Grid) => (from instanceof Float32Array ? from : decodeHeights(from, grid))
  const around = info.far && far && new HeightGrid(info.far, read(far, info.far))
  const ground = read(heights, info.grid)
  const pools = info.pools && carve(ground, info.grid, info.pools)
  let terrain = new HeightGrid(info.grid, ground, around)
  if (stones) lay(stones, info.grid, terrain.heights)
  if (info.caves) {
    const caves = new Caves(info.caves, terrain)
    const cut = new HeightGrid(info.grid, caves.cut(), around, caves)
    if (caves.deep) {
      terrain = new HeightGrid(info.grid, terrain.heights, around, caves)
      terrain.deep = cut
    } else terrain = cut
  }
  if (town) terrain.walls = new Walls(town, info.town!, (x, z) => terrain.landAt(x, z))
  if (ice && info.polar) {
    terrain.ice = new Ice(info.polar, ice, terrain)
    terrain.walls = new Walls({ buildings: [], lamps: [], palms: [] } as unknown as Town, {} as TownInfo, (x, z) => terrain.landAt(x, z))
    const { hut } = info.polar
    const refuge = new Refuge(hut, terrain.heightAt(hut.x, hut.z))
    for (const [outline, top] of refuge.solids()) terrain.walls.raise(outline, top)
    terrain.refuge = refuge
  }
  if (ice && info.frost) terrain.ice = new Ice(planOf(info.frost), ice, terrain)
  const sea = new Sea(swellOf(info, terrain, info.sea, swellSize))
  if (info.polar) sea.falls = info.polar.falls
  if (terrain.ice) terrain.ice.sea = sea
  if (info.river && flow) sea.river = new River(info.river, flow, terrain.caves)
  sea.pools = pools
  return { info, terrain, sea, ...(town && { town }), ...(stones && { stones }), ...(ice && { ice }) }
}

/** What there is to know of a place for someone down in its caves, where they are a place of their own. */
export function under(env: Environment, terrain: HeightGrid): Environment {
  if (terrain.deep) env.under = { ...env, terrain: terrain.deep }
  return env
}

/** Where animals rest ashore, with room around them. */
export function quietOf(info: SiteInfo): Environment['quiet'] {
  const { polar } = info
  if (polar) {
    return [
      ...polar.colony.nests.map(({ x, z, r }) => ({ x, z, r: r + 5 })),
      ...polar.seals.filter((s) => s.on === 'snow').map(({ x, z }) => ({ x, z, r: 15 })),
      { ...polar.hut, r: 4 },
    ]
  }
  const ashore = [
    ...(info.seaLions ?? []).filter((a) => a.pose !== 'swim').map(({ x, z }) => ({ x, z, r: 6 })),
    ...(info.seals ?? []).filter((a) => a.on === 'shore' || a.on === 'snow').map(({ x, z }) => ({ x, z, r: 15 })),
    ...(info.frost?.colony?.nests ?? []).map(({ x, z, r }) => ({ x, z, r: r + 5 })),
  ]
  return ashore.length ? ashore : undefined
}

/** The swell of a place on one of its days. `size` scales the waves that arrive. */
export function swellOf(info: SiteInfo, terrain: HeightGrid, day: SeaInfo = info.sea, size = 1): SwellField {
  const { caves } = terrain
  const tide = tideOf(info)
  const bed = (x: number, z: number) => terrain.heightAt(x, z)
  return buildSwell(info.grid, caves && !caves.deep ? (x, z) => caves.openFloor(x, z, bed(x, z)) : bed, day, size, info.far, tide ? reachOf(tide) : 0)
}

export const loadIce = async (): Promise<IceShapes> => readIce(await unpack(await (await get(`${import.meta.env.BASE_URL}ice/bergs.bin`)).arrayBuffer()))

export async function loadSite(id: string, month?: number): Promise<Site> {
  const root = `${import.meta.env.BASE_URL}sites/${id}`
  const heights = async (name: string) => unpack(await (await get(`${root}/${name}`)).arrayBuffer())
  const coming = heights('height.dat')
  // Reported when it is awaited below.
  coming.catch(() => {})
  const info = (await (await get(`${root}/site.json`)).json()) as SiteInfo
  const [near, far, town, stones, skyline, flow, ice] = await Promise.all([
    coming, info.far && heights('far.dat'), info.town && heights('town.dat'), info.stones && heights('stones.dat'), info.skyline && heights('skyline.dat'), info.river && heights('flow.dat'),
    info.polar && loadIce(),
  ])
  const size = month ? season(month, info.seasons).swell : 1
  const site = buildSite(info, near, far, town && readTown(town), stones && new Float32Array(stones), flow, ice, size)
  if (skyline) site.skyline = new Int16Array(skyline)
  return site
}
