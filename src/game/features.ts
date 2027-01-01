import type { CreateFeature } from './game'
import { body } from './body'

/** In the order in which they tick. */
export const features: readonly CreateFeature[] = [body]
