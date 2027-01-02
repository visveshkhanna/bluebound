import { isCraft } from '../sim/craft'
import { airAt, watersOf } from '../site/waters'
import { logDive, newDive, paced, type DiveData } from '../sim/scuba'
import type { Activity, Gear } from '../sim/types'
import { Breath } from '../view/breath'
import { nextBuoy } from './progress'
import { activities, kitted } from './activities'
import { adopt } from './moment'
import { trial } from './trial'
import type { CreateFeature } from './game'
import { icy } from '../site/sealife'

const log = newDive()
export const diveData: Readonly<DiveData> = log

export function equipped(gear: Gear, activity: Activity, tourSuit = false): Gear {
  const worn = { ...gear }
  if (tourSuit && (activity === 'scuba' || activity === 'snorkel') && gear.suit !== 'dry') worn.suit = 'full'
  if (activity !== 'surf') delete worn.board
  if (activity !== 'scuba') delete worn.tank
  if (isCraft(activity)) {
    for (const slot of ['scooter', 'mask', 'fins', 'belt'] as const) delete worn[slot]
    return worn
  }
  if (activity === 'snorkel') {
    worn.mask = 'snorkel'
    worn.fins ??= 'short-fins'
  } else if (activity === 'scuba') {
    worn.mask = 'mask'
    worn.tank = 'tank'
    worn.fins ??= 'short-fins'
  } else if (activity === 'surf') {
    delete worn.scooter
    delete worn.mask
    delete worn.fins
    delete worn.belt
    worn.board ??= 'softtop'
  }
  return worn
}

/** Share of a cylinder that a slow way up takes from this depth, with the seconds still to stop for, and a little to spare. */
export const enoughToRise = (depth: number, stop: number) => ((depth / 9) * 30 * (1 + depth / 20) + (stop / 60) * 38 + 60) / 2400

export const dive: CreateFeature = (game) => {
  const { settings } = game
  const breath = new Breath(game.stage, game.events)
  game.stage.add(breath)
  const { style } = game.stage.renderer.domElement
  if (!style.filter) style.filter = 'var(--dive-filter, none)'
  const air = airAt(watersOf(game.site.info))
  let blurred = false
  let previous: Activity | undefined
  let racing = false
  let borrowed = false
  let selected: Gear = {}
  function dress(activity: Activity) {
    const { swimmer, profile: { gear } } = game
    swimmer.activity = activity
    const loan = !!game.tourSuit || (borrowed && swimmer.mode !== 'walk' && previous === activity)
    if (borrowed === loan && racing === !!nextBuoy() && selected.scooter === gear.scooter && previous === activity && selected.mask === gear.mask && selected.fins === gear.fins &&
      selected.suit === gear.suit && selected.tank === gear.tank && selected.wrist === gear.wrist &&
      selected.knife === gear.knife && selected.belt === gear.belt && selected.board === gear.board) return
    selected = { ...gear }
    previous = activity
    borrowed = loan
    swimmer.gear = equipped(gear, activity, loan)
    // Nobody is let near this water in less, and what they own stays as it was.
    if (icy(game.site.info)) swimmer.gear.suit = 'dry'
    racing = !!nextBuoy()
    if (racing) delete swimmer.gear.scooter
  }

  return {
    name: 'dive',
    keep: () => ({ ...log }),
    resume(kept) {
      adopt(log, kept)
      const { swimmer: s } = game
      previous = undefined
      dress(s.activity)
      if (s.activity !== 'scuba' || s.mode !== 'underwater') return
      const need = enoughToRise(log.depth, log.safetyStop)
      const short = log.tank < need && settings.demand > 1
      log.tank = Math.max(log.tank, need)
      if (s.vitals) s.vitals.tank = log.tank
      if (short) return 'Your cylinder was nearly empty, and has enough again for a slow way up.'
    },
    arrive() {
      Object.assign(log, newDive())
      borrowed = false
      previous = undefined
      breath.reset()
      dress(game.choices.activity)
    },
    frame() {
      const { cameras, settings, swimmer, stage } = game
      const { x, y, z } = cameras.camera.position
      const blur = settings.demand >= 3 && !swimmer.gear?.mask && game.mode === 'play' &&
        !game.flying && cameras.insideHead && y < stage.waterAt(x, z)
      if (blurred === blur) return
      blurred = blur
      if (blurred) style.setProperty('--dive-filter', 'blur(1.25px)')
      else style.removeProperty('--dive-filter')
    },
    action(action) {
      if (action === 'stroke' && game.swimmer.activity === 'scuba') {
        game.controls.stroke = game.controls.stroke === 'freestyle' ? 'breaststroke' : 'freestyle'
        game.hud.say(game.controls.stroke === 'freestyle' ? 'Flutter kick' : 'Frog kick')
        return true
      }
      if (action !== 'activity') return false
      const tied = kitted(game)
      if (tied) {
        game.hud.say(tied, 3)
        return true
      }
      const index = activities.findIndex(a => a.id === game.controls.activity)
      for (let i = 1; i <= activities.length; i++) {
        const next = activities[(index + i) % activities.length]!
        // Those are taken from the beach, and not swum into.
        if (isCraft(next.id) || !next.allowed(game)) continue
        game.controls.activity = game.choices.activity = next.id
        dress(next.id)
        game.hud.say(next.name)
        break
      }
      return true
    },
    intent(mine) {
      dress(mine.activity)
      if (mine.activity === 'scuba' && game.swimmer.passage?.phase === 'helm') {
        return { ...mine, pitch: 0, dive: false, vertical: Math.max(0, mine.vertical) }
      }
      return mine
    },
    tick() {
      const { swimmer: s, world, environment, settings, hud } = game
      if (game.mode === 'menu') dress(game.choices.activity)
      else if (game.flying) {
        dress(game.controls.activity)
        return
      }
      if (s.powered && !s.charge) hud.say('Scooter empty. Recharge on shore or aboard the boat.', 5)
      const scuba = s.activity === 'scuba'
      const { x, z } = s.position
      const before = log.tank
      const warned = log.tooFast
      const stop = log.safetyStop
      const left = log.noStop
      const water = environment.sea.height(x, z, world.time, environment.terrain.heightAt(x, z))
      if (scuba || log.bottomTime || s.mode !== 'underwater') logDive(log, s, water, settings.demand === 1 || !trial.limits, settings.demand, air)
      if (game.led) paced(log)
      if (trial.empty && scuba && s.mode === 'underwater' && settings.demand > 1 && trial.limits) {
        log.tank = 0
        trial.empty = false
      }
      if (s.vitals) {
        s.vitals.tank = scuba ? log.tank : undefined
        s.vitals.narcosis = log.narcosis
        if (log.ill && !trial.god && !s.vitals.out) s.vitals.resting = true
      }
      if (!scuba || game.mode !== 'play' || settings.demand === 1 || !trial.limits) return
      if (left > 0 && !log.noStop) hud.say('No-stop limit exceeded. End the dive and get help on shore.', 6, true)
      else if (log.tooFast && !warned) hud.say('Rising too fast. Ease off and hover')
      else if (before > 0 && !log.tank) hud.say('Tank empty. Return to the surface')
      else if (before > 0.2 && log.tank <= 0.2) hud.say('Low air. Begin your ascent')
      else if (left > 180 && log.noStop <= 180) hud.say('Less than three minutes left at this depth. Start up')
      else if (stop === 180 && log.safetyStop < 180 && log.safetyStop > 0) hud.say('Safety stop. Hover between 3 and 6 m')
      else if (stop > 0 && !log.safetyStop && log.depth > 0) hud.say('Safety stop complete')
    },
  }
}
