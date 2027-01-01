import { dive } from './dive'
import type { CreateFeature } from './game'

/** In the order in which they tick. */
export const features: readonly CreateFeature[] = [dive]
