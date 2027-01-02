import type { Buddy } from '../people/buddy'
import { activities } from './activities'
import type { Game } from './game'
import { distance } from './races'
import { held } from './travel'
import { CHILLY } from '../sim/hazards'
import { watersOf, type Waters } from '../site/waters'
import { diveData } from './dive'
import { highlight, passage, trailAt } from './trails'
import { nameOf } from '../input/keys'
import { adopt } from './moment'
import { TICK, type Intent, type Vec3 } from '../sim/types'
import { icy } from '../site/sealife'

export function needsSuit({ warmth }: Waters, season: number) {
  return Math.min(warmth.top, warmth.deep) + Math.min(0, season) < CHILLY
}

export function tours(game: Game, buddy: () => Buddy) {
  const local = trailAt(game.site)
  let trail = local
  const waters = watersOf(game.site.info)
  const cold = icy(game.site.info)
  const { polar } = game.site.info
  const loan = () => cold || needsSuit(waters, game.herd.season?.temperature ?? 0)
  const ground = polar ? 'bottom' : 'reef'
  let activity: 'snorkel' | 'scuba' | undefined
  let index = 0, until = 0, low = false, turnUntil = 0, nextHint = 0
  let phase: 'float' | 'dive' | 'swim' | 'look' | 'stop' | 'rise' = 'swim'
  let subject: Vec3 | undefined, focus: Vec3 | undefined, depth = 0, remaining = 0, variant = 0
  const seen = new Set<string>()
  const floor = (p: { x: number; z: number }) => game.site.terrain.heightAt(p.x, p.z)
  const { sea } = game.environment
  /** Metres under still water, and back. */
  const deep = (y: number) => sea.level - y
  const level = (p: Vec3) => Math.max(1, Math.min(8.5, deep(floor(p)) - 1.45))
  const face = (at: Vec3, time: number) => {
    focus = at
    turnUntil = time + 1.7
  }
  const say = (text: string) => {
    game.hud.say('Guide · ' + text, 8)
    game.sound.active?.caption(text)
  }
  function leave() {
    if (!activity) return
    activity = undefined
    game.tourSuit = false
    game.guidance = undefined
    buddy().touring = false
    buddy().order = 'follow'
  }
  const extra = game.site.info.id === 'hanauma-bay'
  for (const option of ['snorkel', 'scuba', 'passage'] as const) {
    const earned = option === 'passage'
    if (earned && !extra) continue
    const id = earned ? 'snorkel' : option
    const route = earned ? passage : local
    const joined = () => activity === id && trail === route
    const key = earned ? 'passage' : 'tour/' + game.site.info.id + '/' + id
    const allowed = () => earned && !game.profile.goals.homecoming?.done ? 'Finish Homecoming first.' : !route ? 'No open trail here.' : !game.company?.buddy ? 'Wait for your buddy to arrive.' :
      game.flying ? 'Land the drone first.' : held(game) || (!activities.find(a => a.id === id)?.allowed(game) ? 'This activity is unavailable here.' :
        game.settings.shallow && route.stops.some(p => game.site.terrain.heightAt(p.x, p.z) < sea.level - 4) ? 'This trail goes deeper than 4 m. Turn off Avoid deep water in Comfort.' : '')
    ;(game.outings ??= []).push({
      id: key, name: earned ? 'Turtle Passage' : id === 'scuba' ? 'Scuba tour' : 'Snorkel tour',
      state: () => joined() ? 'Leave tour' : allowed() ? 'Blocked' : game.profile.totals[key] ? 'Again' : 'Join',
      story: () => joined() ? 'Leave the guide and continue swimming.' : allowed() || route!.name + ' · Follow your buddy to ' + route!.stops.length + (earned ? ' stops. ' : ' stops in ' + (!polar ? '5–8' : id === 'scuba' ? '6–9' : '3–5') + ' minutes. ') + (id === 'scuba' ? 'Descend together, follow the ' + ground + ' and stop on the way up.' : 'Swim on the surface or duck dive at stops.') + (loan() ? (polar ? ' The boat takes you out warm, in a heated vest on loan' : ' Full wetsuit on loan') + ' until you come ashore.' : '') + ' Return here to leave.',
      go() {
        if (joined()) { leave(); game.play(); say('Tour ended.'); return }
        if (allowed() || !route) return
        trail = route
        game.play()
        game.notebook.habitat.stop()
        game.controls.activity = game.choices.activity = game.swimmer.activity = activity = id
        const start = trail.stops[0]!, next = trail.stops[1]!
        game.drop(start.x, start.z)
        game.tourSuit = loan()
        if (polar && game.swimmer.vitals) game.swimmer.vitals.heat = 1
        game.controls.yaw = game.swimmer.yaw = Math.atan2(start.x - next.x, start.z - next.z)
        game.controls.pitch = -0.3
        buddy().join(game.company!.buddy!, game.swimmer, (x, z) => game.site.terrain.heightAt(x, z), false, sea.level)
        index = 0
        seen.clear()
        low = false
        variant = (game.profile.totals[key] ?? 0) + Math.floor(game.world.time)
        const mind = buddy(), a = game.swimmer.position
        mind.touring = true
        mind.reserve = 1
        depth = id === 'scuba' ? level(a) : 0.15
        const yaw = game.controls.yaw
        mind.anchor = { x: a.x - 2.7 * Math.sin(yaw), y: deep(polar ? 0.15 : depth), z: a.z - 2.7 * Math.cos(yaw) }
        Object.assign(game.company!.buddy!.body.position, mind.anchor, { y: a.y })
        mind.order = 'wait'
        phase = polar ? 'float' : id === 'scuba' ? 'dive' : 'swim'
        until = game.world.time + (polar ? 6 : 4)
        nextHint = 0
        focus = subject = undefined
        say(polar ? 'Float with me and settle your breathing before we set off.' : id === 'scuba' ? 'Going down together. Hold Dive and Equalise, then release to hover.' :
          'Stay on the surface with me. At stops you can duck dive for a closer look.')
      },
    })
  }
  function trim(input: Intent): Intent {
    if (activity !== 'scuba' || input.vertical || game.swimmer.mode !== 'underwater' || phase !== 'swim' || !input.forward) return input
    // Keep looking at the reef independent of the direction of the kick.
    return { ...input, pitch: Math.max(-0.5, Math.min(0.15, (deep(depth) - game.swimmer.position.y) * 1.5)) }
  }

  function tick() {
    if (!activity || !trail) return
    const { swimmer: s, world: { time }, company, profile, controls } = game
    const p = company?.buddy, v = s.vitals, mind = buddy(), a = s.position
    if (!p || !v || v.out || v.resting || s.activity !== activity || s.passage || game.flying) return leave()
    if (polar && (v.heat ?? 1) < 0.7) {
      leave()
      mind.order = 'up'
      mind.signal(p, 'up', time, a)
      say('Tour ended for warmth. ' + (s.mode === 'underwater' ? 'Rise slowly with me. ' : '') + 'Warm up in the boat or refuge.')
      return
    }
    const b = p.body.position, scuba = activity === 'scuba'
    const air = scuba ? Math.min(v.tank ?? 1, mind.reserve) : v.air / v.airFull
    if (air < 0.3 || v.snagged || v.flooded || mind.order === 'help') {
      if (!low) {
        low = true
        mind.signal(p, 'up', time, a)
        say(v.snagged || v.flooded ? 'Pause and clear the problem before continuing.' : 'Check your air and surface slowly.')
      }
      if (scuba && air < 0.3) { leave(); mind.order = 'up' }
      return
    }
    low = false
    if (subject && time >= turnUntil) {
      face(subject, time)
      mind.signal(p, 'point', time, subject)
      subject = undefined
    }
    if (focus && time < turnUntil && !game.settings.reducedMotion) {
      const yaw = Math.atan2(a.x - focus.x, a.z - focus.z) - controls.yaw
      controls.yaw += Math.atan2(Math.sin(yaw), Math.cos(yaw)) * 3.5 * TICK
      controls.pitch += (Math.atan2(focus.y - a.y, Math.max(1, distance(a, focus))) - controls.pitch) * 3 * TICK
    }
    const stop = trail.stops[index]!
    const label = (name: string, steer = false) => {
      game.guidance = { name: trail!.name + ' · ' + name, progress: index / trail!.stops.length, ...(steer ? { at: stop } : {}) }
    }
    const airCheck = () => 'Air check · ' + Math.round(air * 100) + '% left. Check your gauge and give me an OK.'
    if (phase === 'float') {
      if (time < until) return label('Float with your guide and settle your breathing')
      phase = scuba ? 'dive' : 'swim'
      mind.anchor!.y = deep(depth)
    }
    if (phase === 'dive') {
      label('Descend to ' + depth.toFixed(1) + ' m · ' + nameOf(game.settings.keys.dive) + ' dive · ' + nameOf(game.settings.keys.care) + ' equalise')
      if (time >= nextHint) {
        mind.signal(p, 'point', time, { ...b, y: floor(b) })
        if (nextHint && s.mode !== 'underwater') say('Hold ' + nameOf(game.settings.keys.dive) + ' to go down with me, and ' + nameOf(game.settings.keys.care) + ' to clear your ears.')
        nextHint = time + 10
      }
      if (time < until || s.mode !== 'underwater' || depth - deep(a.y) > 0.9 || Math.abs(depth - deep(b.y)) > 1) return
      phase = 'swim'
    }
    if (phase === 'stop') {
      const inBand = deep(a.y) >= 3 && deep(a.y) <= 6 && s.mode === 'underwater'
      if (inBand) remaining -= TICK
      remaining = Math.max(remaining, diveData.safetyStop)
      label('Safety stop · ' + Math.ceil(remaining) + ' s · ' + (inBand ? 'Hover here' : 'Return to 3–6 m'))
      if (remaining > 0) return
      phase = 'rise'
      mind.signal(p, 'up', time, a)
      say('Stop complete. Hold Rise without sprinting. Come up with me.')
    }
    if (phase === 'rise') {
      label('Slow ascent · ' + nameOf(game.settings.keys.rise) + ' rise')
      mind.anchor!.y = Math.min(deep(0.15), mind.anchor!.y + 0.145 * TICK, a.y + 0.65)
      if (s.mode !== 'surface' || deep(b.y) > 0.55) return
      return finish()
    }
    if (phase === 'look') {
      if (time < until) {
        if (time >= nextHint) {
          nextHint = Infinity
          if (scuba && index === Math.floor(trail.stops.length / 2)) {
            mind.signal(p, 'ok', time, a)
            say(airCheck())
          } else say(stop.story)
        }
        return
      }
      if (index === trail.stops.length - 1) {
        if (!scuba) return finish()
        phase = 'stop'
        remaining = Math.max(20, diveData.safetyStop)
        mind.anchor!.y = deep(Math.min(4.5, deep(floor(b)) - 0.8))
        mind.signal(p, 'up', time, a)
        say('Rise slowly to the safety stop. Hover between 3 and 6 m with me.')
        return
      }
      index++
      phase = 'swim'
      nextHint = time + 9
      const next = trail.stops[index]!
      face({ ...next, y: a.y - 5 }, time)
      return
    }
    if (time < until) { label('Stay with your guide'); return }
    const far = distance(stop, a)
    depth = scuba ? level(a) : 0.15
    const below = scuba && (s.mode !== 'underwater' || Math.abs(depth - deep(a.y)) > 1.2)
    label('Stop ' + (index + 1) + ' of ' + trail.stops.length + (scuba ? ' · ' + depth.toFixed(1) + ' m deep' : '') + (far <= 3.5 && !below ? ' · Wait for your buddy' : ''), far > 3.5)
    if (far > 3.5 || distance(stop, b) > 5 || below) {
      mind.order = 'guide'
      mind.anchor = { ...stop, y: deep(scuba ? Math.min(level(b), deep(a.y) + 1.2) : 0.15) }
      if (time >= nextHint) {
        nextHint = time + 22
        if (below) say(deep(a.y) < depth ? 'Ease down and equalise. Follow me just above the ' + ground + '.' : 'Rise gently above the ' + ground + '.')
        else if (index === 2 || index === 5) say(index === 2 ? 'Keep your kicks small and your fins clear of the bottom.' :
          scuba ? 'Release both valves to hover. Let the water support you.' : 'Keep your chin tucked so the snorkel tip stays clear.')
      }
      return
    }
    phase = 'look'
    mind.order = 'wait'
    mind.anchor = { ...b, y: deep(depth) }
    const sight = highlight(game, stop, seen)
    face(b, time)
    subject = sight.at
    mind.signal(p, 'ok', time, a)
    const cue = ['Look here', 'Over this way', 'See it?', 'Watch closely'][(index + variant) % 4]
    const dive = !scuba && sight.name && s.mode === 'surface' && deep(sight.at.y) > 0
    const invitation = dive ? 'Duck dive with ' + nameOf(game.settings.keys.dive) + ' to look below the surface' : cue
    say(sight.name ? invitation + ' · ' + sight.name + '. ' + sight.note : sight.note)
    // Divers spend longer on each leg in the heavier kit.
    const check = scuba && index === Math.floor(trail.stops.length / 2)
    until = time + (scuba ? check ? 14 : 10 : game.site.info.pool ? 19 : 16)
    nextHint = check || (!scuba && sight.name) ? time + 7 : Infinity
    label('Stop ' + (index + 1) + ' of ' + trail.stops.length + ' · Rest here')

    function finish() {
      const key = trail === passage ? 'passage' : 'tour/' + game.site.info.id + '/' + activity
      profile.totals[key] = (profile.totals[key] ?? 0) + 1
      game.save()
      leave()
      mind.signal(p!, 'ok', time, a)
      say('Trail complete. Thanks for swimming with me.')
    }
  }
  const PHASES = ['float', 'dive', 'swim', 'look', 'stop', 'rise'] as const
  function keep() {
    return activity && { activity, earned: trail === passage, phase, index, low, depth, remaining, variant, wait: Math.max(0, until - game.world.time), seen: [...seen] }
  }
  function resume(kept: unknown): string | undefined {
    const old = adopt({ activity: '', phase: '', index: 0, low: false, depth: 0, remaining: 0, variant: 0, wait: 0 }, kept)
    trail = extra && game.profile.goals.homecoming?.done && (kept as { earned?: boolean })?.earned ? passage : local
    const on = PHASES.find((p) => p === old.phase)
    if (!on || !trail?.stops[old.index] || old.activity !== game.swimmer.activity || (old.activity !== 'snorkel' && old.activity !== 'scuba')) return
    activity = old.activity
    game.tourSuit = loan()
    phase = on
    ;({ index, low, depth, remaining, variant } = old)
    until = game.world.time + old.wait
    nextHint = until + 3
    focus = subject = undefined
    seen.clear()
    for (const name of (kept as { seen?: unknown[] }).seen ?? []) if (typeof name === 'string') seen.add(name)
    buddy().touring = true
    return 'Your guide is beside you. ' + trail.name + ', stop ' + (index + 1) + ' of ' + trail.stops.length + '.'
  }
  return { tick, leave, trim, keep, resume }
}
