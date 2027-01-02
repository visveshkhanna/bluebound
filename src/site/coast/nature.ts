import type { Species } from '../../life/traits'
import type { KindId } from '../../life/fish/species'
import type { Cycle } from '../seasons'
import type { Flight } from '../site'
import { clamp, mix, smooth } from './field'
import { coldFish, coldLife, within, type ColdLife } from './ranges'
import type { Shore } from './shore'
import type { Climate, Point, World } from './world'

const { abs, cos, max, min, PI, round } = Math

/** Waters whose animals belong together, as far as the game has any of them. */
export type Realm =
  | 'hawaii' | 'indian' | 'pacific' | 'redSea' | 'caribbean' | 'brazil' | 'california' | 'northPacific' | 'northAtlantic'
  | 'mediterranean' | 'westAfrica' | 'temperate' | 'southern' | 'polar'

/** The isthmus and the two Americas lie between the oceans along this line. */
const atlantic = ({ latitude: a, longitude: o }: Point) => o > (a > 18 ? -98 : a > 15 ? -94 : a > 10.5 ? -85.5 : a > 9 ? -83 : a > 7 ? -77.3 : -70)

/** Coasts that carry sea ice or icebergs for much of the year, though their sea may be milder in summer, or too little measured to tell: Greenland, Arctic Canada, northern Alaska and Siberia. */
const FROZEN: readonly (readonly [number, number, number, number])[] = [[59.5, 84, -74, -25], [66.7, 84, -25, -15], [58, 84, -128, -63.5], [51, 66, -95.5, -76.5], [68, 84, -168, -120], [69, 82, 50, 180], [66.5, 74, 160, -168]]

export function realmOf(p: Point, { cold, warm }: Climate): Realm {
  const { latitude: a, longitude: o } = p
  if (warm < 5 || FROZEN.some((b) => within(p, ...b))) return 'polar'
  if (within(p, 17, 30, -180, -153)) return 'hawaii'
  if (within(p, 12, 30.2, 32, 43.5)) return 'redSea'
  if (o > -130 && o < -30 && atlantic(p)) {
    if (a > 7 && a < 33 && o < -58) return 'caribbean'
    if (a > -26 && a <= 7 && cold > 20) return 'brazil'
  }
  if (within(p, 23, 37.6, -125, -109)) return 'california'
  if (a > 37.6 && (o < -120 || o > 150)) return 'northPacific'
  if (within(p, 30, 47.2, -5.6, 42) && !(a > 43.3 && o < -0.5)) return 'mediterranean'
  if (within(p, 47.2, 90, -60, 60) || within(p, 42, 47.2, -12, -0.5)) return 'northAtlantic'
  if (within(p, -18, 21, -26, 15)) return 'westAfrica'
  if (cold >= 17.5 && within(p, -32, 34, 15, -70)) return o > 15 && o < 97 ? 'indian' : 'pacific'
  if (a < -38 && warm < 15) return 'southern'
  return 'temperate'
}

/** Coasts where reefs of coral are known to grow, as south, north, west, east, and how much of the ground they take. */
const REEFS: readonly (readonly [number, number, number, number, number])[] = [
  [18, 23, -161, -154.5, 0.5], [12, 29.9, 32, 43.5, 0.85], [-1, 8, 72, 74, 0.95], [8, 13, 71.5, 74, 0.9], [6, 14.5, 92, 94.5, 0.8],
  [-12, 20, 95, 141, 0.75], [5.8, 9.9, 79.5, 82, 0.35], [-11, 24.5, 117, 127, 0.8], [24, 28.8, 122, 131, 0.65], [30, 33.8, 129, 136, 0.15],
  [-24.5, -9, 142, 154, 0.85], [-29.5, -24.5, 152, 160, 0.3], [-29, -11, 112, 129, 0.6], [-25, 20, 141, 180, 0.8], [-28, 12, -180, -124, 0.8],
  [-27.5, 2, 39, 60, 0.7], [-29, -2, 32, 41, 0.45], [-7, 1, 52, 60, 0.85], [-22, -19, 55, 64.5, 0.75], [23.5, 30, 48, 57, 0.25],
  [7.5, 27.5, -89, -58.5, 0.7], [24, 27.5, -83.5, -76, 0.7], [32, 33, -65.5, -64, 0.6], [16, 21.5, -89, -86, 0.7], [-18.5, -3, -39.5, -32, 0.3], [6, 10, -86, -77.5, 0.2],
]

