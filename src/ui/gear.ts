import type { Game } from '../game/game'
import { gearList } from '../game/gear'
import { goals, swimwearColours } from '../game/goals'
import { el } from './dom'
import { button, Panel, tabs } from './goals'

export function gearScreen(game: Game, save: () => void) {
  const panel = new Panel(game, 'Gear')
  const { profile } = game
  const sections = ['Swimming', 'Diving', 'Boards', 'Swimwear']
  function show(section: string) {
    const list = el('section', { className: 'log-list' })
    const items = section === 'Swimwear' ? swimwearColours : gearList.filter(item =>
      section === (item.slot === 'board' ? 'Boards' : ['tank', 'wrist', 'belt'].includes(item.slot) ? 'Diving' : 'Swimming'))
    for (const item of items) {
      const { id, name, unlock } = item
      const locked = unlock && !profile.unlocked.includes(id)
      const selected = 'slot' in item ? profile.gear[item.slot] === id : profile.look.swimwearColour === item.colour
      const wear = button(selected ? 'Remove' : 'Wear', () => {
        if ('slot' in item) {
          if (selected) delete profile.gear[item.slot]
          else profile.gear[item.slot] = id
          game.swimmer.gear = profile.gear
        } else {
          if (selected) delete profile.look.swimwearColour
          else profile.look.swimwearColour = item.colour
        }
        save()
        show(section)
      })
      const title = el('h3', {}, name)
      if ('colour' in item) {
        const swatch = el('span', { className: 'swatch' })
        swatch.style.background = item.colour
        title.prepend(swatch)
      }
      const left = el('div', {}, title)
      if ('description' in item) left.append(el('p', {}, item.description))
      if (locked) left.append(el('small', {}, 'Complete “' + goals.find(g => g.id === unlock)?.name + '”'))
      list.append(el('article', {}, left, locked ? el('span', {}, 'Locked') : wear))
    }
    panel.render(tabs(sections, section, show), el('p', {}, 'Boards and scuba sets are used in their matching activities.'), list)
  }
  return () => { show(sections[0]!); panel.open(game.settings.keys.gear) }
}
