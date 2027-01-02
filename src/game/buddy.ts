import { nameOf } from '../input/keys'
import { Buddy, paired } from '../people/buddy'
import type { Gesture } from '../people/manner'
import { el } from '../ui/dom'
import { Menu, type MenuItem } from '../ui/menus'
import { foot } from '../ui/screens'
import { lengthIn } from '../ui/units'
import type { Feature, Game } from './game'
import { aside } from './lookout'

export function buddy(game: Game): Feature {
  let mind = new Buddy()
  const { environment, events, hud, settings, profile } = game
  const floor = (x: number, z: number) => environment.terrain.heightAt(x, z)
  let until = 0
  const count = (key: string) => {
    profile.totals[key] = (profile.totals[key] ?? 0) + 1
    game.save()
  }
  events.on('submerged', () => {
    if (paired(game.swimmer.activity) && game.company?.buddy?.away === false) count('pairedDives')
  })
  events.on('rescued', () => {
    const p = game.company?.buddy
    if (p && game.swimmer.vitals?.resting) mind.rescue(p, game.swimmer, game.world.time, floor)
  })

  function menu() {
    const { swimmer: s, company, world, human } = game
    const p = company?.buddy
    if (!p || !paired(s.activity) || s.passage) {
      hud.say('Choose snorkelling, freediving or scuba to dive together')
      return
    }
    const a = s.position, b = p.body.position
    const distance = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
    const choose = (name: string, order: Buddy['order'], gesture: Gesture, note: string): MenuItem => ({
      name, note: () => note, go() {
        game.play()
        mind.order = order
        mind.anchor = { ...b }
        if (order === 'home') {
          const entry = game.site.info.entries.find(e => e.id === game.choices.entry)!
          mind.anchor = { x: entry.x, z: entry.z, y: 0 }
        }
        if (order === 'lead' && mind.goal) mind.anchor = { x: mind.goal.x, z: mind.goal.z, y: 0 }
        const pointing = gesture === 'point' && order === 'follow'
        if (pointing) {
          mind.anchor = { x: a.x - Math.sin(s.yaw) * 6, y: a.y + 6 * Math.sin(game.controls.pitch), z: a.z - Math.cos(s.yaw) * 6 }
        }
        if (gesture === 'ok') count('buddyOK')
        human.manner = { act: 'stand', seed: 0, gesture, since: world.time, gaze: mind.anchor }
        until = world.time + 2.3
        const reply = pointing ? 'point' : order === 'help' ? 'problem' : gesture === 'up' ? 'up' : 'ok'
        mind.signal(p, reply, world.time, pointing ? mind.anchor : a)
        hud.say('Buddy · ' + note, 4)
      },
    })
    const region = game.site.info.regions.filter(r => floor(r.x, r.z) < -1 && Math.hypot(r.x - a.x, r.z - a.z) > 6)
      .sort((u, v) => Math.hypot(u.x - a.x, u.z - a.z) - Math.hypot(v.x - a.x, v.z - a.z))[0]
    const items = [choose('OK · Follow', 'follow', 'ok', 'I’ll stay beside you'),
      choose('Wait here', 'wait', 'hail', 'I’ll wait here'),
      choose('Go up', 'up', 'up', 'Meet me at the surface'),
      choose('Look', 'follow', 'point', 'I’ll look where you point'),
      choose('Problem', 'help', 'problem', 'I’m coming over'),
      choose('Head home', 'home', 'point', 'Follow me back to shore')]
    if (s.activity === 'scuba') items.splice(3, 0, choose('Low air', 'help', 'low', 'I’ll bring my spare regulator'))
    if (region) {
      mind.goal = region
      items.splice(1, 0, choose('Lead me', 'lead', 'point', 'Follow me to ' + region.name))
    }
    const air = s.activity === 'scuba' ? ' · Air ' + Math.round(mind.reserve * 100) + '%' : ''
    const side = aside(a, game.controls.yaw, b)
    const where = Math.abs(side) > 2.3 ? 'behind' : Math.abs(side) < 0.6 ? 'ahead' : side > 0 ? 'left' : 'right'
    const title = 'Buddy · ' + lengthIn(distance, settings.units) + ' ' + where + air
    const screen = new Menu(0.6, 'Dive buddy', el('h2', {}, title), items, foot([['Enter', 'Signal']], { label: 'Back', go: game.back }))
    game.open(Object.assign(screen, { binding: 'buddy' as const }))
  }
  return {
    arrive() {
      mind = new Buddy()
      until = 0
      game.human.manner = undefined
    },
    action(action) {
      if (action !== 'buddy') return false
      if (!game.swimmer.vitals?.out && !game.swimmer.vitals?.resting) menu()
      return true
    },
    tick() {
      if (game.mode !== 'play' || game.flying) return
      const { swimmer: s, world, company } = game
      if (until && world.time >= until) {
        if (game.human.manner?.gesture) game.human.manner = undefined
        until = 0
      }
      const p = company?.buddy
      if (!p) return
      const message = mind.think(p, s, world, game.murk, floor, !!s.vitals?.snagged || (!!s.vitals?.flooded && s.mode === 'underwater'))
      if (message && !s.vitals?.out) {
        hud.say('Buddy · ' + message + ' · ' + nameOf(settings.keys.buddy) + ' signal', 4)
        game.sound.active?.caption('Buddy signals · ' + message)
      }
    },
  }
}
