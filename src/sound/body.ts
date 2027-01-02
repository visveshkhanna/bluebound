import type { Intent, Ride, Stroke, Swimmer, Vitals } from '../sim/types'
import type { Sea } from '../sim/waves'
import type { Ground } from '../view/ground'
import { between, limit, type Mixer } from './mixer'

export function crossed(previous: number, phase: number, mark: number): boolean {
  return previous <= phase ? previous < mark && mark <= phase : previous < mark || mark <= phase
}

export function handEntry(previous: number, phase: number, stroke: Stroke): boolean {
  return stroke === 'freestyle'
    ? crossed(previous, phase, 0.16) || crossed(previous, phase, 0.66)
    : crossed(previous, phase, 0.32)
}

export function urgency(v?: Vitals): number {
  if (!v || v.out || !(v.airFull > 0 && Number.isFinite(v.airFull))) return 0
  return limit(1 - v.air / (0.38 * v.airFull))
}

const frog = [0.39]
const flutter = [0.05, 0.22, 0.38, 0.55, 0.72, 0.88]
const fins = [0, 0.25, 0.5, 0.75]

export class Body {
  private step = 0
  private phase = 0
  private legs = 0
  private water = false
  private descent = 0
  private ride?: Ride['phase']
  private glide = 0
  private nextBreath = 0
  private beat = 0
  private recovery = 0
  private diving = false
  private lastInhale = -Infinity
  private lastGasp = -Infinity

  constructor(private m: Mixer, private ground: Ground, private readonly sea: Pick<Sea, 'level'>) {}

  intent(s: Swimmer, mine: Intent) {
    const diving = mine.dive || mine.vertical < -0.1 || (mine.forward > 0 && mine.pitch < -0.6)
    if (diving && !this.diving && (s.mode === 'surface' || s.passage?.phase === 'launch')) this.inhale(s)
    this.diving = diving
  }

  inhale(s: Swimmer) {
    const m = this.m
    const now = m.context.currentTime
    if (s.activity === 'scuba' || now - this.lastInhale < 2 || s.vitals?.out) return
    this.lastInhale = now
    this.nextBreath = now + 1.9
    m.sample(m.close, 'inhale', 0.32, between(1.1, 1.3), 0.56)
    m.rush(m.close, 1160, 0.25, 0.65, 0, 0.42, 1.7)
    m.caption('Deep breath')
  }

  surface(seconds: number, activity: string) {
    const m = this.m
    const now = m.context.currentTime
    if (activity === 'scuba' || seconds < 2 || now - this.lastGasp < 1.5) return
    this.lastGasp = now
    this.recovery = now + Math.min(15, seconds * 0.44)
    this.nextBreath = now + 1.3
    const need = limit(seconds / 16)
    m.sample(m.close, 'gasp', 0.15 + need * 0.46, between(0.95, 1.16))
    m.rush(m.close, 920, 0.14 + need * 0.24, 1.05, 0, 0.15, 2)
    if (seconds >= 7) m.caption('Gasp for air')
  }

  private breathing(s: Swimmer, below: boolean) {
    const m = this.m
    const now = m.context.currentTime
    const air = urgency(s.vitals)
    if (air > 0 && now >= this.beat) {
      this.beat = now + 0.95 - 0.53 * air
      m.tone(m.close, 89, 45, 0.21 * air, 0.25, 0, 0.12)
      m.tone(m.close, 101, 56, 0.14 * air, 0.21, 0.16 - 0.048 * air)
      m.rush(m.close, 112, 0.48 * air, 0.27)
      if (air > 0.42) m.caption('Heartbeat quickens')
    }
    if (now < this.nextBreath) return
    const effort = Math.max(s.effort, 1 - (s.vitals?.stamina ?? 1), limit((this.recovery - now) / 6))
    this.nextBreath = now + between(3.9, 4.8) - 2.1 * effort
    if (s.activity === 'scuba' && (s.vitals?.tank !== 0 || s.vitals.sharing) && (s.mode === 'surface' || below)) return
    const snorkel = (s.activity === 'snorkel' || s.gear?.mask === 'snorkel') && s.mode === 'surface'
    if (!snorkel && (below || s.mode === 'underwater')) {
      if (s.activity !== 'freedive' || air > 0) m.bubbles(m.close, 0.4 + 0.36 * effort, 0.52)
      return
    }
    const amount = 0.047 + 0.125 * effort + (snorkel ? 0.07 : 0)
    const to = snorkel ? m.filter(m.close, 'bandpass', 940, 1.5) : m.nature
    m.sample(to, 'inhale', amount, between(1, 1.2), 1.15 - effort * 0.5)
    m.rush(to, 1350, amount, 0.97, 0, 0.35, 2)
    m.rush(to, 730, amount, 1.25, 1 - effort * 0.32, 0.28, 1.7)
    if (snorkel) m.rush(to, 355, 0.23, 1.1, 0.86, 0.27, 3.1)
  }

