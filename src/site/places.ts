import type { Body } from './waters'

/** What the start screen shows of a place before anything of it is downloaded. */
export interface Place {
  /** Folder in public/sites, and its name in the address. */
  id: string
  name: string
  region: string
  country?: string
  difficulty?: string
  activities?: string[]
  /** What not every place offers: surf, kayak, paddleboard, sail, tube or boat. A test holds the surveyed ones to the rules of the game. */
  does?: readonly string[]
  /** What makes it worth a visit. */
  line: string
  /** The sea unless given. */
  body?: Body
  /** Made from open maps when somebody asks for it. */
  approximate?: true
}

export const PLACES: readonly Place[] = [
  {
    id: 'hanauma-bay', does: ['kayak', 'paddleboard', 'sail', 'boat'], country: 'United States USA', difficulty: 'easy',
    name: 'Hanauma Bay',
    region: 'Oʻahu, Hawaiʻi',
    line: 'A calm bay in an old crater, with a shallow reef full of fish and turtles. The easiest place to start.',
  },
  {
    id: 'waimea-bay', does: ['surf', 'kayak', 'paddleboard', 'sail', 'boat'], country: 'United States USA', difficulty: 'hard', activities: ['swimming', 'freediving', 'scuba diving', 'snorkelling', 'surfing'],
    name: 'Waimea Bay',
    region: 'Oʻahu, Hawaiʻi',
    line: 'Big winter waves on the North Shore, a rock to jump from, and deep blue water to reach by boat.',
  },
  {
    id: 'la-jolla', does: ['surf', 'kayak', 'paddleboard', 'sail', 'boat'], country: 'United States USA', difficulty: 'intermediate', activities: ['swimming', 'freediving', 'scuba diving', 'snorkelling', 'surfing'],
    name: 'La Jolla Cove and Shores',
    region: 'San Diego, California',
    line: 'A cove under sandstone cliffs, a tall kelp forest to swim through, and a sand flat that ends at a dark canyon.',
  },
  {
    id: 'trunk-bay', does: ['kayak', 'paddleboard', 'sail', 'boat'], country: 'United States USA', difficulty: 'easy',
    name: 'Trunk Bay',
    region: 'St John, U.S. Virgin Islands',
    line: 'Swim over white sand and turtle grass, then follow the underwater trail around a rocky cay.',
  },
  {
    id: 'sand-harbor', does: ['kayak', 'paddleboard', 'sail', 'boat'], country: 'United States USA', difficulty: 'intermediate', activities: ['swimming', 'freediving', 'scuba diving', 'snorkelling', 'fresh water', 'lake'],
    name: 'Sand Harbor',
    region: 'Lake Tahoe, Nevada',
    line: 'A cold, clear mountain lake. Swim between granite boulders under tall pines, then out over deep blue water.',
    body: 'lake',
  },
  {
    id: 'ginnie-springs', does: ['kayak', 'paddleboard', 'tube'], country: 'United States USA', difficulty: 'intermediate', activities: ['swimming', 'freediving', 'scuba diving', 'snorkelling', 'fresh water', 'river', 'spring', 'tubing', 'cavern', 'cave diving'],
    name: 'Ginnie Springs',
    region: 'Santa Fe River, Florida',
    line: 'Springs as clear as air meet a river as brown as tea. Drift with the current under cypress trees, or follow a line into a cave.',
    body: 'river',
  },
  {
    id: 'fifty-metre-pool', difficulty: 'easy', activities: ['swimming', 'freediving', 'scuba diving', 'racing', 'practice'],
    name: 'Fifty Metre Pool',
    region: 'A practice pool in the sun',
    line: 'Warm, clear and still. Learn the strokes, hold your breath in the deep end, or race the clock over fifty metres.',
    body: 'pool',
  },
  {
    id: 'neko-harbour', does: ['kayak', 'paddleboard', 'boat'], country: 'Antarctica', difficulty: 'hard', activities: ['swimming', 'freediving', 'scuba diving', 'snorkelling', 'ice', 'penguins', 'seals', 'cold water'],
    name: 'Neko Harbour',
    region: 'Andvord Bay, Antarctica',
    line: 'Swim among icebergs and penguins in a dry suit, then follow a line under the sea ice to a hole of light.',
  },
]

/** The address of a place, or of the choice of places. Everything else in it stays. */
export function addressOf(place: Place | undefined, search: string): string {
  const query = new URLSearchParams(search)
  for (const key of ['site', 'name', 'region']) query.delete(key)
  if (place) query.set('site', place.id)
  if (place?.approximate) {
    query.set('name', place.name)
    query.set('region', place.region)
  }
  const text = query.toString()
  return text ? `?${text}` : import.meta.env.BASE_URL
}

/** A wide photograph of a place. There is none of one that is made on request. */
export const pictureOf = (place: Place) => (place.approximate ? undefined : `${import.meta.env.BASE_URL}sites/${place.id}/wide.webp`)
