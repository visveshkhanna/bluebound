import { bark, type SeaLion } from '../life/large/cove'
import { WhaleSound } from './whales'
import type { Offshore } from '../life/large/cetaceans'
import type { Swimmer, Vec3, World, Stroke } from '../sim/types'
import type { Sea } from '../sim/waves'
import type { Boat } from '../sim/boat'
import type { Ground } from '../view/ground'
import type { Settings } from '../ui/settings'
import { between, Mixer } from './mixer'

export function crossed(previous: number, phase: number, mark: number): boolean {
  return previous <= phase ? previous < mark && mark <= phase : previous < mark || mark <= phase
}

export function handEntry(previous: number, phase: number, stroke: Stroke): boolean {
  return stroke === 'freestyle'
    ? crossed(previous, phase, 0.16) || crossed(previous, phase, 0.66)
    : crossed(previous, phase, 0.32)
}

export function surf(sea: Sea, ear: Vec3, time: number): number {
  const field = sea.field
  const { width, height, cell, breaking, waves, swells } = field
  const wave = swells[0]
  const x = Math.round((ear.x - field.x) / cell)
  const z = Math.round((ear.z - field.z) / cell)
  let loudest = 0
  const radius = Math.ceil(72 / cell)
  const step = Math.max(1, Math.round(3 / cell))
  for (let j = Math.max(0, z - radius); j < Math.min(height, z + radius); j += step) {
    for (let i = Math.max(0, x - radius); i < Math.min(width, x + radius); i += step) {
      const a = j * width + i
      if (breaking[a]! < 0.02) continue
      const d = Math.hypot((i - x) * cell, (j - z) * cell, ear.y)
      const angle = (time - waves[4 * a]!) * 2 * Math.PI / wave.period + wave.phase
      const crest = Math.max(0, Math.cos(angle)) ** 4
      loudest = Math.max(loudest, breaking[a]! * (0.3 + crest) / (1 + d / 18))
    }
  }
  return loudest
}

export class BaySound {
  private mix?: Mixer
  private whales?: WhaleSound
  private last = -1
  private step = 0
  private phase = 0
  private water = false
  private submerged = -1
  private breath = 0
  private bed = 0
  private wave = 0
  private bird = 0
  private insect = 0
  private music = 0
  private shower = 0
  private engine?: { gain: GainNode; motor: OscillatorNode; filter: BiquadFilterNode; hull: number }
  private playing = false
  private lastBoat = -1

