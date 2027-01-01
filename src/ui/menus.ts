import { assign, bindings, defaults, nameOf, physical, allowed, type Binding } from '../input/keys'
import type { Sex } from '../people/manner'
import type { Place } from '../site/places'
import type { Site } from '../site/site'
import type { Activity } from '../sim/types'
import { createChart } from './chart'
import { choice, el } from './dom'
import type { Settings } from './settings'

export interface Choices {
  /** Which of the days of the place: the usual one, then the others. */
  sea: number
  entry: string
  activity: Activity
  character: Sex
}

interface StartActions {
  /** Another day was chosen. */
  sea(): void
  /** Another way in was chosen. */
  entry(): void
  /** Another body was chosen. Settles once it can be seen. */
  character(sex: Sex): Promise<void>
  /** Settles once everyone else is on the beach, or cannot be. */
  company: Promise<void>
  start(): void
  drone(): void
}

const labels: Record<Binding, string> = {
  forward: 'Forward', left: 'Left', back: 'Back', right: 'Right', fast: 'Run or swim faster',
  rise: 'Rise or stand up', dive: 'Dive', stroke: 'Change stroke', activity: 'Change activity',
  earlier: 'Half an hour earlier', later: 'Half an hour later', torch: 'Dive torch',
  photo: 'Take photos', notebook: 'Notebook',
  camera: 'Change view', drone: 'Drone view', boat: 'Board or leave boat', skip: 'Skip guide',
  inspect: 'Study an animal', gear: 'Gear', goals: 'Goals', defend: 'Push an animal away',
}

export class StartScreen {
  readonly root = el('main', { className: 'start' })
  private readonly body = el('div', { className: 'start-body' })
  private readonly status = el('p', { className: 'status' })
  private readonly bar = el('progress', { max: 5, value: 1 })

  progress(value: number, message: string): void {
    this.bar.value = value
    this.status.textContent = message
  }

  private readonly credits = el('button', { type: 'button', className: 'quiet', hidden: true }, 'Credits')

  constructor(private readonly place: Place, private readonly elsewhere: string, onCredits: () => void) {
    this.bar.setAttribute('aria-label', `Loading ${place.name}`)
    this.status.setAttribute('role', 'status')
    this.credits.addEventListener('click', onCredits)
    this.root.append(
      el('div', { className: 'start-column' }, el('h1', {}, 'Bluebound'), this.heading(), this.body, this.bar, this.status, this.credits),
    )
    this.status.textContent = 'Reading the shape of the land and the sea floor…'
  }

  private heading(): HTMLElement {
    const { name, region } = this.place
    return el('p', { className: 'place' }, el('span', {}, name), ` ${region}`, el('a', { href: this.elsewhere }, 'Change place'))
  }