/** Seas where rivers, mud or a narrow shelf keep the water cloudy: how far one sees, in metres. */
const CLOUDY: readonly (readonly [number, number, number, number, number])[] = [
  [8, 24, 68, 77.5, 4.5], [15, 23, 80, 93, 3], [30, 41, 117, 126, 3], [20, 26, 109, 120.5, 4.5], [34.6, 35.8, 139.5, 140.2, 3.5], [50.5, 54.5, -4, 9, 4.5], [28, 30.6, -98, -84, 4],
  [30, 42, -82, -73, 4], [-5, 6, -55, -44, 2.5], [0, 8, 98, 105, 5], [-36.5, -33, -59, -52, 2.5], [53, 66, 10, 30, 6], [51, 52.5, -5.5, -2.3, 3], [43.5, 47, -2.5, -1, 5], [4, 7, 2, 9.5, 3.5], [8, 14, 99, 101.5, 4.5], [10, 21.5, 105, 109, 6],
]

const KELP: readonly (readonly [number, number, number, number])[] = [[27, 38.5, -125, -114.5], [-35, -28, 15, 19.2], [-56, -14, -77, -66], [-44, -38, 143, 149], [-48, -40.5, 166, 176], [-53.5, -51, -62, -57]]

/** Half the usual range of the tide in metres, and the hours clocks run ahead there, at ports all over the world. */
const PORTS: readonly (readonly [number, number, number, number?])[] = [
  [15.5, 73.8, 0.75], [19, 72.8, 1.5], [22, 69, 1.9], [8.5, 77, 0.35], [13, 80.3, 0.45], [20, 86.7, 1], [21.7, 88.5, 1.9], [4.2, 73.5, 0.38], [7, 79.8, 0.3], [-4, 39.7, 1.5], [-20, 57.5, 0.25], [-26, 33, 1.3], [-34, 18.4, 0.72], [-30, 31, 0.8],
  [25, 55, 0.6], [29, 48, 1.4], [28, 34, 0.3], [20, 38, 0.15], [12.8, 45, 0.7], [23.6, 58.6, 0.9], [-28.6, 153.6, 0.65], [-33.9, 151.2, 0.65], [-37.9, 144.9, 0.35], [-42.9, 147.3, 0.45], [-34.8, 138.5, 0.85], [-32, 115.7, 0.25], [-18, 122.2, 3.4], [-12.4, 130.8, 2.7], [-16.9, 145.8, 0.9], [-36.8, 174.8, 1.3], [-41.3, 174.8, 0.55], [-43.6, 172.7, 0.9],
  [35.6, 139.8, 0.7], [34.7, 135.2, 0.45], [26.2, 127.7, 0.7], [43, 141, 0.15], [37.5, 126.6, 3.4], [35.1, 129, 0.45], [31.2, 121.8, 1.6], [22.3, 114.2, 0.7], [13.4, 100.6, 0.9], [1.3, 103.8, 1.1], [7.9, 98.3, 1.1], [-8.7, 115.2, 0.9], [14.6, 121, 0.5], [10.3, 123.9, 0.7], [20.9, 107, 1.4], [16, 108.3, 0.5],
  [21.3, -157.9, 0.25], [-17.5, -149.6, 0.12], [-18, 178, 0.6], [-13.8, -171.8, 0.45], [13.4, 144.7, 0.3], [32.9, -117.3, 0.75], [37.8, -122.5, 0.75], [47.6, -122.3, 1.5], [49.3, -123.1, 1.5], [58.3, -134.4, 2.2], [61.2, -150, 4.2], [20.6, -105.2, 0.5], [9, -79.5, 2.3], [-12, -77.1, 0.4], [-33, -71.6, 0.6], [-41.5, -73, 2.6], [-54.8, -68.3, 0.7],
  [25.8, -80.1, 0.38], [29.3, -94.8, 0.25], [18.4, -64.9, 0.17], [13.1, -59.6, 0.35], [21.1, -86.8, 0.12], [40.6, -74, 0.75], [42.4, -71, 1.45], [45.2, -66, 3.8], [44.6, -63.6, 0.75], [47.5, -52.7, 0.5], [-23, -43.2, 0.5], [-13, -38.5, 1], [-3.7, -38.5, 1.2], [-1.4, -48.5, 1.5], [-34.9, -56.2, 0.3], [-45.9, -67.5, 2.4],
  [37.1, -8.7, 1.25], [38.7, -9.4, 1.35], [43.4, -3.8, 1.6], [48.6, -2, 4.6], [50.8, -0.1, 2.4], [51.4, -3, 4.8], [51.5, 1, 2], [55, -1.4, 1.7], [57.1, -2, 1.5], [53.3, -6.2, 1.4], [51.8, -10.3, 1.3], [64.1, -22, 1.5], [60.4, 5.3, 0.55], [62.5, 6.2, 0.75], [68.2, 14.5, 1.1], [70, 20, 1.1], [58.1, 8, 0.12], [54, 8.5, 1.5], [52.4, 4.5, 0.85], [55.7, 12.6, 0.07], [59.3, 18, 0.03], [60, 25, 0.03],
  [43.3, 5.4, 0.1], [41.4, 2.2, 0.1], [45.4, 12.3, 0.4], [37.9, 23.7, 0.08], [36.9, 30.7, 0.1], [34.3, 10.8, 0.7], [31.2, 29.9, 0.15], [36.1, -5.4, 0.4], [44, 36, 0.03], [33.6, -7.6, 1.2], [28.1, -15.4, 0.95], [14.7, -17.4, 0.55], [5.3, -4, 0.45], [6.4, 3.4, 0.45], [-8.8, 13.2, 0.55], [-22.9, 14.5, 0.65], [38.5, -28.6, 0.5], [-54, -37, 0.4],
]

