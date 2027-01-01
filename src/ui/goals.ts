import type { Game } from '../game/game'
import { goals, rewards } from '../game/goals'
import type { Course, Race } from '../game/races'
import { el } from './dom'
import './goals.css'

export function button(text: string, click: () => void) {
  return el('button', { type: 'button', onclick: click }, text)
}

export function tabs(names: string[], active: string, show: (name: string) => void) {
  return el('nav', {}, ...names.map(name => {
    const tab = button(name, () => show(name))
    tab.setAttribute('aria-pressed', String(active === name))
    return tab
  }))
}

export class Panel {
  readonly root = el('dialog', { className: 'panel logbook' })
  private key = ''
  constructor(private game: Game, private name: string) {
    game.attach(this.root)
    this.root.setAttribute('aria-label', name)
    this.root.oncancel = e => { e.preventDefault(); this.close() }
    this.root.onkeydown = e => {
      if (e.code !== this.key || e.repeat) return
      e.stopPropagation()
      e.preventDefault()
      this.close()
    }
  }

  open(key: string) {
    this.key = key
    this.game.halt(true)
    this.root.showModal()
    this.root.scrollTop = 0
  }

  render(...nodes: HTMLElement[]) {
    const close = button('Close', () => this.close())
    this.root.replaceChildren(el('header', {}, el('h2', {}, this.name), close), ...nodes)
  }

  close() {
    this.root.close()
    this.game.halt(false)
  }
}

export function goalScreen(game: Game, courses: Course[], race: () => Race | undefined, start: (course?: Course) => void, save: () => void) {
  const panel = new Panel(game, 'Goals')
  const { profile, site: { info } } = game
  const missions = 'Missions', skills = 'Skills', races = 'Races'
  function show(tab: string) {
    const nav = tabs([missions, skills, races], tab, show)
    if (tab === races) {
      const active = race()
      const list = el('section', { className: 'log-list' })
      if (active) list.append(button('Leave ' + active.course.name, () => { start(); show(tab) }))
      for (const c of courses) {
        const best = profile.records[c.id]
        const details = Math.round(c.metres) + ' m · ' + (best ? 'Best ' + best.value.toFixed(1) + ' s' : 'No time yet')
        const go = button('Start', () => { start(c); panel.close() })
        go.disabled = !!active || !!game.swimmer.passage || !!game.swimmer.ride || !!game.swimmer.vitals?.out
        list.append(el('article', {}, el('div', {}, el('h3', {}, c.name), el('p', {}, details)), go))
      }
      panel.render(nav, el('p', {}, 'Start takes you to the orange buoy at ' + courses[0]!.from + ' in swimming mode. Stay there for the countdown, then surface within 2 m of each buoy.'),
        ...(game.swimmer.passage || game.swimmer.ride ? [el('p', {}, 'Leave your boat or board to start.')] : []), list)
      return
    }
    const list = el('section', { className: 'log-list' })
    for (const goal of goals) {
      if (goal.site && goal.site !== info.id || !!goal.score !== (tab === skills)) continue
      const value = profile.goals[goal.id]?.progress ?? 0
      const selected = (profile.tracked ?? 'first') === goal.id
      const steps = goal.steps.map((s, i) => el('li', { className: i + 1 <= value * goal.steps.length ? 'completed' : '' }, s.text))
      const reward = rewards.find(item => item.unlock === goal.id)
      const body = el('div', {}, el('h3', {}, goal.name))
      if (goal.story) body.append(el('p', { className: 'story' }, goal.story))
      body.append(el('ol', {}, ...steps))
      if (reward) body.append(el('small', {}, (value === 1 ? 'Unlocked · ' : 'Unlocks · ') + reward.name))
      if (goal.score) body.append(el('progress', { value, max: 1, ariaLabel: goal.name }))
      const track = button(selected ? 'Untrack' : 'Track', () => {
        profile.tracked = selected ? 'none' : goal.id
        save()
        show(tab)
      })
      list.append(el('article', {}, body, value === 1 ? el('strong', {}, 'Complete') : track))
    }
    panel.render(nav, el('p', {}, tab === skills ? 'Personal bests count across all places.' : info.name + ' · Complete each story in order. Track one for directions.'), list)
  }
  return (near: boolean) => {
    show(near || race() ? races : missions)
    panel.open(game.settings.keys.goals)
  }
}
