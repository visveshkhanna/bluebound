import type { CreateFeature } from './game'
import { sounds } from './sounds'

/** In the order in which they tick. */
export const features: readonly CreateFeature[] = [sounds]
