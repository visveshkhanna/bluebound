import { PLACES, type Place } from '../places'
import { surveys } from '../index'
import type { Point } from './world'

/** A coast that somebody asked for, which the game makes up from open maps. Plain data, kept with the player's progress. */
export interface Scene extends Point {
  id: string
  /** What was asked for. */
  name: string
  region: string
  /** Known once it was built. */
  body?: 'sea' | 'lake'
  /** What can be done there that cannot be done everywhere, once that is known. */
  does?: readonly string[]
}

const PATTERN = /^near_(-?\d{1,2}\.\d{3})_(-?\d{1,3}\.\d{3})$/

/** The same coordinates always give the same id, and so the same place. About a hundred metres are told apart. */
export const sceneId = ({ latitude, longitude }: Point) => `near_${(latitude + 0).toFixed(3)}_${(longitude + 0).toFixed(3)}`.replaceAll('-0.000', '0.000')

export function pointOf(id: string): Point | undefined {
  const found = PATTERN.exec(id)
  if (!found) return
  const point = { latitude: Number(found[1]), longitude: Number(found[2]) }
  return Math.abs(point.latitude) <= 85 && Math.abs(point.longitude) <= 180 && sceneId(point) === id ? point : undefined
}

export const isScene = (id: unknown): id is string => typeof id === 'string' && !!pointOf(id)

export const coordinates = ({ latitude, longitude }: Point) =>
  `${Math.abs(latitude).toFixed(2)}° ${latitude < 0 ? 'S' : 'N'}, ${Math.abs(longitude).toFixed(2)}° ${longitude < 0 ? 'W' : 'E'}`

const known = new Map<string, Scene>()

export const learn = (...scenes: readonly Scene[]) => {
  for (const s of scenes) known.set(s.id, s)
}

export const scenes = (): Scene[] => [...known.values()]

/** A scene by its id, under the name it was last asked for by, or under its coordinates. */
export function sceneOf(id: string): Scene | undefined {
  const point = pointOf(id)
  if (!point) return
  return known.get(id) ?? { ...point, id, name: coordinates(point), region: 'Somewhere by the sea' }
}

/** How a scene is shown among the places. */
export const asPlace = ({ id, name, region, body, does }: Scene): Place => ({
  id, name, region, approximate: true, ...(body === 'lake' && { body }), ...(does && { does }),
  line: 'The coastline, hills and climate are real. The details near the shore are invented.',
})

/** A place by its id, surveyed or made on request. */
export function placeBy(id: string): Place | undefined {
  const found = PLACES.find((p) => p.id === id)
  const scene = found ? undefined : sceneOf(id)
  return found ?? (scene && asPlace(scene))
}

/** Every surveyed place, and then the scenes that the player has been to or starred. */
export const everywhere = (): Place[] => [...PLACES, ...scenes().map(asPlace)]

export const pointFor = (id: string): Point => surveys[id] ?? pointOf(id)!

/** The place an address asks for, if there is one by that name. A scene carries its name along. */
export function placeIn(search: string): { place?: Place; unknown?: string } {
  const query = new URLSearchParams(search)
  const id = query.get('site')?.trim()
  if (!id) return {}
  const point = pointOf(id.toLowerCase())
  const named = point && readScene({ id: id.toLowerCase(), name: query.get('name'), region: query.get('region') })
  if (named && !known.has(named.id)) learn(named)
  const place = placeBy(id.toLowerCase())
  return place ? { place } : { unknown: id.slice(0, 40) }
}

const text = (v: unknown, most: number): v is string => typeof v === 'string' && !!v.trim() && v.length <= most

export function readScene(v: unknown): Scene | undefined {
  if (!v || typeof v !== 'object') return
  const { id, name, region, body, does } = v as Record<string, unknown>
  const point = typeof id === 'string' ? pointOf(id) : undefined
  return point && text(name, 80) && text(region, 120) ? { ...point, id: id as string, name, region, ...((body === 'sea' || body === 'lake') && { body }), ...(Array.isArray(does) && does.length < 9 && does.every((d) => text(d, 20)) && { does }) } : undefined
}
