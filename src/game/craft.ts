import { Vector3 } from 'three/webgpu'
import { nameOf } from '../input/keys'
import {
  beach, createCraft, CRAFTS, HULLS, isCraft, lands, onHull, pointOf, ROPE, takeCraft, within, type Craft, type CraftKind, type Crew,
} from '../sim/craft'
import { launches, launchAt, refusal, type Launch } from '../sim/launch'
import type { Activity, Intent } from '../sim/types'
import { TICK } from '../sim/types'
import { windOf } from '../sim/wind'
import { PADDLE } from '../view/character/crew'
import { CraftsView } from '../view/crafts'
import { Wash } from '../view/wash'
import { SailDial, Upwind } from '../ui/sail'
import { saveSettings } from '../ui/settings'
import { activities } from './activities'
import { CALLED } from './crafts'
import type { CreateFeature } from './game'
import { adopt } from './moment'
import { trial } from './trial'
import { nextBuoy, raceCraft } from './progress'
import { held as busy } from './travel'

const { hypot, abs, cos, sin } = Math
/** Trips for which the next step is explained. */
const LESSONS = 3
/** A craft of one's own within this many metres is swum to. From further off, it is fetched. */
const NEAR = 45
/** Those left unused go along to another beach once they are this far off. */
const AWAY = 160

const FELL = {
  wave: 'A wave turned you over',
  balance: 'Lost your balance',
  wind: 'The wind laid it flat. Lean out or let the sail go in a gust',
  gybe: 'The boom crossed and tipped you in. Turn slowly with the wind behind',
} as const

