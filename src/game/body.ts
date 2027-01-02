import { dropCraft } from '../sim/craft'
import { ripAt } from '../sim/currents'
import { entryOf } from '../ui/traits'
import { adopt } from './moment'
import { drift, exposure, hazards, jellies } from '../sim/hazards'
import { layer } from '../sim/step'
import { TICK, type Activity, type Swimmer, type Vitals } from '../sim/types'
import { abilities, breathe, fresh, injure, practice, revive } from '../sim/vitals'
import { Senses } from '../view/senses'
import type { Feature, Game } from './game'
import { gearEffects } from './gear'
import type { Skill } from './profile'
import { airAt, WORDS, warmthAt, watersOf } from '../site/waters'
import { trial } from './trial'

/** Harm up to this is a shove and not a bite. */
const NUDGE = 0.05

/** Metres further that somebody is brought for the sake of a beach with a lifeguard on it. */
const WATCHED = 400

/** The beach that a swimmer who blacked out is brought to: the nearest, or one not much further that is `guarded`. */
export function ashore<T extends { id: string; x: number; z: number }>(entries: readonly T[], from: { x: number; z: number }, guarded?: string): T {
  const way = (e: T) => Math.hypot(e.x - from.x, e.z - from.z) - (e.id === guarded ? WATCHED : 0)
  return entries.reduce((a, b) => (way(b) < way(a) ? b : a))
}

/** Gives someone who stopped in the middle of trouble a way out of it, and says so. */
export function fairStart(s: Pick<Swimmer, 'mode' | 'activity' | 'passage' | 'position'>, v: Vitals, depth: number, time: number, hunter?: string, roofed = false): string | undefined {
  const words: string[] = []
  if (hunter || (v.hurt && time - v.hurt.at < 20)) {
    v.hurt = v.bled = undefined
    v.health = Math.max(0.7, v.health)
    words.push(hunter ? `The ${hunter.toLowerCase()} has gone.` : 'You have got over the knock.')
  }
  v.health = Math.max(0.35, v.health)
  if (s.mode === 'underwater' && !s.passage && !(s.activity === 'scuba' && (v.tank ?? 0) > 0)) {
    const need = 10 + depth * 1.6
    if (roofed && v.air < v.airFull / 2) {
      v.air = v.airFull
      words.push('You were short of breath, and have a full one again for the way out.')
    } else if (v.air < Math.min(need, v.airFull)) {
      v.air = Math.min(need, v.airFull)
      // From further down even a full breath might not be enough.
      if (need > v.airFull && !roofed) s.position.y += depth - Math.max(1, (v.airFull - 10) / 1.6)
      words.push('You were nearly out of breath, and have enough again for the way up.')
    }
  } else if (v.air < v.airFull * 0.4) v.air = v.airFull * 0.4
  return words.join(' ') || undefined
}

interface Dive {
  since: number
  depth: number
  activity: Activity
  calm: number
  held: number
  warned: boolean
}

