import { tours } from './tours'
import { device } from '../input/device'
import { nameOf, padCap } from '../input/keys'
import { Buddy, paired } from '../people/buddy'
import type { Gesture } from '../people/manner'
import { el } from '../ui/dom'
import type { Signal } from '../input/signals'
import { lengthIn } from '../ui/units'
import type { Feature, Game } from './game'
import { adopt } from './moment'
import { trial } from './trial'
import { layer } from '../sim/step'
import { aside } from './lookout'

const ORDERS: readonly Buddy['order'][] = ['follow', 'wait', 'lead', 'guide', 'home', 'help', 'up']

export function buddy(game: Game): Feature {
  let mind = new Buddy()
  const tour = tours(game, () => mind)
  const { environment, events, hud, settings, profile } = game
  const floor = (x: number, z: number) => layer(environment, game.swimmer.position).terrain.heightAt(x, z)
  game.ahead = (at) => {
    mind.order = at ? 'guide' : 'follow'
    if (at) mind.anchor = { ...at }
  }
  const { signals } = game.controls
  const heading = el('strong')
  const choices = el('div')
  const footer = el('small')
  const panel = el('section', { className: 'buddy-signals', hidden: true }, heading, choices, footer)
  hud.root.append(panel)
  let until = 0
  let openedFor = ''
  const count = (key: string) => {
    profile.totals[key] = (profile.totals[key] ?? 0) + 1
    game.save()
  }
  events.on('submerged', () => {
    if (paired(game.swimmer.activity) && game.company?.buddy?.away === false) count('pairedDives')
  })
  events.on('rescued', () => {
    const p = game.company?.buddy
    if (p && game.swimmer.vitals?.resting) mind.rescue(p, game.swimmer, game.world.time, floor, environment.sea.level)
  })

  function menu() {
    const { swimmer: s, company, world, human } = game
    const p = company?.buddy
    if (!p || !paired(s.activity) || s.passage) {
      hud.say('Choose snorkelling, freediving or scuba to dive together')
      return
    }
    const a = s.position, b = p.body.position
    const choose = (name: string, order: Buddy['order'], gesture: Gesture, note: string): Signal => ({
      name, send() {
        if (game.swimmer !== s || s.vitals?.out || s.vitals?.resting || s.passage || !paired(s.activity)) return
        if (mind.touring && gesture === 'ok') {
          count('buddyOK')
          mind.signal(p, 'ok', world.time, a)
          hud.say('Guide · OK. Stay with me.', 3)
          return
        }
        tour.leave()
        if ((order === 'help' || order === 'up' || order === 'home') && game.leadOut?.()) return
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
      items.splice(1, 0, choose('Lead to ' + region.name, 'lead', 'point', 'Follow me to ' + region.name))
    }
    openedFor = s.activity
    signals.show(items, performance.now())
    const numbers = device.now === 'keys'
    choices.replaceChildren(...items.map(({ name }, index) => {
      const button = el('button', { type: 'button', tabIndex: -1 }, ...(numbers ? [el('kbd', {}, String(index + 1))] : []), name)
      button.onclick = () => signals.pick(index)
      return button
    }))
    footer.textContent = device.now === 'pad' ? `${padCap('up')} ${padCap('down')} choose · ${padCap('south')} send · ${padCap('east')} close` :
      numbers ? nameOf(settings.keys.buddy) + ' or Esc to close' : 'Tap one, or Buddy to close'
  }

  function updatePanel() {
    const { swimmer: s, company } = game
    const p = company?.buddy
    if (!signals.open && panel.hidden) return
    if (!p || p.away || s.activity !== openedFor || s.passage || s.vitals?.out || s.vitals?.resting || game.flying || game.mode !== 'play') signals.close()
    if (panel.hidden === signals.visible) panel.hidden = !signals.visible
    if (!p || panel.hidden) return
    if (device.now === 'pad') for (let i = 0; i < choices.children.length; i++) choices.children[i]!.classList.toggle('lit', i === signals.at)
    const a = s.position, b = p.body.position
    const distance = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
    const air = s.activity === 'scuba' ? ' · Air ' + Math.round(mind.reserve * 100) + '%' : ''
    const side = aside(a, game.controls.yaw, b)
    const where = Math.abs(side) > 2.3 ? 'behind' : Math.abs(side) < 0.6 ? 'ahead' : side > 0 ? 'left' : 'right'
    const title = 'Buddy · ' + lengthIn(distance, settings.units) + ' ' + where + air
    if (heading.textContent !== title) heading.textContent = title
  }
  return {
    name: 'buddy',
    keep() {
      const p = game.company?.buddy
      if (!p || p.away) return
      const { order, reserve, anchor } = mind
      return { order, reserve, anchor, at: p.body.position, tour: tour.keep() }
    },
    resume(kept) {
      const p = game.company?.buddy
      const { swimmer: s } = game
      if (!p || !kept || s.passage || !paired(s.activity)) return
      const old = kept as { anchor?: unknown; at?: unknown; tour?: unknown }
      mind.join(p, s, floor, false, environment.sea.level)
      const { order, reserve } = adopt({ order: 'follow', reserve: 1 }, kept)
      mind.order = ORDERS.find((o) => o === order) ?? 'follow'
      // Enough for two to come up on.
      mind.reserve = Math.max(0.3, reserve)
      mind.anchor = adopt({ x: s.position.x, y: s.position.y, z: s.position.z }, old.anchor)
      if (p.body.prone) {
        const { x, y, z } = adopt({ ...p.body.position }, old.at)
        if (floor(x, z) < y && Math.hypot(x - s.position.x, z - s.position.z) < 40) Object.assign(p.body.position, { x, y, z })
      }
      return tour.resume(old.tour)
    },
    frame: updatePanel,
    intent: tour.trim,
    arrive() {
      signals.close()
      tour.leave()
      mind = new Buddy()
      until = 0
      game.human.manner = undefined
    },
    action(action) {
      if (action !== 'buddy') return false
      if (signals.open) {
        signals.close()
        return true
      }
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
      tour.tick()
      const message = mind.think(p, s, world, game.murk, floor,
        !!s.vitals?.snagged || (!!s.vitals?.flooded && s.mode === 'underwater'), settings.demand === 1 || !trial.limits)
      if (message && !mind.touring && !s.vitals?.out) {
        hud.say('Buddy · ' + message + ' · ' + nameOf(settings.keys.buddy) + ' OK · hold for signals', 4)
        game.sound.active?.caption('Buddy signals · ' + message)
      }
    },
  }
}
