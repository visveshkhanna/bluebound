import { nameOf } from '../input/keys'
import { practice } from '../sim/vitals'
import { el } from '../ui/dom'
import { plainScreen } from '../ui/menus'
import { act } from '../ui/rows'
import { lengthIn } from '../ui/units'
import { DiveLine } from '../view/line'
import { Group } from 'three/webgpu'
import { Descent, DEPTHS, SIGN, spotFor, type Fault, type Spot } from './descents'
import type { Feature, Game } from './game'
import { adopt } from './moment'
import { stopwatch } from './races'
import { best } from './records'
import { held } from './travel'

const FAULTS: Readonly<Record<Fault, string>> = {
  late: 'The time to set off ran out.',
  left: 'You left the line.',
  dipped: 'Your head went under again before the sign. Hold on to the float and breathe first.',
  silent: `There was no sign within ${SIGN} seconds. Breathe, then give the OK.`,
  blackout: 'You blacked out. Turn earlier next time, and keep some breath for the way up.',
}

/** Metres of lanyard between a wrist and the line. */
const LANYARD = 1.3
let busy = false
/** Whether a timed dive is on, which has enough to say by itself. */
export const timed = () => busy

/** Dives against the clock on a line, and holding a breath at the surface. */
export function apnea(game: Game): Feature {
  const { site, hud, settings, profile, controls, stage, events, environment } = game
  const { sea } = environment
  const holder = new Group()
  let line: DiveLine | undefined
  let dive: Descent | undefined
  let side = 0
  let closing = 0
  let signing = 0
  let count = 0
  stage.add({ object: holder, update: (frame) => line?.update(frame) })

  const label = (metres: number) => lengthIn(metres, settings.units, metres % 1 ? 1 : 0)
  const key = (depth?: number) => (depth ? `race/line/${depth}` : 'static')
  const record = (depth?: number) => profile.records[key(depth)]?.value
  const depth = () => Math.max(0, sea.level - game.swimmer.position.y)
  const say = (text: string, seconds = 3) => {
    hud.say(text, seconds, true)
    game.sound.active?.caption(text)
  }
  const clear = () => {
    line?.object.removeFromParent()
    line?.dispose()
    line = undefined
  }
  const stop = () => {
    if (!dive) return
    dive = undefined
    busy = false
    signing = 0
    closing = game.world.time + 20
    if (game.swimmer.vitals) delete game.swimmer.vitals.holding
    hud.race()
    hud.prompt()
  }

  const spots = new Map<number, Spot | undefined>()
  const spot = (metres: number) => {
    if (!spots.has(metres)) spots.set(metres, spotFor(site, metres))
    return spots.get(metres)
  }
  /** Deep enough to lie at a float, wherever that is. */
  const berth = () => spot(3) ?? spot(1) ?? spot(0)
  const why = (metres?: number) => (game.flying ? 'Land the drone first.' : settings.shallow && metres ? 'Turn off “Stay in the shallows” in Settings for this.' : held(game).replace('to travel', 'for this'))

  const begin = (metres?: number) => {
    const at = metres ? spot(metres) : berth()
    if (!at) return
    stop()
    clear()
    game.play()
    game.notebook.habitat.stop()
    game.guidance = undefined
    const s = game.swimmer
    controls.activity = game.choices.activity = s.activity = 'freedive'
    side = Math.PI * 0.25
    game.drop(at.x + 1.25 * Math.sin(side), at.z + 1.25 * Math.cos(side))
    controls.yaw = s.yaw = side
    controls.pitch = -0.25
    closing = 0
    count = 0
    dive = new Descent(at, metres)
    busy = true
    const made = (line = new DiveLine(at, metres ?? 3, label, stage.waterAt, () => sea.level))
    void stage.prepare(made.object, game.cameras.camera).then(() => line === made && holder.add(made.object))
    hud.say(metres ? `Hold the float and breathe slowly. Dive when the count is over.` : 'Lie still and breathe slowly. You hold your breath when the count is over.', 6, true)
  }

  const result = (d: Descent) => {
    const { target, seconds, tagged } = d
    const clean = !d.fault && (!target || tagged)
    const before = record(target)
    const at = Date.now()
    const id = site.info.id
    let high = false
    if (clean) {
      high = best(profile, key(target), seconds, id, at)
      if (target) best(profile, 'line', target, id, at)
      profile.totals.lineDives = (profile.totals.lineDives ?? 0) + 1
    }
    if (!target && !d.fault) {
      const was = profile.skills.breath
      const level = (profile.skills.breath = practice(was, seconds))
      if (Math.floor(was * 100) < Math.floor(level * 100)) events.send('skill', { id: 'breath', level })
    }
    game.save()
    game.sound.ui(clean ? 'chime' : 'focus')
    const title = clean ? 'White card' : d.fault ? 'Red card' : 'No tag'
    const text = d.fault ? FAULTS[d.fault] : !target ? `${stopwatch(seconds)} on one breath` : tagged ? `${label(target)} in ${stopwatch(seconds)}` : `You turned at ${label(Math.round(d.deepest * 10) / 10)}, above the plate at ${label(target)}.`
    const note = !clean ? '' : high ? (before ? `Your best so far. It was ${stopwatch(before)}.` : 'Your first here, and your best so far.') : `Your best is ${stopwatch(before!)}.`
    const screen = plainScreen(title, text, game.play)
    const column = screen.root.querySelector('.menu-column')!
    if (note) column.append(el('p', {}, note))
    if (target && tagged) column.append(el('p', { className: 'small' }, `Down ${stopwatch(d.down)} · Up ${stopwatch(seconds - d.down)} · ${(target / Math.max(1, d.down)).toFixed(1)} m/s down`))
    const next = DEPTHS[DEPTHS.indexOf(target as never) + 1]
    const column2 = [act('Keep swimming', '', game.play, 'primary'), act('Again', '', () => begin(target))]
    if (clean && target && next && spot(next)) column2.splice(1, 0, act(`Go for ${label(next)}`, '', () => begin(next)))
    column.append(...column2.map((a) => a.root))
    game.open(screen)
  }

  const offer = (metres?: number) => {
    const best = () => record(metres)
    const mine = () => !!dive && dive.target === metres
    ;(game.outings ??= []).push({
      id: metres ? `line/${metres}` : 'static', dives: true,
      name: metres ? `Line to ${label(metres)}` : 'Hold your breath',
      state: () => (mine() ? 'Under way' : best() ? stopwatch(best()!) : 'No time yet'),
      story: () => {
        if (mine()) return 'Choose this to give up and keep swimming.'
        const reason = why(metres)
        if (reason) return reason
        if (!metres) return `At the surface, face down and quite still. After the count you hold your breath for as long as you can. Lift your head with ${nameOf(settings.keys.rise)} before it gets too much, then breathe and give the OK.`
        const reach = game.swimmer.abilities.maxDepth
        return `Down a line to a plate at ${label(metres)} and back on one breath, without letting go of any weight. Breathe up at the float, dive after the count, turn at the plate. A lanyard keeps you by the line. At the surface breathe, and give the OK within ${SIGN} seconds.${metres > reach ? ` Your body is used to ${label(Math.round(reach))} so far, so this will be hard.` : ''}`
      },
      go() {
        if (mine()) {
          stop()
          game.play()
          hud.say('You are off the line. Keep swimming.', 3)
        } else if (!why(metres)) begin(metres)
      },
    })
  }
  if (berth()) offer()
  for (const metres of DEPTHS) if (spot(metres)) offer(metres)

  return {
    name: 'line',
    keep: () => dive && { target: dive.target ?? 0 },
    resume(kept) {
      const { target } = adopt({ target: -1 }, kept)
      if (target >= 0) return `Your ${target ? `dive to ${label(target)}` : 'breath hold'} is over. Start it again from Goals, under Freediving.`
    },
    arrive() {
      stop()
      clear()
    },
    intent(mine) {
      if (!dive) return mine
      const { phase, target } = dive
      const still = { ...mine, forward: 0, strafe: 0, vertical: 0, fast: false, byHand: false }
      if (!target) {
        if (phase === 'down' && mine.vertical > 0.5) dive.lift()
        return phase === 'done' ? mine : still
      }
      // One hand is on the float until the dive, and again after it.
      if (phase === 'ready') return dive.clock < 0 ? still : mine
      return phase === 'sign' ? still : mine
    },
    action(action) {
      if (action !== 'buddy' || dive?.phase !== 'sign') return false
      if (dive.sign()) {
        const { world, human } = game
        human.manner = { act: 'stand', seed: 0, gesture: 'ok', since: world.time, gaze: { ...game.cameras.camera.position } }
        signing = world.time + 2.3
        hud.prompt()
        say('OK. Keep breathing.', 2)
      }
      return true
    },
    tick() {
      const s = game.swimmer
      const { time } = game.world
      if (signing && time > signing) {
        game.human.manner = undefined
        signing = 0
      }
      if (!dive) {
        if (closing && time > closing) {
          closing = 0
          clear()
        }
        return
      }
      if (game.mode !== 'play') return
      const d = dive
      const waits = d.phase === 'ready' ? d.clock < 0 || s.mode === 'surface' : d.phase === 'sign' || !d.target
      if (waits && s.mode === 'surface') {
        // A hand on the float keeps the swimmer by it.
        const pull = (d.phase === 'sign' ? 0.9 : 1.5) / 60
        s.position.x += (d.at.x + 1.25 * Math.sin(side) - s.position.x) * pull
        s.position.z += (d.at.z + 1.25 * Math.cos(side) - s.position.z) * pull
      }
      if (d.target && (d.phase === 'down' || d.phase === 'up')) {
        const { position: p, velocity: v } = s
        const x = p.x - d.at.x, z = p.z - d.at.z
        const off = Math.hypot(x, z)
        if (off > LANYARD && off < 2 * LANYARD) {
          const out = Math.max(0, (v.x * x + v.z * z) / off) + 1.5 * (off - LANYARD)
          v.x -= (out * x) / off
          v.z -= (out * z) / off
        }
      }
      const was = d.clock
      const turn = d.tick(s, depth())
      if (s.vitals) s.vitals.holding = !d.target && d.phase === 'down' ? true : undefined
      if (d.phase === 'ready' && d.clock < 0) {
        const left = Math.ceil(-d.clock)
        if (left !== count && left <= 5 && was < 0) {
          count = left
          game.sound.ui('focus')
        }
        if (left === 3 && !d.target) hud.say('Last breath', 2, true)
      }
      if (turn === 'go' && d.target) {
        game.sound.ui('confirm')
        say(`Go. ${nameOf(settings.keys.dive)} takes you down the line`, 4)
      } else if (turn === 'away') {
        if (!d.target) {
          game.sound.ui('confirm')
          say('Hold it. Let everything go loose.', 4)
        } else say(settings.demand > 2 ? `Stay by the line. Hold ${nameOf(settings.keys.care)} for your ears` : 'Stay by the line', 3)
      } else if (turn === 'tag') {
        game.sound.ui('chime')
        say('You touched the plate. Turn and swim up.', 4)
      } else if (turn === 'up') hud.say(`Breathe. Then ${nameOf(settings.keys.buddy)} for OK.`, 5, true)
      else if (turn) {
        // Whoever has blacked out is looked after first.
        if (turn === 'red' && d.fault === 'blackout') {
          stop()
          say('Red card. ' + FAULTS.blackout, 6)
        } else if (turn === 'left' || turn === 'late') {
          stop()
          say(FAULTS[d.fault!], 4)
        } else {
          stop()
          result(d)
        }
        return
      }
      if (d.phase === 'sign') {
        if (d.left) hud.prompt('U', `Give the OK (${d.left} s)`)
      } else if (!d.target && d.phase === 'down') hud.prompt('Space', 'Lift your head')
      const reading = d.reading(depth(), record(d.target))
      reading.note = reading.next + (d.target && (d.phase === 'down' || d.phase === 'up') ? `, ${lengthIn(reading.away, settings.units, 0)}` : '')
      hud.race(reading)
    },
  }
}
