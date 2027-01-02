import { rideable } from './activities'
import { counts } from './finds'
import type { Swimmer } from '../sim/types'
import type { SiteInfo } from '../site/site'
import type { Happenings } from './events'
import type { Body } from '../site/waters'
import { gearList } from './gear'
import type { Profile } from './profile'
import { swimming } from './records'
import { icy } from '../site/sealife'

export interface Observation {
  profile: Profile
  info: SiteInfo
  swimmer: Swimmer
  cave: boolean
  /** At the edge of a tide pool, or in it, while the sea is out. */
  pool?: boolean
  seen?: string
  /** Whether an animal is in plain view at the moment, from a polite distance. */
  watching?(species: string): boolean
  photo?: string[]
  jumped?: boolean
  ride?: boolean
  craft?: Happenings['craft']
  polar?: Happenings['polar']['what']
  /** Beneath sea ice. */
  under?: boolean
}

interface Step {
  text: string
  region?: string
  target?: [number, number, number]
  hint?: [number, number, number]
  test: (o: Observation) => boolean
}

export interface Goal {
  id: string
  site?: string
  /** Waters it can be done in. Any unless given. */
  waters?: readonly Body[]
  /** Needs waves that can be ridden. */
  waves?: true
  name: string
  steps: Step[]
  story?: string
  score?: (profile: Profile) => number
}

const step = (text: string, test: Step['test']): Step => ({ text, test })
const under = ({ swimmer }: Observation) => swimming(swimmer) && swimmer.mode === 'underwater'
const surface = ({ swimmer }: Observation) => swimming(swimmer) && swimmer.mode === 'surface'
const inWater = ({ swimmer }: Observation) => swimmer.mode !== 'walk' && !swimmer.passage && !swimmer.ride && !swimmer.crew && !swimmer.vitals?.out
const afloat = ({ swimmer }: Observation) => swimming(swimmer)
const see = (text: string, species: string) => step(text, o => o.seen === species || !!o.watching?.(species))
const photo = (text: string, species: string) => step(text, o => !!o.photo?.includes(species))
const craft = (text: string, what: Happenings['craft']['what'], ...kinds: Happenings['craft']['kind'][]) =>
  step(text, o => o.craft?.what === what && kinds.includes(o.craft.kind))
const among = (text: string, what: NonNullable<Observation['polar']>) => step(text, o => o.polar === what)
const region = (text: string, region: string, test = afloat): Step => ({ text, region, test })
const mark = (text: string, x: number, z: number, radius = 12): Step => ({ text, target: [x, z, radius], test: afloat })
function skill(id: string, name: string, text: string, record: string, target: number): Goal {
  const score = (p: Profile) => (record === 'swimming' ? p.skills.swimming : p.records[record]?.value ?? 0) / target
  return { id, name, steps: [step(text, o => score(o.profile) >= 1)], score }
}

/** A skill that takes more room than a pool has. */
const aboard = (...of: Parameters<typeof skill>): Goal => ({ ...skill(...of), waters: ['sea', 'lake', 'river'] })

const hanauma = 'hanauma-bay', waimea = 'waimea-bay', trunk = 'trunk-bay', jolla = 'la-jolla', harbor = 'sand-harbor', springs = 'ginnie-springs', pool = 'fifty-metre-pool', neko = 'neko-harbour'

/** What makes no sense among the ice: nobody sunbathes, sails or leaves litter there. */
const WARM: readonly string[] = ['tidy', 'ring', 'field', 'release', 'listen', 'wind', 'sail', 'ride', 'heat']

/** Goals that can be reached at a place. */
export const goalsAt = (info: SiteInfo) =>
  goals.filter(g => !(icy(info) && WARM.includes(g.id)) && (!g.site || g.site === info.id) && (!g.waters || g.waters.includes(info.waters?.body ?? 'sea')) && (!g.waves || rideable(info)))

