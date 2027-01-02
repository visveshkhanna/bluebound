import { look, scene, standsFor, useOf, type PadButton } from '../input/actions'
import { device, handheld } from '../input/device'
import { bindings, named, names, pressed, sustained, type Binding, type Press } from '../input/keys'
import { labelOf, offersFor, type Offer } from '../input/offers'
import { Pads, Repeat, type Stick } from '../input/pad'
import { KEEP } from '../ui/hud'
import { KEY_NAMES } from '../ui/options'
import { QuickScreen, type QuickItem } from '../ui/quick'
import type { Screens } from '../ui/screens'
import { TouchControls } from '../ui/touch'
import { saveSettings } from '../ui/settings'
import { Tilt } from '../input/tilt'
import type { Action } from '../input/controls'
import type { Feature, Game } from './game'

/** What can still be done from the air, where most keys do nothing. */
const ALOFT: readonly Press[] = ['drone', 'photo', 'notebook', 'earlier', 'later']
/** What is looked for most, in the quick menu. */
const USUAL: readonly Press[] = ['activity', 'notebook', 'goals', 'gear', 'camera', 'photo', 'inspect', 'drone']
const TOP = { play: new Set(['pause', 'more', 'photo', 'inspect']), drone: new Set(['pause', 'more', 'photo']), photo: new Set<string>() }
/** Radians a second with the stick pushed right over. */
const TURN = 2.7, TILT = 1.7
/** Radians for each pixel that a finger drags. */
const DRAG = 0.0042

/** Lets controllers, fingers and single hands play and move through the menus. It tells `controls` what they do. */
export class Handling implements Feature {
  private readonly pads: Pads
  private readonly touch: TouchControls
  private readonly quick: QuickScreen
  private readonly steps = new Repeat()
  private readonly tilt = new Tilt()
  /** What each controller button that is down has hold of, so that it lets go of the same. */
  private readonly grips = new Map<PadButton, Binding>()
  private playing = false
  private since = 0
  private last = 0
  private wake?: WakeLockSentinel | undefined
  private swam = ''
  /** What is written on the touch buttons now, which the guide goes by. */
  private readonly written = new Map<Binding, string>()

  constructor(private readonly game: Game, private readonly screens: Screens, canvas: HTMLElement) {
    const { controls, settings, events } = game
    // The screens ask for names before there is anyone to swim.
    names.label = (id) => this.written.get(id) ?? ((game.swimmer && labelOf(id, game)) || KEY_NAMES[id])
    this.pads = new Pads(settings, {
      used: (kind) => {
        names.pad = settings.padNames === 'auto' ? kind : settings.padNames
        device.use('pad')
      },
      down: (button) => this.down(button),
      up: (button) => this.up(button),
      sticks: (left, right, seconds) => this.sticks(left, right, seconds),
      lost: () => {
        for (const button of [...this.grips.keys()]) this.up(button)
        controls.lean(0, 0)
        if (device.now !== 'pad') return
        device.use(handheld ? 'touch' : 'keys')
        controls.leave()
      },
    })
    this.touch = new TouchControls(canvas, {
      hold: (id, on) => controls.hold(id, on),
      press: (id) => controls.press(id),
      isPress: pressed,
      lean: (x, y) => controls.lean(x, y),
      drag: (x, y) => this.turn(x * DRAG * settings.touchLook, y * DRAG * settings.touchLook),
      pinch: (steps) => controls.onZoom(steps),
      pause: () => controls.leave(),
      holding: (id) => controls.holding(id),
    })
    game.attach(this.touch.root)
    this.quick = new QuickScreen(() => this.items(), (id) => {
      game.play()
      controls.press(id)
      controls.signals.stay()
    }, () => game.back())

    window.addEventListener('keydown', (e) => e.isTrusted && device.use('keys'), true)
    for (const type of ['pointermove', 'pointerdown'] as const) {
      window.addEventListener(type, (e) => {
        if (!e.isTrusted) return
        if (e.pointerType !== 'mouse') device.use('touch')
        // A nudged table is not a mouse in use.
        else if (type === 'pointerdown' || Math.hypot(e.movementX, e.movementY) > 2) device.use('keys')
      }, true)
    }
    // Safari asks anew on every visit, and only after a tap.
    window.addEventListener('click', () => settings.tilt && !this.tilt.on && void this.tilting(), true)
    device.changed(() => this.changed())
    // Safari zooms with two fingers whatever the page says.
    for (const type of ['gesturestart', 'gesturechange']) document.addEventListener(type, (e) => e.preventDefault(), { passive: false })
    canvas.addEventListener('contextmenu', () => settings.hands === 'mouse' && controls.press('auto'))
    const upright = matchMedia('(orientation: portrait)')
    upright.addEventListener('change', () => upright.matches && handheld && controls.leave())

    events.on('struck', ({ swimmer, harm }) => swimmer === game.me && this.shake(0.6 + harm, 0.6, 320))
    events.on('defended', () => this.shake(0.5, 0.3, 160))
    events.on('noticed', ({ mood }) => mood === 'charge' && this.shake(0.15, 0.6, 420))
    events.on('blackout', () => this.shake(0.3, 0.8, 900))
    events.on('goal', () => this.shake(0, 0.35, 180))
    this.changed()
  }

