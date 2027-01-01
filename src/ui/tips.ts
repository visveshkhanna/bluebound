const ANYWHERE = [
  'Water takes away red light first. Below about ten metres, a cut on your hand looks green.',
  'Sound travels more than four times faster in water than in air, so it seems to come from everywhere at once.',
  'At ten metres down the pressure is twice that at the surface, and the air in your lungs takes half the room.',
  'The deep breath before a dive matters less than staying calm. A slow heart uses less oxygen.',
  'The urge to breathe comes from carbon dioxide building up, not from running out of oxygen.',
  'Parrotfish grind up coral and pass it as sand. Much of the white sand on tropical beaches came this way.',
  'Nobody should ever freedive alone. Most blackouts happen within a few metres of the surface.',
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
}

/** True things to read while waiting for a place. Those about it come up as often as all the rest. */
export function tipsFor(site: string): readonly string[] {
  const here = HERE[site] ?? []
  const often = Math.max(1, Math.round(ANYWHERE.length / Math.max(1, here.length)))
  return [...ANYWHERE, ...Array.from({ length: often }, () => here).flat()]
}