  constructor(private readonly settings: Settings, private readonly ground: Ground, private readonly sea: Sea, private readonly offshore?: Offshore, private readonly lions?: SeaLion[]) {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.play(false)
    })
  }

  play(on: boolean): void {
    this.playing = on && !document.hidden
    if (this.playing && !this.mix && typeof AudioContext !== 'undefined') {
      try {
        this.mix = new Mixer()
        if (this.offshore) this.whales = new WhaleSound(this.mix, this.offshore, this.ground.site, this.sea)
      } catch {
        return
      }
    }
    const m = this.mix
    if (!m) return
    if (this.playing) {
      void m.context.resume().catch(() => {})
      this.volume()
    } else {
      m.target(m.master.gain, 0, 0.005)
      window.setTimeout(() => {
        if (!this.playing) void m.context.suspend()
      }, 45)
    }
  }

  volume(): void {
    const m = this.mix
    if (!m) return
    m.target(m.master.gain, this.playing ? this.settings.volume : 0, 0.012)
    m.target(m.music.gain, this.settings.music)
    m.target(m.reef.gain, this.submerged >= 0 ? this.settings.nature : 0)
    m.target(m.nature.gain, this.settings.nature)
  }

  private boat(throttle: number, speed: number, distance: number, underwater: boolean): void {
    const m = this.mix
    if (!m || !this.playing) return
    if (!this.engine) {
      const filter = m.filter(m.master, 'lowpass', 580)
      const gain = m.bus(filter, 0)
      const motor = new OscillatorNode(m.context, { type: 'sawtooth', frequency: 37 })
      motor.connect(gain)
      motor.start()
      this.engine = { gain, motor, filter, hull: 0 }
    }
    this.lastBoat = this.last
    const { gain, motor, filter } = this.engine
    const power = Math.min(1, Math.abs(throttle))
    const near = 1 / (1 + Math.max(0, distance) / 12)
    m.target(gain.gain, near * (0.028 + 0.095 * power))
    m.target(filter.frequency, underwater ? 175 : 450 + power * 600)
    m.target(motor.frequency, 34 + power * 70 + 1.4 * Math.sin(this.last * 15), 0.18)
    if (this.last >= this.engine.hull && speed > 0.1) {
      this.engine.hull = this.last + between(0.15, 0.38)
      m.rush(filter, 540, near * Math.min(0.32, speed * 0.028), 0.85)
    }
  }

  regulator(phase: 'in' | 'out' | 'clear', level: number): void {
    const m = this.mix
    if (!m || !this.playing) return
    if (phase === 'in') {
      m.rush(m.master, 3100, 0.085 * level, 1.6, 0, 0.24, 1.7)
      m.rush(m.master, 1100, 0.09 * level, 1.9, 0, 0.33)
    } else if (phase === 'out') {
      m.rush(m.master, 155, 0.48 * level, 1.55)
      m.rush(m.master, 310, 0.25 * level, 1.15, 0.2)
      m.bubbles(m.master, 1.4 * level, 1.5)
    } else {
      m.rush(m.master, 1450, 0.29 * level, 0.38, 0, 0.045)
      m.bubbles(m.master, level, 0.25)
    }
  }

  splash(size: number): void {
    if (this.playing) this.mix?.splash(size)
  }

  update(s: Swimmer, world: World, time: number, ear: Vec3, gait: number, drone: boolean, night = 0, rain = 0): void {
    const m = this.mix
    if (!m || !this.playing) return
    if (rain > 0 && m.context.currentTime >= this.shower) {
      this.shower = m.context.currentTime + 0.28
      m.rush(m.nature, 3200, rain * 0.038, 1.4, 0, 0.28, 0.55)
      m.rush(m.nature, 390, rain * 0.09, 1.6, 0, 0.32, 0.6)
      for (let i = 0; i < 6; i++) {
        m.rush(m.nature, between(900, 5200), rain * between(0.016, 0.064), between(0.024, 0.08), Math.random() * 0.28, 0.04, 2)
      }
    }
    const { x, y, z } = ear
    const floor = this.ground.heightAt(x, z)
    const below = y < this.sea.height(x, z, time, floor)
    const before = this.last
    const reset = this.last < 0 || time < this.last || time - this.last > 0.5
    if (reset) {
      this.bed = this.wave = time
      this.insect = time
      this.bird = time + 5
      this.music = time + 2
      this.breath = time + 1
      this.submerged = -1
    }
    if (reset || below !== (this.submerged >= 0)) {
      m.target(m.air.frequency, below ? 370 : 18000, below ? 0.009 : 0.022)
      m.target(m.reef.gain, below ? this.settings.nature : 0, 0.022)
      if (!drone && s.activity !== 'scuba' && !below && this.submerged >= 0 && time - this.submerged > 7) {
        m.rush(m.air, 920, 0.34, 1.05, 0, 0.15, 2)
        m.rush(m.air, 2250, 0.11, 0.7)
        this.breath = time + 1.5
      }
      this.submerged = below ? time : -1
    }
    if (time === this.last) {
      if (this.engine) m.target(this.engine.gain.gain, 0)
      return
    }
    this.whales?.update(time, before, ear, below)
    if (!reset && !below && this.lions) {
      for (const h of this.lions) {
        if (bark(h, time) >= time - before) continue
        const distance = Math.hypot(x - h.x, z - h.z, y - this.ground.heightAt(h.x, h.z))
        if (distance > 110) continue
        const level = 0.19 / (1 + distance / 11)
        const pitch = 152 / h.length + 5 * Math.sin(time * 8)
        const throat = m.filter(m.nature, 'bandpass', pitch * 6, 1.6)
        m.tone(throat, pitch * 1.6, pitch * 0.83, level, 0.41, 0, 0.17, 'sawtooth')
        m.tone(throat, pitch * 1.47, pitch * 0.86, level * 0.64, 0.36, 0.025, 0.12, 'sawtooth')
        m.rush(throat, 730, level * 1.5, 0.31, 0, 0.22)
      }
    }
    this.last = time
    let near = Infinity
    let running: Boat | undefined
    for (const b of world.boats ?? []) {
      const away = Math.hypot(x - b.x, y - b.y, z - b.z)
      if (b.engine && away < near) [near, running] = [away, b]
      if (!reset && b.splash && b.splash.time > before && b.splash.time <= time) m.splash(Math.min(2, b.splash.power / 3.5))
    }
    if (running) this.boat(running.throttle, Math.abs(running.speed), near, below)
    if (this.engine && (reset || time - this.lastBoat > 0.25) && this.lastBoat >= 0) {
      m.target(this.engine.gain.gain, 0)
      this.lastBoat = -1
    }
    if (time >= this.music) {
      m.pad()
      this.music = time + between(85, 155)
    }
    if (time >= this.bed) {
      this.bed = time + between(0.42, 0.71)
      const level = surf(this.sea, ear, time)
      m.rush(m.nature, 610, between(0.025, 0.053), 3.4, 0, 0.37)
      m.rush(m.nature, 148, 0.07 + 0.32 * level, 2.6, 0, 0.29)
      if (time >= this.wave) {
        this.wave = time + between(0.76, 1.52)
        m.wave(m.nature, 0.055 + 0.29 * level)
      }
      if (Math.abs(floor) < 1) m.rush(m.nature, 3200, 0.046 * (1 - Math.abs(floor)), 2.3, 0, 0.27)
      if (below) {
        m.rush(m.reef, 78, 0.43, 3.2, 0, 0.28, 0.7)
        const rough = this.ground.brokenAt(x, z)
        if (rough > 0.32 && y - floor < 7) {
          for (let i = 0; i < 7; i++) m.rush(m.reef, between(2600, 8400), 0.045 * rough / (1 + Math.max(0, y - floor)), between(0.009, 0.032), between(0, 0.6))
        }
      }
      let people = 0
      for (const id in world.swimmers) {
        const other = world.swimmers[id]!
        if (id === s.id || other.mode === 'underwater') continue
        const p = other.position
        people += Math.max(0, 1 - Math.hypot(x - p.x, y - p.y, z - p.z) / 19)
      }
      people *= 1 - night * 0.93
      if (people > 0.7) {
        const voice = m.filter(m.nature, 'bandpass', between(380, 820), 1.8)
        const pitch = between(105, 225)
        for (let i = 0; i < 4; i++) m.tone(voice, pitch * between(0.95, 1.17), pitch * 0.87, Math.min(people, 4) * 0.009, 0.32, i * 0.14, 0.27, 'sawtooth')
      }
      if (night > 0 && !below && floor > -2 && time >= this.insect) {
        this.insect = time + between(0.8, 2.6)
        const pitch = between(3600, 4550)
        const level = 0.005 * night / (1 + Math.abs(y - floor) / 7)
        for (let i = 0; i < 5; i++) m.tone(m.nature, pitch, pitch * 1.045, level, 0.045, i * 0.074)
      }
      if (night < 0.45 && time >= this.bird && floor > -4) {
        this.bird = time + between(13, 35)
        const f = between(1700, 2700)
        for (let i = 0; i < 3; i++) {
          m.tone(m.nature, f, f * between(1.15, 1.45), 0.008, 0.19, i * 0.22, 0.27)
          m.tone(m.nature, f * 1.23, f * 0.86, 0.005, 0.13, i * 0.22 + 0.06)
        }
      }
    }
    const water = s.mode !== 'walk'
    const step = Math.floor(gait * 2)
    if (!drone && !reset) {
      if (water && !this.water && !s.passage) m.splash(0.8)
      if (s.grounded && step !== this.step && s.effort > 0.1) {
        if (water) m.splash(between(0.38, 0.63))
        else {
          const wet = floor < 0.38
          m.rush(m.air, wet ? 135 : 220, 0.48, 0.24, 0, 0.045)
          m.rush(m.air, wet ? 810 : 2950, 0.12, 0.29, 0.025, 0.19)
          if (wet) m.bubbles(m.air, 0.4, 0.08)
        }
      }
      if (s.prone > 0.5 && s.effort > 0.08) {
        if (s.mode === 'surface' && s.activity !== 'snorkel' && s.activity !== 'scuba' && handEntry(this.phase, s.phase, s.stroke)) m.splash(0.62 * s.effort)
        const kicks = s.stroke === 'breaststroke' ? [0.39] : below ? [0, 0.25, 0.5, 0.75] : [0.05, 0.22, 0.38, 0.55, 0.72, 0.88]
        if (kicks.some(k => crossed(this.phase, s.phase, k))) m.rush(m.air, 245, 0.18 * s.effort, 0.39)
      }
      if (s.activity !== 'scuba' && time >= this.breath) {
        this.breath = time + between(3.9, 4.8) - 2.1 * s.effort
        if (below) m.bubbles(m.master, 1, 0.84)
        else {
          const amount = 0.042 + 0.073 * s.effort
          m.rush(m.air, 1350, amount, 0.97, 0, 0.35, 2)
          m.rush(m.air, 730, amount, 1.25, 0.84, 0.28, 1.7)
        }
      }
    }
    this.water = water
    this.phase = s.phase
    this.step = step
  }
}
