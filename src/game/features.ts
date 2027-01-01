import type { CreateFeature } from './game'
import { body } from './body'
import { dive } from './dive'

/** In the order in which they tick. */
export const features: readonly CreateFeature[] = [dive, body]
