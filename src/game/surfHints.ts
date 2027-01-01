import type { Surfing } from '../sim/surf'

/** Keys worth knowing with a board, for the line at the foot of the screen. */
export function surfHints(r: Readonly<Surfing>): [key: string, does: string][] {
  const view: [string, string] = ['V', 'view']
  switch (r.phase) {
    case 'carry':
      return [['W', 'walk into the water'], ['G', 'to the waves'], ['E', 'put the board away'], view, ['Esc', 'pause']]
    case 'paddle':
      return [['W', 'paddle'], ['Shift', 'sprint'], ['Space', 'stand up on a wave'], ['C', 'under white water'], view, ['Esc', 'pause']]
    case 'popup':
    case 'stand':
      return [['A D', 'turn'], ['W S', 'faster, slower'], ['Shift', 'pump'], ['C', 'crouch'], ['Space', 'ride out'], view]
    case 'wipeout':
      return []
  }
}
