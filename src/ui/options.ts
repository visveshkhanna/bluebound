import { PAD_BUTTONS, type PadButton, type PadUse } from '../input/actions'
import { device, handheld } from '../input/device'
import { allowed, assign, bindings, capOf, layOut, padCap, physical, type Binding } from '../input/keys'
import { WORDS, type Body } from '../site/waters'
import { quiet, speak, voices } from './speech'
import { el } from './dom'
import { act, custom, explain, flip, pick, slide, type Help, type Row } from './rows'
import { foot, type Screen } from './screens'
import { Tabs } from './tabs'
import { guest } from '../game/keeping'
import { createSettings, HELD, FRAME_LIMITS, presetOf, type Demand, type Graphics, type Settings } from './settings'

export const KEY_NAMES: Record<Binding, string> = {
  forward: 'Forward', left: 'Left', back: 'Back', right: 'Right', fast: 'Run or swim faster',
  rise: 'Rise or stand up', dive: 'Dive', stroke: 'Change stroke or steering', activity: 'Change activity',
  earlier: 'Half an hour earlier', later: 'Half an hour later', torch: 'Dive torch',
  photo: 'Take photos', notebook: 'Notebook',
  camera: 'Change view', drone: 'Drone view', boat: 'Board or leave a boat', call: 'Call the boat, or anchor', skip: 'Skip guide',
  use: 'Use nearest / hold to record', recorder: 'Take out recorder',
  inspect: 'Study an animal', gear: 'Gear', goals: 'Goals', defend: 'Push an animal away',
  care: 'Equalise, clear or untangle', buddy: 'Buddy OK / hold for signals',
  auto: 'Keep moving forward', level: 'Level the view', more: 'Quick menu',
  lookLeft: 'Look left', lookRight: 'Look right', lookUp: 'Look up', lookDown: 'Look down',
}

const PAD_USES: readonly { value: PadUse; label: string }[] = [
  { value: 'act', label: 'What is offered' }, ...bindings.filter((b) => !['forward', 'left', 'back', 'right'].includes(b)).map((value) => ({ value, label: KEY_NAMES[value] })),
  { value: 'pause', label: 'Pause' }, { value: 'none', label: 'Nothing' },
]
const HAND_KEYS = ['keys', 'sensitivity', 'invert', 'sprint', 'holds', 'hands', 'pad', 'padLook', 'deadZone', 'padSticks', 'padNames', 'rumble', 'touchLook', 'touchSize', 'stickSide', 'fullScreen', 'tilt', 'tiltLook'] as const

const demands = (words: (typeof WORDS)[Body]): { value: Demand; label: string; help: string }[] => [
  { value: 1, label: '1  Drift', help: 'Your breath never runs out, you never tire, and nothing attacks.' },
  { value: 2, label: '2  Easy', help: 'Gentle limits. Ears and masks clear automatically. Animals may warn you off, but never bite.' },
  { value: 3, label: '3  Real', help: 'Beginner limits. Equalise on descent and clear water from your mask or snorkel. Dangerous animals rarely attack.' },
  { value: 4, label: '4  Hard', help: 'Breath and strength run down faster, and animals lose patience sooner.' },
  { value: 5, label: '5  ' + words.full, help: 'Real human limits, cold water and bold predators. Watch your depth and know your way out.' },
]

const LEVELS = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
] as const

const percent = (n: number) => `${Math.round(n * 100)}%`

interface Tab {
  id: string
  name: string
  rows: Row[]
  /** What a reset of this tab puts back. */
  keys: readonly (keyof Settings)[]
}

interface OptionActions {
  /** The water of the place, for how to speak of it. */
  body: Body
  /** Something was changed, and has to take effect and be saved. */
  changed(): void
  /** Shows the guide again. Only while there is a swim to go back to. */
  replay?: (() => void) | undefined
  /** Starts looking by tilt and returns what became of it, for the player to read. */
  tilt?(): Promise<string>
  /** Opens the family settings. */
  family?(): void
  /** Whether progress is kept from now on. */
  keeping?(what: Settings['keep']): void
  /** Pixels that the picture is drawn with, and frames shown in the last second. */
  measure(): { width: number; height: number; fps: number }
  back(): void
}

