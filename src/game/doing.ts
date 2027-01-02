import { CRAFTS, isCraft } from '../sim/craft'
import { grounded } from '../sim/launch'
import type { Activity } from '../sim/types'
import type { Entry, SiteInfo } from '../site/site'
import type { Terrain } from '../sim/types'
import { activities, DEEP_SURF, rideable } from './activities'

/** What somebody can set out to do. Floating down a river is swimming to everything else. */
export type Doing = Activity | 'tube'
export type Start = 'shore' | 'afloat' | 'boat'
/** What an outing begins with. */
export interface Begin {
  doing: Doing
  start: Start
}

export const DOINGS: readonly { id: Doing; name: string }[] = [...activities.map(({ id, name }) => ({ id, name })), { id: 'tube', name: 'Tubing' }]
export const isDoing = (v: unknown): v is Doing => DOINGS.some((d) => d.id === v)
export const activityOf = (doing: Doing): Activity => (doing === 'tube' ? 'swim' : doing)

interface Surveyed {
  info: SiteInfo
  terrain: Pick<Terrain, 'heightAt'>
}

/** Why something cannot be done at a place, or nothing. */
export function unfit(place: Surveyed, doing: Doing): string {
  if (isCraft(doing)) return grounded(place, doing)
  if (doing === 'surf') return rideable(place.info) ? '' : 'There are no waves to ride here.'
  return doing === 'tube' && !place.info.river ? 'There is no river here to float down.' : ''
}

/** What only some places offer, among them a boat to drive. */
export const specials = (place: Surveyed): string[] => [
  ...(['surf', ...CRAFTS, 'tube'] as const).filter((d) => !unfit(place, d)),
  ...(place.info.moorings?.length ? ['boat'] : []),
]

const day = (info: SiteInfo, sea: number) => [info.sea, ...(info.otherSeas ?? [])][sea]
/** The day to surf on: the one chosen, or else the first with waves. */
export const surfDay = (info: SiteInfo, sea: number): number => (day(info, sea)?.break ? sea : Math.max(0, [info.sea, ...(info.otherSeas ?? [])].findIndex((d) => d.break)))

/** The ways to begin, and what speaks against each of them. */
export function starts(info: SiteInfo, doing: Doing, sea: number, shallow: boolean): { id: Start; name: string; why: string }[] {
  const own = isCraft(doing) || doing === 'surf' || doing === 'tube'
  const deep = 'Turn off “Avoid deep water” in Settings first.'
  return [
    { id: 'shore', name: 'Walk in', why: doing === 'surf' && shallow ? DEEP_SURF : '' },
    {
      id: 'afloat', name: doing === 'surf' ? 'At the break' : doing === 'tube' ? 'In the tube' : isCraft(doing) ? 'On the water' : 'In the water',
      why: doing !== 'surf' ? '' : !day(info, sea)?.break ? 'The water is flat on this day. Choose one with waves.' : shallow ? DEEP_SURF : '',
    },
    ...(info.moorings?.length ? [{ id: 'boat' as const, name: 'Aboard the boat', why: own ? `${doing === 'surf' ? 'Surfboards' : doing === 'tube' ? 'Tubes' : 'Kayaks, boards and dinghies'} wait on the shore.` : shallow ? `The boat lies in deep water. ${deep}` : '' }] : []),
  ]
}

/** Where to begin from, for an entry and a start that may not go together. */
export const entryFor = (info: SiteInfo, entry: string, start: Start): Entry => {
  const chosen = info.entries.find((e) => e.id === entry) ?? info.entries[0]!
  if (!chosen.aboard === (start !== 'boat')) return chosen
  return info.entries.find((e) => !!e.aboard === (start === 'boat')) ?? chosen
}