  /** `strong` and `weak` from 0 to 1. Felt with whatever is in the player's hands, if it can. */
  shake(strong: number, weak: number, ms: number): void {
    if (!this.game.settings.rumble || this.game.mode !== 'play') return
    if (device.now === 'pad') this.pads.shake(Math.min(1, strong), Math.min(1, weak), ms)
    else if (device.now === 'touch') navigator.vibrate?.(ms * Math.max(strong, weak))
  }

  /** After the settings have changed. */
  apply(): void {
    const { settings } = this.game
    scene.hands = settings.hands
    scene.pad = settings.pad
    names.keys = settings.keys
    if (settings.padNames !== 'auto') names.pad = settings.padNames
    if (!settings.tilt && this.tilt.on) this.tilt.stop()
    const { dataset, style } = document.documentElement
    dataset.hands = settings.hands
    dataset.stick = settings.stickSide
    style.setProperty('--touch', String(settings.touchSize))
  }

  /** Starts looking by tilt, and turns the setting off again where that cannot be. */
  async tilting(): Promise<string> {
    const { settings, hud } = this.game
    const now = await this.tilt.start()
    if (now === 'on') return 'On. Hold the device as you like and turn it to look round.'
    settings.tilt = false
    saveSettings(settings)
    const text = now === 'denied' ? 'The browser did not allow it. Allow motion for this page in its settings, then turn this on again.' : 'No motion sensor answered, so the view stays with your finger.'
    if (this.game.mode === 'play') hud.say(text, 5)
    return text
  }

  action(action: Action): boolean {
    if (action === 'level') {
      this.tilt.rest()
      this.game.controls.turn(0, -this.game.controls.pitch)
      return true
    }
    if (action === 'more') {
      this.game.open(this.quick)
      return true
    }
    if (action !== 'auto') return false
    this.game.hud.say(this.game.controls.holding('auto') ? 'Moving on by yourself' : 'Stopped')
    return true
  }

  frame(): void {
    const { game } = this
    const now = performance.now()
    const seconds = Math.min(0.1, (now - this.last) / 1000)
    this.last = now
    const playing = game.mode === 'play' || game.mode === 'photo'
    if (playing !== this.playing) this.turned(playing)
    if (!playing) return this.tilt.rest()
    game.controls.glance(seconds)
    if (this.tilt.on && device.now === 'touch') {
      const { yaw, pitch } = this.tilt.take(seconds)
      const { tiltLook } = game.settings
      if (yaw || pitch) game.controls.turn(yaw * tiltLook, pitch * tiltLook)
    }
    if (now - this.since < 90) return
    this.since = now
    this.refresh()
  }

  /** The world is held still, and no frames may come for a while. */
  rest(): void {
    this.tilt.rest()
    if (this.playing) this.turned(false)
  }

  private refresh(): void {
    const { game, touch } = this
    const { controls, hud, swimmer: s, settings } = game
    look(game)
    scene.offer = hud.offered && named(hud.offered[0])[0]
    const aloft = game.mode === 'photo' ? 'photo' : game.flying ? 'drone' : 'play'
    const afloat = !s.ride && !s.passage
    controls.lasting.rise = aloft === 'play' && afloat && s.mode === 'underwater'
    controls.lasting.dive = aloft === 'play' && afloat && (s.mode === 'underwater' || s.mode === 'surface')
    const swam = aloft + s.mode
    if (swam !== this.swam) controls.settle()
    this.swam = swam
    const shown = device.now === 'touch' || (settings.hands === 'mouse' && device.now === 'keys')
    touch.show(shown)
    document.documentElement.classList.toggle('thumbs', shown)
    if (!shown) return
    document.documentElement.dataset.scene = aloft
    const offers: Offer[] = aloft === 'play' ? offersFor(hud.hinted, hud.offered, KEEP, game) : [
      { does: ['rise'], label: 'Up', kind: 'main' }, { does: ['dive'], label: 'Down', kind: 'main' },
      ...(aloft === 'drone' ? [{ does: ['fast'] as const, label: 'Faster', kind: 'main' as const }] : []),
    ]
    this.written.clear()
    for (const { does, label } of offers) if (does.length === 1) this.written.set(does[0]!, label)
    touch.offer(offers, TOP[aloft])
  }

