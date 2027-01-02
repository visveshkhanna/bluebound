import type { Boat } from '../sim/boat'
import type { Swimmer, Vec3, World } from '../sim/types'
import type { Sea } from '../sim/waves'
import type { SiteInfo } from '../site/site'
import type { Settings } from '../ui/settings'
import type { Ground } from '../view/ground'
import type { Fish } from '../view/life/fish/fish'
import { Body } from './body'
import { CraftSound } from './crafts'
import { Life } from './life'
import { between, Mixer } from './mixer'
import { Place } from './place'
import { WhaleSound } from './whales'

export { crossed, handEntry } from './body'
export type Cue = 'focus' | 'confirm' | 'chime'

export class BaySound {
  private mix?: Mixer
  private whales?: WhaleSound
  private life?: Life
  private crafts?: CraftSound
  private place?: Place
  private last = -1
  private submerged = -1
  private activity = ''
  private drone = false
  private scooter?: { gain: GainNode; motor: OscillatorNode }
  private engine?: { gain: GainNode; motor: OscillatorNode; filter: BiquadFilterNode; side: StereoPannerNode; hull: number }
  private playing = false
  private lastBoat = -1
  private lastWhale = -1
  private lastUI = -Infinity
  private lastChime = -Infinity
  private timer = 0
  private readonly listeners = new Set<(text: string) => void>()
  private readonly told = new Map<string, number>()
  body?: Body
  site?: SiteInfo
  fish?: Fish
  yaw?: number

