import type { Sex } from '../people/manner'
import type { Site } from '../site/site'
import type { Activity } from '../sim/types'
import { createChart } from './chart'
import { choice, el } from './dom'
import type { Settings } from './settings'

export interface Choices {
  entry: string
  activity: Activity
  character: Sex
}

interface StartActions {
  /** Another way in was chosen. */
  entry(): void
  /** Another body was chosen. Settles once it can be seen. */
  character(sex: Sex): Promise<void>
  /** Settles once everyone else is on the beach, or cannot be. */
  company: Promise<void>
  start(): void
  drone(): void
}

const KEYS: [string, string][] = [
  ['W A S D', 'Move'],
  ['Mouse', 'Look and steer'],
  ['Shift', 'Run, or swim faster'],
  ['Space', 'Swim up, or stand in the shallows'],
  ['C', 'Dive'],
  ['Q', 'Freestyle or breaststroke'],
  ['E', 'Swimming or freediving'],
  ['V', 'First or third person'],
  ['Wheel', 'Camera distance'],
  ['F', 'Drone view'],
]

export class StartScreen {
  readonly root = el('main', { className: 'start' })
  private readonly body = el('div', { className: 'start-body' })
  private readonly status = el('p', { className: 'status' })
  private readonly credits = el('button', { type: 'button', className: 'quiet', hidden: true }, 'Credits')

  constructor(onCredits: () => void) {
    this.status.setAttribute('role', 'status')
    this.credits.addEventListener('click', onCredits)
    this.root.append(
      el('div', { className: 'start-column' }, el('h1', {}, 'Bluebound'), this.body, this.status, this.credits),
    )
    this.status.textContent = 'Reading the shape of the bay…'
  }

  ready(site: Site, choices: Choices, actions: StartActions): void {
    const go = el('button', { type: 'submit', className: 'primary' })
    const fly = el('button', { type: 'button' }, 'Look around by drone')
    fly.addEventListener('click', actions.drone)
    const name = () => {
      const entry = site.info.entries.find((e) => e.id === choices.entry)
      go.textContent = `Walk in from ${entry?.name ?? 'the beach'}`
    }
    name()
    // Nobody walks in as someone else, or before the beach has filled.
    const pending = new Set<string>()
    const wait = async (message: string, until: Promise<unknown>, failed: () => string = () => '') => {
      const show = (text: string) => {
        fly.disabled = go.disabled = pending.size > 0
        this.status.textContent = [...pending].at(-1) ?? text
      }
      pending.add(message)
      show('')
      const outcome = await until.then(() => '', failed)
      pending.delete(message)
      show(outcome)
    }
    let shown = choices.character
    const be = (character: Sex) => {
      choices.character = character
      const ready = actions.character(character).then(() => {
        if (choices.character === character) shown = character
      })
      void wait(`Getting the ${character} ready…`, ready, () => {
        if (choices.character === character) {
          choices.character = shown
          form.querySelector<HTMLInputElement>(`[name=character][value=${shown}]`)!.checked = true
        }
        return `The ${character} could not be loaded. Check your connection and choose again.`
      })
    }
    const form = el(
      'form',
      {},
      createChart(site, choices.entry, (id) => {
        choices.entry = id
        name()
        actions.entry()
      }),
      choice<Sex>(
        'Who to be',
        'character',
        [
          { value: 'man', label: 'Man' },
          { value: 'woman', label: 'Woman' },
        ],
        choices.character,
        be,
      ),
      choice<Activity>(
        'How to explore',
        'activity',
        [
          { value: 'swim', label: 'Swimming', note: 'Strokes at the surface' },
          { value: 'freedive', label: 'Freediving', note: 'Long glides below' },
        ],
        choices.activity,
        (activity) => (choices.activity = activity),
      ),
      go,
      fly,
    )
    form.addEventListener('submit', (e) => {
      e.preventDefault()
      if (!go.disabled) actions.start()
    })
    this.body.replaceChildren(
      el('p', { className: 'place' }, el('span', {}, site.info.name), ` ${site.info.region}`),
      form,
    )
    this.credits.hidden = false
    void wait('People are arriving…', actions.company).then(() => {
      if (document.activeElement === document.body) go.focus({ preventScroll: true })
    })
  }