/** How the sea and the land of a place are, worked out from where it is. */
export interface Nature extends Climate {
  realm: Realm
  body: Shore['body']
  latitude: number
  /** Share of hard ground that carries coral. */
  coral: number
  kelp: boolean
  /** Metres one sees under water, by the shore. */
  clear: number
  /** Metres from rest to crest of the swell on a usual day, its period, and the heading it travels towards. */
  swell: { amplitude: number; period: number; heading: number; from: number[] }
  /** Metres of half the usual range of the tide. */
  tide: number
  /** 0 for a desert and 1 for a rain forest. */
  green: number
  palms: boolean
  conifers: boolean
  /** Snow lies on the ground from this height up, in metres, or never. */
  snow?: number
  fish: { pack: string | null; kinds: Partial<Record<KindId, number>> }
  hunter?: Species
  life: { turtles: number; hawksbill: boolean; eagleRay: boolean; stingrays: boolean; spinners: boolean; humpbacks?: [first: number, last: number]; grayWhale: boolean; leopardSharks: boolean; seaLions: boolean }
  /** Animals of cold and temperate seas. */
  coldLife?: ColdLife
  birds: Flight['kind'][]
  seasons: Cycle
}

const INDO: Partial<Record<KindId, number>> = { convict: 420, brown: 380, palenose: 90, orangespine: 55, sergeant: 60, yellowfin: 50, bird: 22, trevally: 28, trigger: 20, ringtail: 45, goat: 45, redlip: 16 }