export function body(game: Game): Feature {
  const { site, environment, events, settings, hud, controls } = game
  const { sea } = environment
  const visitors = jellies(site.info, Date.now() / 86400000)
  const none: typeof visitors = []
  const senses = new Senses(game.stage, sea, visitors)
  const waters = watersOf(site.info)
  const air = airAt(waters)
  let danger = exposure()
  let dive: Dive | undefined
  let waking = -Infinity
  let urged = false
  let rest = 0
  const work = { fast: false, treading: false, against: 0, depth: 0 }
  const flow = { x: 0, z: 0 }
  const water = { running: false, shoreBreak: site.info.shoreBreak, body: waters.body, warmth: waters.warmth.top, sea, floor: 0, surface: 0, broken: 0, flow, jellies: visitors }

  events.on('struck', ({ swimmer, harm, at, by }) => {
    const v = game.swimmer.vitals
    if (trial.god || swimmer !== game.me || !v || v.out || settings.demand < 3 || harm <= 0) return
    injure(v, harm, by, game.world.time, settings.demand, harm > NUDGE)
    senses.hit(at, game.world.time)
    if (!v.out) hud.say(harm > NUDGE ? 'You’ve been bitten, and blood draws them back. Make for the shore or a boat.' : 'It bumped you to find out what you are. Face it and back away.', harm > NUDGE ? 7 : 4, true)
  })

  function train(id: Skill, seconds: number) {
    const { skills } = game.profile
    const last = skills[id]
    const level = skills[id] = practice(last, seconds)
    if (Math.floor(last * 100) < Math.floor(level * 100)) events.send('skill', { id, level })
  }

  function logDive(v: Vitals, time: number) {
    const s = game.swimmer
    if (s.mode === 'underwater' && !s.passage) {
      if (!dive) {
        dive = { since: time, activity: s.activity, depth: 0, calm: 0, held: 0, warned: false }
        events.send('submerged', {})
      }
      if (s.activity === 'scuba') dive.activity = 'scuba'
      dive.depth = Math.max(dive.depth, work.depth)
      if (s.activity !== 'scuba' || (!v.tank && !v.sharing)) {
        dive.held += TICK
        dive.calm += TICK * (1 - s.effort)
      }
      if (!dive.warned && s.activity !== 'scuba' && work.depth > s.abilities.maxDepth * 0.9) {
        dive.warned = true
        hud.say('At your depth limit. Ease back up.', 3, true)
      }
      if (!urged && v.air < v.airFull * 0.38) {
        urged = true
        hud.say('You need a breath. Head up for air.', 3, true)
      }
    } else if (dive) {
      const { since, depth, activity, calm, held } = dive
      const seconds = time - since
      dive = undefined
      if (seconds >= 2) {
        train('breath', held)
        train('calm', calm)
        train('depth', Math.min(seconds, 3 * depth))
      }
      events.send('surfaced', { seconds, depth, activity })
    }
    if (v.air > v.airFull * 0.55) urged = false
  }

  function rescue(v: Vitals, time: number, ill = false) {
    const s = game.swimmer
    const { x, z } = s.position
    const beach = ashore(site.info.entries, { x, z }, game.company?.crowd?.entry.id)
    const friend = game.company?.buddy?.away === false
    revive(v)
    delete v.flooded
    v.sharing = false
    v.resting = true
    rest = ill ? 12 : 5
    if (game.human) game.human.manner = { act: 'supine', seed: 0 }
    danger = exposure()
    waking = time
    urged = false
    s.ride = undefined
    dropCraft(game.world, s)
    s.pitch = s.effort = s.immersion = 0
    controls.pitch = -0.55
    controls.yaw = s.yaw = Math.atan2(beach.x - beach.facing[0], beach.z - beach.facing[1])
    game.drop(beach.x, beach.z)
    events.send('rescued', { by: friend ? 'friend' : 'lifeguard' })
    const shore = WORDS[waters.body].shore
    hud.say(ill ? 'You feel ill after that ascent. Rest on shore with help.' :
      friend ? 'Your buddy helped bring you ashore. Take a moment to breathe.' : `You’re safe on the ${shore}. ${site.info.polar ? 'The ship’s boat crew saw you and brought you in.' : 'Take a moment to breathe.'}`, rest, true)
  }

  /** What is after the swimmer, if anything. */
  function hunter(): string | undefined {
    for (const id in game.world.creatures) {
      const { target, mood, species } = game.world.creatures[id]!
      if (target === game.me && (mood === 'stalk' || mood === 'charge' || mood === 'bite')) return species
    }
  }

  return {
    name: 'body',
    keep: () => ({ cold: danger.cold, hunter: hunter(), dive: dive && { ...dive, since: game.world.time - dive.since } }),
    resume(kept) {
      const { cold, hunter, dive: under } = (kept ?? {}) as { cold?: unknown; hunter?: unknown; dive?: unknown }
      const s = game.swimmer
      const v = s.vitals!
      const { time } = game.world
      danger.cold = adopt({ cold: 0 }, { cold }).cold
      if (under && s.mode === 'underwater' && !s.passage) {
        const since = adopt({ since: 0 }, under).since
        dive = { ...adopt({ since: 0, activity: s.activity, depth: 0, calm: 0, held: 0, warned: false }, under), since: time - since }
      }
      if (v.out || v.resting) {
        const ashoreNow = !!v.resting && !v.out
        dive = undefined
        revive(v)
        v.resting = v.sharing = false
        delete v.flooded
        if (ashoreNow) return
        const beach = ashore(site.info.entries, s.position)
        s.passage = undefined
        dropCraft(game.world, s)
        s.pitch = s.effort = s.immersion = 0
        controls.yaw = s.yaw = Math.atan2(beach.x - beach.facing[0], beach.z - beach.facing[1])
        controls.pitch = -0.08
        game.drop(beach.x, beach.z)
        return `You had blacked out. You start rested on the ${WORDS[waters.body].shore}.`
      }
      return fairStart(s, v, sea.level - s.position.y, time, typeof hunter === 'string' ? entryOf(hunter)?.name ?? hunter : undefined, (layer(environment, s.position).terrain.roofAt?.(s.position.x, s.position.z) ?? Infinity) < Infinity)
    },
    arrive() {
      const s = game.swimmer
      s.gear ??= game.profile.gear
      const v = s.vitals ??= fresh()
      abilities(s, v, game.profile.skills, gearEffects(s.gear), settings.demand, 0, air)
      sea.rip = ripAt(site.info, sea.field.swells[0].amplitude)
      dive = undefined
      danger = exposure()
      waking = -Infinity
      urged = false
      senses.reset()
    },
    intent(input) {
      if (game.swimmer.vitals?.out || game.world.time < waking + rest || game.world.time < danger.tumble) {
        return { ...input, forward: 0, strafe: 0, vertical: 0, fast: false, board: false, dive: false }
      }
      work.fast = input.fast
      work.treading = game.swimmer.mode === 'surface' && input.vertical > 0.5 && !input.forward && !input.strafe
      return input
    },
    tick() {
      const { time } = game.world
      water.jellies = settings.calmAnimals ? none : visitors
      drift(water.jellies, environment, time)
      if (game.mode !== 'play' || game.flying) {
        dive = undefined
        urged = false
        return
      }
      const s = game.swimmer
      const v = s.vitals!
      const { demand } = settings
      if (v.resting) {
        if (waking === -Infinity) {
          if (dive) logDive(v, time)
          rescue(v, time, true)
          return
        }
        const elapsed = time - waking
        if (game.human && elapsed >= 2 && game.human.manner) {
          if (elapsed < rest - 2) game.human.manner.act = 'back'
          else game.human.manner = undefined
        }
        if (elapsed >= rest) {
          v.resting = false
          waking = -Infinity
        }
      }
      if (v.out && demand > 1 && !trial.god) {
        if (time - v.out.at >= 1.8) rescue(v, time)
        return
      }

      const { x, y, z } = s.position
      water.floor = layer(environment, s.position).terrain.heightAt(x, z)
      water.surface = sea.height(x, z, time, water.floor)
      water.running = work.fast && s.effort > 0.25
      water.broken = game.stage.ground.brokenAt(x, z)
      sea.flow(x, y, z, time, water.floor, flow)
      work.against = Math.max(0, flow.x * Math.sin(s.yaw) + flow.z * Math.cos(s.yaw))
      work.depth = Math.max(0, water.surface - y)
      water.warmth = warmthAt(waters, work.depth, (game.herd.season?.temperature ?? 0) * (sea.river?.brownAt(x, z, y) ?? 1))
      const kit = gearEffects(s.gear)
      abilities(s, v, game.profile.skills, kit, demand, work.depth, air)
      const warning = hazards(danger, s, v, kit, demand, time, water)
      if (warning) hud.say(warning, 3, true)
      breathe(s, v, game.profile.skills, kit, demand, time, work)
      if (!trial.limits) {
        v.air = v.airFull
        v.stamina = 1
        if (v.out?.by === 'breath') v.out = undefined
      }
      if (trial.god) {
        v.health = 1
        v.out = v.hurt = v.bled = undefined
      }
      if (v.out) {
        dive = undefined
        events.send('blackout', { by: v.out.by })
        return
      }
      logDive(v, time)
      if (!s.passage && !s.powered && s.effort > 0.1) {
        const swimming = s.mode === 'surface' || s.mode === 'underwater'
        if (swimming || work.fast) train('stamina', s.effort * TICK)
        if (swimming && !s.ride) train('swimming', s.effort * TICK)
      }
      if (s.ride?.phase === 'stand') train('surfing', TICK)
      if (s.crew?.phase === 'ride' && s.effort > 0.1) train(s.crew.kind === 'sail' ? 'sailing' : 'paddling', TICK)
    },
    frame(dt, time) {
      senses.calm(settings.calmAnimals)
      senses.frame(game.swimmer, dt, time, waking, settings.reducedMotion, game.mode === 'play' && !game.flying)
    },
  }
}
