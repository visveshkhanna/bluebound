import type { KindId } from '../../life/fish/species'
import type { Dweller, PodHome, SealHome } from '../sealife'
import type { Nature, Realm } from './nature'
import type { Climate, Point } from './world'

export const within = ({ latitude: a, longitude: o }: Point, south: number, north: number, west: number, east: number) =>
  a >= south && a <= north && (west <= east ? o >= west && o <= east : o >= west || o <= east)

/** Who lives on a cold or temperate coast, by where it is. Ranges are from field guides and the IUCN Red List, drawn with a broad brush. */
export interface ColdLife {
  seal?: SealHome['species']
  furSeals: boolean
  pods: PodHome['species'][]
  moons: boolean
  manes: boolean
  crab?: 'shore' | 'dungeness'
  floor: Dweller[]
  puffins: boolean
  eiders: boolean
  /** Drifting ice, and on which side of the world. */
  ice?: 'north' | 'south'
  /** Whether glaciers near by send great icebergs out to sea. */
  great?: boolean
}

const south = (p: Point) => p.latitude < 0
/** The Atlantic side of North America. */
const newEngland = (p: Point) => within(p, 39, 60, -77, -50)
const australia = (p: Point) => within(p, -44, -28, 140, 154.5)
const zealand = (p: Point) => within(p, -48.5, -34, 166, 179)
const cape = (p: Point) => within(p, -35, -15, 11, 27.5)
/** The far end of the Baltic is too fresh for much of what lives in the North Sea. */
const baltic = (p: Point) => within(p, 53.5, 66, 13, 31)

export function coldLife(p: Point, realm: Realm, { cold, warm }: Climate): ColdLife {
  const { latitude: a } = p
  const atlantic = realm === 'northAtlantic'
  const pacific = realm === 'northPacific'
  const america = pacific && within(p, 37, 62, -180, -120)
  const ice = realm === 'polar' ? (south(p) ? 'south' : 'north') : undefined
  const england = newEngland(p) && !ice
  const floor: Dweller[] = ice === 'south' ? ['red star'] : ice ? ['dahlia', 'plumose', 'common star']
    : atlantic && !baltic(p) ? ['common star', 'edible urchin', 'dahlia', 'plumose', ...(within(p, 42, 57, -12, 2) ? ['snakelocks' as const] : [])]
      : england ? ['common star', 'dahlia', 'plumose']
        : america || realm === 'california' ? ['ochre star', 'purple urchin', ...(a > 36 ? ['plumose' as const] : [])]
          : realm === 'mediterranean' && !within(p, 40.8, 47.2, 27.5, 42) ? ['stony urchin', 'snakelocks']
            : (australia(p) || zealand(p)) && cold < 20 ? ['eleven-armed star'] : []
  const pods: PodHome['species'][] = [
    ...((atlantic && !within(p, 58, 66, 16, 31) && a < 72) || pacific || (england && a > 40) ? ['Harbour porpoise' as const] : []),
    ...((atlantic && a > 56 && !baltic(p)) || pacific || ice || realm === 'southern' || zealand(p) ? ['Killer whale' as const] : []),
    ...(ice === 'north' ? ['Beluga' as const] : []),
  ]
  const crab = (atlantic && !baltic(p)) || (england && cold < 12) || (australia(p) && a < -33) || (cape(p) && a < -32) ? 'shore' : america || (realm === 'california' && a > 34.5) ? 'dungeness' : undefined
  const seal = ice ? (ice === 'south' ? 'Crabeater seal' : 'Ringed seal')
    : (atlantic && a > 48.5 && !within(p, 58, 66, 16, 31)) || pacific || (realm === 'california' && a > 31) || (england && a > 40) ? 'Harbour seal' : undefined
  return {
    ...(seal && { seal }), pods, floor, ...(crab && { crab }), ...(ice && { ice, great: ice === 'south' || within(p, 59.5, 84, -74, -15) }),
    furSeals: (cape(p) && cold < 17) || within(p, -44, -33.5, 143, 153),
    moons: !ice && cold < 21 && warm < 29 && realm !== 'redSea', manes: (atlantic && a > 50) || (pacific && a > 42) || ice === 'north' || (england && a > 41),
    puffins: (atlantic && a > 50 && !within(p, 50, 58, 3, 31) && !within(p, 50, 51.6, -2.2, 3) && !baltic(p)) || within(p, 43, 60, -68, -50), eiders: (atlantic && a > 51) || ice === 'north' || (england && a > 41),
  }
}

type Fish = Nature['fish']

/** Fish of the sea where the older packs have none that fit. */
export function coldFish(p: Point, realm: Realm, { cold, warm }: Climate): Fish | undefined {
  const { latitude: a } = p
  const pick = (pack: string, kinds: Partial<Record<KindId, number | false>>): Fish =>
    ({ pack, kinds: Object.fromEntries(Object.entries(kinds).filter(([, n]) => n)) as Fish['kinds'] })
  if (realm === 'polar') return south(p) ? pick('polar.bin', { emeraldRockcod: 46, icefish: 10, silverfish: 50 }) : pick('atlantic.bin', { polarCod: 70, sculpin: 8, cod: warm > 3 && within(p, 60, 82, -30, 60) && 6 })
  if (realm === 'northAtlantic') {
    const open = !baltic(p)
    return pick('atlantic.bin', { saithe: open && a > 54 && 60, goldsinny: open && a < 65 && 26, pollack: open && a < 70 && 14, ballan: open && a < 65 && 9, cod: a > 49 && 10, cuckoo: open && a < 64 && 5, sculpin: a > 51 && 5 })
  }
  if (newEngland(p) && a > 41) return pick('atlantic.bin', { saithe: 40, cod: 10, sculpin: 6 })
  if (realm === 'northPacific') return within(p, 37, 62, -180, -120) ? pick('northpacific.bin', { blackRockfish: 46, stripedPerch: a < 58 && 28, copperRockfish: 10, greenling: 10 }) : pick('atlantic.bin', { sculpin: 10 })
  const blackSea = within(p, 40.8, 47.5, 27.5, 42)
  if ((realm === 'mediterranean' && !blackSea) || within(p, 27, 43.5, -19, -5.6)) return pick('mediterranean.bin', { chromis: 170, salema: 70, ornateWrasse: cold > 12.5 && 42, bream: 26 })
  if (zealand(p)) return pick('southern.bin', { spotty: 44, blueCod: 12 })
  if (within(p, -40, -26, 145, 154.5) && cold < 21) return pick('southern.bin', { mado: 90, groper: 5 })
  if (within(p, -35, -22, 12, 19.8)) return pick('southern.bin', { hottentot: 60 })
  return
}
