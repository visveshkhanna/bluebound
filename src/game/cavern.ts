import { nameOf } from '../input/keys'
import { Caving, type Notice } from '../sim/cavern'
import { layer } from '../sim/step'
import { el } from '../ui/dom'
import { speak } from '../ui/speech'
import { lengthIn } from '../ui/units'
import { CaveLines } from '../view/river/line'
import type { Feature, Game } from './game'
import { adopt } from './moment'
import { trial } from './trial'

/** Seconds between puffs of silt. */
const PUFF = 0.12

/** Caves with rock overhead: a line to follow, air in thirds, silt, and someone who leads you out before it gets serious. */
export function cavern(game: Game): Feature {
  const { environment, hud, settings, stage, site } = game
  const caves = site.terrain.deep?.caves
  if (!caves) return {}
  const view = new CaveLines(caves, site.info.caves!)
  stage.add(view)
  let state = new Caving(caves)
  let puff = 0
  let up = 0
  let told = ''
  const flow = { x: 0, z: 0 }
  const note = el('output', { className: 'cave-note', hidden: true })
  hud.root.append(note)
  game.leadOut = () => {
    if (!state.call()) return false
    tell('led')
    return true
  }

  function tell(what: Notice) {
    const scuba = game.swimmer.activity === 'scuba'
    const words: Record<Exclude<Notice, undefined>, string> = {
      in: 'Rock overhead. The only way up is back the way you came, along the yellow line.',
      sign: 'Daylight ends here. Keep the line in reach, and turn round when a third of your air is used.',
      lamp: !scuba ? 'Stop. Beyond the sign is for cave divers with tanks and lights. Turn round here.' : `Too dark to go on without a light. ${nameOf(settings.keys.torch)} switches on your torch.`,
      turn: 'A third of your air is used. Turn round and follow the arrows out.',
      roof: 'There is rock above you. Follow the arrows on the line to open water.',
      silt: `Your fins are stirring up silt. Rise off the floor${scuba ? `, or press ${nameOf(settings.keys.stroke)} for a frog kick` : ''}.`,
      led: 'A cave guide takes your hand and shares their air. Breathe slowly. You are on your way out.',
      rising: 'Open water above. Up we go, slowly.',
      out: 'You are out in the open. Well done.',
    }
    if (what === 'out' && !told) return
    if (what) hud.say(words[what], what === 'led' ? 7 : 5, true)
    told = what === 'led' || what === 'rising' ? what : ''
  }

  return {
    name: 'cavern',
    keep: () => state.kept,
    resume(kept) {
      state.resume(adopt(state.kept, kept), game.swimmer.position)
      if (state.led) told = state.led === 'line' ? 'led' : 'rising'
    },
    arrive() {
      state = new Caving(caves)
      stage.within = game.led = false
      stage.silt = stage.gloom = 0
      game.ahead?.()
    },
    intent(input) {
      up = input.vertical
      return game.swimmer.vitals?.out ? input : state.steer(game.swimmer, input)
    },
    tick() {
      const s = game.swimmer
      const { x, y, z } = s.position
      stage.within = layer(environment, s.position) !== environment
      if (game.mode !== 'play' || game.flying || s.passage) {
        note.hidden = true
        return
      }
      flow.x = flow.z = 0
      if (state.inside) site.sea.river?.add(x, y, z, stage.groundAt(x, z), flow)
      const led = state.led
      const news = state.step(s, stage.lit, trial.limits ? settings.demand : 1, Math.hypot(flow.x, flow.z), up)
      if (news) tell(news)
      if (state.led) {
        s.vitals!.sharing = true
        if (state.led === 'line') game.ahead?.(state.aim)
      } else if (led) game.ahead?.()
      game.led = !!state.led
      stage.gloom = state.inside ? Math.min(1, state.out / 12) : 0
      puff -= 1 / 60
      if (state.inside && puff <= 0 && s.effort > 0.25 && y - stage.groundAt(x, z) < 0.75 && s.stroke !== 'breaststroke') {
        puff = PUFF
        const back = 0.9
        stage.bubbles.sand(x + Math.sin(s.yaw) * back, stage.groundAt(x, z) + 0.05, z + Math.cos(s.yaw) * back, flow.x, 0.12, flow.z, 0.5, 0)
      }
      const { tank } = s.vitals!
      const text = !state.inside ? '' : state.led ? `Led out · ${lengthIn(state.out, settings.units)} to open water`
        : `Way out ${lengthIn(state.out, settings.units)}${tank === undefined || settings.demand === 1 ? '' : ` · Turn at ${Math.round(state.turnAt * 100)}% air`}`
      if (note.textContent !== text) note.textContent = text
      if (note.hidden !== !text) {
        note.hidden = !text
        speak(settings, text)
      }
    },
    frame() {
      // The eye need not be where the silt is.
      stage.silt = stage.within ? state.silt : 0
    },
  }
}
