import type { Activity } from '../sim/types'
import type { SiteInfo } from '../site/site'
import type { Game } from './game'

function canChange({ swimmer: s }: Game) {
  const phase = s.ride?.phase
  return !s.vitals?.out && (!phase || phase === 'carry' || phase === 'paddle')
}

/** Whether any day here brings waves to surf. */
export const rideable = ({ sea, otherSeas = [] }: SiteInfo) => [sea, ...otherSeas].some((day) => day.break)

export const activities: readonly { id: Activity; name: string; allowed(game: Game): boolean }[] = [
  { id: 'swim', name: 'Swimming', allowed: canChange },
  { id: 'freedive', name: 'Freediving', allowed: canChange },
  { id: 'snorkel', name: 'Snorkelling', allowed: canChange },
  { id: 'scuba', name: 'Scuba diving', allowed: canChange },
  {
    id: 'surf', name: 'Surfing',
    allowed: game => canChange(game) && rideable(game.site.info) && !game.swimmer.passage && game.swimmer.mode !== 'underwater',
  },
]
