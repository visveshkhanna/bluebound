import type { Profile } from './profile'
import type { Gear } from '../sim/types'

export interface GearEffects {
  /** Multipliers on swim speed and exertion. */
  speed: number
  effort: number
  /** Share of cold kept out. */
  warmth: number
  /** Extra metres of comfortable depth, and kilograms of ballast. */
  depth: number
  weight: number
}

export interface GearItem {
  id: string
  slot: keyof Gear
  name: string
  description: string
  effects: Partial<GearEffects>
  /** Goal id. Everything else is available from the start. */
  unlock?: string
}

export const gearList: readonly GearItem[] = [
  { id: 'mask', slot: 'mask', name: 'Dive mask', description: 'See clearly under water.', effects: {} },
  { id: 'snorkel', slot: 'mask', name: 'Mask and snorkel', description: 'Look down through clear glass and breathe at the surface.', effects: {} },
  { id: 'short-fins', slot: 'fins', name: 'Short fins', description: 'Turn easily and swim faster with each kick.', effects: { speed: 1.14, effort: 0.92 } },
  { id: 'long-fins', slot: 'fins', name: 'Freediving fins', description: 'Cover more ground with long, economical kicks.', effects: { speed: 1.28, effort: 0.86 }, unlock: 'first' },
  { id: 'shorty', slot: 'suit', name: 'Shorty', description: 'Keep your core warm and your forearms and calves free.', effects: { warmth: 0.4 } },
  { id: 'full', slot: 'suit', name: 'Full wetsuit', description: 'Stay warm on longer dives in cold water.', effects: { warmth: 0.85 }, unlock: 'distance' },
  { id: 'dry', slot: 'suit', name: 'Dry suit', description: 'A sealed suit over warm layers, with a hood and gloves, for water near freezing. Worn by everyone among the ice.', effects: { warmth: 0.96, speed: 0.95, effort: 1.05 } },
  { id: 'tank', slot: 'tank', name: 'Scuba set', description: 'Breathe from a cylinder and adjust buoyancy with the jacket in scuba mode.', effects: { speed: 0.64, effort: 1.12 } },
  { id: 'knife', slot: 'knife', name: 'Dive knife', description: 'Cut free of a snag with the equalise key, even while moving.', effects: {} },
  { id: 'belt', slot: 'belt', name: 'Weight belt', description: 'Counter buoyancy to ease your descent.', effects: { weight: 2, depth: 2 } },
  { id: 'computer', slot: 'wrist', name: 'Dive computer', description: 'Track depth, time and ascent on your wrist.', effects: {} },
  { id: 'scooter', slot: 'scooter', name: 'Sea scooter', unlock: 'distance', effects: {},
    description: 'Use the sprint control while swimming forward. Three minutes of power. Recharges on land or aboard. Stowed in races.' },
  { id: 'softtop', slot: 'board', name: 'Soft-top 9′0″', description: 'A wide, forgiving board for learning to stand.', effects: {} },
  { id: 'longboard', slot: 'board', name: 'Longboard 9′6″', description: 'Glide on smaller waves.', effects: {} },
  { id: 'shortboard', slot: 'board', name: 'Shortboard 6′1″', description: 'Turn quickly in a steep pocket.', effects: {} },
  { id: 'gun', slot: 'board', name: 'Big-wave gun 10′0″', description: 'Hold a steady line on big faces.', effects: {}, unlock: 'ride' },
  { id: 'bodyboard', slot: 'board', name: 'Bodyboard', description: 'Ride prone, close to the water.', effects: {} },
]

export function owns(profile: Profile, item: { id: string; unlock?: string | undefined }): boolean {
  return !item.unlock || profile.unlocked.includes(item.id) || profile.goals[item.unlock]?.progress === 1
}

export function gearEffects(gear?: Gear): GearEffects {
  const result = { speed: 1, effort: 1, warmth: 0, depth: 0, weight: 0 }
  if (gear) for (const item of gearList) {
    if (gear[item.slot] !== item.id) continue
    const e = item.effects
    result.speed *= e.speed ?? 1
    result.effort *= e.effort ?? 1
    result.warmth += e.warmth ?? 0
    result.depth += e.depth ?? 0
    result.weight += e.weight ?? 0
  }
  return result
}