  fail(message: string): void {
    const retry = el('button', { type: 'button', className: 'primary' }, 'Try again')
    retry.addEventListener('click', () => location.reload())
    this.status.textContent = ''
    const text = el('p', {}, message)
    text.setAttribute('role', 'alert')
    this.body.replaceChildren(text, retry)
  }

  show(visible: boolean): void {
    this.root.hidden = !visible
    if (visible) this.root.querySelector<HTMLButtonElement>('.primary')?.focus({ preventScroll: true })
  }
}

interface PauseActions {
  resume(): void
  leave(): void
  drone(): void
  credits(): void
  changed(): void
}

export class PauseMenu {
  readonly root = el('dialog', { className: 'panel' })

  constructor(settings: Settings, actions: PauseActions) {
    const resume = el('button', { type: 'button', className: 'primary', autofocus: true }, 'Resume')
    resume.addEventListener('click', actions.resume)
    const leave = el('button', { type: 'button' }, 'Change entry point')
    leave.addEventListener('click', actions.leave)
    const drone = el('button', { type: 'button' }, 'Drone view')
    drone.addEventListener('click', actions.drone)
    const credits = el('button', { type: 'button' }, 'Credits')
    credits.addEventListener('click', actions.credits)

    const speed = el('input', { type: 'range', min: '0.2', max: '3', step: '0.1', value: String(settings.sensitivity) })
    const shown = el('output', {}, settings.sensitivity.toFixed(1))
    speed.addEventListener('input', () => {
      settings.sensitivity = speed.valueAsNumber
      shown.textContent = settings.sensitivity.toFixed(1)
      actions.changed()
    })
    const toggle = (label: string, key: 'invert' | 'reducedMotion') => {
      const input = el('input', { type: 'checkbox', checked: settings[key] })
      input.addEventListener('change', () => {
        settings[key] = input.checked
        actions.changed()
      })
      return el('label', { className: 'row' }, el('span', {}, label), input)
    }
    const keys = el('dl', { className: 'keys' })
    for (const [key, does] of KEYS) keys.append(el('dt', {}, key), el('dd', {}, does))

    this.root.setAttribute('aria-label', 'Paused')
    this.root.append(
      el('h2', {}, 'Paused'),
      el('div', { className: 'actions' }, resume, drone, leave, credits),
      el('label', { className: 'row' }, el('span', {}, 'Mouse sensitivity'), speed, shown),
      toggle('Invert look', 'invert'),
      toggle('Reduce camera motion', 'reducedMotion'),
      choice(
        'Picture quality',
        'quality',
        [
          { value: 'low', label: 'Low' },
          { value: 'medium', label: 'Medium' },
          { value: 'high', label: 'High' },
        ],
        settings.quality,
        (quality) => {
          settings.quality = quality
          actions.changed()
        },
      ),
      keys,
    )
    this.root.addEventListener('cancel', (e) => {
      e.preventDefault()
      actions.resume()
    })
  }

  show(visible: boolean): void {
    if (visible && !this.root.open) this.root.showModal()
    if (!visible) this.root.close()
  }
}

export function createCredits(lines: readonly string[]): HTMLDialogElement {
  const close = el('button', { type: 'button', className: 'primary' }, 'Close')
  const dialog = el(
    'dialog',
    { className: 'panel' },
    el('h2', {}, 'Credits'),
    ...lines.map((line) => el('p', {}, line)),
    el(
      'p',
      {},
      'Drawn with Three.js, used under the ',
      el('a', { href: `${import.meta.env.BASE_URL}licences/three.txt`, target: '_blank' }, 'MIT licence'),
      '.',
    ),
    close,
  )
  dialog.setAttribute('aria-label', 'Credits')
  close.addEventListener('click', () => dialog.close())
  return dialog
}
