import { traitsOf } from '../../../life/traits'
import type { Animal } from '../../../life/minds/animal'
import type { Herd } from '../../../life/minds/herd'
import type { Site } from '../../../site/site'
import type { Sight, Spot } from '../../../ui/atlas'

/** Where an animal is while it is not here. Far past the reach of any eye. */
export const NOWHERE: Spot = { x: Infinity, y: 0, z: 0 }

const WHALES = { mother: 'Humpback mother and calf', traveller: 'Travelling humpback', singer: 'Singing humpback' } as const

/** What the drone can find and the notebook can recognise. */
export function herdSights(site: Site, herd: Herd): Sight[] {
  const sights: Sight[] = []
  for (const { id, species, kind, stance, role, rank, length } of herd.animals) {
    const where = () => herd.seen(id)?.position ?? NOWHERE
    const beside = () => {
      const { x, y, z } = where()
      return { x: x + 6.4, y: Math.min(site.sea.level - 1.5, y), z: z - 1.8 }
    }
    if (kind === 'whale') {
      if (role && role !== 'calf') sights.push({ name: species !== 'Humpback whale' ? species : WHALES[role], species, size: role === 'mother' ? 13 : species.includes('minke') ? 9 : 12, where, land: beside })
    } else if (kind === 'dolphin') {
      if (rank === 4) sights.push({ name: 'Spinner dolphins', species, size: 9, where, land: beside })
    } else if (kind === 'pod') {
      // The one behind the leader, so that the others are in the picture.
      if (rank === (herd.animals.some((a) => a.species === species && a.rank === 1) ? 1 : 0)) sights.push({ name: species, size: length * 1.3, where, land: beside })
    } else if (kind === 'penguin' || kind === 'seal') {
      // One of each is enough to find them by.
      const first = herd.animals.find((a) => a.species === species && (kind === 'seal' || a.nest === 'parent'))
      if (id !== first?.id) continue
      const from = kind === 'seal' ? 16 : 7
      sights.push({ name: species, where, ...(stance && { about: `Keep at least ${kind === 'seal' ? 15 : 5} m away.`, land: () => {
        const { x, z } = where()
        const home = site.info.entries[0]!
        const away = Math.hypot(home.x - x, home.z - z)
        return { x: x + ((home.x - x) / away) * from, y: 0, z: z + ((home.z - z) / away) * from }
      } }) })
    } else {
      sights.push({
        name: species, where,
        // A small one has to be near to be known.
        ...(length < 0.8 && { size: length }),
        ...(stance && { about: 'Resting on the ledge. Watch from a distance.', land: () => ({ ...site.info.entries[0]!, y: Infinity }) }),
      })
    }
  }
  const visitor = site.info.hunter
  if (visitor) {
    const size = traitsOf(visitor)!.length[1]
    const here = (a: Animal) => a.species === visitor
    sights.push({ name: visitor, size, where: () => herd.drawn.find(here)?.position ?? NOWHERE })
  }
  return sights
}
