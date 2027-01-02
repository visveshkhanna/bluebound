import { DEEP_SURF } from './activities'
import type { Surfing, Tally } from '../sim/surf'
import { el } from '../ui/dom'
import { plainScreen } from '../ui/menus'
import { act } from '../ui/rows'
import { best } from './records'
import { held } from './travel'
import type { Game } from './game'

export const HEAT = 180
const limit = (n: number) => Math.min(1, Math.max(0, n))

export function judge(t: Tally, clean: boolean) {
  const wave = 2 * limit(t.waveHeight / 3.5)
  const speed = 2 * limit(t.topSpeed / 10)
  const cutback = t.cutback ? 0.5 : 0
  const tube = t.tubeRide ? 0.5 : 0
  const turns = 2 * limit((t.carved ?? 0) / Math.PI)
  const pocket = 2 * limit((t.critical ?? 0) / 4)
  const finish = clean ? 1 : 0
  const score = Math.round(100 * (wave + speed + turns + pocket + cutback + tube + finish)) / 100
  return { wave, speed, turns, pocket, cutback, tube, finish, score }
}

type Score = ReturnType<typeof judge>
export function podium(scores: Score[]) {
  const pair = scores.toSorted((a, b) => b.score - a.score).slice(0, 2)
  return { pair, total: Math.round(pair.reduce((sum, s) => sum + s.score, 0) * 100) / 100 }
}

export function surfHeat(game: Game, tow: () => void) {
  const site = game.site.info.id, id = 'heat/' + site
  let end = 0, last = -1
  const scores: Score[] = []
  const record = () => (game.profile.records[id]?.value ?? 0).toFixed(2)
  const reason = () => game.settings?.shallow ? DEEP_SURF : !game.site.sea.field.peel ? 'Choose a day with breaking waves in Explore.' :
    game.flying ? 'Land the drone first.' : game.swimmer.ride?.phase === 'paddle' || game.swimmer.ride?.phase === 'carry' ? '' : held(game)
  function stop() {
    if (!end) return
    end = 0
    if (game.swimmer.ride) delete (game.swimmer.ride as Surfing).paddleUntil
    game.guidance = undefined
  }
  ;(game.outings ??= []).push({
    id, name: 'Surf heat', state: () => end ? 'Leave heat' : reason() ? 'Blocked' : record() + ' / 20',
    story: () => end ? 'Leave this heat without a score and keep surfing.' : reason() ||
      'Three minutes. Your best two waves count. Pick a big wave, build speed, carve turns and stay near the breaking lip. Ride out cleanly. Cut back toward the curl and turn out again. Stay under the lip for 0.4 s for a tube ride. Each trick adds 0.5 once per wave, up to ten points total.',
    go() {
      if (end) { stop(); game.play(); game.hud.say('Heat ended. Free surfing.'); return }
      if (reason()) return
      game.play()
      game.notebook.habitat.stop()
      game.controls.activity = game.choices.activity = game.swimmer.activity = 'surf'
      tow()
      scores.length = 0
      last = -1
      end = game.world.time + HEAT
      const ride = game.swimmer.ride as Surfing
      ride.paddleUntil = game.world.time + 5
      game.hud.say('Five seconds to paddle out · Let this swell pass. Take the next green face.', 5)
    },
  })
  function score(t: Tally, clean: boolean) {
    if (!end || t.seconds < 1) return
    const result = judge(t, clean)
    scores.push(result)
    game.hud.say('Wave ' + scores.length + ' · ' + result.score.toFixed(2) + ' / 10', 4)
    last = -1
  }
  function tick(r?: Surfing) {
    if (!end) return
    if (!r || game.flying || game.swimmer.vitals?.out || game.swimmer.activity !== 'surf') return stop()
    const left = Math.ceil(end - game.world.time)
    if (left === last) return
    last = left
    if (left > 0) {
      const clock = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0')
      game.guidance = { name: 'Heat ' + clock + ' · ' + podium(scores).total.toFixed(2) + ' / 20', progress: 1 - left / HEAT }
      if (left === 30 || left === 10) game.hud.say(left + ' seconds left')
      return
    }
    if (r.tally) score(r.tally, false)
    stop()
    const { pair, total } = podium(scores)
    const high = best(game.profile, id, total, site, Date.now())
    game.profile.totals.heats = (game.profile.totals.heats ?? 0) + 1
    game.save()
    const board = plainScreen('Surf heat', total.toFixed(2) + ' / 20 · ' + (high ? 'New record' : 'Best ' + record()), game.play)
    const column = board.root.querySelector('.menu-column')!
    for (const s of pair) column.append(el('h3', {}, 'Wave ' + (scores.indexOf(s) + 1) + ' · ' + s.score.toFixed(2)),
      el('p', { className: 'small' }, 'Wave ' + s.wave.toFixed(1) + ' · Speed ' + s.speed.toFixed(1) + ' · Turns ' + s.turns.toFixed(1) + ' · Pocket ' + s.pocket.toFixed(1) + ' · Cutback ' + s.cutback + ' · Tube ride ' + s.tube + ' · Finish ' + s.finish))
    if (!pair.length) column.append(el('p', {}, 'No rides yet. Stand up as the wave catches you and ride for at least a second.'))
    column.append(act('Keep surfing', '', game.play, 'primary').root)
    game.open(board)
  }
  return { stop, tick, score, get on() { return !!end } }
}