  private turned(on: boolean): void {
    this.playing = on
    this.since = 0
    if (!on) {
      this.touch.show(false)
      document.documentElement.classList.remove('thumbs')
      this.grips.clear()
      void this.wake?.release().catch(() => {})
      this.wake = undefined
      return
    }
    this.last = performance.now()
    if (device.now === 'keys') return
    // Neither a thumb on a stick nor a finger on glass keeps every screen awake.
    void navigator.wakeLock?.request('screen').then((lock) => {
      if (this.playing) this.wake = lock
      else void lock.release()
    }, () => {})
    const { documentElement: page } = document
    if (device.now !== 'touch' || !this.game.settings.fullScreen || document.fullscreenElement || !page.requestFullscreen) return
    const turn = screen.orientation as ScreenOrientation & { lock?(to: string): Promise<void> }
    page.requestFullscreen({ navigationUI: 'hide' }).then(() => turn.lock?.('landscape')).catch(() => {})
  }

  private changed(): void {
    document.documentElement.dataset.device = device.now
    this.game.controls.lean(0, 0)
    this.screens.relabel()
  }

  private items(): QuickItem[] {
    const { game } = this
    const { hinted } = game.hud
    const said = new Map(hinted.filter((h) => !KEEP.includes(h)).flatMap(([key, does]) => named(key).map((id) => [id, does] as const)))
    const ids = (bindings.filter(pressed) as Press[]).filter((id) => id !== 'more' && id !== 'auto' && (game.flying ? ALOFT.includes(id) : id !== 'skip' || !game.hud.guide.root.hidden) &&
      (id !== 'call' || !!game.world.boats?.length || !!game.swimmer.crew))
    // Aboard something small, some keys have another use.
    const aboard = (id: Press) => (game.swimmer.crew && said.has(id) ? said.get(id)![0]!.toUpperCase() + said.get(id)!.slice(1) : undefined)
    const order = (id: Press) => (scene.open.includes(id) || scene.offer === id ? 0 : said.has(id) ? 1 : USUAL.includes(id) ? 2 + USUAL.indexOf(id) : 99)
    return ids.map((id) => ({ id, name: aboard(id) ?? (id === 'activity' ? 'Next activity' : KEY_NAMES[id]) })).sort((a, b) => order(a.id) - order(b.id))
  }

  /** In radians to the right and down, as a pointer moves. */
  private turn(right: number, down: number): void {
    this.game.controls.turn(-right, -down * (this.game.settings.invert ? -1 : 1))
  }

  private get menus(): boolean {
    return this.game.mode === 'menu' || this.game.mode === 'pause'
  }

  private sticks(left: Readonly<Stick>, right: Readonly<Stick>, seconds: number): void {
    const { game, steps, screens } = this
    const { controls, settings } = game
    if (device.now !== 'pad') return
    if (this.menus) {
      const { x, y } = Math.hypot(left.x, left.y) > Math.hypot(right.x, right.y) || settings.hands !== 'right' ? left : right
      const way = this.cross ?? (Math.max(Math.abs(x), Math.abs(y)) < 0.45 ? '' : Math.abs(x) > Math.abs(y) ? (x > 0 ? 'ArrowRight' : 'ArrowLeft') : y > 0 ? 'ArrowUp' : 'ArrowDown')
      const step = steps.take(way, performance.now())
      if (step) this.key(step)
      if (right.x || right.y) screens.tilt(right.x * seconds, -right.y * seconds)
      return
    }
    const pace = settings.padLook * seconds
    if (settings.hands === 'left' || settings.hands === 'right') {
      // One stick walks and turns. Moving on by itself, or framing a photo, it only looks.
      const one = settings.hands === 'left' ? left : right
      const free = controls.holding('auto') || game.mode === 'photo'
      const steers = !free && (!!game.swimmer.passage || !!game.swimmer.ride || game.swimmer.crew?.phase === 'ride') && !game.flying
      controls.lean(steers ? one.x : 0, free ? 0 : one.y)
      if (!steers) this.turn(one.x * TURN * pace, free ? -one.y * TILT * pace : 0)
      return
    }
    const [move, view] = settings.padSticks === 'swapped' ? [right, left] : [left, right]
    controls.lean(move.x, move.y)
    if (view.x || view.y) this.turn(view.x * TURN * pace, -view.y * TILT * pace)
  }

  private cross: string | undefined