  ready(site: Site, choices: Choices, actions: StartActions): void {
    this.bar.value = 4
    void actions.company.finally(() => { this.bar.hidden = true })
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
    const days = [site.info.sea, ...(site.info.otherSeas ?? [])]
    const form = el(
      'form',
      {},
      createChart(site, choices.entry, (id) => {
        choices.entry = id
        name()
        actions.entry()
      }),
      ...(days.length > 1
        ? [
            choice(
              'What sea',
              'sea',
              days.map(({ name = 'Usual day', note }, n) => ({ value: String(n), label: name, ...(note && { note }) })),
              String(choices.sea),
              (n) => {
                choices.sea = Number(n)
                actions.sea()
              },
            ),
          ]
        : []),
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
    this.body.replaceChildren(form)
    this.credits.hidden = false
    void wait('People are arriving…', actions.company).then(() => {
      if (document.activeElement === document.body) go.focus({ preventScroll: true })
    })
  }

  fail(message: string): void {
    this.bar.hidden = true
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
  daylight: HTMLElement
  replay(): void
  resume(): void
  leave(): void
  elsewhere(): void
  drone(): void
  notebook(): void
  credits(): void
  changed(): void
}

export class PauseMenu {
  readonly root = el('dialog', { className: 'panel' })

  refresh = () => {}

  constructor(settings: Settings, actions: PauseActions) {
    const resume = el('button', { type: 'button', className: 'primary', autofocus: true }, 'Resume')
    resume.addEventListener('click', actions.resume)
    const leave = el('button', { type: 'button' }, 'Change entry point')
    leave.addEventListener('click', actions.leave)
    const elsewhere = el('button', { type: 'button' }, 'Change place')
    elsewhere.addEventListener('click', actions.elsewhere)
    const drone = el('button', { type: 'button' }, 'Drone view')
    drone.addEventListener('click', actions.drone)
    const notebook = el('button', { type: 'button' }, 'Notebook')
    notebook.addEventListener('click', actions.notebook)
    const credits = el('button', { type: 'button' }, 'Credits')
    credits.addEventListener('click', actions.credits)

    const replay = el('button', { type: 'button' }, 'Replay guide')
    replay.onclick = () => {
      actions.replay()
      hints.querySelector('input')!.checked = true
    }
    const slider = (label: string, key: 'volume' | 'nature' | 'music' | 'textSize') => {
      const text = key === 'textSize'
      const input = el('input', { type: 'range', min: text ? '80' : '0', max: text ? '150' : '100', step: '5', value: String(settings[key] * 100) })
      const output = el('output', {}, input.value + '%')
      input.oninput = () => {
        settings[key] = input.valueAsNumber / 100
        output.textContent = input.value + '%'
        actions.changed()
      }
      return el('label', { className: 'row' }, el('span', {}, label), input, output)
    }
    const speed = el('input', { type: 'range', min: '0.2', max: '3', step: '0.1', value: String(settings.sensitivity) })
    const shown = el('output', {}, settings.sensitivity.toFixed(1))
    speed.addEventListener('input', () => {
      settings.sensitivity = speed.valueAsNumber
      shown.textContent = settings.sensitivity.toFixed(1)
      actions.changed()
    })
    const toggle = (label: string, key: 'invert' | 'reducedMotion' | 'hints') => {
      const input = el('input', { type: 'checkbox', checked: settings[key] })
      input.addEventListener('change', () => {
        settings[key] = input.checked
        actions.changed()
      })
      return el('label', { className: 'row' }, el('span', {}, label), input)
    }
    const keys = el('dl', { className: 'keys' })
    const hints = toggle('Show hints', 'hints')
    const reset = el('button', { type: 'button' }, 'Reset keys')
    const help = el('p')
    help.setAttribute('role', 'status')
    const buttons = new Map<Binding, HTMLButtonElement>()
    let waiting: Binding | undefined
    this.refresh = () => {
      for (const [k, button] of buttons) {
        button.textContent = waiting === k ? '…' : nameOf(settings.keys[k])
        button.setAttribute('aria-label', labels[k] + ', ' + button.textContent)
      }
    }
    const cancel = () => {
      waiting = undefined
      help.textContent = 'Choose a key to change it. Shared keys swap places.'
      this.refresh()
    }
    for (const k of bindings) {
      const button = el('button', { type: 'button' })
      buttons.set(k, button)
      button.onclick = () => {
        waiting = k
        help.textContent = 'Press a letter, number, arrow, Space or Shift. Esc cancels.'
        this.refresh()
      }
      button.onblur = () => { if (waiting) cancel() }
      keys.append(el('dt', {}, button), el('dd', {}, labels[k]))
    }
    cancel()
    this.root.addEventListener('keydown', e => {
      if (!waiting || e.code === 'Tab') return
      e.preventDefault()
      if (e.repeat) return
      if (e.code === 'Escape') return cancel()
      const code = physical(e.code)
      if (!allowed(code) || e.ctrlKey || e.metaKey || e.altKey) return
      const other = bindings.find(k => settings.keys[k] === code && k !== waiting)
      assign(settings.keys, waiting, code)
      cancel()
      if (other) help.textContent = labels[other] + ' moved to ' + nameOf(settings.keys[other]) + '.'
      actions.changed()
    })
    reset.onclick = () => {
      Object.assign(settings.keys, defaults)
      cancel()
      actions.changed()
    }
    const remap = el('details', {}, el('summary', {}, 'Controls'), el('p', {}, 'Mouse to look · Wheel to zoom · Esc to pause'), help, keys, reset)

    this.root.setAttribute('aria-label', 'Paused')
    this.root.append(
      el('h2', {}, 'Paused'),
      el('div', { className: 'actions' }, resume, notebook, drone, replay, leave, elsewhere, credits),
      actions.daylight,
      remap,
      slider('All sound', 'volume'),
      slider('Nature', 'nature'),
      slider('Music', 'music'),
      slider('Text size', 'textSize'),
      hints,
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
    )
    this.root.addEventListener('cancel', (e) => {
      e.preventDefault()
      actions.resume()
    })
  }

  show(visible: boolean): void {
    if (visible && !this.root.open) {
      this.root.showModal()
      this.root.scrollTop = 0
    }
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
    el('p', {}, 'Ocean waves by transitking and jasinski via OpenGameArt · ',
      el('a', { href: import.meta.env.BASE_URL + 'licences/CC0.txt', target: '_blank' }, 'CC0 1.0')),
    close,
  )
  dialog.setAttribute('aria-label', 'Credits')
  close.addEventListener('click', () => dialog.close())
  return dialog
}
