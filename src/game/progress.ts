import { homecoming } from './homecoming'
import { bare } from '../sim/pools'
import { beach, CRAFTS, takeCraft, type CraftKind } from '../sim/craft'
import { refusal } from '../sim/launch'
import { Ghost } from '../view/ghost'
import { saveSettings } from '../ui/settings'
import { sample, keepRun, type Run } from './ghost'
import { safeSurface } from './return'
import { TICK } from '../sim/types'
import { adopt } from './moment'
import { GoalsScreen } from '../ui/goals'
import { skies } from '../view/weather'
import { Buoys } from '../view/buoys'
import { activities } from './activities'
import type { CreateFeature } from './game'
import { advance, gentle, current, destination, goalsAt, rewards, type Observation } from './goals'
import { distance, Race, racesAt, stopwatch, type Course } from './races'
import { best, logDive, logRide, logTrip, Swim, swimming } from './records'
import { layer } from '../sim/step'
import { sceneOf } from '../site/coast/scenes'
import { Store } from './store'
import { held } from './travel'

interface Tracked {
  name: string
  progress: number
  /** Where the next step is, while it is somewhere else. */
  at?: { x: number; z: number } | undefined
}

let tracked: Tracked | undefined
let buoy: { x: number; z: number } | undefined
let craft: CraftKind | undefined
export function trackedGoal() { return tracked }
/** The next buoy of the race that is on. */
export function nextBuoy() { return buoy }
/** What the race that is on is raced in, if it is not swum. */
export function raceCraft() { return craft }

