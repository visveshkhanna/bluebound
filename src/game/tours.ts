import type { Buddy } from '../people/buddy'
import type { Site } from '../site/site'
import { activities } from './activities'
import type { Game } from './game'
import { distance } from './races'
import { held } from './travel'

interface Trail {
  name: string
  stops: { x: number; z: number; story: string }[]
}

const trails: Record<string, Trail> = {
  'hanauma-bay': { name: 'Coral gardens', stops: [
    { x: -166, z: -199, story: 'Look down into the coral gardens. Fish shelter in the spaces between coral heads.' },
    { x: -166, z: -216, story: 'Watch for green turtles grazing on algae. Give them room to come up for air.' },
    { x: -166, z: -234, story: 'The bottom rises toward the crest. Watch how the swell steepens over the reef.' },
  ] },
  'waimea-bay': { name: 'Pinballs', stops: [
    { x: 109, z: 155, story: 'The rocks under Pinballs lift incoming waves. Watch for foam above the ledges.' },
    { x: 109, z: 138, story: 'Look for the line where the rock meets sand. Fish patrol both habitats here.' },
    { x: 109, z: 120, story: 'This is turtle feeding ground. Watch from here and leave a clear path to the surface.' },
  ] },
  'la-jolla': { name: 'Cove reef', stops: [
    { x: -589, z: 237, story: 'Here in the Cove, sandstone breaks the force of the waves.' },
    { x: -589, z: 220, story: 'Watch the rocky reef for bright orange garibaldi defending their patches.' },
    { x: -589, z: 199, story: 'The shelf slopes away here. Look out into deeper water for passing sea lions.' },
  ] },
  'sand-harbor': { name: 'Boulder garden', stops: [
    { x: -408, z: 302, story: 'These granite boulders were rounded where they lie, by frost, rain and waves. Look for the gaps beneath them.' },
    { x: -408, z: 286, story: 'Crayfish shelter under the stones by day. Look for a pair of claws at the edge of the shade.' },
    { x: -408, z: 268, story: 'Small redsides keep to the rocks, where trout find them harder to catch. Hold still and let them come back.' },
  ] },
  'fifty-metre-pool': { name: 'First breaths', stops: [
    { x: 1.25, z: 4, story: 'Stop and float here. Breathe slowly, and let each breath out take longer than the one before.' },
    { x: 1.25, z: -9, story: 'The floor begins to slope. Ease your ears early and often, before they ache.' },
    { x: 1.25, z: -19, story: 'Five metres of water below. Hang still, look up at the light, and practise keeping your depth.' },
  ] },
}

export function trailAt(site: Site): Trail | undefined {
  const { info, terrain } = site
  if (info.reef.trail?.length) return {
    name: info.reef.trail[0]!.title,
    stops: info.reef.trail.map(({ x, z, title, lines }) => ({ x, z, story: title + '. ' + lines.join(' ') })),
  }
  if (trails[info.id]) return trails[info.id]
  for (const r of info.regions) {
    for (const sign of [1, -1]) {
      const stops = [0, 8, 16].map(d => ({ x: r.x, z: r.z + sign * d, story: '' }))
      let open = true
      for (let d = 0; d <= 16; d++) {
        const z = r.z + sign * d
        if (terrain.heightAt(r.x, z) > -1.65 || Number.isFinite(terrain.roofAt(r.x, z))) open = false
      }
      if (!open) continue
      for (const [i, point] of stops.entries()) {
        const depth = Math.round(-terrain.heightAt(point.x, point.z))
        point.story = [r.name + '. Look down and see how far the daylight reaches.', 'The bottom here is about ' + depth + ' metres down. Look for the slope.', 'Look back toward ' + r.name + '. Notice how the light changes as you turn.'][i]!
      }
      return { name: r.name, stops }
    }
  }
}

