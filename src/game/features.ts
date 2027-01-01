import type { CreateFeature } from './game'
import { people } from './people'

/** In the order in which they tick. */
export const features: readonly CreateFeature[] = [people]
