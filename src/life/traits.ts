export type Temperament = 'timid' | 'calm' | 'curious' | 'territorial' | 'predatory'

/** What is known of a species, from field guides, tagging studies and assessments. Metres, kilograms, years, metres a second. */
export interface Traits {
  temperament: Temperament
  diet: string
  /** Usual length of grown animals, and weight. Whales and sharks nose to tail, turtles along the shell, rays across the wings. */
  length: readonly [number, number]
  /** What that length is called, where it is not from nose to tail. */
  measure?: string
  mass: readonly [number, number]
  /** Years. */
  lifespan: number
  cruise: number
  burst: number
  /** Metres at which it makes out a swimmer: by eye in the clearest water, by ear when they splash, and by the smell of blood. */
  senses: { sight: number; hearing: number; smell: number }
  /** Metres at which a person begins to bother it. */
  space: number
  /** 0 harmless to 5 deadly. */
  danger: 0 | 1 | 2 | 3 | 4 | 5
  /** Share of full health that one bite takes. */
  bite: number
  fears: string
  status: 'Least concern' | 'Near threatened' | 'Vulnerable' | 'Endangered' | 'Critically endangered'
  facts: readonly string[]
}

/** By the names in the catalogue: large animals by their own, fish by their short ones. */
export const TRAITS = {
  'Green turtle': {
    temperament: 'calm', diet: 'Algae and seagrass', length: [0.8, 1.2], measure: 'Shell length', mass: [110, 190], lifespan: 70, cruise: 0.55, burst: 3.5,
    senses: { sight: 18, hearing: 8, smell: 6 }, space: 2.6, danger: 0, bite: 0, fears: 'Tiger sharks, and being crowded', status: 'Least concern',
    facts: ['Returns to nest on the beach where it hatched, often after swimming more than a thousand kilometres.', 'Can rest under water for hours, but comes up every few minutes while it is active.', 'Named for the colour of its fat, not its shell.'],
  },
  Manatee: {
    temperament: 'calm', diet: 'Eelgrass and other water plants', length: [2.6, 3.4], mass: [380, 620], lifespan: 50, cruise: 0.5, burst: 5,
    senses: { sight: 10, hearing: 16, smell: 5 }, space: 3, danger: 0, bite: 0, fears: 'Boats, cold water, and being crowded', status: 'Vulnerable',
    facts: ['Cannot stay long in water below 20 °C, so it spends the winter near warm springs.', 'Eats about a tenth of its weight in plants every day.', 'Its nearest living relative on land is the elephant.', 'Most grown animals carry scars from boats, by which people tell them apart.'],
  },
  'Suwannee cooter': {
    temperament: 'timid', diet: 'Eelgrass and algae', length: [0.26, 0.4], measure: 'Shell length', mass: [3, 9], lifespan: 35, cruise: 0.35, burst: 2,
    senses: { sight: 14, hearing: 6, smell: 5 }, space: 2.4, danger: 0, bite: 0, fears: 'Boats, otters, and sudden movement', status: 'Least concern',
    facts: ['Basks for hours to warm up, as the springs are cooler than it likes.', 'The largest of its family in North America.', 'Turtles pile on top of each other when a good log is short of room.'],
  },
  'Hawksbill turtle': {
    temperament: 'timid', diet: 'Sponges', length: [0.65, 0.95], measure: 'Shell length', mass: [45, 75], lifespan: 50, cruise: 0.5, burst: 3,
    senses: { sight: 18, hearing: 8, smell: 6 }, space: 3, danger: 0, bite: 0, fears: 'Sharks, and being crowded', status: 'Critically endangered',
    facts: ['Eats sponges that are poisonous to most other animals.', 'Hunted for centuries for its patterned shell.', 'Its shell glows under blue light, the first reptile in which this was seen.'],
  },
  'Eagle ray': {
    temperament: 'timid', diet: 'Clams, sea snails and crabs', length: [1.4, 2.3], measure: 'Width', mass: [60, 200], lifespan: 25, cruise: 0.83, burst: 5,
    senses: { sight: 22, hearing: 14, smell: 12 }, space: 4.5, danger: 1, bite: 0, fears: 'Sharks and sudden movement', status: 'Vulnerable',
    facts: ['Crushes shells between flat plates of fused teeth.', 'Sometimes leaps clear of the water.', 'The spots on each back differ enough to tell animals apart.'],
  },
  'Southern stingray': {
    temperament: 'calm', diet: 'Crabs, shrimps and small fish', length: [0.7, 1.5], measure: 'Width', mass: [20, 95], lifespan: 20, cruise: 0.55, burst: 3.5,
    senses: { sight: 12, hearing: 9, smell: 14 }, space: 1.9, danger: 2, bite: 0, fears: 'Hammerhead sharks and heavy feet', status: 'Near threatened',
    facts: ['Finds buried prey by the faint electricity it gives off.', 'Breathes through holes behind its eyes while it lies in the sand.', 'The spine on its tail is only for defence. Shuffle your feet and it will move away.'],
  },
  'California sea lion': {
    temperament: 'curious', diet: 'Squid, anchovies and sardines', length: [1.5, 2.4], mass: [75, 390], lifespan: 25, cruise: 1.9, burst: 8,
    senses: { sight: 24, hearing: 40, smell: 2 }, space: 1.7, danger: 2, bite: 0.08, fears: 'White sharks and killer whales', status: 'Least concern',
    facts: ['Swims with its front flippers and steers with the back ones.', 'Can slow its heart to a few beats a minute on a deep dive.', 'Pups learn the voice of their own mother among hundreds of others.'],
  },
  'Gentoo penguin': {
    temperament: 'curious', diet: 'Krill and small fish', length: [0.76, 0.86], measure: 'Bill to tail', mass: [5, 8], lifespan: 15, cruise: 1.9, burst: 7,
    senses: { sight: 18, hearing: 12, smell: 0 }, space: 1.9, danger: 0, bite: 0, fears: 'Leopard seals, and skuas at the nest', status: 'Least concern',
    facts: ['The fastest penguin under water, at up to 36 km/h.', 'Carries pebbles to its nest one at a time, and steals them from neighbours.', 'Wears paths into the snow between the nests and the sea. Whoever stands in one holds up everybody.'],
  },
  'Weddell seal': {
    temperament: 'calm', diet: 'Fish, squid and toothfish', length: [2.5, 3.3], mass: [400, 500], lifespan: 30, cruise: 1.3, burst: 4,
    senses: { sight: 24, hearing: 60, smell: 1 }, space: 2.6, danger: 1, bite: 0, fears: 'Killer whales and leopard seals', status: 'Least concern',
    facts: ['Lives farther south than any other mammal.', 'Keeps its breathing holes open by rasping the ice with its teeth.', 'Its calls under water are long, falling trills that sound like a machine from another world.'],
  },
  'Crabeater seal': {
    temperament: 'timid', diet: 'Krill, and no crabs at all', length: [2.2, 2.6], mass: [200, 300], lifespan: 30, cruise: 1.7, burst: 6,
    senses: { sight: 20, hearing: 40, smell: 1 }, space: 4, danger: 1, bite: 0, fears: 'Leopard seals and killer whales', status: 'Least concern',
    facts: ['Strains krill from the water through teeth shaped like little combs.', 'Many carry long paired scars from leopard seals they got away from.', 'There are millions of them, more than of any other large wild mammal but us.'],
  },
  'Leopard seal': {
    temperament: 'curious', diet: 'Krill, penguins, fish and young seals', length: [2.8, 3.4], mass: [300, 500], lifespan: 26, cruise: 1.5, burst: 7,
    senses: { sight: 28, hearing: 60, smell: 1 }, space: 2.4, danger: 3, bite: 0, fears: 'Killer whales', status: 'Least concern',
    facts: ['Eats more krill than anything else, for all its size and teeth.', 'Has offered penguins to divers, as if they could not feed themselves.', 'An open mouth is a warning. Stay together, keep facing it and leave the water slowly.'],
  },
  'Harbour seal': {
    temperament: 'curious', diet: 'Sand eels, herring, flatfish and squid', length: [1.35, 1.8], mass: [55, 130], lifespan: 28, cruise: 1.3, burst: 5.2,
    senses: { sight: 18, hearing: 40, smell: 1 }, space: 2.2, danger: 1, bite: 0, fears: 'Killer whales, and people who come close on land', status: 'Least concern',
    facts: ['Follows the trail that a fish leaves in the water with its whiskers, even blindfolded.', 'Can sleep upright in the sea like a floating bottle.', 'Pups swim within an hour of being born.'],
  },
  'Ringed seal': {
    temperament: 'timid', diet: 'Polar cod and small crustaceans', length: [1.1, 1.5], mass: [50, 90], lifespan: 30, cruise: 1.2, burst: 5,
    senses: { sight: 20, hearing: 45, smell: 2 }, space: 5, danger: 1, bite: 0, fears: 'Polar bears and killer whales', status: 'Least concern',
    facts: ['Keeps breathing holes open all winter with the strong claws of its front flippers.', 'Sleeps for less than a minute at a time on the ice, and looks round in between.', 'The smallest of all seals of the sea.'],
  },
  'Brown fur seal': {
    temperament: 'curious', diet: 'Fish and squid', length: [1.5, 2.2], mass: [60, 300], lifespan: 20, cruise: 1.9, burst: 7.5,
    senses: { sight: 24, hearing: 40, smell: 2 }, space: 1.7, danger: 2, bite: 0.06, fears: 'White sharks', status: 'Least concern',
    facts: ['Two coats of fur keep a layer of air against the skin.', 'Floats with one flipper in the air to warm or cool itself.', 'The largest of the fur seals.'],
  },
  'Harbour porpoise': {
    temperament: 'timid', diet: 'Sand eels, herring and young cod', length: [1.4, 1.8], mass: [45, 70], lifespan: 12, cruise: 1.5, burst: 6,
    senses: { sight: 12, hearing: 120, smell: 0 }, space: 26, danger: 0, bite: 0, fears: 'Killer whales, boats and noise', status: 'Least concern',
    facts: ['Has to eat almost all the time to keep warm, and may catch hundreds of small fish in an hour.', 'Clicks at a pitch far above what people or killer whales can hear.', 'Its teeth are shaped like tiny spades, not pegs as those of dolphins are.'],
  },
  'Killer whale': {
    temperament: 'calm', diet: 'Fish, seals or whales, depending on the family', length: [5.2, 7.6], mass: [2600, 5400], lifespan: 60, cruise: 1.9, burst: 14,
    senses: { sight: 22, hearing: 300, smell: 0 }, space: 45, danger: 2, bite: 0, fears: 'Nothing but people', status: 'Near threatened',
    facts: ['No wild one is known to have killed a person.', 'Each family has its own way of hunting, which the young learn from the old.', 'The fin of a grown male can stand 1.8 metres high.'],
  },
  Beluga: {
    temperament: 'curious', diet: 'Polar cod, squid, shrimps and worms', length: [3.3, 4.6], mass: [700, 1400], lifespan: 50, cruise: 1.3, burst: 6,
    senses: { sight: 16, hearing: 250, smell: 0 }, space: 9, danger: 1, bite: 0, fears: 'Killer whales and polar bears', status: 'Least concern',
    facts: ['Sailors called it the canary of the sea.', 'Can turn its head, as the bones of its neck are not grown together.', 'Changes the shape of its forehead to aim its clicks.'],
  },
  'Leopard shark': {
    temperament: 'timid', diet: 'Crabs, clams, worms and fish eggs', length: [1.2, 1.5], mass: [7, 18], lifespan: 30, cruise: 0.61, burst: 3.2,
    senses: { sight: 11, hearing: 16, smell: 30 }, space: 4.2, danger: 0, bite: 0, fears: 'People, sea lions and larger sharks', status: 'Least concern',
    facts: ['Pregnant females gather in the warm shallows here each summer.', 'Blood rich in small red cells lets it live where there is little oxygen.', 'No one has ever been badly hurt by one.'],
  },
  'Gray whale': {
    temperament: 'calm', diet: 'Small crustaceans sifted from the sea floor', length: [11, 15], mass: [16000, 40000], lifespan: 70, cruise: 1.8, burst: 6,
    senses: { sight: 20, hearing: 400, smell: 0 }, space: 20, danger: 2, bite: 0, fears: 'Killer whales', status: 'Least concern',
    facts: ['A row of low knobs runs down the back instead of a tall fin.', 'Patches of barnacles leave pale scars on the skin.'],
  },
  'Humpback whale': {
    temperament: 'calm', diet: 'Krill and small fish, and nothing at all in winter', length: [12, 15.5], mass: [25000, 36000], lifespan: 80, cruise: 1.5, burst: 7.5,
    senses: { sight: 20, hearing: 400, smell: 0 }, space: 20, danger: 2, bite: 0, fears: 'Killer whales, and boats that come close to a calf', status: 'Least concern',
    facts: ['All the males of one ocean sing the same song, which changes a little every year.', 'Mothers fast for months while the calf drinks some 200 litres of milk a day.', 'The flippers are a third as long as the body, the longest arms of any animal.'],
  },
  'Antarctic minke whale': {
    temperament: 'curious', diet: 'Krill', length: [7.5, 10], mass: [5000, 9500], lifespan: 50, cruise: 1.9, burst: 7.5,
    senses: { sight: 20, hearing: 300, smell: 0 }, space: 14, danger: 2, bite: 0, fears: 'Killer whales', status: 'Near threatened',
    facts: ['It pokes its snout through gaps in the ice to breathe.', 'For decades people heard a quacking sound in these seas. It was the song of this whale.', 'It gulps up to a hundred times an hour when it feeds under the ice.'],
  },
  'Spinner dolphin': {
    temperament: 'curious', diet: 'Small fish, squid and shrimps from the deep, at night', length: [1.7, 2.1], mass: [45, 80], lifespan: 25, cruise: 2.6, burst: 11,
    senses: { sight: 26, hearing: 250, smell: 0 }, space: 2.5, danger: 0, bite: 0, fears: 'Tiger sharks', status: 'Least concern',
    facts: ['Spins up to seven times in one leap.', 'Sleeps with half of its brain at a time, while the pod swims slowly together.', 'Each one has a whistle of its own that the others know it by.'],
  },
  'Tiger shark': {
    temperament: 'predatory', diet: 'Turtles, fish, rays, seabirds and carrion', length: [3.2, 4.3], mass: [385, 635], lifespan: 35, cruise: 0.95, burst: 8.9,
    senses: { sight: 28, hearing: 90, smell: 260 }, space: 1.5, danger: 5, bite: 0.34, fears: 'Killer whales, and prey that fights back', status: 'Near threatened',
    facts: ['Its stripes fade as it grows old.', 'Saw-edged teeth, shaped like a can opener, cut through turtle shell.', 'Called manō in Hawaiʻi, where some families hold one to be an ancestor and guardian.'],
  },
  'White shark': {
    temperament: 'predatory', diet: 'Fish and rays when young, seals and sea lions when grown', length: [3, 4.8], mass: [450, 1100], lifespan: 70, cruise: 1.3, burst: 11,
    senses: { sight: 26, hearing: 110, smell: 320 }, space: 1.5, danger: 5, bite: 0.38, fears: 'Killer whales', status: 'Vulnerable',
    facts: ['Keeps its muscles, brain and stomach warmer than the sea around it.', 'Young ones spend their summers just off the beaches of Southern California, mostly unnoticed.', 'Strikes from below, and usually lets go of people after one bite.'],
  },
  'Caribbean reef shark': {
    temperament: 'curious', diet: 'Reef fish, rays and large crabs', length: [1.6, 2.4], mass: [45, 70], lifespan: 22, cruise: 0.85, burst: 7,
    senses: { sight: 26, hearing: 70, smell: 190 }, space: 2.5, danger: 3, bite: 0.17, fears: 'Tiger sharks and hammerheads', status: 'Endangered',
    facts: ['Warns with a zigzag swim and short, sharp dips of its side fins.', 'One of the few sharks that lies still on the bottom, in caves, as if asleep.', 'The commonest shark of healthy Caribbean reefs, and a sign that a reef is well.'],
  },
  barracuda: {
    temperament: 'curious', diet: 'Fish and squid', length: [0.6, 1.2], mass: [2.5, 14], lifespan: 18, cruise: 0.5, burst: 12,
    senses: { sight: 25, hearing: 10, smell: 15 }, space: 1.5, danger: 2, bite: 0.07, fears: 'Sharks and dolphins', status: 'Least concern',
    facts: ['Waits without moving, then strikes faster than a person can see.', 'Follows swimmers out of curiosity, and is drawn to anything that shines.', 'Large ones can hold a poison from reef algae that makes people who eat them ill.'],
  },
  garibaldi: {
    temperament: 'territorial', diet: 'Sponges, worms and small animals of the rocks', length: [0.2, 0.35], mass: [0.4, 1.2], lifespan: 17, cruise: 0.3, burst: 2.5,
    senses: { sight: 10, hearing: 4, smell: 3 }, space: 1, danger: 0, bite: 0, fears: 'Sea lions', status: 'Least concern',
    facts: ['The male clears and tends one nest of red algae, sometimes for years.', 'Swims straight at divers many times its size to drive them off.', 'Young ones have bright blue spots, which save them from being chased by adults.'],
  },
  trigger: {
    temperament: 'territorial', diet: 'Urchins, snails, crabs and algae', length: [0.15, 0.25], mass: [0.2, 0.6], lifespan: 14, cruise: 0.3, burst: 2.5,
    senses: { sight: 9, hearing: 4, smell: 3 }, space: 1.2, danger: 1, bite: 0.01, fears: 'Trevally and sharks', status: 'Least concern',
    facts: ['Grunts like a pig when it is chased into its hole.', 'Blows jets of water at the sand to uncover food.', 'Its Hawaiian name, humuhumunukunukuāpuaʻa, means triggerfish with a snout like a pig.'],
  },
} as const satisfies Record<string, Traits>

export type Species = keyof typeof TRAITS

export const traitsOf = (species: string): Traits | undefined => (TRAITS as Readonly<Record<string, Traits>>)[species]