export function tours(game: Game, buddy: () => Buddy) {
  const trail = trailAt(game.site)
  let activity: 'snorkel' | 'scuba' | undefined
  let index = 0, until = 0, low = false
  const say = (text: string) => {
    game.hud.say('Guide · ' + text, 8)
    game.sound.active?.caption(text)
  }
  function leave() {
    if (!activity) return
    activity = undefined
    game.guidance = undefined
    buddy().order = 'follow'
  }
  for (const id of ['snorkel', 'scuba'] as const) {
    const key = 'tour/' + game.site.info.id + '/' + id
    const allowed = () => !trail ? 'No open trail here.' : !game.company?.buddy ? 'Wait for your buddy to arrive.' :
      game.flying ? 'Land the drone first.' : held(game) || (!activities.find(a => a.id === id)?.allowed(game) ? 'This activity is unavailable here.' :
        game.settings.shallow && trail.stops.some(p => game.site.terrain.heightAt(p.x, p.z) < game.environment.sea.level - 4) ? 'This trail leaves the shallows.' : '')
    ;(game.outings ??= []).push({
      id: key, name: id === 'scuba' ? 'Scuba tour' : 'Snorkel tour',
      state: () => activity === id ? 'Leave tour' : game.profile.totals[key] ? 'Again' : 'Join',
      story: () => activity === id ? 'Leave the guide and continue swimming.' : allowed() || trail!.name + ' · Follow your buddy to ' + trail!.stops.length + ' stops. Stay close while they point things out. Return here to leave at any time.',
      go() {
        if (activity === id) { leave(); game.play(); say('Tour ended.'); return }
        if (allowed() || !trail) return
        game.play()
        game.notebook.habitat.stop()
        game.controls.activity = game.choices.activity = game.swimmer.activity = activity = id
        const start = trail.stops[0]!, next = trail.stops[1]!
        game.drop(start.x, start.z)
        game.controls.yaw = game.swimmer.yaw = Math.atan2(start.x - next.x, start.z - next.z)
        game.controls.pitch = -0.3
        buddy().join(game.company!.buddy!, game.swimmer, (x, z) => game.site.terrain.heightAt(x, z), false, game.environment.sea.level)
        index = 0
        low = false
        until = game.world.time + 2
        say('Stay close. Leave any time in Goals → Outings.')
      },
    })
  }
  function tick() {
    if (!activity || !trail) return
    const { swimmer: s, world: { time }, company, profile } = game
    const p = company?.buddy, v = s.vitals, mind = buddy()
    if (!p || !v || v.out || v.resting || s.activity !== activity || s.passage || game.flying) return leave()
    const air = activity === 'scuba' ? Math.min(v.tank ?? 1, mind.reserve) : v.air / v.airFull
    if (air < 0.3 || v.snagged || v.flooded || mind.order === 'help') {
      if (!low) {
        low = true
        mind.signal(p, 'up', time, s.position)
        say('Pause here. Check your air and surface slowly.')
      }
      if (mind.order !== 'help') mind.order = 'up'
      if (activity === 'scuba' && air < 0.3) { leave(); mind.order = 'up' }
      return
    }
    low = false
    if (time < until) return
    if (index === trail.stops.length) {
      const key = 'tour/' + game.site.info.id + '/' + activity
      profile.totals[key] = (profile.totals[key] ?? 0) + 1
      game.save()
      leave()
      mind.signal(p, 'ok', time, s.position)
      say('Trail complete. Thanks for swimming with me.')
      return
    }
    const stop = trail.stops[index]!
    game.guidance ??= { name: '', progress: 0 }
    game.guidance.at = stop
    game.guidance.name = trail.name + ' · Stop ' + (index + 1) + ' of ' + trail.stops.length
    game.guidance.progress = index / trail.stops.length
    if (distance(stop, s.position) > 4 || distance(stop, p.body.position) > 5) {
      mind.order = 'guide'
      if (mind.anchor?.z !== stop.z || mind.anchor.x !== stop.x) mind.anchor = { ...stop, y: 0 }
      return
    }
    mind.order = 'wait'
    mind.anchor = { ...p.body.position }
    mind.signal(p, 'point', time, { ...stop, y: game.site.terrain.heightAt(stop.x, stop.z) })
    say(stop.story + (activity === 'scuba' ? ' Air ' + Math.round(air * 100) + '%.' : ''))
    until = time + 9
    index++
  }
  return { tick, leave }
}
