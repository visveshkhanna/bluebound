import { FISH, LARGE, type Entry } from '../life/catalogue'

/** What is known of a kind of animal. Metres, metres a second and kilograms. */
export interface Traits {
  temperament: string
  diet: string
  /** 0 is harmless, 1 can hurt if handled or cornered, 2 deserves respect, 3 is dangerous. */
  danger: 0 | 1 | 2 | 3
  /** How near a calm swimmer may come before it moves off. */
  tolerance: number
  topSpeed: number
  weight(length: number): number
  /** Usual length, or width for a ray. */
  length?: number
  status: string
  facts: readonly string[]
}

type Known = Omit<Traits, 'weight' | 'facts'> & { bulk: number; facts?: readonly string[] }

const SAFE = 'Least concern'

/** `bulk` is kilograms for a length of one metre, in a body that keeps its shape as it grows. */
const LARGE_TRAITS: Readonly<Record<string, Known>> = {
  'Green turtle': { temperament: 'Placid', diet: 'Algae and seagrass', danger: 0, tolerance: 3, topSpeed: 9, length: 1, bulk: 130, status: SAFE, facts: ['It can rest under water for hours, but comes up every few minutes while it feeds.', 'A female returns to the coast where she hatched to lay her eggs.'] },
  'Hawksbill turtle': { temperament: 'Shy', diet: 'Mostly sponges', danger: 0, tolerance: 3, topSpeed: 6.5, length: 0.8, bulk: 125, status: 'Critically endangered', facts: ['Its beak reaches into cracks that no other turtle can feed from.'] },
  'Eagle ray': { temperament: 'Wary', diet: 'Clams, snails and crabs', danger: 1, tolerance: 4, topSpeed: 8, length: 1.6, bulk: 14, status: 'Vulnerable', facts: ['Flat plates of teeth crush shells that few other fish can open.', 'It sometimes leaps clear of the water.'] },
  'Southern stingray': { temperament: 'Calm', diet: 'Crabs, shrimps and worms', danger: 1, tolerance: 2, topSpeed: 5, length: 0.9, bulk: 48, status: 'Near threatened', facts: ['It finds buried prey by smell and by the faint electricity of living things.', 'The spine on its tail is only for defence. Shuffle your feet on sand to warn it.'] },
  'California sea lion': { temperament: 'Curious', diet: 'Squid, anchovies and other fish', danger: 1, tolerance: 2.5, topSpeed: 11, length: 1.9, bulk: 17, status: SAFE, facts: ['It steers with its back flippers and drives itself with the front pair.', 'Bulls guarding a ledge bark and may charge. Stay in the water, and off the rocks.'] },
  'Leopard shark': { temperament: 'Timid', diet: 'Crabs, clams and small fish', danger: 0, tolerance: 2.5, topSpeed: 5, length: 1.3, bulk: 4.2, status: SAFE, facts: ['Most of those gathered here in summer are pregnant females, which like the warm shallows.'] },
  'Humpback whale': { temperament: 'Gentle', diet: 'Krill and small fish', danger: 2, tolerance: 90, topSpeed: 7.5, bulk: 13, status: SAFE, facts: ['It feeds in cold northern seas and hardly eats at all in Hawaiʻi.', 'The song of a male can last twenty minutes, and is then sung again.'] },
  'Spinner dolphin': { temperament: 'Playful', diet: 'Small fish, squid and shrimps, caught at night', danger: 0, tolerance: 45, topSpeed: 11, length: 1.9, bulk: 9, status: SAFE, facts: ['It can turn up to seven times in a single leap.', 'The law in Hawaiʻi asks swimmers and boats to stay at least 45 metres away.'] },
}

const fish = (temperament: string, diet: string, tolerance: number, bulk = 19, more: Partial<Known> = {}): Known =>
  ({ temperament, diet, danger: 0, tolerance, topSpeed: 2.5, bulk, status: SAFE, ...more })

const FISH_TRAITS: Readonly<Record<string, Known>> = {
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
  trevally: fish('Bold', 'Small fish', 1.6, 15, { topSpeed: 11, facts: ['It follows octopuses and eels to catch what they chase out.'] }),
  trigger: fish('Feisty', 'Urchins, crabs and algae', 1.1, 24, { danger: 1, facts: ['It locks itself into a crack at night by raising the spine on its back.'] }),
  ringtail: fish('Steady', 'Algae and film from the sand', 1.6, 20, { danger: 1 }),
  goat: fish('Busy', 'Worms and crabs dug from the sand', 1, 14, { facts: ['Two barbels under its chin taste the sand as it goes.'] }),
  redlip: fish('Steady', 'Algae scraped from rock', 1.8, 19, { facts: ['The coral it grinds up comes out as white sand.'] }),
  blacksmith: fish('Sociable', 'Drifting plankton', 1, 19, { facts: ['It feeds in open water by day and shelters in holes at night.'] }),
  senorita: fish('Busy', 'Small animals, and parasites from other fish', 0.8, 9, { facts: ['It dives into the sand to sleep, with only its head showing.'] }),
  garibaldi: fish('Defiant', 'Sponges and small animals', 0.4, 28, { facts: ['It is the state marine fish of California and protected by law.', 'The male clears a patch of red algae and defends the nest in it.'] }),
  'kelp-bass': fish('Patient', 'Small fish, squid and crabs', 1.6, 14, { topSpeed: 5 }),
  opaleye: fish('Steady', 'Algae', 1.5, 20),
  sheephead: fish('Bold', 'Urchins, mussels and crabs', 1.3, 18, { status: 'Vulnerable', facts: ['By eating urchins it helps to keep the kelp forest standing.'] }),
  blueTang: fish('Sociable', 'Algae', 1, 24, { danger: 1 }),
  atlanticSergeant: fish('Sociable', 'Plankton and algae', 0.7, 24),
  stoplight: fish('Steady', 'Algae scraped from coral', 1.4, 20, { facts: ['It starts out red and brown. Some later turn green and male.'] }),
  bluehead: fish('Restless', 'Plankton and small crabs', 0.6, 10),
  frenchGrunt: fish('Sociable', 'Crabs and worms, hunted at night', 1, 18),
  yellowtailSnapper: fish('Inquisitive', 'Plankton, shrimps and small fish', 1, 13, { status: 'Data deficient', topSpeed: 6 }),
  barracuda: fish('Watchful', 'Fish', 2, 7, { danger: 1, topSpeed: 12, facts: ['It hangs still and then strikes in one fast rush. Shiny jewellery can draw its eye.'] }),
}

const UNKNOWN: Known = fish('Not yet known', 'Not yet known', 1.5)

export function traitsOf(species: string): Traits {
  const { bulk, facts = [], ...known } = LARGE_TRAITS[species] ?? FISH_TRAITS[species] ?? UNKNOWN
  return { ...known, facts, weight: (length) => bulk * length ** 3 }
}

export const entryOf = (species: string): Entry | undefined => LARGE[species] ?? (FISH as Readonly<Record<string, Entry>>)[species]
