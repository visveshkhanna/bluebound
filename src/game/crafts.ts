import type { CraftKind } from '../sim/craft'

/** What each craft is called at the start of a sentence, and inside one. */
export const CALLED: Record<CraftKind, { the: string; it: string; on: string }> = {
  kayak: { the: 'The kayak', it: 'the kayak', on: 'Kayak' },
  paddleboard: { the: 'The board', it: 'the board', on: 'Paddleboard' },
  sail: { the: 'The dinghy', it: 'the dinghy', on: 'Dinghy' },
}