/** The settings, as tabs of lines with a panel that explains the one chosen. */
export class Options implements Screen {
  readonly root = el('section', { className: 'options' })
  readonly reach = 0.58
  private parts: Tab[]
  private readonly tabs: Tabs
  private readonly list = el('div', { className: 'lines' })
  private readonly name = el('h3')
  private readonly text = el('div', { className: 'explain-text' })
  private readonly rate = el('p', { className: 'rate' })
  private readonly keyRows = new Map<Binding, { button: HTMLButtonElement; note: HTMLElement; root: HTMLElement }>()
  private timer = 0
  private waiting: Binding | undefined
  private clash: { code: string; other: Binding } | undefined

  constructor(private readonly settings: Settings, private readonly actions: OptionActions) {
    this.parts = this.build()
    globalThis.speechSynthesis?.addEventListener('voiceschanged', () => {
      this.parts = this.build()
      if (this.root.isConnected && this.parts[this.tabs.at]?.id === 'sound') this.turn(this.tabs.at, true)
    })
    this.tabs = new Tabs(this.parts.map((p) => p.name), (to, byHand) => this.turn(to, byHand))
    this.root.setAttribute('role', 'dialog')
    this.root.setAttribute('aria-label', 'Settings')
    this.root.append(
      el('header', {}, el('h2', {}, 'Settings'), this.tabs.root),
      this.list,
      el('aside', { className: 'plate explain' }, this.name, this.text, this.rate),
      foot([['↑ ↓', 'Choose'], ['← →', 'Change'], ['Q E', 'Tab']], { label: 'Back', go: actions.back }),
    )
    this.text.setAttribute('aria-live', 'polite')
    explain(this.list, (help) => this.tell(help))
    this.tabs.go(0, false)
  }

  open(): void {
    for (const row of this.parts[this.tabs.at]!.rows) row.refresh()
    this.timer = window.setInterval(() => this.measure(), 500)
    this.measure()
  }

  close(): void {
    quiet()
    clearInterval(this.timer)
    this.listen(undefined)
  }

  /** Reads every key and value again, as when the keyboard layout turns out to be another. */
  refresh(): void {
    for (const tab of this.parts) for (const row of tab.rows) row.refresh()
  }

  key(e: KeyboardEvent): boolean | void {
    if (this.waiting) return this.capture(e)
    return this.tabs.key(e)
  }

  private turn(n: number, focus: boolean): void {
    this.listen(undefined)
    const tab = this.parts[n]!
    for (const row of tab.rows) row.refresh()
    this.list.replaceChildren(...tab.rows.map((r) => r.root))
    this.list.scrollTop = 0
    this.list.dataset.tab = tab.id
    this.measure()
    if (focus) this.list.querySelector<HTMLElement>('[data-item]')?.focus({ preventScroll: true })
  }

  private tell({ name, text }: Help): void {
    this.name.textContent = name
    this.text.replaceChildren(...text.split('\n\n').map((t) => el('p', {}, t)))
  }

  private measure(): void {
    this.rate.hidden = this.parts[this.tabs.at]!.id !== 'graphics'
    if (this.rate.hidden) return
    const { width, height, fps } = this.actions.measure()
    this.rate.replaceChildren(el('strong', {}, fps ? `${Math.round(fps)} frames a second` : 'Measuring…'), ` at ${width} × ${height}`)
  }