  constructor(private readonly settings: Settings & { voices?: number; interface?: number }, private readonly ground: Ground, private readonly sea: Sea, private readonly offshore = false) {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.play(false)
    })
  }

  onCaption(listener: (text: string) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private caption = (text: string): void => {
    const now = this.mix?.context.currentTime ?? 0
    if (now < (this.told.get(text) ?? 0)) return
    this.told.set(text, now + 4)
    for (const listener of this.listeners) listener(text)
  }

  discover() {
    if (this.active && this.settings.music) this.life?.music.discover(this.active.context.currentTime)
  }

  get active() {
    return this.playing ? this.mix : undefined
  }

  private open() {
    if (!this.mix && typeof AudioContext !== 'undefined') {
      try {
        this.mix = new Mixer(this.caption)
        this.volume()
      } catch {
        return
      }
    }
    const m = this.mix
    if (m && m.context.state !== 'running') void m.context.resume().catch(() => {})
    return m
  }

  private suspend(ms: number) {
    window.clearTimeout(this.timer)
    this.timer = window.setTimeout(() => {
      if (!this.playing) void this.mix?.context.suspend()
    }, ms)
  }

  ui(cue: Cue): void {
    if (document.hidden || !this.settings.volume || this.settings.interface === 0) return
    const m = this.open()
    if (!m) return
    const now = m.context.currentTime
    if (cue === 'focus' && now - this.lastUI < 0.065) return
    this.lastUI = now
    if (cue === 'chime') {
      if (now - this.lastChime < 0.6) return
      this.lastChime = now
      m.tone(m.ui, 523, 524, 0.065, 1.25)
      m.tone(m.ui, 785, 784, 0.043, 1.08, 0.09)
      m.tone(m.ui, 1318, 1319, 0.019, 0.94, 0.18)
    } else {
      const confirm = cue === 'confirm'
      m.tone(m.ui, confirm ? 665 : 1030, confirm ? 905 : 670, confirm ? 0.046 : 0.024, confirm ? 0.15 : 0.069)
      m.rush(m.ui, 2350, 0.032, 0.038)
    }
    if (!this.playing) this.suspend(cue === 'chime' ? 1350 : 220)
  }

  play(on: boolean): void {
    this.playing = on && !document.hidden
    const m = this.playing ? this.open() : this.mix
    if (!m) return
    if (this.playing) {
      if (!this.body) {
        m.load()
        if (this.site?.birds?.some(b => b.kind === 'gull')) m.prepare('gull')
        this.body = new Body(m, this.ground, this.sea)
        this.place = new Place(m, this.ground, this.sea)
        this.life = new Life(m, this.sea)
        this.crafts = new CraftSound(m)
        if (this.offshore || this.site?.id === 'hanauma-bay') this.whales = new WhaleSound(m)
      }
      this.volume()
    } else {
      m.target(m.master.gain, 0, 0.005)
      this.suspend(document.hidden ? 45 : 220)
    }
  }

  volume(): void {
    const m = this.mix
    if (!m) return
    const s = this.settings
    m.target(m.master.gain, this.playing ? s.volume : 0, 0.012)
    m.target(m.music.gain, s.music)
    m.target(m.reef.gain, this.submerged >= 0 ? s.nature : 0)
    m.target(m.nature.gain, s.nature)
    m.target(m.close.gain, s.nature)
    m.target(m.voices.gain, s.voices ?? 1)
    m.target(m.ui.gain, (s.interface ?? 1) * s.volume, 0.004)
  }

  private boat(m: Mixer, b: Boat, distance: number, underwater: boolean): void {
    if (!this.engine) {
      const side = m.stereo(m.close, 0)
      const filter = m.filter(side, 'lowpass', 580)
      const gain = m.bus(filter, 0)
      const motor = new OscillatorNode(m.context, { type: 'sawtooth', frequency: 37 })
      motor.connect(gain)
      motor.start()
      this.engine = { gain, motor, filter, side, hull: 0 }
    }
    this.lastBoat = this.last
    const { gain, motor, filter, side } = this.engine
    const power = Math.min(1, Math.abs(b.throttle))
    const near = 1 / (1 + distance / (underwater ? 39 : 12))
    m.target(side.pan, m.pan(b.x, b.z))
    m.target(gain.gain, near * (0.043 + 0.12 * power))
    m.target(filter.frequency, underwater ? 175 : 450 + power * 600)
    m.target(motor.frequency, 34 + power * 70 + 1.4 * Math.sin(this.last * 15), 0.18)
    if (this.last >= this.engine.hull && Math.abs(b.speed) > 0.1) {
      this.engine.hull = this.last + between(0.15, 0.38)
      m.rush(filter, 540, near * Math.min(0.32, Math.abs(b.speed) * 0.028), 0.85)
    }
  }

  offshoreSong() {
    return this.whales?.offshore() ?? false
  }

  splash(size: number): void {
    this.active?.splash(size)
  }

  update(s: Swimmer, world: World, time: number, ear: Vec3, gait: number, drone: boolean, night = 0, rain = 0): void {
    const m = this.active
    if (!m) return
    m.listen(ear, this.yaw ?? s.yaw)
    const { x, y, z } = ear
    const floor = this.ground.heightAt(x, z)
    const depth = this.sea.height(x, z, time, floor) - y
    const below = depth > 0
    const before = this.last
    const reset = before < 0 || time < before || time - before > 0.5
    const switched = drone !== this.drone
    this.drone = drone
    if (reset || switched || below !== (this.submerged >= 0)) {
      m.target(m.air.frequency, below ? 370 : 18000, below ? 0.009 : 0.022)
      m.target(m.water.frequency, below ? 5600 : 18000, 0.03)
      m.target(m.reef.gain, below ? this.settings.nature : 0, 0.022)
      if (below) m.prepare('bubbles')
      if (!reset && !switched && !drone && !below && this.submerged >= 0 && !s.vitals) {
        this.body?.surface(time - this.submerged, this.activity)
      }
      this.activity = s.activity
      this.submerged = below ? time : -1
    }
    const towing = !drone && time !== before && s.powered
    if (towing && !this.scooter) {
      const gain = m.bus(m.close, 0)
      const motor = new OscillatorNode(m.context, { type: 'triangle', frequency: 90 })
      motor.connect(gain)
      motor.start()
      this.scooter = { gain, motor }
    }
    if (this.scooter) {
      m.target(this.scooter.gain.gain, towing ? (below ? 0.054 : 0.025) : 0, 0.12)
      m.target(this.scooter.motor.frequency, towing ? 132 + 6 * Math.hypot(s.velocity.x, s.velocity.z) : 70, 0.2)
    }
    if (time === before) {
      if (this.engine) m.target(this.engine.gain.gain, 0)
      return
    }
    this.last = time
    if (reset || time - this.lastWhale > 0.1) {
      if (this.settings.calmAnimals) this.whales?.silence()
      else this.whales?.update(world, time, this.lastWhale, ear, below)
      this.lastWhale = time
    }
    let near = Infinity
    let running: Boat | undefined
    for (const b of world.boats ?? []) {
      const away = m.distance(b)
      if (b.engine && away < near) {
        near = away
        running = b
      }
      if (!reset && b.splash && b.splash.time > before && b.splash.time <= time) {
        m.splash(Math.min(2, b.splash.power / 3.5), m.at(m.close, b.splash, 12))
      }
    }
    if (running && (reset || time - this.lastBoat > 0.045)) this.boat(m, running, near, below)
    if (this.engine && !running && this.lastBoat >= 0) {
      m.target(this.engine.gain.gain, 0)
      this.lastBoat = -1
    }
    if (!drone) this.body?.update(s, time, gait, below, reset || switched)
    this.crafts?.update(world, drone ? '' : s.id, time, before, reset || switched)
    this.life?.update(world, s.id, time, before, below, drone, night, this.fish)
    this.place?.update(ear, time, floor, depth, night, rain, this.site)
  }
}
