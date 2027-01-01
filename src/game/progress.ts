import { nameOf } from '../input/keys'
import { TICK } from '../sim/types'
import { el } from '../ui/dom'
import { gearScreen } from '../ui/gear'
import { goalScreen } from '../ui/goals'
import { Buoys } from '../view/buoys'
import { activities } from './activities'
import type { CreateFeature } from './game'
import { advance, current, destination, goals, rewards, type Observation } from './goals'
import { direction, distance, Race, races, type Course } from './races'
import { best, logDive, logRide, Swim, swimming } from './records'
import { Store } from './store'

let tracked: { name: string; progress: number } | undefined
export function trackedGoal() { return tracked }

export const progress: CreateFeature = async game => {
  const { profile, events, hud, site: { info, terrain }, controls } = game
  const site = info.id
  let warning = ''
  const store = new Store(profile, text => { warning = text })
  await store.load()
  game.notebook.connect(game, store)
  const local = goals.filter(g => !g.site || g.site === site)
  const courses = races[site]!
  const start = courses[0]!.marks[0]!
  const buoys = new Buoys(courses, game.stage.waterAt)
  game.stage.add(buoys)
  const timer = el('output', { className: 'race-time', hidden: true })
  game.attach(timer)
  let race: Race | undefined
  let near = false
  let climbing = 0
  const swim = new Swim()
  let asked = false
  const persist = () => {
    if (asked || !store.persistent) return
    asked = true
    void navigator.storage?.persist?.().catch(() => {})
  }

  const update = (event?: Partial<Observation>) => {
    const { swimmer } = game
    const { x, z } = swimmer.position
    const observation = { profile, info, swimmer, cave: !!terrain.caves && Number.isFinite(terrain.roofAt(x, z)), ...event }
    for (const goal of local) {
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
        hud.say(goal.name + ' complete' + earned.map(r => ' · Unlocked ' + r.name).join(''), 5)
        persist()
      }
      if (progress === 1 || !goal.score) store.save()
    }
  }

  const track = () => {
    const goal = local.find(g => g.id === (profile.tracked ?? 'first'))
    if (!goal) return undefined
    const progress = profile.goals[goal.id]?.progress ?? 0
    const step = current(goal, progress)
    if (!step || race) return undefined
    const target = destination(step, info)
    const { position } = game.swimmer
    let name = step.text
    if (target && distance(position, target) > target.radius)
      name += ' ' + direction(position, target, controls.yaw) + ' ' + Math.round(distance(position, target)) + ' m'
    return { name, progress }
  }

  events.on('seen', ({ species, away }) => {
    if (species !== 'trigger') {
      const room = species === 'California sea lion' ? 6 : 3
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
    store.put({ id: crypto.randomUUID(), blob, site, at: at ?? Date.now(), depth: depth ?? Math.max(0, -game.swimmer.position.y),
      activity: activity ?? game.swimmer.activity, species, caption: '' })
    update({ photo: species })
    persist()
  })
  events.on('surfaced', d => {
    if (game.swimmer.vitals?.out || game.mode !== 'play') return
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
  events.on('skill', () => store.save())
  events.on('race', ({ id, seconds, finished }) => {
    if (!finished) return
    const record = best(profile, id, seconds, site, Date.now())
    hud.say('Finish · ' + seconds.toFixed(2) + ' s' + (record ? ' · Personal best' : ''), 6)
    store.save()
  })

  const end = (finished = false) => {
    if (!race) return
    events.send('race', { id: race.course.id, seconds: Math.max(0, race.seconds), finished })
    race = undefined
    buoys.show()
  }
  const begin = (course?: Course) => {
    end()
    if (!course) return
    const to = course.marks[1]!
    controls.activity = game.swimmer.activity = 'swim'
    controls.yaw = game.swimmer.yaw = Math.atan2(start.x - to.x, start.z - to.z)
    controls.pitch = -0.08
    game.drop(start.x + 1.35 * Math.cos(controls.yaw), start.z - 1.35 * Math.sin(controls.yaw), 0)
    swim.reset()
    race = new Race(course, profile.records[course.id]?.value)
    buoys.show(course, 1)
  }
  store.onReplace = () => {
    swim.reset()
    climbing = 0
    end()
    game.swimmer.gear = profile.gear
  }
  events.on('blackout', () => { swim.reset(); end() })
  const showGoals = goalScreen(game, courses, () => race, begin, () => store.save())
  const showGear = gearScreen(game, () => store.save())
  return {
    arrive() {
      end()
      swim.reset()
      game.swimmer.gear = profile.gear
      climbing = 0
      tracked = undefined
    },
    action(action) {
      if (action === 'goals') showGoals(near)
      else if (action === 'gear') showGear()
      else return false
      return true
    },
    intent(mine) {
      if (!race || race.seconds >= 0) return mine
      return { ...mine, forward: 0, strafe: 0, vertical: 0, board: false, dive: false }
    },
    tick() {
      if (game.mode !== 'play' || game.flying) {
        if (race) end()
        swim.reset()
        return
      }
      const { swimmer: s, world } = game
      if (warning) {
        hud.say(warning, 7)
        warning = ''
      }
      if (profile.visit?.activity !== s.activity || profile.visit.site !== site || profile.visit.entry !== game.choices.entry) {
        profile.visit = { site, activity: s.activity, entry: game.choices.entry }
        store.save()
      }
      const metres = swim.tick(s, profile.totals)
      if (metres > (profile.records.swim?.value ?? 0)) best(profile, 'swim', metres, site, Date.now())
      if (world.tick % 300 === 0) store.save()
      if (site === 'waimea-bay') {
        if (s.grounded && s.position.y > 3 && Math.hypot(s.position.x - 24, s.position.z - 556) < 32) climbing = 4
        else if (climbing > 0) {
          climbing -= TICK
          if (swimming(s)) {
            update({ jumped: true })
            climbing = 0
          }
        }
      }
      if (world.tick % 6 === 0) {
        update()
        near = swimming(s) && distance(s.position, start) < 6
        tracked = track()
      }
      if (!race) return
      const result = race.tick(s)
      if (result === 'split') {
        buoys.show(race.course, race.next)
        hud.say('Split ' + race.splits.length + ' · ' + race.seconds.toFixed(2) + ' s')
      } else if (result) {
        if (result === 'cancel') hud.say('Race stopped · Stay in swimming mode and follow the course.')
        end(result === 'finish')
      }
    },
    frame() {
      const show = game.mode === 'play' && !game.flying && (near || !!race)
      timer.hidden = !show
      if (!show) return
      const text = race ? race.status(game.swimmer.position, controls.yaw) : nameOf(game.settings.keys.goals) + ' · Start a race'
      if (timer.textContent !== text) timer.textContent = text
    },
  }
}
