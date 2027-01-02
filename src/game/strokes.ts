import { declare } from '../input/actions'
import { nameOf } from '../input/keys'
import { ready, styleOf, type Style } from '../sim/strokes'
import { el } from '../ui/dom'
import { saveSettings } from '../ui/settings'
import { timed } from './apnea'
import type { Feature, Game } from './game'

declare('forward', { label: 'Pull', when: (g) => !!g.swimmer.own })

/** Good strokes in a way of swimming until it is known. */
const KNOWN = 10
const ID = 'strokes'

/** Lets the player time every pull and kick, and teaches it the first time. */
export function strokes(game: Game): Feature {
  const { settings, hud, profile, controls } = game
  const marks = { pull: el('i'), kick: el('i') }
  const gauge = el('div', { className: 'rhythm', hidden: true, ariaHidden: 'true' }, el('span', {}, marks.pull, 'Pull'), el('span', {}, marks.kick, 'Kick'))
  game.attach(gauge)
  let style: Style | undefined
  let done = 0
  let step = 0
  let until = 0
  const shown = { pull: -1, kick: -1 }
  const upper = (text: string) => text[0]!.toUpperCase() + text.slice(1)
  const pull = () => (nameOf(settings.keys.forward).endsWith('tick') ? 'the stick pushed forward' : nameOf(settings.keys.forward))
  const kick = () => nameOf(settings.keys.fast)
  const known = (way: Style) => (profile.totals[`${ID}/${way}`] ?? 0) >= KNOWN

  const LESSONS: Readonly<Record<Style, () => readonly string[]>> = {
    crawl: () => [`Each press of ${pull()} is one pull, left and then right. Let the arm come through before the next.`,
      `${upper(kick())} is a kick. Kick as the hand goes in.`, 'Pull and kick together, then let yourself glide.'],
    breast: () => [`Each press of ${pull()} is a pull with both arms.`,
      `${upper(kick())} is a kick. Kick as the hands come together in front.`, 'Pull, kick, and then wait for the glide.'],
    deep: () => [`Each press of ${kick()} is a kick. Long and slow goes furthest on one breath.`,
      `${upper(pull())} is a pull with both arms, down to your sides. Look where you want to go.`, 'Kick, glide, and kick again as you slow down.'],
    frog: () => [`Each press of ${pull()} is a long pull down to your sides.`,
      `${upper(kick())} is a kick. Kick as the hands come forward.`, 'Pull, kick, and then glide for as long as it carries you.'],
  }
  const WRONG: Readonly<Record<Style, string>> = {
    crawl: 'Kick as the hand goes in', breast: 'First the arms, then the legs, then the glide', frog: 'First the arms, then the legs, then the glide', deep: '',
  }
  const say = (text: string, seconds: number) => {
    hud.say(text, seconds, step <= 3)
    game.sound.active?.caption(text)
    until = game.world.time + seconds
  }

  ;(game.outings ??= []).push({
    id: ID, name: 'Stroke by stroke',
    state: () => (settings.strokes === 'manual' ? 'On' : 'Try'),
    story: () => settings.strokes === 'manual' ? 'You time every pull and kick yourself. Choose this again to have it done for you.' :
      'Time every pull and kick yourself when swimming, snorkelling or freediving. Good rhythm glides far and saves breath. Also in Settings, under Game.',
    go() {
      settings.strokes = settings.strokes === 'manual' ? 'assisted' : 'manual'
      saveSettings(settings)
      game.play()
      hud.say(settings.strokes === 'assisted' ? 'Your strokes are timed for you' : game.swimmer.mode === 'walk' ? 'Your strokes are your own, once you swim' : 'Your strokes are your own', 4)
    },
  })

  return {
    arrive() {
      style = undefined
      // Whatever there is to say about the start comes first.
      until = 7
      gauge.hidden = true
    },
    intent(mine) {
      const s = game.swimmer
      if (settings.strokes !== 'manual' || s.crew || s.ride || s.passage) return mine
      return { ...mine, byHand: true, fast: mine.fast && s.mode !== 'surface' && s.mode !== 'underwater' }
    },
    action(action) {
      if (action !== 'auto' || !game.swimmer.own) return false
      controls.halt()
      say(`${upper(pull())} pulls and ${kick()} kicks, each time you press`, 4)
      return true
    },
    tick() {
      const s = game.swimmer
      const { own } = s
      if (!own) return
      const { time } = game.world
      const now = styleOf(s)
      if (now !== style) {
        style = now
        step = known(now) ? 9 : 0
        done = own.done
        until = Math.max(until, time + 0.5)
      }
      const fresh = own.done !== done
      if (fresh) {
        done = own.done
        if (own.last === 'good') profile.totals[`${ID}/${now}`] = (profile.totals[`${ID}/${now}`] ?? 0) + 1
      }
      if (time < until || game.mode !== 'play' || timed()) return
      if (step < 3) return say(LESSONS[now]()[step++]!, 6)
      if (!fresh || own.last === 'good' || own.flow > 0.55 || !settings.hints) return
      const text = own.last === 'early' ? 'Too soon. Let it come through, and glide' : WRONG[now]
      if (!text) return
      say(text, 3)
      until = time + 9
    },
    frame() {
      const { own } = game.swimmer
      const on = !!own && game.mode === 'play' && !game.flying
      if (gauge.hidden === on) gauge.hidden = !on
      if (!on) return
      for (const k of ['pull', 'kick'] as const) {
        const share = Math.round(ready(own[k]) * 40) / 40
        if (share === shown[k]) continue
        shown[k] = share
        marks[k].style.transform = `scaleX(${share})`
        marks[k].classList.toggle('ready', share === 1)
        marks[k].classList.toggle('poor', share < 1 && own[k].good < 0.6)
      }
    },
  }
}
