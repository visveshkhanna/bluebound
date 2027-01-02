import { KINDS, type Resident } from '../life/fish/species'
import type { Watcher } from '../life/fish/shoals'
import { within } from '../sim/step'
import type { Body } from '../site/waters'
import type { Page } from '../ui/notebook'
import { lengthIn, type Units } from '../ui/units'
import type { Game } from './game'

const gap = (a: Watcher, b: Watcher) => Math.hypot(a.x - b.x, a.z - b.z)

export function searchArea(at: Watcher, from: Watcher, large: boolean) {
  const size = large ? 12 : 6
  const x = Math.round(at.x / size) * size, z = Math.round(at.z / size) * size
  const away = gap({ x, z }, from)
  const radius = Math.round(size + Math.min(45, away * 0.21))
  return { x, z, radius, inside: away <= radius }
}

function clue(home: Resident, units: Units, body: Body = 'sea') {
  const kind = KINDS[home.id]
  const what = 'perches' in kind && kind.perches ? 'Resting' : kind.manner === 'guard' ? 'Guarding a patch' : kind.habit === 'graze' ? 'Grazing' :
    kind.habit === 'hover' ? 'Hovering' : 'Roaming'
  if (home.ground === 'ice') return 'Hovering just under the sea ice.'
  const ground = {
    reef: { lake: 'among the boulders', river: 'by the ledges', sea: 'by the reef', pool: '' }[body], sand: 'over sand',
    edge: { lake: 'beside the boulders', river: 'along the ledges', sea: 'along the reef edge', pool: '' }[body], any: 'perches' in kind && kind.perches ? 'on the bottom' : 'above the bottom',
  }
  const [low, high] = home.depth
  return `${what} ${ground[home.ground]}, ${lengthIn(low, units, low % 1 ? 1 : 0)} to ${lengthIn(high, units, 0)} down.`
}

/** The notebook follows a patch of water, leaving the last few metres to the swimmer. */
export class Habitat {
  private page?: Page
  private home?: Watcher

  constructor(private readonly game: Game) {}

  get id() { return this.page?.id }

  stop() {
    this.page = undefined
    this.home = undefined
    this.game.fish?.shoals.stopFollowing()
  }

  follow(page: Page) {
    this.stop()
    const { site: { info }, swimmer, fish } = this.game
    this.home = fish?.shoals.follow(page.id, swimmer.position, info.regions, (x, z) => {
      const p = within(info.bounds, x, z)
      return p.x === x && p.z === z
    })
    if (!this.home && !this.large(page.id)) return false
    this.page = page
    return true
  }

  private large(id: string) {
    const { swimmer, herd } = this.game
    let nearest: Watcher | undefined
    for (const a of herd.animals) {
      if (a.species === id && (!nearest || gap(swimmer.position, a.position) < gap(swimmer.position, nearest))) nearest = a.position
    }
    return nearest
  }

  area() {
    if (!this.page) return
    const { id, name, where } = this.page
    const { swimmer: { position }, fish, settings, site } = this.game
    const at = this.home ? fish?.shoals.nearest(id, position) ?? this.home : this.large(id)
    if (!at) return
    const resident = fish?.residents.find(h => h.id === id)
    const hint = resident ? clue(resident, settings.units, site.info.waters?.body) : where
    return { ...searchArea(at, position, !this.home), name, hint }
  }
}