export const progress: CreateFeature = async game => {
  const { profile, events, hud, site: { info, terrain, sea: tidal }, controls } = game
  const site = info.id
  const platform = info.pool?.platform
  /** Somewhere to leap from. */
  const drop = info.leap ?? (platform && { x: (platform.west + platform.east) / 2, z: platform.south - 1.5, reach: 4 })
  let rising = false
  let warning = ''
  const store = new Store(profile, text => { warning = text })
  const remember = () => {
    const { swimmer: s, world, choices: { entry, sea } } = game
    const { x, z } = s.position
    const surface = { x, z, yaw: s.yaw }
    const v = s.vitals
    const safe = !s.ride && !s.passage && !v?.out && !v?.unsafe && (!v?.hurt || world.time - v.hurt.at > 12) &&
      (s.mode === 'surface' || s.mode === 'underwater' || s.mode === 'wade') && safeSurface(game, surface)
    profile.visit = { site, activity: s.activity, entry, sea, hour: world.day.hour, sky: skies.indexOf(game.stage.weather.choice), ...(safe && { surface }) }
  }
  store.onHide = () => {
    if ((game.mode === 'play' || game.mode === 'pause') && !game.flying) remember()
  }
  await store.load()
  if (info.approximate) {
    const scene = sceneOf(site)
    if (scene) (profile.scenes ??= {})[site] = scene
  }
  store.onLook = () => game.human.wear(profile.look)
  game.notebook.connect(game, store)
  game.save = () => store.save()
  game.keepNow = () => store.flush()
  game.settingsOnly = (on) => store.settingsOnly(on)
  const local = goalsAt(info)
  const quiet = local.map(gentle)
  const stories = () => game.settings.calmAnimals ? quiet : local
  const courses = racesAt(info).filter(c => !c.craft || !refusal(game.environment, c.craft))
  const start = courses[0]!.marks[0]!
  const buoys = new Buoys(courses, game.stage.waterAt)
  game.stage.add(buoys)
  const ghost = new Ghost(game)
  game.stage.add(ghost)
  let run: Run | undefined
  let race: Race | undefined
  let near = false
  let climbing = 0
  const last = { x: 0, z: 0 }
  const swim = new Swim()
  let asked = false
  const persist = () => {
    if (asked || !store.persistent) return
    asked = true
    void navigator.storage?.persist?.().catch(() => {})
  }

  const roomOf = (species: string) => (species === 'trigger' ? 0 : species === 'California sea lion' ? 6 : /seal$/.test(species) ? 8 : 3)
  const watching = (species: string) => (game.notebook.visible.get(species) ?? -1) >= roomOf(species)
  const update = (event?: Partial<Observation>) => {
    const { swimmer } = game
    const { x, z } = swimmer.position
    const observation = { profile, info, swimmer, watching, under: !!terrain.ice && swimmer.mode === 'underwater' && terrain.ice.cover(x, z) > 0.5, cave: !!terrain.caves && Number.isFinite(layer(game.environment, swimmer.position).terrain.roofAt!(x, z)), pool: !!tidal.pools?.some((p) => bare(p, tidal.level) && Math.hypot(x - p.x, z - p.z) < p.radius + 1.3), ...event }
    for (const goal of stories()) {
      const old = profile.goals[goal.id]?.progress ?? 0
      if (old === 1) continue
      const progress = advance(goal, old, observation)
      if (progress === old) continue
      profile.goals[goal.id] = { progress }
      if (progress === 1) {
        profile.goals[goal.id]!.done = Date.now()
        events.send('goal', { id: goal.id, name: goal.name })
        const earned = rewards.filter(r => r.unlock === goal.id && !profile.unlocked.includes(r.id))
        for (const { id, name } of earned) {
          profile.unlocked.push(id)
          events.send('unlocked', { id, name })
        }
        persist()
      }
      if (progress === 1 || !goal.score) store.save()
    }
  }

  const story = homecoming(game)
  const track = () => {
    const next = story.track(!!race || !!game.guidance)
    if (next) return next
    if (game.guidance && !race) return game.guidance
    const goal = stories().find(g => g.id === (profile.tracked ?? 'first'))
    if (!goal) return undefined
    const progress = profile.goals[goal.id]?.progress ?? 0
    const step = current(goal, progress)
    if (!step || race) return undefined
    const target = destination(step, info)
    const away = target && distance(game.swimmer.position, target) > target.radius
    return { name: step.text, progress, at: away ? target : undefined }
  }

  events.on('seen', ({ species, away }) => {
    if (species !== 'trigger') {
      const room = roomOf(species)
      if (away !== undefined && away < room) return
      const { x, y, z } = game.swimmer.position
      for (const sight of game.sights) {
        if ((sight.species ?? sight.name) !== species) continue
        const at = sight.where()
        if (Math.hypot(x - at.x, y - at.y, z - at.z) < room) return
      }
    }
    update({ seen: species })
  })
  events.on('photo', ({ blob, species, at, depth, activity }) => {
    store.put({ id: crypto.randomUUID(), blob, site, at: at ?? Date.now(), depth: depth ?? Math.max(0, game.site.sea.level - game.swimmer.position.y),
      activity: activity ?? game.swimmer.activity, species, caption: '' })
    update({ photo: species })
    persist()
  })
  events.on('surfaced', d => {
    // Going under white water on a board is no dive.
    if (game.swimmer.vitals?.out || game.mode !== 'play' || d.activity === 'surf') return
    const activity = activities.find(a => a.id === d.activity)?.id ?? game.swimmer.activity
    logDive(profile, { ...d, site, at: Date.now(), activity })
    update()
    store.save()
  })
  events.on('ride', ride => {
    logRide(profile, ride, site, Date.now())
    update({ ride: true })
    store.save()
  })
  events.on('craft', craft => update({ craft }))
  events.on('polar', ({ what }) => update({ polar: what }))
  events.on('trip', trip => logTrip(profile, trip, site, Date.now()))
  events.on('skill', () => store.save())
  events.on('race', ({ id, seconds, finished }) => {
    if (!finished) return
    const record = best(profile, id, seconds, site, Date.now())
    const name = courses.find(c => c.id === id)?.name ?? 'Race'
    hud.toast({ title: name, text: stopwatch(seconds) + (record ? ', your best so far' : '') })
    store.save()
  })

  const offer = () => hud.prompt(...(near && !race ? ['M', courses[0]!.walls ? 'Swim against the clock' : 'Race from this buoy'] as const : []))
  const end = (finished = false) => {
    if (!race) return offer()
    if (finished && run) {
      run.seconds = race.seconds
      keepRun(profile, race.course.id, run)
    }
    run = undefined
    ghost.show()
    events.send('race', { id: race.course.id, seconds: Math.max(0, race.seconds), finished })
    race = undefined
    buoy = craft = undefined
    offer()
    hud.race()
    buoys.show()
  }
  const begin = (course: Course) => {
    end()
    climbing = 0
    for (const boat of game.world.boats ?? []) boat.pickup = undefined
    const to = course.marks[1]!
    if (course.craft) return launch(course, course.craft, to)
    controls.activity = game.choices.activity = game.swimmer.activity = 'swim'
    controls.yaw = game.swimmer.yaw = Math.atan2(start.x - to.x, start.z - to.z)
    controls.pitch = -0.08
    const beside = course.walls ? 0 : 1.35
    game.drop(start.x + beside * Math.cos(controls.yaw), start.z - beside * Math.sin(controls.yaw))
    // Shallow enough to stand in, but a length begins afloat.
    if (course.walls) {
      Object.assign(game.swimmer, { prone: 1, mode: 'surface', grounded: false })
      game.swimmer.position.y = tidal.level - 0.17
    }
    under(course, to)
  }
  const under = (course: Course, to: { x: number; z: number }) => {
    swim.reset()
    const friend = game.settings.ghost === 'Friend' && profile.guests?.[course.id]
    if (game.stage.weather.choice === 'Changing') game.stage.weather.startRace()
    race = new Race(course, friend ? friend.seconds : profile.records[course.id]?.value)
    run = { activity: game.swimmer.activity, step: 0.2, path: [], seconds: 0 }
    buoys.show(course, 1)
    buoy = to
    craft = course.craft
    near = true
    offer()
  }
  /** Puts the player at the start buoy, seated in the craft. */
  const launch = (course: Course, kind: CraftKind, to: { x: number; z: number }) => {
    const { world, swimmer: s, environment } = game
    const i = world.crafts?.findIndex((c, n) => n < CRAFTS.length && c.kind === kind) ?? -1
    const c = world.crafts?.[i]
    if (!c) return hud.say('There is no craft to race here.')
    const yaw = Math.atan2(start.x - to.x, start.z - to.z)
    const x = start.x + 2.2 * Math.cos(yaw), z = start.z - 2.2 * Math.sin(yaw)
    game.drop(x, z, 0)
    beach(c, environment, x, z, yaw)
    takeCraft(world, s, i, environment, {
      demand: game.settings.demand, skill: profile.skills[kind === 'sail' ? 'sailing' : 'paddling'], byHand: game.settings.byHand, seated: true,
    })
    controls.activity = game.choices.activity = kind
    controls.yaw = s.yaw = yaw
    controls.pitch = -0.08
    under(course, to)
  }
  store.onReplace = () => {
    swim.reset()
    climbing = 0
    end()
  }
  events.on('blackout', () => {
    near = false
    climbing = 0
    swim.reset()
    end()
  })
  const screen = new GoalsScreen({
    site: game.site, profile, courses, calm: () => game.settings.calmAnimals,
    story,
    outings: () => (game.outings ?? []).filter(o => o.id !== 'passage' || story.chapter() === 4),
    ghost: () => game.settings.ghost ?? 'Best',
    switchGhost() {
      game.settings.ghost = game.settings.ghost === 'Friend' ? 'Off' : game.settings.ghost === 'Off' ? 'Best' : 'Friend'
      saveSettings(game.settings)
    },
    racing: () => race?.course,
    held: () => game.flying ? 'Land the drone to race.' : game.swimmer.crew?.phase === 'ride' && !game.swimmer.vitals?.out ? '' : held(game),
    near: () => near || !!race,
    aboard: () => game.swimmer.crew?.kind,
    start(course) {
      game.play()
      begin(course)
    },
    stop: () => end(),
    save() {
      game.notebook.habitat.stop()
      store.save()
    },
    back: () => game.back(),
  })
  return {
    name: 'progress',
    keep: () => ({ race: race?.course.name ?? '', follows: game.notebook.habitat.id ?? '', ...game.rescueCall?.() }),
    resume(kept) {
      const { race, follows, call, reported } = adopt({ race: '', follows: '', call: '', reported: false }, kept)
      if (follows) game.notebook.follow(follows)
      if (call) game.startRescue?.(call, reported)
      if (race) return `The race “${race}” is over. Carry on, or start it again from Goals.`
    },
    arrive() {
      near = false
      end()
      swim.reset()
      game.swimmer.gear ??= profile.gear
      climbing = 0
      tracked = undefined
    },
    action(action) {
      if (action !== 'goals') return false
      game.open(screen)
      return true
    },
    intent(mine) {
      const s = game.swimmer
      if (mine.vertical > 0 && !rising && s.mode === 'walk' && s.grounded && !s.ride && !s.crew && !s.passage) {
        hud.say(climbing ? 'Walk off the edge towards deep water to jump.' :
          drop ? 'No jump from here. Walk off ' + (platform ? 'the high platform' : 'Jump Rock') + ' towards deep water.' :
            'No standing jump. Step off an edge into deep water or jump from a boat.', 4)
      }
      rising = mine.vertical > 0
      if (!race || race.seconds >= 0) return mine
      return { ...mine, forward: 0, strafe: 0, vertical: 0, board: !!s.crew && !!mine.board, dive: false }
    },
    tick() {
      if (game.mode !== 'play' || game.flying) {
        climbing = 0
        if (race) end()
        swim.reset()
        return
      }
      const { swimmer: s, world } = game
      if (warning) {
        hud.say(warning, 7)
        warning = ''
      }
      const { entry } = game.choices
      const was = profile.visit
      if (world.tick % 120 === 0 || was?.activity !== s.activity || was.site !== site || was.entry !== entry) {
        remember()
        store.save()
      }
      const metres = swim.tick(s, profile.totals)
      if (metres > (profile.records.swim?.value ?? 0)) best(profile, 'swim', metres, site, Date.now())
      if (drop) {
        if (s.grounded && s.position.y > 3 && Math.hypot(s.position.x - drop.x, s.position.z - drop.z) < drop.reach) climbing = 4
        else if (distance(last, s.position) > 0.5) climbing = 0
        else if (climbing > 0) {
          climbing -= TICK
          if (swimming(s)) {
            update({ jumped: true })
            climbing = 0
          }
        }
        last.x = s.position.x
        last.z = s.position.z
      }
      if (world.tick % 6 === 0) {
        update()
        const close = (swimming(s) || s.crew?.phase === 'ride') && distance(s.position, start) < 6
        if (near !== close) {
          near = close
          offer()
        }
        tracked = track()
      }
      if (!race) return
      const result = race.tick(s)
      if (run && race.seconds >= 0) sample(run, s, race.seconds, tidal.level)
      if (result === 'split') {
        buoys.show(race.course, race.next)
        buoy = race.course.marks[race.next]
        hud.say(`${race.course.walls ? race.splits.length * 50 + ' m' : 'Buoy ' + race.splits.length} at ${stopwatch(race.seconds)}`)
      } else if (result) {
        if (result === 'cancel') hud.say(race.course.craft ? 'Race stopped. Stay with your craft and follow the course.' : 'Race stopped. Stay in swimming mode and follow the course.', 4)
        end(result === 'finish')
      }
    },
    frame(dt) {
      if (race) {
        const mode = game.settings.ghost
        const opponent = mode === 'Off' ? undefined : mode === 'Friend' ? profile.guests : profile.ghosts
        ghost.show(opponent?.[race.course.id], race.seconds, dt, tidal.level)
        hud.race(race.reading(game.swimmer.position))
      }
    },
  }
}