export const craft: CreateFeature = async (game) => {
  const { site, stage, cameras, controls, hud, settings, environment, events, profile } = game
  const key = (k: keyof typeof settings.keys) => nameOf(settings.keys[k])
  /** A way to push, by its key or along the stick. */
  const way = (k: 'forward' | 'back' | 'left' | 'right') =>
    nameOf(settings.keys.left) === nameOf(settings.keys.right) ? `the stick ${k}` : key(k)
  const sides = () => (way('left') === 'the stick left' ? 'the stick sideways' : `${way('left')} and ${way('right')}`)
  const upper = (text: string) => text[0]!.toUpperCase() + text.slice(1)
  const holds = (id: string) => {
    const phase = (id === game.me ? game.drawn : game.world.swimmers[id])?.crew?.phase
    if (phase !== 'ride' && phase !== 'mount' && phase !== 'leave') return undefined
    return id === game.me ? game.human.figure.held : game.company?.held(id)
  }
  const view = new CraftsView(() => game.flotilla, holds, stage.groundAt, stage.light)
  const sample = view.sample
  await stage.prepare(sample, cameras.camera).finally(() => sample.traverse((o) => o.dispose()))
  stage.add(view)
  const wash = new Wash(stage)
  const coach = new Upwind()
  const dial = new SailDial()
  hud.root.append(dial.root)

  /** What one does once out of a craft. */
  let after: Activity = 'swim'
  let pressed = false
  let anchor = false
  let works = false
  let near = -1
  let heading = 0
  let was: { kind: CraftKind; phase: Crew['phase']; craft: number } | undefined
  let told = ''
  let toldAt = -99
  let began = 0
  let since = 0
  let windy = ''
  /** The side that the wind last came from, for telling a tack from a gybe. */
  let side = 0
  let trip = 0
  let still = 0
  let home = ''
  const last = { x: 0, z: 0 }
  const blade = new Vector3()
  const spots = new Map<string, Launch[]>()

  const say = (what: string, text: string, seconds = 5, again = 25) => {
    const { time } = game.world
    if (told === what && time - toldAt < again) return
    told = what
    toldAt = time
    hud.say(text, seconds)
  }
  const mine = (kind: CraftKind) => game.world.crafts?.findIndex((c, i) => i < CRAFTS.length && c.kind === kind) ?? -1
  const learning = (kind: CraftKind) => (profile.totals[`trips/${kind}`] ?? 0) <= LESSONS
  const away = (c: { x: number; z: number }) => hypot(c.x - game.swimmer.position.x, c.z - game.swimmer.position.z)

  /** The places for all three at an entry. */
  const room = (id: string) => {
    let list = spots.get(id)
    if (!list || list.some((p) => environment.terrain.heightAt(p.x, p.z) < environment.sea.level + 0.1)) spots.set(id, (list = launches(environment, site.info.entries.find((e) => e.id === id)!, CRAFTS.length)))
    return list
  }
  const lay = (from: { x: number; z: number }) => {
    const found = launchAt(environment, site.info.entries, from, CRAFTS.length)
    home = found?.entry.id ?? ''
    if (found) spots.set(home, found.spots)
    game.world.crafts = found
      ? CRAFTS.map((kind, i) => {
          const { x, z, yaw } = found.spots[i]!
          const c = createCraft(kind, x, z, yaw, i)
          beach(c, environment, x, z, yaw)
          if (refusal(environment, kind)) c.stored = true
          return c
        })
      : []
  }
  /** Those that nobody has taken out are waiting wherever one goes ashore. */
  const follow = () => {
    const { crafts } = game.world
    if (!crafts?.length || game.swimmer.crew) return
    const entry = site.info.entries.toSorted((a, b) => away(a) - away(b))[0]!
    if (entry.id === home || away(entry) > 90 || room(entry.id).length < CRAFTS.length) return
    const list = crafts.slice(0, CRAFTS.length)
    if (list.some((c) => !c.ashore || c.rider || away(c) < AWAY)) return
    home = entry.id
    list.forEach((c, i) => {
      const { x, z, yaw } = room(home)[i]!
      beach(c, environment, x, z, yaw)
    })
  }

  const blow = () => {
    const seas = [site.info.sea, ...(site.info.otherSeas ?? [])]
    const { cloud, rain } = stage.weather
    const wind = windOf(seas[game.choices.sea] ?? site.info.sea, cloud, rain, game.seed)
    return { ...wind, speed: trial.wind ?? wind.speed }
  }

  const take = (i: number, seated = false) => {
    const { swimmer: s, world } = game
    const { kind } = world.crafts![i]!
    if (!isCraft(controls.activity)) after = controls.activity === 'surf' ? 'swim' : controls.activity
    const crew = takeCraft(world, s, i, environment, { demand: settings.demand, skill: profile.skills[kind === 'sail' ? 'sailing' : 'paddling'], byHand: settings.byHand, seated })
    controls.activity = game.choices.activity = kind
    heading = s.yaw
    return crew
  }
  /** Brings a craft to the nearest beach, and the player beside it. */
  const fetch = (kind: CraftKind) => {
    const { world, swimmer: s } = game
    const i = mine(kind)
    const c = world.crafts?.[i]
    if (!c) return
    if (away(c) > NEAR || c.over) {
      const why = game.swimmer.mode === 'walk' ? '' : busy(game)
      if (why) return hud.say(why.replace('to travel', 'first'), 4)
      const entry = site.info.entries.filter((e) => room(e.id).length === CRAFTS.length).sort((a, b) => away(a) - away(b))[0]!
      const spot = room(entry.id)[i]!
      beach(c, environment, spot.x, spot.z, spot.yaw)
    }
    if (c.ashore || away(c) < 2.5) {
      if (away(c) > 2.5) {
        const at = onHull(c, HULLS[kind].beam / 2 + 0.7, 0)
        game.drop(at.x, at.z)
        controls.yaw = s.yaw = c.yaw
        controls.pitch = -0.12
      }
      take(i)
      return
    }
    hud.say(`${CALLED[kind].the} is ${Math.round(away(c))} m off. Swim to it and press ${key('boat')}.`, 6)
  }
  const choose = (kind: CraftKind) => {
    const why = activities.find((a) => a.id === kind)!.why!(game)
    controls.activity = game.choices.activity = after
    if (why) hud.say(why, 5)
    else fetch(kind)
  }

  /** What to do next, for someone who has not done this before. */
  const advise = (crew: Crew, c: Craft) => {
    const { time } = game.world
    const t = time - began
    const first = learning(crew.kind)
    if (crew.phase === 'haul') {
      if (crew.out) say('haul', `${CALLED[c.kind].the} goes to the water`, 4)
      return
    }
    if (crew.phase === 'right') return say('right', 'Turning it the right way up', 3)
    if (crew.phase !== 'ride') return
    const along = -c.vx * sin(c.yaw) - c.vz * cos(c.yaw)
    if (c.kind === 'paddleboard' && abs(crew.wobble) > 0.55 && crew.low < 0.5) return say('wobble', `Careful! ${key('dive')} to kneel`, 2, 9)
    if (c.anchor) {
      if (t > 1 && (works || c.set)) say('anchored', `At anchor. ${key('call')} to lift it`, 4, 12)
      return
    }
    if (c.kind === 'sail') {
      const { from } = pointOf(game.world, c)
      const dead = abs(from) < 0.68
      if (!c.set && !crew.byHand && t > 1.5) return say('set', `${upper(way('forward'))} to set the sail`, 5, 10)
      if (first && crew.byHand && t > 1.5 && t < 12) return say('hand', `${upper(way('forward'))} pulls the sail in, ${way('back')} lets it out. Let out until it flaps, then pull in a little`, 8)
      if (dead && along < 0.9 && time - since > 3) return say('dead', `Too close to the wind. Hold ${way(from > 0 ? 'left' : 'right')} to turn away from it`, 4, 9)
      if (!first) return
      if (t > 4 && t < 16) return say('steer', `${upper(sides())} to steer. No boat sails straight into the wind`, 6)
      if (t > 24 && t < 34) return say('zigzag', 'To get upwind, zigzag: turn through the wind and sail on from the other side', 7)
      if (t > 50 && t < 60) return say('off', `${upper(way('back'))} lets the sail go to stop. ${key('call')} drops the anchor`, 6)
      return
    }
    if (!first) return
    if (t > 1 && t < 9) {
      return say('paddle', settings.byHand ? `${upper(sides())} for a stroke on that side` : `${upper(way('forward'))} to paddle, ${sides()} to turn`, 6)
    }
    if (c.kind === 'paddleboard' && t > 14 && t < 22) return say('kneel', `${key('dive')} to kneel when it gets rough, ${key('rise')} to stand`, 6)
    if (t > 28 && t < 38) return say('stop', `${key('call')} drops the anchor, ${key('boat')} gets you off for a swim`, 6)
  }

  const note = (what: 'launched' | 'landed' | 'anchored' | 'left' | 'fell' | 'tacked' | 'gybed', kind: CraftKind) => events.send('craft', { what, kind })

  /** Distances, points of sail and time on one's feet. */
  const keep = (crew: Crew, c: Craft) => {
    const { totals } = profile
    const moved = hypot(c.x - last.x, c.z - last.z)
    last.x = c.x
    last.z = c.z
    if (crew.phase !== 'ride' || moved > 0.5) return
    const sails = c.kind === 'sail'
    if (!c.anchor && moved > 0.003) {
      trip += moved
      totals[sails ? 'sailed' : 'paddled'] = (totals[sails ? 'sailed' : 'paddled'] ?? 0) + moved
    }
    still = c.kind === 'paddleboard' && crew.low < 0.1 && !c.anchor ? still + TICK : 0
    if (game.world.tick % 30 === 0) events.send('trip', { kind: c.kind, metres: trip, speed: hypot(c.vx, c.vz), standing: still })
    if (!sails) return
    const { from } = pointOf(game.world, c)
    const now = abs(from) > 0.35 && abs(from) < 2.8 ? Math.sign(from) : side
    if (now !== side) {
      const along = -c.vx * sin(c.yaw) - c.vz * cos(c.yaw)
      if (side && along > 0.4) {
        const gybed = game.world.time - (c.gybed ?? -9) < 6 && abs(from) > PI_2
        if (learning('sail')) hud.say(gybed ? 'You gybed: turned with the wind behind you' : 'You tacked: turned through the wind', 4)
        note(gybed ? 'gybed' : 'tacked', 'sail')
      }
      side = now
    }
  }

  const changed = (crew: Crew | undefined) => {
    const { world, swimmer: s } = game
    const before = was
    was = crew && { kind: crew.kind, phase: crew.phase, craft: crew.craft }
    if (crew && crew.phase === 'ride' && before?.phase !== 'ride') {
      began = since = world.time
      trip = still = side = 0
      crew.byHand = settings.byHand
      const c = world.crafts![crew.craft]!
      last.x = c.x
      last.z = c.z
      const name = `trips/${crew.kind}`
      profile.totals[name] = (profile.totals[name] ?? 0) + 1
      note('launched', crew.kind)
      game.save()
    }
    if (crew?.phase === 'fall' && before?.phase !== 'fall') {
      note('fell', crew.kind)
      hud.say(`${FELL[crew.fell ?? 'wave']}. ${key('boat')} beside it to climb back on`, 5, true)
    }
    if (!before || crew) return
    controls.activity = game.choices.activity = after
    s.activity = after
    const c = world.crafts?.[before.craft]
    if (!c || before.phase === 'fall' || s.vitals?.out) return
    const { the } = CALLED[before.kind]
    if (c.ashore) {
      note('landed', before.kind)
      hud.say(`${the} is safe on the sand`, 3)
    } else if (c.anchor) {
      note('left', before.kind)
      hud.say(`${the} waits at anchor. The compass shows the way back`, 5)
    } else {
      note('left', before.kind)
      hud.say(environment.sea.level - stage.groundAt(c.x, c.z) >= ROPE ? 'Too deep to anchor here. It drifts with the wind and the current' : 'It is not anchored, and drifts with the wind and the current', 5)
    }
  }

  return {
    name: 'craft',
    keep: () => ({ after, trip, still, began: game.world.time - began }),
    resume(kept) {
      const { swimmer: s, world: { crafts, time } } = game
      const old = adopt({ after: 'swim', trip: 0, still: 0, began: 0 }, kept)
      after = activities.find((a) => a.id === old.after && !isCraft(a.id))?.id ?? 'swim'
      const c = s.crew && crafts?.[s.crew.craft]
      if (!c) return
      ;({ trip, still } = old)
      began = time - old.began
      since = time
      heading = s.yaw
      last.x = c.x
      last.z = c.z
      was = { kind: c.kind, phase: s.crew!.phase, craft: s.crew!.craft }
    },
    arrive() {
      was = undefined
      near = -1
      pressed = anchor = false
      told = ''
      toldAt = -99
      if (!isCraft(game.choices.activity)) after = 'swim'
      wash.reset()
      lay(game.swimmer.position)
      game.world.wind = blow()
      windy = ''
      hud.prompt()
    },
    action(action) {
      const { crew } = game.swimmer
      if (!crew) return false
      if (action === 'call') anchor = true
      else if (action === 'stroke') {
        settings.byHand = crew.byHand = !settings.byHand
        saveSettings(settings)
        told = ''
        hud.say(crew.kind === 'sail'
          ? settings.byHand ? `You hold the sheet: ${way('forward')} pulls it in, ${way('back')} lets it out` : 'The sail is trimmed for you'
          : settings.byHand ? `Stroke by stroke: ${way('left')} on the left, ${way('right')} on the right` : 'Simple steering', 5)
      } else if (action === 'activity') {
        const list = activities.filter((a) => !isCraft(a.id) && a.id !== 'surf')
        after = list[(list.findIndex((a) => a.id === after) + 1) % list.length]!.id
        hud.say(`${activities.find((a) => a.id === after)!.name} once you get off`, 3)
      } else return false
      return true
    },
    intent(intent: Intent): Intent {
      const { swimmer: s, world } = game
      const press = !!intent.board && !pressed
      pressed = !!intent.board
      const pulls = anchor
      anchor = false
      if (!s.crew) {
        if (isCraft(controls.activity)) choose(controls.activity)
        else if (press && near >= 0 && !s.vitals?.out) take(near)
        else return intent
        return { ...intent, board: false, activity: controls.activity }
      }
      works = intent.forward > 0
      if (controls.activity !== s.crew.kind) {
        // Chosen from the menu: taken up once out of the craft.
        if (isCraft(controls.activity)) {
          const to = controls.activity
          const old = world.crafts![s.crew.craft]!
          const { x, z } = s.position
          if (s.crew.phase === 'ride' && !old.anchor && environment.sea.level - environment.terrain.heightAt(old.x, old.z) < ROPE) old.anchor = onHull(old, 0, -HULLS[old.kind].length * 0.45)
          was = undefined
          game.drop(x, z)
          choose(to)
          return { ...intent, board: false, activity: controls.activity }
        } else {
          after = controls.activity
          hud.say(`${activities.find((a) => a.id === after)!.name} once you get off: ${key('boat')}`, 4)
        }
        controls.activity = game.choices.activity = s.crew.kind
      }
      const out = { ...intent, activity: s.crew.kind, byHand: settings.byHand, anchor: pulls }
      const c = world.crafts![s.crew.craft]!
      if (nextBuoy()) {
        if (press || pulls) hud.say('Finish or give up before you ' + (pulls ? 'anchor' : 'get off') + '. Open ' + key('goals') + ' and choose the active race.', 5)
        return { ...out, board: false, anchor: false }
      }
      const deep = environment.sea.level - environment.terrain.heightAt(c.x, c.z)
      if (pulls && s.crew.phase === 'ride') {
        if (c.anchor) hud.say('Anchor up')
        else if (deep >= ROPE) hud.say('Too deep to anchor here')
        else {
          hud.say('Anchor down')
          note('anchored', c.kind)
        }
      }
      // Nobody who is new to this should see it drift off.
      if (press && s.crew.phase === 'ride' && !c.anchor && !lands(environment, c) && deep < ROPE && !settings.byHand) out.anchor = true
      return out
    },
    tick() {
      const { world, swimmer: s, choices } = game
      const weather = `${choices.sea}/${stage.weather.cloud.toFixed(2)}/${stage.weather.rain.toFixed(2)}/${trial.wind}`
      if (weather !== windy) {
        windy = weather
        world.wind = blow()
      }
      if (game.mode !== 'play') return
      const { crew } = s
      if (crew?.phase !== was?.phase || crew?.craft !== was?.craft) changed(crew)
      if (!crew) {
        if (world.tick % 6 === 0) {
          const i = s.passage || s.ladder || s.vitals?.out || s.ride?.phase === 'stand' || s.ride?.phase === 'popup' || (nextBuoy() && !raceCraft()) ? -1 : within(world, s, 1.6)
          const now = i >= 0 && i < CRAFTS.length ? i : -1
          if (now !== near) {
            near = now
            const c = world.crafts![now]
            hud.prompt(...(c ? ['G', c.over ? `Turn ${CALLED[c.kind].it} upright` : `${c.ashore ? 'Take' : 'Climb onto'} ${CALLED[c.kind].it}`] as const : []))
          }
        }
        if (world.tick % 90 === 0) follow()
        return
      }
      if (near >= 0) {
        near = -1
        hud.prompt()
      }
      crew.demand = settings.demand
      crew.skill = profile.skills[crew.kind === 'sail' ? 'sailing' : 'paddling']
      const c = world.crafts![crew.craft]!
      const turned = s.yaw - heading
      heading = s.yaw
      if (!game.flying && crew.phase !== 'fall') {
        const d = Math.atan2(sin(turned), cos(turned))
        // More than this at once is being put somewhere else, as at the start of a race.
        if (abs(d) < 0.3) controls.yaw += d
        if (crew.phase === 'mount' || crew.phase === 'haul') {
          const gap = (crew.phase === 'mount' ? c.yaw : s.yaw) - controls.yaw
          controls.yaw += Math.atan2(sin(gap), cos(gap)) * 0.03
        }
      }
      if (c.set && abs(pointOf(world, c).from) > 0.68) since = world.time
      if (!game.flying) {
        keep(crew, c)
        if (!nextBuoy()) advise(crew, c)
      }
    },
    frame(dt) {
      const { drawn, world, flotilla } = game
      const eye = cameras.camera.position
      flotilla.forEach((c, i) => {
        const crew = c.rider ? (c.rider === game.me ? drawn : world.swimmers[c.rider])?.crew : undefined
        const held = c.rider ? holds(c.rider) : undefined
        const at = held?.paddle && crew ? blade.set(...bladeOf(c.kind, crew.side)).applyMatrix4(held.paddle) : undefined
        wash.update(i, c, crew, at, eye, dt)
      })
      const { crew } = drawn
      const c = crew && flotilla[crew.craft]
      hud.compass.tacks = undefined
      if (!c || crew.phase !== 'ride' || game.mode !== 'play') return dial.show(undefined, settings.units)
      const wind = c.kind === 'sail' ? { ...pointOf(world, c), boom: c.boom, draws: abs(c.fill) > 0.4 } : undefined
      const goal = hud.compass.goal
      const course = settings.hints && wind && goal && !c.anchor
        ? coach.steer(goal.name, goal.bearing, -c.yaw, wind.from) : undefined
      hud.compass.tacks = course?.headings
      let tip = ''
      if (course) {
        if (course.explain) hud.say('Target upwind. Zigzag between the triangles. Steer for gold first.', 6)
        const side = course.turn < 0 ? 'left' : 'right'
        tip = !course.turn ? 'Hold this heading' : (course.tack ? 'Tack ' : 'Turn ') + side + ' · ' + way(side)
      }
      dial.show({ side: course?.side, tip, speed: hypot(c.vx, c.vz), wind, anchored: !!c.anchor }, settings.units)
    },
  }
}

const PI_2 = Math.PI / 2
const bladeOf = (kind: CraftKind, side: number): [number, number, number] =>
  kind === 'kayak' ? [side * (PADDLE.kayak / 2 - 0.2), 0, 0] : [0, -PADDLE.paddleboard + 0.2, 0]
