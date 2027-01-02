import { PLACES } from '../site/places'

const ANYWHERE: readonly string[] = [
  'Water takes away red light first. Below about ten metres, a cut on your hand looks green.',
  'Sound travels more than four times faster in water than in air, so it seems to come from everywhere at once.',
  'At ten metres down the pressure is twice that at the surface, and the air in your lungs takes half the room.',
  'The deep breath before a dive matters less than staying calm. A slow heart uses less oxygen.',
  'The urge to breathe comes from carbon dioxide building up, not from running out of oxygen.',
  'Nobody should ever freedive alone. Most blackouts happen within a few metres of the surface.',
]

const SEA: readonly string[] = [
  'Parrotfish grind up coral and pass it as sand. Much of the white sand on tropical beaches came this way.',
  'Waves get steeper and break when the water is only a little deeper than they are high.',
  'If a current pulls you out from the beach, swim along the shore first. Rip currents are narrow.',
]

const HERE: Readonly<Record<string, readonly string[]>> = {
  'hanauma-bay': [
    'Hanauma Bay is the flooded crater of a volcano. The sea broke through its outer wall long ago.',
    'Touching a green turtle is against the law in Hawaiʻi. They come closest to swimmers who keep still.',
  ],
  'waimea-bay': [
    'Waimea is flat enough for children in summer. In winter its waves can be higher than a house.',
    'Humpback whales swim nearly 5,000 kilometres from Alaska to spend the winter in Hawaiʻi.',
  ],
  'la-jolla': [
    'Giant kelp can grow by more than half a metre in a single day.',
    'The head of La Jolla Canyon lies close to the beach. From there the sea floor drops away for hundreds of metres.',
  ],
  'trunk-bay': [
    'Turtle grass is a flowering plant. Its flowers open under water.',
    'The snorkel trail at Trunk Bay has signs on the sea floor that name what grows around them.',
  ],
  'neko-harbour': [
    'About nine tenths of an iceberg lie under water. What shows above is fresh ice, made from snow thousands of years ago.',
    'Blue ice has been pressed until its air bubbles are gone. White ice is still full of them.',
    'Brash ice hisses and pops as it melts. The air that escapes was sealed in long before there were cities.',
    'Keep five metres from penguins and fifteen from resting seals. If an animal changes what it is doing, step back.',
    'Penguins have right of way on their trodden paths. Wait for them to pass before you cross.',
    'A gentoo can swim at ten metres a second in short bursts, faster than any other penguin.',
    'Seawater freezes at about minus 1.9 °C. A dry suit keeps you dry, and the layers beneath it keep you warm.',
    'Nobody swims beneath sea ice without training, a line that somebody tends, and a second way out.',
  ],
  'sand-harbor': [
    'Lake Tahoe is over 500 metres deep. Only one lake in the United States is deeper.',
    'Fresh water holds you up less than salt water does. Your legs sink sooner, so kick a little more.',
    'In summer the warm layer of the lake is only some ten metres deep. Below it the water is as cold as a fridge.',
    'Kokanee are salmon that never go to sea. Each autumn they turn red and swim up the creeks.',
  ],
  'ginnie-springs': [
    'The springs along the Santa Fe stay at 22 °C all year. In January they feel warm, and in July they feel cold.',
    'The brown of the river is only tea: tannin from leaves in the swamps upstream. A glass of it looks almost clear.',
    'Cave divers keep two thirds of their air for the way out, one to swim back on and one for a friend.',
    'In a current, stay near the bottom or behind a log. The water there moves much more slowly.',
    'Manatees cannot live long in water below 20 °C, so in winter they crowd into the springs.',
  ],
  'fifty-metre-pool': [
    'In a 50 metre pool two lengths make a hundred. Count strokes, and try to use fewer on the way back.',
    'The bright net of lines on the floor of a pool is sunlight, bent and gathered by the ripples above it.',
    'Breathe out under water, all of it, so that there is only time to breathe in when your mouth is clear.',
  ],
}

/** True things to read while waiting for a place. Those about it come up as often as all the rest. */
export function tipsFor(site: string): readonly string[] {
  const here = HERE[site] ?? []
  const inland = PLACES.find((p) => p.id === site)?.body
  const wide = inland ? ANYWHERE : [...ANYWHERE, ...SEA]
  const often = Math.max(1, Math.round(wide.length / Math.max(1, here.length)))
  return [...wide, ...Array.from({ length: often }, () => here).flat()]
}
