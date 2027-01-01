import type { CreateFeature } from './game'
import { minds } from './minds'

/** In the order in which they tick. */
export const features: readonly CreateFeature[] = [minds]
