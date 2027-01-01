import type { Activity } from '../sim/types'
import type { Game } from './game'

export const activities: readonly { id: Activity; name: string; allowed(game: Game): boolean }[] = [
  { id: 'swim', name: 'Swimming', allowed: () => true },
  { id: 'freedive', name: 'Freediving', allowed: () => true },
  { id: 'snorkel', name: 'Snorkelling', allowed: () => true },
  { id: 'scuba', name: 'Scuba diving', allowed: () => true },
  {
    id: 'surf', name: 'Surfing',
    allowed: ({ site, swimmer }) => ['waimea-bay', 'la-jolla'].includes(site.info.id) && !swimmer.passage && swimmer.mode !== 'underwater',
  },
]
