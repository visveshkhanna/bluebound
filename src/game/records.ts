import { TICK, type Swimmer } from '../sim/types'
import type { Dive, Profile } from './profile'
import type { Happenings } from './events'

export function best(p: Profile, key: string, value: number, site: string, at: number): boolean {
  const was = p.records[key]
  if (value <= 0 || (was && (key.startsWith('race/') ? value >= was.value : value <= was.value))) return false
  p.records[key] = { value, at, site }
  return true
}

export function logDive(p: Profile, d: Dive) {
  const log = p.dives ??= []
  log.unshift(d)
  if (log.length > 100) log.pop()
  p.totals.dives = (p.totals.dives ?? 0) + 1
  best(p, 'depth', d.depth, d.site, d.at)
  best(p, 'duration', d.seconds, d.site, d.at)
  if (d.activity !== 'scuba') best(p, 'breath', d.seconds, d.site, d.at)
  if (d.activity === 'freedive') best(p, 'freedive', d.depth, d.site, d.at)
}

export function logRide(p: Profile, ride: Happenings['ride'], site: string, at: number) {
  p.totals.rides = (p.totals.rides ?? 0) + 1
  best(p, 'ride', ride.seconds, site, at)
  best(p, 'rideMetres', ride.metres, site, at)
}

/** Keeps the longest trips and the best speed under paddle and sail. */
export function logTrip(p: Profile, { kind, metres, speed, standing }: Happenings['trip'], site: string, at: number) {
  const sails = kind === 'sail'
  best(p, sails ? 'sail' : 'paddle', metres, site, at)
  best(p, sails ? 'sailSpeed' : 'paddleSpeed', speed, site, at)
  best(p, 'stand', standing, site, at)
}

export function swimming(s: Swimmer) {
  return !s.passage && !s.ride && !s.crew && !s.vitals?.out && (s.mode === 'surface' || s.mode === 'underwater')
}

export class Swim {
  private x = NaN
  private z = NaN
  private distance = 0
  private rest = 0

  reset() {
    this.distance = this.rest = 0
    this.x = NaN
  }

  tick(s: Swimmer, totals: Profile['totals']) {
    if (s.passage || s.vitals?.out || s.mode === 'walk') {
      this.reset()
      return 0
    }
    totals.water = (totals.water ?? 0) + TICK
    const { x, z } = s.position
    const delta = Math.hypot(x - this.x, z - this.z)
    this.x = x
    this.z = z
    if (s.powered || !swimming(s) || delta > 0.5) this.distance = 0
    else if (s.effort > 0.15 && delta > 0.001) {
      this.rest = 0
      this.distance += delta
      totals.metres = (totals.metres ?? 0) + delta
    } else if ((this.rest += TICK) > 1) this.distance = 0
    return this.distance
  }
}

export function duration(seconds: number) {
  const s = Math.floor(seconds)
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
    .slice(s >= 3600 ? 0 : 1).map(n => String(n).padStart(2, '0')).join(':')
}