export const goals: Goal[] = [
  { id: 'first', name: 'First swim', steps: [
    step('Swim your first 10 m', o => (o.profile.totals.metres ?? 0) >= 10),
    step('Dip below the surface', under),
    step('Come up for air', surface),
  ] },
  { id: 'heat', waves: true, name: 'Best two waves', story: 'At Waimea Bay or La Jolla, choose Surf heat in Goals → Outings.',
    steps: [step('Score in a three-minute heat', o => Object.keys(o.profile.records).some(k => k.startsWith('heat/')))] },
  { id: 'guided', name: 'Follow the guide', story: 'In Goals → Outings, choose a snorkel or scuba tour. Follow the pointing hand and wait at each stop.',
    steps: [step('Complete a guided trail', o => Object.keys(o.profile.totals).some(k => k.startsWith('tour/') && o.profile.totals[k]))] },
  { id: 'familiar', name: 'A familiar face', story: 'Study or photograph a large animal. Give it a name in Notebook → Known.',
    steps: [step('Identify an individual', o => !!Object.keys(o.profile.familiar ?? {}).length),
      step('Recognise it again after a minute', o => Object.values(o.profile.familiar ?? {}).some(a => a.times > 1))] },
  { id: 'partners', name: 'Dive together',
    story: 'Choose snorkelling, freediving or scuba. Tap Buddy for OK or hold it for more signals. Hold Equalise as you descend. In the easy modes your ears clear automatically.',
    steps: [
      step('Signal OK to your buddy', o => !!o.profile.totals.buddyOK),
      step('Dive with your buddy', o => under(o) && ['scuba', 'freedive', 'snorkel'].includes(o.swimmer.activity) && !!o.profile.totals.pairedDives),
      step('Return to the surface and clear your snorkel if needed', o => surface(o) && !o.swimmer.vitals?.flooded),
    ],
  },
  { id: 'tidy', name: 'Before it drifts away', story: 'A bottle left beside a towel can be far out on the water by dusk. Start beside the entry and follow the drift.',
    steps: [step('Pick up litter and empty your mesh bag at the blue bin, a guard or a boat', o => counts(o.profile).has('clean'))] },
  { id: 'ring', waters: ['sea', 'lake', 'river'], name: 'A bare finger', story: 'A bather felt a gold band slip off on the way in. Watch for a glint in the shallows near the entry.',
    steps: [step('Find the ring and bring it to the waiting bather', o => counts(o.profile).has('returned'))] },
  { id: 'field', waters: ['sea', 'lake', 'river'], name: 'A shelf of small things', story: 'What the water polishes tells a story. Look along the waterline and leave fragile things in place.',
    steps: [step('Log three finds, including distinct sounds', o => counts(o.profile).finds >= 3)] },
  { id: 'listen', waters: ['sea'], name: 'Below the breakers', story: 'Listen up for birds and out to sea for surf. Dip under and aim down over rock for a crackle of shrimp.',
    steps: [step('Record two different sources with the recorder', o => counts(o.profile).sources >= 2)] },
  { id: 'release', waters: ['sea'], name: 'A line pulled tight', story: 'Sometimes a float moves against the current. Watch for a report from the beach. Give the animal room while you call for help.',
    steps: [step('Help wildlife when a line is spotted', o => counts(o.profile).has('help'))] },
  { id: 'gaps', site: hanauma, name: 'Two doors in the reef',
    story: 'The breakers draw a white line across the bay. A sandy channel leads through it to the open water where the ray feeds.',
    steps: [
      region('Wade into the sandy pool at Keyhole', 'Keyhole', inWater),
      region('Find the gap at Cable channel', 'Cable channel', inWater),
      region('Follow the sand out to Ray sands', 'Ray sands'),
    ],
  },
  { id: 'honu', site: hanauma, name: 'A visitor to the garden',
    story: 'Green turtles come up for air between meals. Keep a few metres clear and leave a path to the surface.',
    steps: [
      region('Cross the reef crest to Coral gardens', 'Coral gardens'),
      see('Watch a green turtle glide by', 'Green turtle'),
      region('Return to the shallows at Backdoors', 'Backdoors', inWater),
    ],
  },
  { id: 'trigger', site: hanauma, name: 'Humuhumunukunukuāpuaʻa',
    story: 'This little fish can lock a spine upright to wedge itself into the rock. Look for the dark wedge at its tail.',
    steps: [
      region('Dip under the waves at the reef crest', 'Reef crest', under),
      see('Look for the angular stripes of a reef triggerfish', 'trigger'),
      photo('Take a photo of a reef triggerfish', 'trigger'),
    ],
  },
  { id: 'leap', site: waimea, name: 'Over the edge',
    story: 'From the beach the rock looks low. From its seaward edge you can see the whole drop into blue water.',
    steps: [
      region('Climb Jump Rock from the sand', 'Jump Rock', o => o.swimmer.grounded && o.swimmer.position.y > 3),
      step('Jump off the rock into the bay', o => !!o.jumped),
      step('Float at the surface', surface),
    ],
  },
  { id: 'song', site: waimea, name: 'The winter singer',
    story: 'Offshore, a male humpback sings below the surface. His song travels much farther than you can see.',
    steps: [
      region('Swim into the Channel', 'The Channel'),
      region('Take the boat out to Whale waters', 'Whale waters', o => o.swimmer.passage?.phase === 'helm'),
      region('Slip underwater here to listen for humpbacks', 'Whale waters', under),
    ],
  },
  { id: 'break', site: waimea, name: 'From the river to the break',
    story: 'Start where the headland shelters the river. Past the boulders the swell has room to stand up.',
    steps: [
      region('Start in the shelter of the river mouth', 'River mouth'),
      region('Swim out to Pinballs', 'Pinballs'),
      step('Switch to surfing and ride a wave in the bay', o => !!o.ride),
    ],
  },
  { id: 'trail', site: trunk, name: 'Letters in the sand',
    story: 'A line of signs runs north from the sand. Follow it to see how the reef changes as the bottom falls away.',
    steps: [
      mark('Find the Reef trail sign', 23, 44, 8),
      mark('Follow the signs to Elkhorn coral', 18, 2, 8),
      mark('Read Living filters', 3, -32, 8),
      mark('Pass New colonies', -34, -56, 8),
      mark('Finish at Trail end', -52, -97, 8),
    ],
  },
  { id: 'circle', site: trunk, name: 'Around Trunk Cay',
    story: 'The signs stop on the west face. Carry on around the tip and find the narrow channel behind the cay.',
    steps: [
      region('Start at the snorkel trail', 'Snorkel trail'),
      mark('Swim up the west face past the outer shoulder', -68, -118, 12),
      mark('Round the northern tip', 10, -179, 10),
      mark('Swim down the eastern channel to the shallows', 110, 18, 8),
      region('Return to the first sign', 'Snorkel trail'),
    ],
  },
  { id: 'grass', site: trunk, name: 'Where the meadow ends',
    story: 'The turtle pasture gives way to bare sand. What looks like a ripple there might be the edge of a resting ray.',
    steps: [
      region('Dive over the turtle grass', 'Turtle grass', under),
      region('Follow the grass east to the sand flats', 'Sand flats'),
      see('Wait for a southern stingray over the sand', 'Southern stingray'),
    ],
  },
  { id: 'caves', site: jolla, name: 'Under sandstone',
    story: 'Look east for the dark arches. The wide western mouth frames a patch of bright water when you turn around.',
    steps: [
      region('Leave the Cove by water', 'The Cove'),
      region('Find the sea caves east of the Cove', 'Sea caves'),
      step('Swim under a stone arch', o => afloat(o) && o.cave),
      step('Swim back out into daylight', o => afloat(o) && !o.cave),
    ],
  },
  { id: 'pools', site: jolla, name: 'When the sea steps back',
    story: 'West of the Cove the rock lies bare for a few hours around low tide. Explore shows when that is today.',
    steps: [
      region('Walk west from the Cove to the tide pools', 'Tide pools', o => o.swimmer.grounded),
      step('At low tide, stand beside a pool and look in', o => !!o.pool && o.swimmer.grounded),
    ],
  },
  { id: 'forest', site: jolla, name: 'Beyond the ledges',
    story: 'Beyond the barking on the ledges, tall kelp casts a shifting shadow across the reef.',
    steps: [
      see('Watch a California sea lion from off the ledges', 'California sea lion'),
      region('Round Point La Jolla', 'Point La Jolla'),
      region('Dive below the kelp canopy', 'Kelp forest', under),
    ],
  },
  { id: 'shores', site: jolla, name: 'Spots on the sand',
    story: 'In the shallows off Shores, dark saddles break up the outline of a shark against rippled sand.',
    steps: [
      region('Swim over Shores sand', 'Shores sand'),
      see('Float still and watch for a leopard shark', 'Leopard shark'),
      step('Return to the surface', surface),
    ],
  },
  { id: 'anchor', waters: ['sea', 'lake', 'river'], name: 'An island of your own',
    story: 'A small anchor turns a kayak or a board into an island. Tie up where the water is clear, slip over the side, and come back to it when you are tired.',
    steps: [
      craft('Take a kayak or a paddleboard out from the beach', 'launched', 'kayak', 'paddleboard'),
      craft('Drop the anchor over a good spot', 'anchored', 'kayak', 'paddleboard'),
      craft('Slip into the water beside it', 'left', 'kayak', 'paddleboard'),
      step('Look below the surface', under),
      craft('Climb back on', 'launched', 'kayak', 'paddleboard'),
      craft('Paddle it home to the sand', 'landed', 'kayak', 'paddleboard'),
    ],
  },
  { id: 'wind', waters: ['sea', 'lake'], name: 'Learn the wind',
    story: 'No boat sails straight at the wind. It goes there in zigzags, and every corner has a name.',
    steps: [
      craft('Sail the dinghy off the beach', 'launched', 'sail'),
      craft('Tack: turn through the wind and sail on from the other side', 'tacked', 'sail'),
      craft('Gybe: turn with the wind behind you, and mind the boom', 'gybed', 'sail'),
      craft('Bring it back to the sand', 'landed', 'sail'),
    ],
  },
  { id: 'granite', site: harbor, name: 'Between the boulders',
    story: 'The water is so clear that a boulder six metres down looks close enough to stand on. Small lives shelter in the gaps beneath.',
    steps: [
      region('Swim from the beach to The Point', 'The Point'),
      region('Dive among the giants of the Boulder garden', 'Boulder garden', under),
      see('Find a signal crayfish beside a boulder', 'Signal crayfish'),
    ],
  },
  { id: 'thermocline', site: harbor, name: 'The cold line',
    story: 'The sun warms only the top of the lake. Some way down a shimmer marks the line, and past it the water stays cold all summer.',
    steps: [
      region('Swim out over The drop-off', 'The drop-off'),
      step('Dive until the water feels cold, 14 m down', o => under(o) && o.info.waters?.body === 'lake' && o.swimmer.position.y < -14),
      step('Come back up into the warm', surface),
    ],
  },
  { id: 'brood', site: harbor, name: 'Seven in a line',
    story: 'A merganser leads her young along the rocks each morning. They tire easily, so let them choose how near to come.',
    steps: [
      region('Swim out of Divers Cove', 'Divers Cove'),
      see('Watch a common merganser with her young', 'Common merganser'),
      see('Look up for an osprey over the pines', 'Osprey'),
    ],
  },
  { id: 'drift', site: springs, name: 'Nowhere to hurry',
    story: 'The river walks at its own pace past cypress knees and sleeping turtles. Sit back in a ring and let it take you.',
    steps: [
      region('Sit in a tube at the Upstream landing', 'Upstream landing', o => !!o.swimmer.tube),
      step('Float for 300 m', o => (o.swimmer.tube?.metres ?? 0) >= 300),
      step('Slip out and swim', o => afloat(o) && !o.swimmer.tube),
    ],
  },
  { id: 'ballroom', site: springs, name: 'The Ballroom',
    story: 'Under the east side of the pool the rock opens into a hall. From inside, the way out is a window of blue light.',
    steps: [
      region('Wade into Ginnie Spring', 'Ginnie Spring', inWater),
      region('Dive under the ledge into the Ballroom', 'Ginnie Ballroom', o => under(o) && o.cave),
      step('Swim back to the blue light and come up', o => surface(o) && !o.cave),
    ],
  },
  { id: 'yellow-line', site: springs, name: 'Along the yellow line',
    story: 'One third of your air to go in, two thirds to come home. Choose scuba, switch on your torch, and keep the line within reach.',
    steps: [
      region('Find the sign at the foot of Devil’s Eye', "Devil's Eye", under),
      region('Follow the line to Devil’s gallery', "Devil's gallery", o => under(o) && o.cave && o.swimmer.activity === 'scuba'),
      step('Follow the arrows back to open water', o => afloat(o) && !o.cave),
    ],
  },
  { id: 'meeting', site: springs, name: 'Tea and glass',
    story: 'Where a spring meets the river, brown water slides over clear. Look up from below and the sun turns amber.',
    steps: [
      region('Swim down Ginnie run to the edge of the brown', 'Ginnie run'),
      region('Cross the river to Twin Spring', 'Twin Spring'),
      region('Dive at Devil’s Ear and look up', "Devil's Ear", under),
    ],
  },
  { id: 'sunning', site: springs, name: 'A place in the sun',
    story: 'Turtles stretch their necks to dry on the fallen trees. Drift and they stay. Splash and they slide.',
    steps: [
      region('Come quietly to the Turtle logs', 'Turtle logs'),
      see('Watch a Suwannee cooter', 'Suwannee cooter'),
    ],
  },
  { id: 'winter', site: springs, name: 'Warmer than the river',
    story: 'From November to March manatees rest in the springs, which never cool. Explore lets you choose the month. Float still and let them decide.',
    steps: [
      region('Swim into the quiet bay at Twin Spring', 'Twin Spring'),
      see('Watch a manatee without following it', 'Manatee'),
    ],
  },
  { id: 'colony', site: neko, name: 'Five metres, please',
    story: 'Flags mark the way up to the nests. Keep five metres from every penguin. They know no such rule, and may come closer by themselves.',
    steps: [
      region('Walk up beside the flags to Penguin rocks', 'Penguin rocks', o => o.swimmer.mode === 'walk'),
      among('Stand still near the nests, five metres from every penguin', 'watched'),
      among('At the trodden path, stand back and let a penguin walk by', 'gaveWay'),
      among('Keep still, ashore or afloat, until a penguin comes to you', 'visited'),
    ],
  },
  { id: 'line', site: neko, name: 'A line and a hole',
    story: 'A rope runs just beneath the sea ice, from open water to a hole that seals keep open. Half-way along, a second hole has been cut for a breath. Rest at the edge until you are calm, and keep the line in sight the whole way.',
    steps: [
      mark('Swim to the edge of the ice where the line begins', 99, -60, 8),
      { ...region('Follow the line in under the ice', 'Under the ice', under), test: o => under(o) && !!o.under },
      { text: 'Breathe at the half-way hole if you like, then come up in the one at the end', target: [121, -55, 3], test: o => surface(o) || o.swimmer.grounded },
      mark('Return to open water', 92, -62, 10),
    ],
  },
  { id: 'fly', site: neko, name: 'Birds that fly under water',
    story: 'On land a gentoo waddles. Below the surface the same wings carry it faster than any other penguin.',
    steps: [
      region('Swim out to Penguin water', 'Penguin water'),
      region('Duck under and hold still', 'Penguin water', under),
      see('Watch a gentoo penguin', 'Gentoo penguin'),
      photo('Take a photo of a gentoo penguin', 'Gentoo penguin'),
    ],
  },
  { id: 'asleep', site: neko, name: 'Let sleeping seals lie',
    story: 'Seals come out on the ice to rest. Fifteen metres is the rule. A raised head means you have come close enough.',
    steps: [
      among('Watch a resting seal from fifteen metres, without waking it', 'sealwatch'),
      see('Look for the spots of a Weddell seal', 'Weddell seal'),
      see('Find crabeater seals on the floes', 'Crabeater seal'),
    ],
  },
  { id: 'thunder', site: neko, name: 'Thunder on a clear day',
    story: 'The glacier moves a few metres each week, and its front breaks into the bay. You see the ice fall first, and hear it a moment later.',
    steps: [
      region('Go out among the Brash ice, by kayak, by boat or swimming', 'Brash ice', o => o.swimmer.mode !== 'walk' || !!o.swimmer.passage || !!o.swimmer.crew),
      among('Wait, well away from the front, for ice to fall', 'calved'),
    ],
  },
  { id: 'stove', site: neko, name: 'Warm hands',
    story: 'Cold creeps in at the fingers and slows every stroke. Turn back while swimming still feels easy.',
    steps: [
      step('Swim until you feel the cold', o => afloat(o) && (o.swimmer.vitals?.heat ?? 1) < 0.7),
      { ...among('Go in by the stove of the orange refuge, or sit in the boat, until you are warm', 'warmed'), hint: [51.5, 45.5, 3] },
    ],
  },
  { id: 'length', site: pool, name: 'From wall to wall',
    story: 'Everyone begins at the steps. Follow the dark line on the bottom, breathe out under water, and the far wall comes sooner than you think.',
    steps: [
      region('Walk down the steps into the Shallow end', 'Shallow end', inWater),
      region('Follow a lane out to the middle', 'Lanes', surface),
      region('Reach the Diving end', 'Diving end', surface),
    ],
  },
  { id: 'deep', site: pool, name: 'Five metres down',
    story: 'Ears first. Ease the pressure before it hurts, go down slowly, and stay a moment on the tiles to look up at the light.',
    steps: [
      region('Touch the floor of the Diving end', 'Diving end', o => under(o) && o.swimmer.position.y < -4.5),
      step('Come back up without hurrying', surface),
    ],
  },
  { id: 'platform', site: pool, name: 'Three metres up',
    story: 'It looks higher from the top. Check that the water below is clear, step off, and keep your arms by your sides.',
    steps: [
      region('Climb the steps behind the Platform', 'Platform', o => o.swimmer.grounded && o.swimmer.position.y > 3),
      step('Jump into the deep water', o => !!o.jumped),
      step('Float at the surface', surface),
    ],
  },
  skill('breath', 'One breath', 'Surface after 15 seconds without a tank', 'breath', 15),
  skill('depth', 'First descent', 'Freedive to 5 m and surface', 'freedive', 5),
  skill('blue', 'Into the blue', 'Freedive to 10 m and surface', 'freedive', 10),
  skill('distance', 'Steady strokes', 'Swim 100 m without stopping', 'swim', 100),
  skill('practice', 'Finding a rhythm', 'Build your swimming skill to 10% through practice', 'swimming', 0.1),
  { ...skill('ride', 'On your feet', 'Ride a wave for 3 seconds', 'ride', 3), waves: true },
  aboard('paddle', 'Easy strokes', 'Paddle a kayak or a board for 250 m in one trip', 'paddle', 250),
  aboard('stand', 'Steady as she goes', 'Stand on a paddleboard for a minute', 'stand', 60),
  { ...skill('sail', 'Over the horizon', 'Sail for 500 m in one trip', 'sail', 500), waters: ['sea', 'lake'] },
]

