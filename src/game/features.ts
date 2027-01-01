import type { CreateFeature } from './game'
import { surf } from './surf'

/** In the order in which they tick. */
export const features: readonly CreateFeature[] = [surf]