  private footsteps(s: Swimmer, step: number) {
    const m = this.m
    const { x, z } = s.position
    const to = m.stereo(m.nature, step % 2 ? 0.21 : -0.21)
    if (s.mode !== 'walk') {
      m.splash(between(0.32, 0.57), to)
      return
    }
    const rock = !this.ground.sandy(x, z) && this.ground.brokenAt(x, z) > 0.34
    const wet = this.ground.heightAt(x, z) < this.sea.level + 0.38
    m.rush(to, rock ? 310 : wet ? 135 : 220, between(0.34, 0.5), rock ? 0.14 : 0.24, 0, 0.045)
    m.rush(to, rock ? 1830 : wet ? 810 : 2950, 0.12, rock ? 0.1 : 0.29, 0.025, 0.19)
    if (rock) m.tone(to, between(380, 512), 260, 0.04, 0.093, 0, 0.03, 'triangle')
    else if (wet) m.bubbles(to, 0.26, 0.1)
  }

  private board(s: Swimmer, time: number) {
    const m = this.m
    const ride = s.ride
    if (ride?.phase === 'wipeout' && this.ride !== 'wipeout') {
      m.caption('Wipeout')
      m.splash(1.7)
      for (let i = 0; i < 4; i++) {
        const side = m.stereo(m.close, i % 2 ? -0.64 : 0.64)
        m.rush(side, between(75, 180), 1.1, 1.36, i * 0.32)
        m.rush(side, between(430, 1100), 0.3, 1.05, i * 0.28)
      }
    }
    if ((ride?.phase === 'stand' || ride?.phase === 'popup') && time >= this.glide) {
      this.glide = time + 0.24
      const speed = limit(Math.hypot(s.velocity.x, s.velocity.z) / 10)
      const to = m.stereo(m.nature, 0.48 * ride.lean)
      m.rush(to, 3600, speed * (0.1 + 0.055 * Math.abs(ride.lean)), 0.88, 0, 0.36)
      m.rush(to, 340, speed * 0.24, 0.93, 0, 0.32)
    }
  }

  update(s: Swimmer, time: number, gait: number, below: boolean, reset: boolean) {
    const m = this.m
    const water = s.mode !== 'walk'
    const step = Math.floor(gait * 2)
    if (reset) {
      this.recovery = this.beat = this.glide = 0
      this.nextBreath = m.context.currentTime + 1
    } else if (!s.vitals?.out) {
      if (water && !this.water && !s.passage && s.crew?.phase !== 'leave') m.splash(Math.min(2, 0.52 + this.descent * 0.25 + s.effort * 0.22))
      if (s.grounded && step !== this.step && s.effort > 0.1 && !s.passage && (!s.crew || s.crew.phase === 'haul')) this.footsteps(s, step)
      if (s.prone > 0.5 && s.effort > 0.08 && !s.passage && (!s.ride || s.ride.phase === 'paddle')) {
        if (s.mode === 'surface' && s.activity !== 'snorkel' && s.activity !== 'scuba' && handEntry(this.phase, s.phase, s.stroke)) {
          m.splash(0.62 * s.effort, m.stereo(m.close, s.stroke === 'breaststroke' ? 0 : s.phase < 0.5 ? -0.45 : 0.45))
        }
        const { own, legs = 0 } = s
        if (own && own.kick.since < own.kick.lasts && crossed(this.legs, legs, own.kick.lasts > 0.75 ? 0.5 : 0.25)) m.rush(m.close, s.gear?.fins ? 145 : 245, (s.gear?.fins ? 0.34 : 0.2) * (1.4 - 0.5 * own.kick.good), 0.39)
        const kicks = own ? [] : s.stroke === 'breaststroke' ? frog : below ? fins : flutter
        for (const k of kicks) {
          if (crossed(this.phase, s.phase, k)) m.rush(m.close, s.gear?.fins ? 145 : 245, (s.gear?.fins ? 0.34 : 0.2) * s.effort, 0.39)
        }
      }
      this.breathing(s, below)
      this.board(s, time)
    }
    this.ride = s.ride?.phase
    this.water = water
    this.descent = Math.max(0, -s.velocity.y)
    this.phase = s.phase
    this.legs = s.legs ?? 0
    this.step = step
  }
}