  private down(at: PadButton): void {
    const { game } = this
    const { controls } = game
    const aloft = game.mode === 'photo' || game.flying
    const button = this.menus || aloft ? standsFor(at, this.menus ? 'menu' : 'aloft') : at
    const arrow = ({ up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' } as Partial<Record<PadButton, string>>)[button]
    if (this.menus) {
      if (arrow) this.cross = arrow
      else if (button === 'south') this.choose()
      else if (button === 'menu' && game.mode === 'pause') game.play()
      else {
        const key = ({ east: 'Escape', lb: 'KeyQ', rb: 'KeyE', north: 'KeyZ' } as Partial<Record<PadButton, string>>)[button]
        if (key) this.key(key)
      }
      return
    }
    if (aloft) return this.aloft(button, arrow, at)
    const { signals } = controls
    if (signals.open) {
      if (button === 'up' || button === 'down') return signals.step(button === 'up' ? -1 : 1)
      if (button === 'south') return signals.pick(signals.at)
      if (button === 'east' || button === 'menu') return signals.close()
    }
    const use = useOf(button)
    if (use === 'pause') return controls.leave()
    if (use === 'none') return
    if (pressed(use)) controls.press(use)
    if (pressed(use) && !sustained(use)) return
    this.grips.set(button, use)
    controls.hold(use, true)
  }

  /** The cross goes through the panel of the drone or the camera, and everything else flies. */
  private aloft(button: PadButton, arrow: string | undefined, holder: PadButton): void {
    const { game } = this
    const { controls } = game
    const photo = game.mode === 'photo'
    const flies = ({ rt: 'rise', lt: 'dive', l3: 'fast' } as const)[button as 'rt']
    if (arrow) return this.panel(arrow, photo)
    if (flies) {
      this.grips.set(holder, flies)
      return controls.hold(flies, true)
    }
    if (button === 'lb' || button === 'rb') return controls.onZoom(button === 'lb' ? 1 : -1)
    if (button === 'south') return this.chosen || photo ? this.choose() : undefined
    if (button === 'menu') return controls.leave()
    if (button === 'east') return controls.press(photo ? 'photo' : 'drone')
    if (button === 'view' && !photo) controls.press('more')
  }

  private up(button: PadButton): void {
    if (['up', 'down', 'left', 'right'].includes(button)) this.cross = undefined
    const grip = this.grips.get(button)
    if (!grip) return
    this.grips.delete(button)
    this.game.controls.hold(grip, false)
  }

  /** The button or box of an open panel that is lit. */
  private get chosen(): HTMLElement | undefined {
    const at = document.activeElement
    return at instanceof HTMLElement && at.closest('.drone, .photo, .atlas') ? at : undefined
  }

  private panel(arrow: string, photo: boolean): void {
    const at = this.chosen
    const aside = arrow === 'ArrowLeft' ? -1 : arrow === 'ArrowRight' ? 1 : 0
    if (aside && at instanceof HTMLSelectElement) {
      at.selectedIndex = Math.min(at.length - 1, Math.max(0, at.selectedIndex + aside))
      // Lists here let go of the focus once something is chosen.
      at.dispatchEvent(new Event('change', { bubbles: true }))
      return at.focus()
    }
    if (aside && at instanceof HTMLInputElement && at.type === 'range') {
      at.valueAsNumber += aside * Math.max(Number(at.step) || 1, (Number(at.max) - Number(at.min)) / 24)
      for (const type of ['input', 'change']) at.dispatchEvent(new Event(type, { bubbles: true }))
      return at.focus()
    }
    const all = [...document.querySelectorAll<HTMLElement>(photo ? '.photo :is(button, input, select, summary)' : ':is(.drone, .atlas-card) :is(button, input, select)')].filter((i) => i.offsetParent && !i.matches(':disabled'))
    const back = aside ? aside < 0 : arrow === 'ArrowUp'
    const next = all[(all.indexOf(at!) + (back ? (at ? -1 : 0) : 1) + all.length) % all.length]
    next?.focus({ focusVisible: true } as FocusOptions)
    next?.scrollIntoView({ block: 'nearest' })
  }

  /** A press of a key as far as the screens can tell, so that all of them work without knowing of controllers. */
  private key(code: string): boolean {
    const at = document.activeElement ?? document.body
    // Up and down would stay inside a line of text.
    const typing = at instanceof HTMLInputElement && at.type === 'text' && (code === 'ArrowDown' || code === 'ArrowUp')
    const e = new KeyboardEvent('keydown', { code: typing ? 'Tab' : code, key: code.startsWith('Key') ? '' : code, shiftKey: typing && code === 'ArrowUp', bubbles: true, cancelable: true })
    return at.dispatchEvent(e)
  }

  private choose(): void {
    const at = document.activeElement
    if (this.key('Enter') && at instanceof HTMLElement && at !== document.body && at.isConnected) at.click()
  }
}
