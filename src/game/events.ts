import type { CraftKind } from '../sim/craft'
import type { Activity, Vec3 } from '../sim/types'

export interface Happenings {
  /** An animal was looked at well enough to recognise. */
  seen: { species: string; first: boolean; away?: number }
  /** An animal began to take an interest in the player, or lost it. */
  noticed: { creature: string; species: string; mood: 'curious' | 'warn' | 'stalk' | 'charge' | 'gone' }
  /** An animal bit or struck a swimmer. `harm` is a share of full health. */
  struck: { swimmer: string; creature?: string; by: string; harm: number; at: Vec3 }
  /** The player pushed an animal off. */
  defended: { creature: string; species: string }
  blackout: { by: string }
  rescued: { by: 'lifeguard' | 'friend' | 'boat' }
  regulator: { at: Vec3; phase: 'in' | 'out' | 'clear'; swimmer: string }
  /** A sound that someone nearby makes, for others to hear. */
  cry: { kind: 'whistle' | 'shout' | 'laugh' | 'hoot'; at: Vec3 }
  submerged: Record<string, never>
  /** Back at the surface after a dive. */
  surfaced: { seconds: number; depth: number; activity: string }
  photo: { species: string[]; blob: Blob; depth?: number; activity?: Activity; at?: number }
  ride: { seconds: number; metres: number; topSpeed: number; waveHeight: number }
  /** Something done with a kayak, a board or a dinghy, and how a trip on one goes. */
  craft: { what: 'launched' | 'landed' | 'anchored' | 'left' | 'fell' | 'tacked' | 'gybed'; kind: CraftKind }
  /** Something that only a place among the ice offers. */
  polar: { what: 'watched' | 'gaveWay' | 'visited' | 'sealwatch' | 'calved' | 'warmed' }
  trip: { kind: CraftKind; metres: number; speed: number; standing: number }
  /** A long float down a river in a tube. */
  floated: { metres: number }
  race: { id: string; seconds: number; finished: boolean }
  goal: { id: string; name: string }
  unlocked: { id: string; name: string }
  skill: { id: string; level: number }
}

type Listener<K extends keyof Happenings> = (what: Happenings[K]) => void

export class Events {
  private readonly listeners: { [K in keyof Happenings]?: Set<Listener<K>> } = {}

  /** Returns a function that stops listening. */
  on<K extends keyof Happenings>(name: K, listener: Listener<K>): () => void {
    const all = ((this.listeners[name] as Set<Listener<K>> | undefined) ??= new Set<Listener<K>>() as never) as Set<Listener<K>>
    all.add(listener)
    return () => all.delete(listener)
  }

  send<K extends keyof Happenings>(name: K, what: Happenings[K]): void {
    for (const listener of (this.listeners[name] as Set<Listener<K>> | undefined) ?? []) listener(what)
  }
}