  private build(): Tab[] {
    const local = voices()
    const { settings, actions } = this
    const words = WORDS[actions.body]
    const held = (help: string) => () => (settings.family ? 'The family settings hold this. A grown-up can turn them off under “Family settings” on the Game tab.' : help)
    const keep = <K extends keyof Settings>(key: K) => ({
      read: () => settings[key],
      write: (value: Settings[K]) => {
        if (settings.family && (HELD as readonly string[]).includes(key)) return
        settings[key] = value
        if (['spoken', 'voice', 'speechRate', 'speechVolume', 'volume'].includes(key)) quiet()
        actions.changed()
      },
    })
    /** Part of the picture, which no longer matches the preset once it is changed. */
    const part = <K extends keyof Graphics>(key: K) => ({
      read: () => settings[key],
      write: (value: Settings[K]) => {
        settings[key] = value
        settings.custom = true
        preset.refresh()
        actions.changed()
      },
    })
    const graphics: Row[] = []
    const preset: Row = pick<Settings['quality'] | 'custom'>({
      name: 'Preset',
      help: 'Sets every part of the picture below at once.',
      options: [...LEVELS.map((l) => ({ ...l, help: { low: 'For older and smaller computers.', medium: 'A balance of looks and speed.', high: 'Everything this game can draw.' }[l.value] })), { value: 'custom', label: 'Custom', help: 'You have set the parts yourself.' }],
      read: () => (settings.custom ? 'custom' : settings.quality),
      write: (value) => {
        settings.custom = value === 'custom'
        if (value !== 'custom') Object.assign(settings, { quality: value }, presetOf(value))
        actions.changed()
        for (const row of graphics) row.refresh()
      },
    })
    const whole = (n: number) => String(Math.round(n))
    graphics.push(
      slide({ name: 'Resolution', help: 'How sharply the picture is drawn. Lower it first if the game is not smooth.', from: 0.35, to: 1, step: 0.05, text: percent, parts: 13, ...part('resolution') }),
      pick({ name: 'Shadows', help: 'Sharpness of the shadows that the sun throws.', options: [{ value: 'off', label: 'Off', none: true }, ...LEVELS], ...part('shadows') }),
      pick({ name: words.life, help: `How many fish there are, and how thickly ${words.plants}.`, options: LEVELS, ...part('density') }),
      pick({ name: 'View distance', help: 'How far away rocks, plants and fish are still drawn in full.', options: LEVELS, ...part('distance') }),
      pick({ name: 'Water detail', help: 'Fineness of waves and foam. Low also leaves out wakes, bubbles and glints on the lens.', options: LEVELS, ...part('water') }),
    )
    const resets = (name: string, keys: readonly (keyof Settings)[]) =>
      act(`Reset ${name}`, 'Puts everything on this tab back to how it was when you first played.', () => {
        quiet()
        const fresh = createSettings()
        for (const key of keys) Object.assign(settings, { [key]: fresh[key] })
        actions.changed()
        this.refresh()
      }, 'reset')
    const tab = (id: string, name: string, keys: readonly (keyof Settings)[], rows: Row[]): Tab => ({ id, name, keys, rows: [...rows, resets(name.toLowerCase(), keys)] })

    const padSeen = () => device.now === 'pad' || [...(navigator.getGamepads?.() ?? [])].some(Boolean)
    const touched = () => handheld || device.now === 'touch' || settings.hands === 'mouse' || navigator.maxTouchPoints > 0
    /** A line that is left out while it would mean nothing. */
    const only = (row: Row, when: () => boolean): Row => ({
      root: row.root,
      refresh() {
        row.root.hidden = !when()
        row.refresh()
      },
    })
    const heading = (text: string): Row => ({ root: el('h3', { className: 'lines-heading' }, text), refresh() {} })

    return [
      tab('game', 'Game', ['demand', 'hints', 'units', 'stance', 'strokes', 'byHand'], [
        pick({ name: 'Demand', help: held(`How much the ${words.water} asks of you.`), options: demands(words), ...keep('demand') }),
        flip({ name: 'Hints', help: 'Shows which keys are useful when something changes, and the guide for a first swim.', ...keep('hints') }),
        pick({ name: 'Units', help: 'For depth, distance, weight and temperature.', options: [{ value: 'metric', label: 'Metres' }, { value: 'imperial', label: 'Feet' }], ...keep('units') }),
        pick({ name: 'Surf stance', help: 'How you stand on a surfboard. Regular puts the left foot forward, goofy the right.', options: [{ value: 'regular', label: 'Regular' }, { value: 'goofy', label: 'Goofy' }], ...keep('stance') }),
        pick({ name: 'Swimming strokes', help: 'Manual lets you time every pull and kick when swimming, snorkelling or freediving. Good rhythm glides far and saves breath.', options: [{ value: 'assisted', label: 'Assisted' }, { value: 'manual', label: 'Manual' }], ...keep('strokes') }),
        flip({ name: 'Paddle and sail by hand', help: 'In a kayak or on a board each key is a stroke on that side, and in a dinghy you hold the sheet yourself. Q changes it on the water.', ...keep('byHand') }),
        ...(guest || !actions.keeping ? [] : [pick<Settings['keep']>({
          name: 'Keep', help: 'What stays on this device after you close the game.',
          options: [
            { value: 'all', label: 'Everything', help: 'Progress, records, photographs and the place where you stopped.' },
            { value: 'settings', label: 'Settings only', help: 'What you do from now on ends with this tab. What was kept earlier stays as it is, and comes back when you keep everything again.' },
          ],
          read: () => settings.keep,
          write: (value) => {
            settings.keep = value
            actions.keeping!(value)
            actions.changed()
          },
        })]),
        act('Family settings', 'Gentle danger, calm animals and shallow water, held in place until a grown-up changes them. Four digits can lock them. That is a convenience, not security.', () => actions.family?.()),
        act('Play the guide again', 'Takes you through looking, walking in, swimming and diving once more.', () => {
          settings.guided = false
          settings.hints = true
          actions.changed()
          this.refresh()
          if (actions.replay) actions.replay()
          else this.tell({ name: 'Play the guide again', text: 'The guide will start with your next swim.' })
        }),
      ]),
      tab('graphics', 'Graphics', ['quality', 'custom', 'resolution', 'shadows', 'density', 'distance', 'water', 'fov', 'frameLimit', 'showFps'], [
        preset,
        ...graphics,
        slide({ name: 'Field of view', help: 'How much you see at once. A wide view helps you notice what comes from the side. First person shows a little more.', from: 45, to: 85, step: 1, text: (n) => `${whole(n)}°`, parts: 8, ...keep('fov') }),
        pick({ name: 'Frame limit', help: 'Fewer frames keep a laptop cooler and quieter.', options: FRAME_LIMITS.map((value) => ({ value: value as number, label: value ? `${value} a second` : 'None', none: !value })), ...keep('frameLimit') }),
        flip({ name: 'Show frame rate', help: 'Keeps the number of frames a second in the corner while you swim.', ...keep('showFps') }),
      ]),
      tab('sound', 'Sound', ['volume', 'nature', 'music', 'voices', 'interface', 'spoken', 'voice', 'speechVolume', 'speechRate'], [
        slide({ name: 'Everything', help: 'The loudness of all sound together.', from: 0, to: 1, step: 0.05, text: percent, ...keep('volume') }),
        slide({ name: 'Nature', help: words.sounds, from: 0, to: 1, step: 0.05, text: percent, ...keep('nature') }),
        slide({ name: 'Music', help: 'Quiet music follows discoveries, danger and night. Set to zero for silence.', from: 0, to: 1, step: 0.05, text: percent, ...keep('music') }),
        slide({ name: 'Voices', help: `People on the ${words.shore} and in the water.`, from: 0, to: 1, step: 0.05, text: percent, ...keep('voices') }),
        flip({ name: 'Spoken guide', help: local.length ? 'Reads hints, warnings and animal notes with a voice on this device.' : 'No local voice is available. Captions still appear.', ...keep('spoken') }),
        pick({ name: 'Guide voice', help: 'Only voices on this device can read the guide.', options: [
          { value: '', label: local.length ? 'Automatic' : 'No local voice' },
          ...local.map(v => ({ value: v.voiceURI, label: v.name, help: v.lang })),
        ], ...keep('voice') }),
        slide({ name: 'Reading speed', help: 'How quickly the guide speaks.', from: 0.5, to: 2, step: 0.1, text: n => n.toFixed(1) + '×', parts: 15, ...keep('speechRate') }),
        slide({ name: 'Guide volume', help: 'The loudness of the spoken guide.', from: 0, to: 1, step: 0.05, text: percent, ...keep('speechVolume') }),
        act('Test guide voice', 'With the spoken guide on, listen to a sample.', () => speak(settings, 'Move the mouse to look around.')),
        slide({ name: 'Menus and chimes', help: 'Sounds of these screens, and the chimes for animals and goals.', from: 0, to: 1, step: 0.05, text: percent, ...keep('interface') }),
      ]),
      tab('controls', 'Controls', HAND_KEYS, [
        pick({
          name: 'Hands', help: 'Changing hands resets custom keys. One hand puts controls within reach and lets a single press keep an action going.',
          options: [
            { value: 'both', label: 'Both' },
            { value: 'left', label: 'Left only', help: 'W and S walk, A and D turn, R and F look up and down. On a controller everything is on the left side.' },
            { value: 'right', label: 'Right only', help: 'I and K walk, J and L turn, P and H look up and down. On a controller everything is on the right side.' },
            { value: 'mouse', label: 'Mouse only', help: 'Buttons stay on the screen. Drag to look, and click the right button to move on by yourself.' },
          ],
          read: () => settings.hands,
          write: (value) => {
            settings.hands = value
            layOut(settings.keys, value)
            actions.changed()
            this.refresh()
          },
        }),
        slide({ name: 'Mouse sensitivity', help: 'How far the view turns as the mouse moves.', from: 0.2, to: 3, step: 0.1, text: (n) => n.toFixed(1), parts: 14, ...keep('sensitivity') }),
        flip({ name: 'Invert look', help: 'Pulling the mouse towards you looks up, as in an aircraft.', ...keep('invert') }),
        pick({ name: 'Sprint', help: 'Whether you hold the key to run and swim faster, or press it once.', options: [{ value: 'hold', label: 'Hold' }, { value: 'toggle', label: 'Press once' }], ...keep('sprint') }),
        pick({ name: 'Rise and dive', help: 'Whether you hold the key to go up or down in the water, or press it once to start and once more to stop.', options: [{ value: 'hold', label: 'Hold' }, { value: 'toggle', label: 'Press once' }], ...keep('holds') }),
        only(heading('Controller'), padSeen),
        ...[
          slide({ name: 'Stick sensitivity', help: 'How fast the view turns with the stick pushed right over.', from: 0.2, to: 3, step: 0.1, text: (n) => n.toFixed(1), parts: 14, ...keep('padLook') }),
          slide({ name: 'Dead zone', help: 'How far a stick moves before it counts. Raise it if the view drifts by itself.', from: 0.05, to: 0.5, step: 0.05, text: percent, parts: 9, ...keep('deadZone') }),
          pick({ name: 'Sticks', help: 'Which stick moves and which one looks.', options: [{ value: 'usual', label: 'Left moves' }, { value: 'swapped', label: 'Right moves' }], ...keep('padSticks') }),
          flip({ name: 'Vibration', help: 'The controller or phone shakes when something hits you or comes at you.', ...keep('rumble') }),
          pick({ name: 'Button names', help: 'What the buttons are called on screen.', options: [{ value: 'auto', label: 'As connected' }, { value: 'xbox', label: 'Xbox' }, { value: 'playstation', label: 'PlayStation' }, { value: 'nintendo', label: 'Nintendo' }], ...keep('padNames') }),
          ...PAD_BUTTONS.filter((b) => b !== 'menu').map((b) => this.padRow(b)),
        ].map((row) => only(row, padSeen)),
        only(heading('Touch screen'), touched),
        ...[
          slide({ name: 'Drag sensitivity', help: 'How far the view turns as a finger drags across the picture.', from: 0.2, to: 3, step: 0.1, text: (n) => n.toFixed(1), parts: 14, ...keep('touchLook') }),
          slide({ name: 'Button size', help: 'For the stick and the buttons on the picture.', from: 0.8, to: 1.4, step: 0.05, text: percent, parts: 12, ...keep('touchSize') }),
          pick({ name: 'Stick side', help: 'Where the stick is. The buttons are on the other side.', options: [{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }], ...keep('stickSide') }),
          flip({ name: 'Full screen', help: 'Fills the whole screen while you play, where the browser allows it.', ...keep('fullScreen') }),
        ].map((row) => only(row, touched)),
        ...[
          flip({
            name: 'Tilt to look', help: 'Turn or tip the phone or tablet to look round, from however you hold it. “Centre” levels the view again. Dragging works as before. Your browser may ask for permission.', read: () => settings.tilt,
            write: (on) => {
              settings.tilt = on
              actions.changed()
              if (on) void actions.tilt?.().then((text) => {
                this.refresh()
                this.tell({ name: 'Tilt to look', text })
              })
            },
          }),
          slide({ name: 'Tilt sensitivity', help: 'How far the view turns as you tilt. At 1.0 it turns as far as the device does.', from: 0.5, to: 3, step: 0.1, text: (n) => n.toFixed(1), parts: 10, ...keep('tiltLook') }),
        ].map((row) => only(row, () => touched() && 'DeviceOrientationEvent' in window)),
        heading('Keys'),
        ...bindings.map((k) => this.keyRow(k)),
      ]),
      tab('comfort', 'Comfort', ['calmAnimals', 'shallow', 'textSize', 'reducedMotion', 'lookRound', 'highContrast', 'safeColours', 'captions', 'hudOpacity'], [
        flip({ name: 'Calm animals', help: held('Keeps threatening animals and large visitors away. Stories offer other ways to finish.'), ...keep('calmAnimals') }),
        flip({ name: 'Avoid deep water', help: held('While swimming, turn gently back towards shore as the bottom drops to six metres. Kayaks, boards and dinghies drift back too, and the boat stays at its mooring.'), ...keep('shallow') }),
        slide({ name: 'Text size', help: 'For every screen and everything shown while you swim.', from: 0.8, to: 1.5, step: 0.05, text: percent, parts: 14, ...keep('textSize') }),
        flip({ name: 'Reduce motion', help: 'Steadies the camera and lets screens change without sliding.', ...keep('reducedMotion') }),
        flip({ name: 'Look round', help: 'In first person, the view turns a little by itself towards a large animal that comes near out of sight. Never with reduced motion.', ...keep('lookRound') }),
        flip({ name: 'High contrast', help: 'Puts everything shown while you swim on solid dark plates, in brighter colours.', ...keep('highContrast') }),
        flip({ name: 'Colour-safe meters', help: 'Breath, strength and health in blue, yellow and orange, each with its own line pattern, so that they can be told apart without seeing red and green.', ...keep('safeColours') }),
        flip({ name: 'Captions', help: 'Writes out sounds that matter, such as a whale singing or a boat coming near.', ...keep('captions') }),
        slide({ name: 'Display strength', help: 'How solid the meters, compass and hints look while you swim.', from: 0.4, to: 1, step: 0.05, text: percent, parts: 12, ...keep('hudOpacity') }),
      ]),
    ]
  }

