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
  cod: fish('Inquisitive', 'Crabs, worms and smaller fish', 2, 10, { burst: 4, lifespan: 15, status: 'Vulnerable', facts: ['The barbel under its chin tastes the bottom as it goes.'] }),
  pollack: fish('Watchful', 'Small fish', 2, 9, { burst: 6, lifespan: 12, facts: ['It lurks over weed and wrecks and strikes upwards.'] }),
  saithe: fish('Sociable', 'Krill and small fish', 1.6, 10, { burst: 6, lifespan: 16, facts: ['The young spend their first summers close to the shore.'] }),
  ballan: fish('Inquisitive', 'Mussels, limpets and crabs', 1.4, 18, { lifespan: 20, facts: ['All are born female. The largest turn male years later.'] }),
  cuckoo: fish('Protective', 'Small crabs, shrimps and snails', 1, 12, { lifespan: 15, facts: ['The blue and orange male guards a nest and the eggs in it.'] }),
  goldsinny: fish('Busy', 'Shrimps, snails and worms', 0.6, 15, { lifespan: 12, facts: ['It picks lice off larger fish.'] }),
  polarCod: fish('Sociable', 'Tiny drifting crustaceans', 1.2, 7, { lifespan: 6, facts: ['Seals, seabirds and belugas all live off it.'] }),
  sculpin: fish('Patient', 'Crabs, shrimps and small fish', 0.7, 18, { danger: 1, lifespan: 15, facts: ['It hums when it is handled.'] }),
  greenling: fish('Protective', 'Crabs, worms and small fish', 1, 12, { lifespan: 15, facts: ['The male guards clutches of eggs from several females.'] }),
  blackRockfish: fish('Sociable', 'Small fish and drifting animals', 1.3, 16, { lifespan: 40, facts: ['It gives birth to live young.'] }),
  copperRockfish: fish('Patient', 'Crabs, shrimps and small fish', 1, 18, { danger: 1, lifespan: 50, facts: ['It keeps to the same patch of reef for most of its life.', 'The spines of its back fin carry a mild venom.'] }),
  stripedPerch: fish('Sociable', 'Small crustaceans and mussels', 1.2, 20, { lifespan: 10, facts: ['Its young are born fully formed, a few dozen at a time.'] }),
  chromis: fish('Sociable', 'Drifting plankton', 0.7, 22, { lifespan: 9, facts: ['Its young are a brilliant blue.'] }),
  salema: fish('Steady', 'Seaweed and seagrass', 1.8, 15, { burst: 6, lifespan: 14, facts: ['Old stories say that eating its head brings strange dreams.'] }),
  ornateWrasse: fish('Inquisitive', 'Tiny crustaceans, snails and urchins', 0.6, 12, { lifespan: 7, facts: ['Divers who stir the sand soon have a few of them at their fins.'] }),
  bream: fish('Wary', 'Algae, worms and mussels', 1.6, 18, { burst: 5, lifespan: 16, facts: ['Young ones crowd the shallows in summer.'] }),
  groper: fish('Inquisitive', 'Crabs, urchins and shellfish', 1.5, 18, { lifespan: 35, status: 'Near threatened', facts: ['Only the large males are blue. All start life as females.'] }),
  mado: fish('Sociable', 'Plankton, algae and small animals', 0.7, 20, { facts: ['It gathers under jetties and round any diver who stays still.'] }),
  spotty: fish('Inquisitive', 'Small crabs and shellfish', 0.9, 16, { lifespan: 7, facts: ['Females can turn into males.'] }),
  blueCod: fish('Bold', 'Small fish, crabs and whatever is offered', 1, 14, { lifespan: 25, facts: ['It is no cod at all, and may nibble at a diver’s fingers.'] }),
  hottentot: fish('Wary', 'Seaweed, mussels and small animals', 1.5, 18, { burst: 5, lifespan: 20, facts: ['It lives nowhere but southern Africa.'] }),
  'Atlantic puffin': fish('Sociable', 'Sand eels and other small fish', 6, 1, { burst: 20, length: 0.3, lifespan: 25, status: 'Vulnerable', weight: () => 0.45, facts: ['The bright plates of its bill fall off after the breeding season.', 'It nests in a burrow.'] }),
  'Common eider': fish('Calm', 'Mussels and crabs', 7, 1, { burst: 19, length: 0.62, lifespan: 20, status: 'Near threatened', weight: () => 2.1, facts: ['Mothers and other females look after their ducklings together.'] }),
  'Moon jellyfish': fish('Adrift', 'Plankton', 0.1, 1, { danger: 1, burst: 0.05, length: 0.22, lifespan: 1, weight: () => 0.3, facts: ['It starts life as a small polyp fixed to a rock.'] }),
  'Lion’s mane jellyfish': fish('Adrift', 'Plankton, small fish and other jellyfish', 2, 1, { danger: 3, burst: 0.06, length: 0.5, lifespan: 1, weight: () => 6, facts: ['It has hundreds of tentacles in eight bunches.', 'Pieces that have broken off still sting.'] }),
  'Shore crab': fish('Quarrelsome', 'Mussels, worms and the dead', 0.8, 1, { danger: 1, burst: 0.9, length: 0.07, lifespan: 5, weight: () => 0.08, facts: ['It can wait out low tide under damp weed.'] }),
  'Dungeness crab': fish('Quarrelsome', 'Clams, small fish and other crabs', 0.9, 1, { danger: 1, burst: 0.9, length: 0.17, lifespan: 9, weight: () => 0.9, facts: ['It sheds its shell a dozen times before it is grown.'] }),
  'Common starfish': fish('Unhurried', 'Mussels and other shellfish', 0.001, 1, { burst: 0.002, length: 0.14, lifespan: 7, weight: () => 0.1, facts: ['It can grow back an arm that it has lost.'] }),
  'Ochre star': fish('Unhurried', 'Mussels', 0.001, 1, { burst: 0.002, length: 0.17, lifespan: 20, weight: () => 0.3, facts: ['A wasting disease has killed great numbers since 2013.'] }),
  'Eleven-armed sea star': fish('Unhurried', 'Mussels, oysters and snails', 0.001, 1, { burst: 0.003, length: 0.2, weight: () => 0.3, facts: ['Young ones split in two, and each half grows the rest.'] }),
  'Edible sea urchin': fish('Unhurried', 'Seaweed and small fixed animals', 0.001, 1, { danger: 1, burst: 0.002, length: 0.12, lifespan: 10, status: 'Near threatened', weight: () => 0.5, facts: ['Its teeth keep growing as rock wears them down.'] }),
  'Purple sea urchin': fish('Unhurried', 'Kelp', 0.001, 1, { danger: 1, burst: 0.002, length: 0.07, lifespan: 50, weight: () => 0.1, facts: ['It can live for years almost without food.'] }),
  'Stony sea urchin': fish('Well dressed', 'Seaweed', 0.001, 1, { danger: 1, burst: 0.002, length: 0.05, lifespan: 12, weight: () => 0.05, facts: ['Its spines break off in the skin, so look before you put a hand or foot down.'] }),
  'Dahlia anemone': fish('Patient', 'Crabs, shrimps and small fish', 0.1, 1, { danger: 1, burst: 0.01, length: 0.12, lifespan: 50, weight: () => 0.3, facts: ['It can creep along on its foot, a few centimetres a day.'] }),
  'Plumose anemone': fish('Patient', 'Plankton', 0.1, 1, { danger: 1, burst: 0.01, length: 0.2, weight: () => 0.4, facts: ['Scraps that it leaves behind grow into copies of itself.'] }),
  'Snakelocks anemone': fish('Patient', 'Small fish, shrimps, and sugar from its algae', 0.1, 1, { danger: 1, burst: 0.01, length: 0.1, weight: () => 0.1, facts: ['Its tentacles hardly ever draw in. Small shrimps hide among them.'] }),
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
