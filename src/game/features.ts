import type { CreateFeature } from './game'
import { crossings } from './crossings'
import { body } from './body'
import { dive } from './dive'
import { minds } from './minds'
import { people } from './people'
import { progress } from './progress'
import { sounds } from './sounds'
import { surf } from './surf'

/** In the order in which they tick. */
export const features: readonly CreateFeature[] = [progress, surf, dive, body, minds, crossings, people, sounds]