  private padRow(b: PadButton): Row {
    const { settings, actions } = this
    const row = pick<PadUse>({
      name: padCap(b), help: 'What this button does. With one hand, the buttons in reach have jobs of their own.',
      options: PAD_USES, read: () => settings.pad[b],
      write: (use) => {
        settings.pad[b] = use
        actions.changed()
      },
    })
    row.root.classList.add('pad-line')
    return {
      root: row.root,
      refresh() {
        row.root.firstElementChild!.textContent = padCap(b)
        row.root.setAttribute('aria-label', padCap(b))
        row.refresh()
      },
    }
  }

  private keyRow(k: Binding): Row {
    const { settings } = this
    const button = el('button', { type: 'button', className: 'cap' })
    button.dataset.item = ''
    const note = el('span', { className: 'key-note' })
    note.setAttribute('role', 'status')
    const root = el('div', {}, el('span', { className: 'line-name' }, KEY_NAMES[k]), note, button)
    this.keyRows.set(k, { button, note, root })
    button.onclick = () => this.listen(k)
    button.onblur = () => this.waiting === k && this.listen(undefined)
    const refresh = () => {
      const taken = this.clash?.other === k
      button.textContent = this.waiting === k && !this.clash ? 'Press a key' : capOf(this.waiting === k ? this.clash!.code : settings.keys[k])
      button.setAttribute('aria-label', `${KEY_NAMES[k]}, ${button.textContent}`)
      root.classList.toggle('waiting', this.waiting === k)
      root.classList.toggle('clash', taken || (this.waiting === k && !!this.clash))
      note.textContent = taken ? 'Uses this key now' : this.waiting === k && this.clash ? `Enter swaps it with ${KEY_NAMES[this.clash.other]}` : ''
    }
    return custom(root, () => ({
      name: KEY_NAMES[k],
      text: 'Choose it, then press a letter, a number, an arrow, Space or Shift.\n\nIf another action already uses that key, both are marked and you can swap them. Esc cancels.',
    }), refresh)
  }