function fishOf(p: Point, realm: Realm, body: Shore['body'], coral: number, climate: Climate): Nature['fish'] {
  const { latitude: a, longitude: o } = p
  const pick = (from: Partial<Record<KindId, number>>, share: number, ...without: KindId[]) =>
    Object.fromEntries(Object.entries(from).filter(([k]) => !without.includes(k as KindId)).map(([k, n]) => [k, max(2, round(n! * share))]))
  if (body === 'lake') {
    const europe = within(p, 36, 72, -11, 45)
    if (europe || within(p, -56, -33, -76, -62) || within(p, -48, -34, 165, 179)) return { pack: 'lake.bin', kinds: europe ? { brownTrout: 9 } : { brownTrout: 6, rainbowTrout: 7 } }
    if (within(p, 46, 72, -140, -52) || within(p, 42, 46, -93, -74)) return { pack: 'lake.bin', kinds: { lakeTrout: 5, rainbowTrout: 6 } }
    if (within(p, 36, 46, -125, -104)) return { pack: 'lake.bin', kinds: { rainbowTrout: 8, brownTrout: 3 } }
    if (within(p, 25, 46, -104, -66)) return { pack: 'river.bin', kinds: { bluegill: 50, largemouthBass: 7 } }
    return { pack: null, kinds: {} }
  }
  if (realm === 'hawaii') return { pack: 'fish.bin', kinds: { ...INDO, saddle: 75, belted: 35, toby: 16 } }
  if (realm === 'redSea') return { pack: 'fish.bin', kinds: pick(INDO, 1, 'convict', 'palenose', 'bird', 'goat', 'redlip', 'ringtail') }
  if (realm === 'indian') return { pack: 'fish.bin', kinds: pick(INDO, coral > 0.2 ? 1 : 0.22, 'goat', ...(o < 92 ? ['bird' as const] : []), ...(coral > 0.2 ? [] : ['palenose', 'redlip', 'orangespine', 'trigger'] as const)) }
  if (realm === 'pacific') return { pack: 'fish.bin', kinds: pick(INDO, coral > 0.5 ? 1 : 0.4, ...(coral > 0.5 ? [] : ['palenose', 'redlip', 'bird'] as const)) }
  if (realm === 'caribbean') return climate.cold > 20
    ? { pack: 'caribbean.bin', kinds: { blueTang: 120, atlanticSergeant: 130, stoplight: 45, bluehead: 190, frenchGrunt: 110, yellowtailSnapper: 60, barracuda: 3 } }
    : { pack: 'river.bin', kinds: { mullet: 46 } }
  if (realm === 'brazil') return { pack: 'caribbean.bin', kinds: { atlanticSergeant: 90, blueTang: 50, yellowtailSnapper: 40, barracuda: 2 } }
  if (realm === 'westAfrica') return { pack: 'caribbean.bin', kinds: { atlanticSergeant: 90, barracuda: 3 } }
  if (realm === 'california') return { pack: 'california.bin', kinds: { blacksmith: a < 36 ? 45 : 14, senorita: 24, garibaldi: a < 34.8 ? 12 : 2, 'kelp-bass': 8, opaleye: 7, sheephead: 3 } }
  const cold = coldFish(p, realm, climate)
  if (cold) return cold
  if (realm === 'southern' && within(p, -56, -40, -76, -60)) return { pack: 'lake.bin', kinds: { brownTrout: 7 } }
  if (realm === 'southern') return { pack: null, kinds: {} }
  return { pack: 'river.bin', kinds: { mullet: 52 } }
}

/** The mean of what the nearest ports have, the nearest counting most. */
function tideAt(p: Point): number {
  const near = PORTS.map(([a, o, range]) => ({ range, d: ((a - p.latitude) ** 2 + (((((o - p.longitude + 540) % 360) + 360) % 360 - 180) * cos((p.latitude * PI) / 180)) ** 2) }))
    .sort((a, b) => a.d - b.d).slice(0, 3)
  let sum = 0
  let weight = 0
  for (const { range, d } of near) {
    const w = 1 / (0.05 + d) ** 1.5
    sum += range * w
    weight += w
  }
  // Past two and a half metres the beaches of the game would have to be a mile of mud.
  return min(2.2, sum / weight)
}

