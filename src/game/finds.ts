import type { SiteInfo } from '../site/site'
import type { Profile } from './profile'

export interface Find {
  name: string
  site: string
  at: number
  kind: 'bag' | 'clean' | 'kept' | 'look' | 'lost' | 'returned' | 'sound' | 'help'
  audio?: string
}

export const labels = {
  bag: 'In the mesh bag', clean: 'Handed in', kept: 'Collected', look: 'Left in place',
  lost: 'Looking for its owner', returned: 'Returned', sound: 'Listen', help: 'Rescued',
}

export function remember(profile: Profile, key: string, find: Find) {
  const shelf = profile.finds ??= {}
  shelf[key] = find
}

export function counts(profile: Profile) {
  const notes = Object.values(profile.finds ?? {})
  const has = (kind: Find['kind']) => notes.some(n => n.kind === kind)
  const sources = new Set(notes.filter(n => n.kind === 'sound').map(n => n.name))
  const objects = notes.filter(n => ['kept', 'look', 'lost', 'returned'].includes(n.kind))
  return { has, sources: sources.size, finds: objects.length + sources.size }
}

export function leaveBehind({ keepsakes }: Pick<SiteInfo, 'keepsakes'>, name: string) {
  if (name === 'Living coral') return 'Coral is a living colony. Leave it to grow.'
  if (name === 'Old bottle') return 'It may be part of a wreck. Leave it where it lies.'
  if (name === 'Empty shell' && !keepsakes?.includes(name)) return 'Leave shells here. A hermit crab may need this one.'
  if (name === 'Sea glass' && !keepsakes?.includes(name)) return 'Leave the shore as you found it in this protected area.'
  return ''
}
