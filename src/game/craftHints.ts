import type { Crew } from '../sim/craft'

/** Keys worth knowing aboard something small, for the line at the foot of the screen. */
export function craftHints(c: Readonly<Crew>, racing = false): [key: string, does: string][] {
  const last: [string, string][] = racing ? [['M', 'give up race']] : [['G', 'get off'], ['R', 'anchor'], ['V', 'view'], ['Esc', 'pause']]
  if (c.phase !== 'ride') return []
  if (c.kind === 'sail') {
    return c.byHand
      ? [['W S', 'pull in, let out'], ['A D', 'tiller'], ['Shift', 'lean out'], ['Q', 'sail trims itself'], ...last]
      : [['W', 'set the sail'], ['S', 'let it go'], ['A D', 'steer'], ['Shift', 'lean out'], ['Q', 'trim by hand'], ...last]
  }
  const kneel: [string, string][] = c.kind === 'paddleboard' ? [c.kneels ? ['Space', 'stand'] : ['C', 'kneel']] : []
  return c.byHand
    ? [['A D', 'stroke on that side'], ['S', 'backwards'], ['Shift', 'harder'], ...kneel, ['Q', 'simple steering'], ...last]
    : [['W S', 'paddle, back'], ['A D', 'turn'], ['Shift', 'faster'], ...kneel, ['Q', 'stroke by stroke'], ...last]
}
