import type { CreateFeature } from './game'
import { body } from './body'
import { dive } from './dive'
import { minds } from './minds'
import { people } from './people'
import { progress } from './progress'
import { sounds } from './sounds'

/** In the order in which they tick. */
export const features: readonly CreateFeature[] = [progress, dive, body, minds, people, sounds]
