import { cueOf, speak } from '../ui/speech'
import { nameOf } from '../input/keys'
import { DiveCare } from '../sim/diveCare'
import { lostLines } from '../view/lostLine'
import { el } from '../ui/dom'
import type { Feature, Game } from './game'
import { diveData } from './dive'
import { adopt } from './moment'
import { trial } from './trial'

export function care(game: Game): Feature {
  const { hud, stage, settings } = game
  const lines = lostLines(game.site)
  stage.scene.add(lines)
  let nearby = false
  const status = el('output', { hidden: true })
  status.style.cssText = 'position:absolute;top:21%;left:50%;transform:translateX(-50%);background:#042630c9;color:white;padding:.48em 1em;border-radius:1.2em;text-align:center'
  hud.root.append(status)
  const lens = el('div')
  lens.style.cssText = 'position:absolute;inset:0;pointer-events:none;background:linear-gradient(177deg,transparent 58%,#ceffffaa 58.3%,#12556588 59%,#072835a8);backdrop-filter:blur(3px);mask-image:linear-gradient(177deg,transparent 57%,black 59%)'
  hud.root.prepend(lens)
  let state = new DiveCare()
  let next = 0
  let taught = false
  function cue(label: string, frequency: number, duration: number) {
    const m = game.sound.active
    if (!m) return
    m.caption(label)
    m.tone(m.close, frequency, frequency * 0.62, 0.24, duration)
    m.rush(m.close, frequency * 2, 0.24, duration)
  }
  return {
    name: 'care',
    keep: () => state.kept,
    resume(kept) {
      // Nobody starts off tangled.
      Object.assign(state, adopt(state.kept, kept))
      game.swimmer.vitals!.snagged = false
    },
    arrive() {
      for (const line of lines.children) line.userData.cut = false
      state = new DiveCare()
      next = 0
    },
    intent(input) {
      return state.move(input, game.swimmer.vitals?.narcosis ?? 0)
    },
    action(action) {
      if (action !== 'care') return false
      const s = game.swimmer
      if (s.vitals?.out) return true
      const result = state.clear(s, game.world.time)
      hud.say(result, 1.5, true)
      if (result === 'Equalised') cue('Ears pop', 430, 0.12)
      if (result === 'Mask clear') game.events.send('regulator', { swimmer: game.me, at: s.position, phase: 'clear' })
      if (result === 'Cut free') {
        for (const line of lines.children) if (line.position.distanceTo(s.position) < 2) line.userData.cut = true
      }
      if (result.endsWith('free')) cue('A soft snap', 750, 0.16)
      return true
    },
    tick() {
      if (game.mode !== 'play' || game.flying) return
      const { swimmer: s, world: { time, tick }, environment: { terrain, sea } } = game
      const { x, z } = s.position
      const v = s.vitals!
      const demand = trial.limits ? settings.demand : 1
      let hazard = trial.snag ? 'Fishing line' : ''
      if (tick % 6 === 0) {
        nearby = false
        for (const line of lines.children) {
          const dy = s.position.y - line.position.y
          const d = Math.hypot(x - line.position.x, z - line.position.z)
          line.visible = d < 23 && !line.userData.cut
          if (!line.visible || demand < 3 || s.mode !== 'underwater' || dy > 2.3 || dy < 0) continue
          if (d < 3.5) nearby = true
          if (dy < 1.5 && d < 0.32 + demand * 0.1 && !state.snag) hazard = 'Fishing line'
        }
      }
      if (!hazard && tick % 8 === 0 && stage.forest && s.mode === 'underwater' && s.effort > 0.4) {
        const radius = 0.12 * demand
        for (const p of stage.forest.plants) {
          if (Math.abs(x - p.x) < radius && Math.hypot(x - p.x, z - p.z) < radius) {
            hazard = 'Kelp'
            break
          }
        }
      }
      const caught = state.snag, flooded = v.flooded
      state.step(s, sea.height(x, z, time, terrain.heightAt(x, z)), demand, game.profile.skills.depth, time, hazard, trial.flood)
      v.snagged = !!state.snag
      if (!caught && state.snag) {
        trial.snag = false
        cue('A tug on your fins', 165, 0.44)
      } else if (caught && !state.snag) hud.say('You slipped free', 2)
      if (!flooded && v.flooded) {
        if (v.flooded === 'mask') trial.flood = false
        cue('Water gurgling', 540, 0.45)
      }
      if (!taught && s.ride?.phase !== 'wipeout' && demand >= 3 && state.depth > 0.65 && settings.hints && !v.out) {
        taught = true
        hud.say('Hold ' + nameOf(settings.keys.care) + ' as you descend to keep your ears clear.', 5, true)
      }
      if (state.ears > 0.24 && time >= next) {
        cue('Pressure in your ears', 115, 0.68)
        next = time + 2.2
      }
    },
    frame() {
      const s = game.swimmer, v = s.vitals!
      const key = nameOf(settings.keys.care)
      const wet = v.flooded === 'mask' && game.cameras.insideHead
      if (lens.hidden === wet) lens.hidden = !wet
      const stop = s.activity === 'scuba' && diveData.safetyStop > 0 && state.depth > 0 && state.depth <= 6
      const hint = v.out ? '' : state.snag ? state.snag + (s.gear?.knife ? ' · ' + key + ' cut free' :
        (state.tight > 0.5 ? ' tightening' : '') + ' · Stop, then ' + key + ' to untangle') :
        v.flooded ? key + (v.flooded === 'tube' ? ' · Blow out snorkel' : ' · Clear flooded mask') :
        state.depth >= 39.8 && s.activity === 'scuba' && settings.demand > 1 && trial.limits ? 'Depth limit · Rise slowly' :
        state.ears > 0.42 ? 'Ear pressure ' + Math.round(state.ears * 100) + '% · Hold ' + key + ' or rise' :
        stop ? (v.sharing ? 'Breathing from buddy' : 'Safety stop') + (state.depth < 3 ? ' · Ease down to resume the stop' : ' · Hover here') :
        nearby ? 'Loose fishing line · Give the orange float room' :
        v.sharing ? 'Breathing from buddy · Rise together' :
        (v.narcosis ?? 0) > 0.18 ? 'Narcosis · Rise slowly to clear your head' : ''
      if (status.textContent !== hint) {
        if (game.mode === 'play' && cueOf(status.textContent ?? '') !== cueOf(hint)) speak(settings, hint, true)
        status.textContent = hint
      }
      if (status.hidden !== !hint) status.hidden = !hint
    },
  }
}