export const swimwearColours = [
  { id: 'coral', name: 'Coral', colour: '#df5a43', unlock: 'honu' },
  { id: 'midnight', name: 'Midnight', colour: '#363c75', unlock: 'song' },
  { id: 'lagoon', name: 'Lagoon', colour: '#16b8b1', unlock: 'trail' },
  { id: 'kelp', name: 'Kelp', colour: '#688542', unlock: 'forest' },
  { id: 'sun', name: 'Sunrise', colour: '#ffb432', unlock: 'depth' },
  { id: 'indigo', name: 'Indigo', colour: '#475ca8', unlock: 'practice' },
  { id: 'plum', name: 'Plum', colour: '#863d6a', unlock: 'breath' },
  { id: 'buoy', name: 'Buoy', colour: '#f2703a', unlock: 'anchor' },
  { id: 'glacier', name: 'Glacier', colour: '#8fd3ea', unlock: 'line' },
  { id: 'pennant', name: 'Pennant', colour: '#c8324a', unlock: 'wind' },
]

export const rewards = [...gearList, ...swimwearColours].filter(item => !!item.unlock)

export function destination(s: Step, info: SiteInfo) {
  const point = s.target ?? s.hint
  if (point) return { x: point[0], z: point[1], radius: point[2] }
  if (s.region) return info.regions.find(r => r.name === s.region)
}

