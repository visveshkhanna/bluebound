import { nameOf } from '../input/keys'
import { edge } from '../sim/step'
import { floats, sit, slip } from '../sim/tube'
import type { Swimmer } from '../sim/types'
import { lengthIn } from '../ui/units'
import { Tubes, type Stack } from '../view/river/tubes'
import type { Feature, Game } from './game'
import { adopt } from './moment'
import { held } from './travel'
import { distanceTo, offerUse } from './use'

const { hypot, atan2, floor } = Math
/** Metres from the end of the river that one can swim in at which the float is over. */
const END = 32
/** Metres of a good long float. */
const FAR = 300

/** Floating down a river in an inflated ring. */
export function tubing(game: Game): Feature {
  const { environment, events, hud, profile, settings, site, stage } = game
  const river = environment.sea.river
  if (!river) return {}
  const { terrain } = site
  const channel = river.channel(12)
  const top = channel[1]!
  // The river runs on past where one can swim.
  const end = channel.findLast((p) => edge(environment.bounds.water, p.x, p.z).inside) ?? channel.at(-1)!
  /** Where tubes lie, and the nearest water to sit down in from there. */
  const spots = site.info.entries.map((e) => {
    const away = hypot(e.facing[0] - e.x, e.facing[1] - e.z)
    const dx = (e.facing[0] - e.x) / away, dz = (e.facing[1] - e.z) / away
    const at = { x: e.x + 1.9 * dz - 0.5 * dx, y: 0, z: e.z - 1.9 * dx - 0.5 * dz }
    at.y = terrain.heightAt(at.x, at.z)
    let water = { x: e.x, z: e.z }
    for (let d = 0; d < 30; d += 0.5) {
      water = { x: e.x + dx * d, z: e.z + dz * d }
      if (floats(environment, water.x, water.z) && terrain.heightAt(water.x, water.z) < -0.75) break
    }
    return { entry: e, at, water, yaw: atan2(-dx, -dz) }
  })
  const stack: Stack = spots.flatMap(({ at: { x, z } }) => Array.from({ length: 4 }, (_, i): [number, number, number] =>
    [x + (i === 3 ? 1.15 : 0), terrain.heightAt(x + (i === 3 ? 1.15 : 0), z) + (i === 3 ? 0 : i * 0.3), z]))
  const view = new Tubes(stack)
  stage.add(view)
  let last = 0
  let told = false
  let chair = false

  function start(at: { x: number; z: number }, yaw: number) {
    const s = game.swimmer
    game.controls.activity = game.choices.activity = s.activity = 'swim'
    game.drop(at.x, at.z)
    sit(s)
    s.yaw = game.controls.yaw = yaw
    game.controls.pitch = -0.12
    last = 0
    told = false
    const { keys } = settings
    hud.say(`The river does the work. ${nameOf(keys.forward)} paddles with your hands, ${nameOf(keys.dive)} slips out.`, 6)
  }
  game.floatOff = () => {
    const next = channel[3]!
    start(top, atan2(top.x - next.x, top.z - next.z))
    return true
  }
  const busy = () => game.flying ? 'Land the drone first.' : held(game)

  ;(game.outings ??= []).push({
    id: 'tube/' + site.info.id, name: 'Tube down the river',
    state: () => game.swimmer.tube ? 'Leave tube' : profile.totals.tubed ? 'Again' : 'Go',
    story: () => game.swimmer.tube ? 'Slip out of the tube and swim.' : busy() ||
      `Sit in a ring at the landing and let the current carry you past the springs, ${lengthIn(750, settings.units)} or so. There is no hurry, and you can slip out wherever you like.`,
    go() {
      const s = game.swimmer
      if (s.tube) {
        slip(s, environment)
        game.play()
        return
      }
      if (busy()) return
      game.play()
      game.notebook.habitat.stop()
      const next = channel[3]!
      start(top, atan2(top.x - next.x, top.z - next.z))
    },
  })
  offerUse(game, () => {
    const s = game.swimmer
    if (s.tube) {
      const { x, z } = s.position
      if (hypot(x - end.x, z - end.z) > END && x > end.x) return
      return { distance: 0, label: 'Ride the bus back to the landing', use: () => start(top, atan2(top.x - channel[3]!.x, top.z - channel[3]!.z)) }
    }
    if (game.flying || s.crew || s.ride || s.passage || s.vitals?.out || (s.mode !== 'walk' && s.mode !== 'wade')) return
    for (const { at, water, yaw } of spots) {
      const distance = distanceTo(game, at)
      if (distance < 2.3) return { distance, label: 'Sit in a tube', use: () => start(water, yaw) }
    }
  })

  function* people(): Iterable<Readonly<Swimmer>> {
    if (game.swimmer.tube) yield { ...game.drawn, tube: game.swimmer.tube }
    const { swimmers } = game.world
    for (const id in swimmers) if (id !== game.me && swimmers[id]!.tube) yield swimmers[id]!
  }

  return {
    name: 'tubing',
    keep: () => ({ last, told }),
    resume(kept) {
      ({ last, told } = adopt({ last, told }, kept))
    },
    arrive() {
      game.swimmer.tube = undefined
    },
    intent(input) {
      const s = game.swimmer
      if (!s.tube) return input
      if (input.vertical < -0.5 || input.dive) {
        slip(s, environment)
        return input
      }
      return { ...input, vertical: 0, fast: false, board: false }
    },
    tick() {
      const s = game.swimmer
      if (s.tube && (s.vitals?.out || s.vitals?.resting)) s.tube = undefined
      if (!!s.tube !== chair) {
        chair = !!s.tube
        if (chair) game.human.manner = { act: 'chair', seed: 0.4 }
        else if (game.human.manner?.act === 'chair') game.human.manner = undefined
      }
      if (!s.tube) return
      const metres = floor(s.tube.metres)
      if (metres > last) {
        const { totals } = profile
        totals.tubed = (totals.tubed ?? 0) + metres - last
        if (last < FAR && metres >= FAR) events.send('floated', { metres })
        last = metres
        if (metres % 100 === 0) game.save()
      }
      const { x, z } = s.position
      if (!told && (hypot(x - end.x, z - end.z) < END || x < end.x)) {
        told = true
        hud.say('The end of the float. A bus goes back up to the landing.', 6)
      }
    },
    frame(_, time) {
      view.show(people(), stage.waterAt, time)
    },
  }
}