/** Open water around, by sixteen bearings, as far as the finer map of the place itself tells. */
function open(shore: Shore): number[] {
  return Array.from({ length: 16 }, (_, n) => {
    const a = (n * PI) / 8
    let clear = 0
    for (const spread of [-0.15, 0, 0.15]) {
      const sx = Math.sin(a + spread), sz = -cos(a + spread)
      let d = 0
      while (d < 3000 && shore.out.at(sx * d, sz * d) < 0) d += 60
      clear += min(1, d / 2900) / 3
    }
    return clear
  })
}

export function natureOf(shore: Shore, world: World): Nature {
  const p = shore.middle
  const { latitude } = p
  const { body, altitude } = shore
  const climate = world.climateAt(p)
  const away = abs(latitude)
  if (body === 'lake') {
    // The sea knows nothing of a lake. The air over it cools with height.
    const air = 27.5 - 0.0078 * away ** 2 - altitude * 0.0055
    climate.warm = clamp(air + 13 * smooth(15, 48, away), 4, 30)
    climate.cold = clamp(air - 5 * smooth(15, 50, away), 4, 28)
    climate.deep = clamp(climate.cold + 1, 4.5, 26)
    climate.peak = latitude < 0 ? 2 : 8
  }
  const realm = realmOf(p, climate)
  if (realm === 'polar' && body === 'sea') {
    climate.warm = min(climate.warm, 4.5)
    climate.cold = min(climate.cold, -0.5)
    climate.deep = min(climate.deep, 1)
  }
  const { cold, warm, rain } = climate
  const box = (b: readonly [number, number, number, number, ...number[]]) => within(p, b[0], b[1], b[2], b[3])
  const coral = body === 'lake' || cold < 17 ? 0 : max(0, ...REEFS.filter(box).map((b) => b[4])) * smooth(17, 21, cold)
  const fetches = world.fetches(p)
  const gaps = open(shore)

  let best = { energy: 0, n: 0, far: 0 }
  let total = 0
  if (body === 'sea') {
    for (let n = 0; n < 16; n++) {
      const far = fetches[n]! * gaps[n]!
      const a = (n * PI) / 8
      const reach = latitude + (cos(a) * min(far, 3000)) / 111.2
      // Storms that raise the long swells circle the poles, the trade winds blow near the equator.
      const storms = reach < -35 ? 1.15 : reach > 38 ? 1 : 0.62
      const energy = gaps[n]! * (far / 4000) ** 0.9 * storms
      total += energy
      if (energy > best.energy) best = { energy, n, far }
    }
  }
  const exposed = clamp(best.energy * 0.75 + total * 0.05, 0, 1)
  const long = gaps.reduce((m, g) => max(m, g * shore.widest), 0)
  const amplitude = body === 'lake' ? 0.016 + 0.03 * smooth(500, 6000, long) : 0.03 + 0.6 * exposed ** 1.15
  const openest = gaps.indexOf(max(...gaps))
  const side = best.far > 30 ? best.n : openest
  const swell = { amplitude, period: body === 'lake' ? 2.4 : 3.2 + 9.6 * smooth(0, 0.85, exposed), heading: (side * 22.5 + 180) % 360, from: gaps }

  const muddy = min(Infinity, ...CLOUDY.filter(box).map((b) => b[4]))
  const green = clamp((rain - 180) / 1500, 0, 1)
  const clear = body === 'lake'
    ? mix(4, 15, smooth(200, 900, altitude)) + 3 * smooth(40, 60, away)
    : min(muddy, realm === 'redSea' ? 24 : realm === 'mediterranean' ? 17 : coral > 0.6 ? 20 : mix(7, 14, smooth(10, 24, cold)) * mix(1, 0.8, green))
  const grown = mix(0, 1, smooth(18.5, 21, cold))
  const atlanticSide = realm === 'caribbean' || realm === 'brazil'
  const humpbacks: [number, number] | undefined = realm === 'hawaii' || (realm === 'caribbean' && within(p, 12, 23, -72, -58)) || within(p, 15, 24, -112, -104) ? [12, 4]
    : within(p, -30, -14, 142, 155) || within(p, -32, -13, 112, 124) || within(p, -29, -12, 32, 51) || within(p, -24, -12, -180, -148) || within(p, -20, -14, -40, -37) ? [6, 11] : undefined
  const warmth = ((latitude < 0 ? -1 : 1) * (warm - cold)) / 2
  const visitors: Cycle['visitors'] = []
  if (humpbacks) visitors.push({ species: 'Humpback whale', first: humpbacks[0], last: humpbacks[1], residents: 0, note: humpbacks[0] === 12 ? 'Humpback whales visit December to April.' : 'Humpback whales pass June to November.' })
  const grayWhale = body === 'sea' && within(p, 25, 58, -140, -112)
  if (grayWhale) visitors.push({ species: 'Gray whale', first: 12, last: 4, residents: 0, note: 'Gray whales pass December to April.' })
  const sea = body === 'sea'
  const white = sea && ((realm === 'california') || within(p, -36, -32, 16, 30) || within(p, -44, -28, 112, 155) || within(p, -47, -34, 166, 179))
  const coolest = (cold + warm) / 2
  return {
    ...climate, realm, body, latitude, coral, clear, swell, green,
    kelp: sea && KELP.some(box) && warm < 21.5,
    tide: sea ? tideAt(p) : 0,
    palms: sea && cold > 19.5 && rain > 350,
    conifers: warm >= 5 && coolest < (body === 'lake' ? 14.5 : realm === 'northPacific' ? 14 : 11) && rain > 420 && away > 38,
    ...(warm < 5 ? { snow: latitude < 0 ? 1.4 : 8 } : warm < 15 && away > 44 ? { snow: max(60, (warm + 3) * 95) } : body === 'lake' && away > 34 ? { snow: max(120, 1900 - altitude) } : {}),
    fish: fishOf(p, realm, body, coral, climate),
    ...(white ? { hunter: 'White shark' as const } : realm === 'caribbean' && cold > 21 ? { hunter: 'Caribbean reef shark' as const } : sea && cold > 21 && ['hawaii', 'pacific', 'indian'].includes(realm) && coral > 0.3 ? { hunter: 'Tiger shark' as const } : {}),
    life: {
      turtles: sea ? round(grown * (coral > 0.2 ? 4 : 1.4)) : 0,
      hawksbill: coral > 0.4, eagleRay: coral > 0.25, stingrays: sea && realm === 'caribbean' && cold > 20,
      spinners: sea && cold > 22 && coral > 0.3, ...(humpbacks && { humpbacks }), grayWhale,
      leopardSharks: realm === 'california', seaLions: realm === 'california' || within(p, 37, 50, -130, -121),
    },
    ...(sea && { coldLife: coldLife(p, realm, climate) }),
    birds: realm === 'polar' && latitude < 0 ? ['gull', 'skua', 'giantPetrel', 'snowPetrel', 'tern', 'sheathbill'] : body === 'lake' ? [...(away > 30 ? ['gull' as const] : []), ...(latitude > 42 ? ['merganser' as const] : []), 'osprey']
      : [...(atlanticSide || realm === 'california' ? ['pelican' as const] : []), ...(cold < 24 || (realm === 'indian' && latitude > 8) ? ['gull' as const] : []), ...(realm === 'polar' ? [] : ['osprey' as const])],
    seasons: { warmth, winterSwell: (latitude < 0 ? -1 : 1) * 0.2 * smooth(12, 40, away) * (sea ? 1 : 0.3), visitors },
  }
}
