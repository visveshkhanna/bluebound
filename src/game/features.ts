import type { CreateFeature } from './game'
import { body } from './body'
import { dive } from './dive'
import { progress } from './progress'
import { sounds } from './sounds'

/** In the order in which they tick. */
export const features: readonly CreateFeature[] = [progress, dive, body, sounds]
