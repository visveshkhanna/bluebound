import { FISH, LARGE, SMALL, type Entry } from '../life/catalogue'
import { traitsOf, type Traits } from '../life/traits'

/** What the page of an animal says. Metres, metres a second and kilograms. */
export interface Page extends Pick<Traits, 'danger' | 'space' | 'burst' | 'facts' | 'measure'> {
  status: string
  temperament: string
  diet: string
  /** Usual length, or width for a ray. */
  length?: number
  weight(length: number): number
  lifespan?: number
  fears?: string
}

/** `bulk` is kilograms for a length of one metre, in a body that keeps its shape as it grows. */
const fish = (temperament: string, diet: string, space: number, bulk = 19, more: Partial<Page> = {}): Page =>
  ({ temperament, diet, danger: 0, space, burst: 2.5, status: 'Least concern', facts: [], weight: (length) => bulk * length ** 3, ...more })

const FISH_PAGES: Readonly<Record<string, Page>> = {
  convict: fish('Sociable', 'Fine algae', 0.9, 24, { danger: 1, facts: ['A small, sharp spine folds away on each side of its tail.'] }),
  brown: fish('Quarrelsome', 'Fine algae', 1),
  palenose: fish('Steady', 'Algae scraped from rock', 1.4),
  saddle: fish('Inquisitive', 'Small crabs, worms and snails', 0.6, 12),
  belted: fish('Restless', 'Tiny animals from the sand', 0.8, 13),
  orangespine: fish('Calm', 'Leafy seaweed', 1.4, 22, { danger: 1 }),
  sergeant: fish('Protective', 'Algae and small animals', 0.8, 26, { facts: ['The male guards the eggs and chases off fish much larger than itself.'] }),
  yellowfin: fish('Steady', 'Algae and film from the sand', 1.8, 20, { danger: 1 }),
  toby: fish('Unhurried', 'Algae, sponges and small animals', 0.5, 30, { danger: 1, facts: ['Its skin is poisonous, so few hunters try it twice.'] }),
  bird: fish('Busy', 'Small crabs and shrimps', 0.9, 9),
  trevally: fish('Bold', 'Small fish', 1.6, 15, { burst: 11, facts: ['It follows octopuses and eels to catch what they chase out.'] }),
  ringtail: fish('Steady', 'Algae and film from the sand', 1.6, 20, { danger: 1 }),
  goat: fish('Busy', 'Worms and crabs dug from the sand', 1, 14, { facts: ['Two barbels under its chin taste the sand as it goes.'] }),
  redlip: fish('Steady', 'Algae scraped from rock', 1.8, 19, { facts: ['The coral it grinds up comes out as white sand.'] }),
  blacksmith: fish('Sociable', 'Drifting plankton', 1, 19, { facts: ['It feeds in open water by day and shelters in holes at night.'] }),
  senorita: fish('Busy', 'Small animals, and parasites from other fish', 0.8, 9, { facts: ['It dives into the sand to sleep, with only its head showing.'] }),
  'kelp-bass': fish('Patient', 'Small fish, squid and crabs', 1.6, 14, { burst: 5 }),
  opaleye: fish('Steady', 'Algae', 1.5, 20),
  sheephead: fish('Bold', 'Urchins, mussels and crabs', 1.3, 18, { status: 'Vulnerable', facts: ['By eating urchins it helps to keep the kelp forest standing.'] }),
  blueTang: fish('Sociable', 'Algae', 1, 24, { danger: 1 }),
  atlanticSergeant: fish('Sociable', 'Plankton and algae', 0.7, 24),
  stoplight: fish('Steady', 'Algae scraped from coral', 1.4, 20, { facts: ['It starts out red and brown. Some later turn green and male.'] }),
  bluehead: fish('Restless', 'Plankton and small crabs', 0.6, 10),
  frenchGrunt: fish('Sociable', 'Crabs and worms, hunted at night', 1, 18),
  yellowtailSnapper: fish('Inquisitive', 'Plankton, shrimps and small fish', 1, 13, { status: 'Data deficient', burst: 6 }),
  redside: fish('Sociable', 'Insects and plankton', 0.7, 11),
  rainbowTrout: fish('Watchful', 'Insects, crayfish and small fish', 1.8, 11, { burst: 6, lifespan: 7 }),
  brownTrout: fish('Wary', 'Small fish, crayfish and insects', 2.2, 11, { burst: 6, lifespan: 10, facts: ['It may keep to the same boulder for years.'] }),
  lakeTrout: fish('Unhurried', 'Small fish and crayfish', 2, 10, { burst: 5, lifespan: 25, facts: ['It grows slowly and can live for more than forty years.'] }),
  kokanee: fish('Sociable', 'Plankton', 1.6, 10, { burst: 6, lifespan: 4, facts: ['It strains its food from open water, and dies soon after it spawns.'] }),
  emeraldRockcod: fish('Patient', 'Worms, shrimps and shellfish', 0.8, 16, { lifespan: 20, facts: ['It has no swim bladder, so it rests on the bottom without effort.'] }),
  icefish: fish('Patient', 'Krill and fish', 1.2, 9, { lifespan: 15, facts: ['Its heart is several times larger than that of other fish its size.', 'It breathes partly through its skin, which has no scales.'] }),
  baldRockcod: fish('Inquisitive', 'Krill and other small animals under the ice', 1, 12, { lifespan: 10, facts: ['Ice crystals on its skin do it no harm.'] }),
  silverfish: fish('Sociable', 'Krill and smaller plankton', 1.5, 8, { lifespan: 14, facts: ['It stores oil under its skin to float in place of a swim bladder.'] }),
  redbreast: fish('Inquisitive', 'Insects, snails and small crayfish', 0.7, 22, { lifespan: 7, facts: ['Divers who settle on the sand soon have a few of them looking in.'] }),
  bluegill: fish('Inquisitive', 'Insects, snails and plankton', 0.7, 26, { lifespan: 6, facts: ['A male guards its nest and fans the eggs with its tail.'] }),
  largemouthBass: fish('Patient', 'Fish, frogs and crayfish', 1.6, 15, { burst: 5.5, lifespan: 15, facts: ['It opens its mouth so fast that the water pulls its prey in.'] }),
  mullet: fish('Sociable', 'Algae and film from the bottom', 1.6, 12, { burst: 7, lifespan: 10, facts: ['It lives as happily in fresh water as in the sea, and goes back to the sea to spawn.'] }),
  gar: fish('Unhurried', 'Small fish', 1.4, 5, { burst: 4, lifespan: 20, facts: ['Its eggs are poisonous to people.', 'It breathes air when the water is stale.'] }),
  'Antarctic krill': fish('Never alone', 'Tiny algae, much of it scraped from under the ice', 0.3, 300, { danger: 0, burst: 0.9, length: 0.06, lifespan: 6, facts: ['It can shrink when food is short, and grow again later.', 'Organs on its belly glow blue-green.'] }),
  'Red sea star': fish('Unhurried', 'Sponges, urchins, algae and the dead', 0.001, 60, { danger: 0, burst: 0.002, length: 0.12, lifespan: 100, facts: ['Several together can overcome a much bigger star.'] }),
  'Antarctic sea urchin': fish('Well dressed', 'Algae and whatever settles on the bottom', 0.001, 60, { danger: 1, burst: 0.002, length: 0.07, lifespan: 40, facts: ['It walks on hundreds of small tube feet.'] }),
  'Signal crayfish': fish('Quarrelsome', 'Plants, snails and anything dead', 0.6, 30, { danger: 1, burst: 1.5, length: 0.13, lifespan: 9, facts: ['It walks forwards but flees backwards, with flicks of its tail.', 'People brought it here in the 1800s.'] }),
  Osprey: fish('Watchful', 'Fish', 30, 1, { burst: 20, length: 0.58, measure: 'Length', lifespan: 15, weight: () => 1.6, facts: ['It drops feet first and can go right under the water.', 'A toe that turns backwards helps it to hold slippery fish.'] }),
  'Brown skua': fish('Bold', 'Fish, eggs, chicks and carrion', 15, 1, { danger: 1, burst: 18, length: 0.63, lifespan: 30, weight: () => 1.9, facts: ['Pairs hold the same patch of ground beside a colony for years.'] }),
  'Snowy sheathbill': fish('Fearless', 'Krill spilled by penguins, and almost any scraps', 3, 1, { danger: 0, burst: 14, length: 0.39, lifespan: 15, weight: () => 0.6, facts: ['It would rather run than fly, yet crosses the sea to South America for the winter.'] }),
  'Southern giant petrel': fish('Wary', 'Carrion, krill and squid', 25, 1, { burst: 25, length: 0.92, lifespan: 40, weight: () => 4.4, facts: ['It spits foul oil at anybody who comes too near its nest.'] }),
  'Snow petrel': fish('Restless', 'Krill, fish and squid', 15, 1, { burst: 18, length: 0.36, lifespan: 20, weight: () => 0.3, facts: ['Old oil it has spat around its nests has built up for tens of thousands of years, and tells of past climates.'] }),
  'Antarctic tern': fish('Restless', 'Small fish and krill', 10, 1, { burst: 14, length: 0.38, lifespan: 20, weight: () => 0.15, facts: ['It stays in the south all year, unlike the Arctic tern that visits in summer.'] }),
  'Common merganser': fish('Wary', 'Small fish', 8, 1, { burst: 18, length: 0.62, lifespan: 9, weight: () => 1.4, facts: ['It puts its face under the water to look for fish before it dives.'] }),
}

const UNKNOWN = fish('Not yet known', 'Not yet known', 1.5)

const TEMPERS: Readonly<Record<Traits['temperament'], string>> = { timid: 'Timid', calm: 'Calm', curious: 'Curious', territorial: 'Guards its ground', predatory: 'Hunter' }

function read({ temperament, length: [short, long], mass: [light, heavy], ...rest }: Traits): Page {
  const growth = Math.log(heavy / light) / Math.log(long / short)
  return { ...rest, temperament: TEMPERS[temperament], length: (short + long) / 2, weight: (length) => light * (length / short) ** growth }
}

const pages = new Map<string, Page>()

export function pageOf(species: string): Page {
  let page = pages.get(species)
  if (!page) {
    const traits = traitsOf(species)
    page = traits ? read(traits) : FISH_PAGES[species] ?? UNKNOWN
    pages.set(species, page)
  }
  return page
}

export const entryOf = (species: string): Entry | undefined => LARGE[species] ?? SMALL[species] ?? (FISH as Readonly<Record<string, Entry>>)[species]