export function current(goal: Goal, progress: number) {
  return goal.steps[Math.floor(progress * goal.steps.length)]
}

export function advance(goal: Goal, progress: number, o: Observation): number {
  const next = current(goal, progress)
  if (!next || (goal.site && goal.site !== o.info.id)) return progress
  if (goal.score) return Math.min(1, Math.max(progress, goal.score(o.profile)))
  const at = destination(next, o.info)
  const { x, z } = o.swimmer.position
  if (next.region && !at) return progress
  if (at && !next.hint && Math.hypot(x - at.x, z - at.z) > at.radius) return progress
  return next.test(o) ? (goal.steps.indexOf(next) + 1) / goal.steps.length : progress
}

/** Keep step counts and reward ids so changing comfort never costs progress. */
export function gentle(goal: Goal): Goal {
  const steps = [...goal.steps]
  switch (goal.id) {
    case 'grass':
      steps[2] = region('Surface over the sand flats', 'Sand flats', surface)
      return { ...goal, steps, story: 'Follow the edge of the meadow until the grass gives way to white sand.' }
    case 'shores':
      steps[1] = region('Dip below the surface over Shores sand', 'Shores sand', under)
      return { ...goal, steps, story: 'In the shallows off Shores, look for ripples in the sand.' }
    case 'forest':
      steps[0] = region('Swim out from the Cove', 'The Cove')
      return { ...goal, steps, story: 'Beyond the ledges, tall kelp casts a shifting shadow across the reef.' }
    case 'song':
      steps[1] = { ...steps[1]!, text: 'Take the boat out to the offshore marker' }
      steps[2] = region('Slip underwater and listen to the ocean', 'Whale waters', under)
      return { ...goal, steps, name: 'Offshore sounds', story: 'Listen for the waves fading as you slip below the surface.' }
    default:
      return goal
  }
}