  private listen(k: Binding | undefined): void {
    if (!this.waiting && !k) return
    this.waiting = k
    this.clash = undefined
    for (const row of this.parts.find((t) => t.id === 'controls')?.rows ?? []) row.refresh()
  }

  /** Every key belongs to the line that waits for one. */
  private capture(e: KeyboardEvent): boolean {
    const k = this.waiting!
    // A controller moves through the menus with keys of its own.
    if (e.repeat || (!e.isTrusted && e.code !== 'Escape')) return true
    if (e.code === 'Escape') {
      this.listen(undefined)
      return true
    }
    const { keys } = this.settings
    const code = physical(e.code)
    if (this.clash && e.code === 'Enter') {
      assign(keys, k, this.clash.code)
      this.listen(undefined)
      this.actions.changed()
      return true
    }
    if (!allowed(code) || e.ctrlKey || e.metaKey || e.altKey) return true
    const other = bindings.find((b) => keys[b] === code && b !== k)
    if (other) {
      this.clash = { code, other }
      for (const row of this.parts[this.tabs.at]!.rows) row.refresh()
      this.keyRows.get(other)!.root.scrollIntoView({ block: 'nearest' })
      return true
    }
    assign(keys, k, code)
    this.listen(undefined)
    this.actions.changed()
    return true
  }

}
