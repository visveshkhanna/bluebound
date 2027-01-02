import { isCraft } from '../sim/craft'
import { refusal } from '../sim/launch'
import type { Activity } from '../sim/types'
import type { SiteInfo } from '../site/site'
import type { Game } from './game'

function canChange({ swimmer: s }: Game) {
  const phase = s.ride?.phase
  return !s.vitals?.out && (!phase || phase === 'carry' || phase === 'paddle')
}

/** What keeps a diver from laying down the cylinder that they breathe from, if anything. */
export const kitted = ({ swimmer: s }: Pick<Game, 'swimmer'>): string =>
  s.activity === 'scuba' && s.mode === 'underwater' ? 'Come up to the surface first. Your air is in the cylinder.' : ''
const unkitted = (game: Game) => canChange(game) && !kitted(game)

/** Whether any day here brings waves to surf. */
export const rideable = ({ sea, otherSeas = [] }: SiteInfo) => [sea, ...otherSeas].some((day) => day.break)

/** What keeps a kayak, a board or a dinghy from being taken, if anything. */
function kept(game: Game, kind: Activity): string {
  const { swimmer: s, world, environment } = game
  if (!isCraft(kind)) return ''
  if (!canChange(game)) return 'Not at this moment.'
  const no = refusal(environment, kind)
  if (no) return no
  if (!world.crafts?.some((c) => c.kind === kind)) return 'There is no beach here to launch it from.'
  if (s.passage) return 'Leave the boat first.'
  return s.mode === 'underwater' ? 'Come up to the surface first.' : ''
}
const craft = (id: Activity, name: string) => ({ id, name, allowed: (game: Game) => !kept(game, id), why: (game: Game) => kept(game, id) })

export const activities: readonly { id: Activity; name: string; allowed(game: Game): boolean; why?(game: Game): string }[] = [
  { id: 'swim', name: 'Swimming', allowed: unkitted, why: kitted },
  { id: 'freedive', name: 'Freediving', allowed: unkitted, why: kitted },
  { id: 'snorkel', name: 'Snorkelling', allowed: unkitted, why: kitted },
  { id: 'scuba', name: 'Scuba diving', allowed: canChange },
  {
    id: 'surf', name: 'Surfing',
    allowed: game => canChange(game) && rideable(game.site.info) && !game.swimmer.passage && game.swimmer.mode !== 'underwater',
    why: game => !canChange(game) || game.swimmer.passage || rideable(game.site.info) ? 'Not where you are now. Come up first.' : 'There are no waves to ride here. Choose a place with surf in Explore.',
  },
  craft('kayak', 'Kayaking'),
  craft('paddleboard', 'Paddleboarding'),
  craft('sail', 'Sailing'),
]
