import type { Moment } from '../game/moment'
import { lengthIn } from './units'
import type { Settings } from './settings'

const ABOARD = { kayak: 'in the kayak', paddleboard: 'on the paddleboard', sail: 'in the dinghy' } as const

/** Where somebody stopped, for the middle of a sentence. */
export function where({ swimmer: s, activity }: Pick<Moment, 'swimmer' | 'activity'>, level: number, units: Settings['units']): string {
  if (s.passage) return s.passage.phase === 'helm' ? 'at the helm' : 'by the boat'
  if (s.crew) return ABOARD[s.crew.kind]
  if (s.tube) return 'in the tube'
  if (s.mode === 'walk') return 'on land'
  if (s.mode === 'wade') return 'in the shallows'
  if (s.mode === 'underwater') return `${lengthIn(Math.max(0, level - s.position.y), units)} down`
  return activity === 'surf' ? 'on your board' : 'at the surface'
}
