import { ripAt } from '../sim/currents'
import { drift, exposure, hazards, jellies } from '../sim/hazards'
import { TICK, type Activity, type Vitals } from '../sim/types'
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

interface Dive {
  since: number
  depth: number
  activity: Activity
  calm: number
  held: number
  ears: boolean
}

export function body(game: Game): Feature {
  const { site, environment, events, settings, hud, controls } = game
  const { sea, terrain } = environment
  const visitors = jellies(site.info.id, Date.now() / 86400000)
  const senses = new Senses(game.stage, sea, visitors)
  const waters = watersOf(site.info)
  const air = airAt(waters)
  let danger = exposure()
  let dive: Dive | undefined
  let waking = -Infinity
  let urged = false
  const work = { fast: false, treading: false, against: 0, depth: 0 }
  const flow = { x: 0, z: 0 }
  const water = { site: site.info.id, body: waters.body, warmth: waters.warmth.top, sea, floor: 0, surface: 0, broken: 0, flow, jellies: visitors }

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
        dive = { since: time, activity: s.activity, depth: 0, calm: 0, held: 0, ears: false }
        events.send('submerged', {})
      }
      if (s.activity === 'scuba') dive.activity = 'scuba'
      dive.depth = Math.max(dive.depth, work.depth)
      if (s.activity !== 'scuba' || !v.tank) {
        dive.held += TICK
        dive.calm += TICK * (1 - s.effort)
      }
      if (!dive.ears && work.depth > s.abilities.maxDepth * 0.9) {
        dive.ears = true
        hud.say('Pressure in your ears. Ease back up.', 3, true)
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

  function rescue(v: Vitals, time: number) {
    const s = game.swimmer
    const { x, z } = s.position
    const beach = ashore(site.info.entries, { x, z }, game.company?.crowd?.entry.id)
    revive(v)
    danger = exposure()
    waking = time
    urged = false
    s.ride = undefined
    s.pitch = s.effort = s.immersion = 0
    controls.pitch = -0.08
    controls.yaw = s.yaw = Math.atan2(beach.x - beach.facing[0], beach.z - beach.facing[1])
    game.drop(beach.x, beach.z)
    events.send('rescued', { by: 'lifeguard' })
    hud.say('You’re safe on the ' + WORDS[waters.body].shore + '. Take a moment to breathe.', 5, true)
  }

  return {
    arrive() {
      const s = game.swimmer
      s.gear ??= game.profile.gear
      const v = s.vitals ??= fresh()
      abilities(s, v, game.profile.skills, gearEffects(s.gear), settings.demand, 0, air)
      sea.rip = ripAt(site.info.id, sea.field.swells[0].amplitude)
      dive = undefined
      danger = exposure()
      waking = -Infinity
      urged = false
      senses.reset()
    },
    intent(input) {
      if (game.swimmer.vitals?.out || game.world.time < waking + 0.8 || game.world.time < danger.tumble) {
        return { ...input, forward: 0, strafe: 0, vertical: 0, fast: false, board: false, dive: false }
      }
      work.fast = input.fast
      work.treading = game.swimmer.mode === 'surface' && input.vertical > 0.5 && !input.forward && !input.strafe
      return input
    },
    tick() {
      const { time } = game.world
      drift(visitors, environment, time)
      if (game.mode !== 'play' || game.flying) {
        dive = undefined
        urged = false
        return
      }
      const s = game.swimmer
      const v = s.vitals!
      const { demand } = settings
      if (v.out && demand > 1 && !trial.god) {
        if (time - v.out.at >= 1.8) rescue(v, time)
        return
      }

      const { x, y, z } = s.position
      water.floor = terrain.heightAt(x, z)
      water.surface = sea.height(x, z, time, water.floor)
      water.broken = game.stage.ground.brokenAt(x, z)
      sea.flow(x, y, z, time, water.floor, flow)
      work.against = Math.max(0, flow.x * Math.sin(s.yaw) + flow.z * Math.cos(s.yaw))
      work.depth = Math.max(0, water.surface - y)
      water.warmth = warmthAt(waters, work.depth)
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
    },
    frame(dt, time) {
      senses.frame(game.swimmer, dt, time, waking, settings.reducedMotion, game.mode === 'play' && !game.flying)
    },
  }
}
