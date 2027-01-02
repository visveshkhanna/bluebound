import type { Vec3 } from '../sim/types'
import type { PolarPlan } from '../site/polar'
import type { Flight, SiteInfo } from '../site/site'
import { between, limit, type Mixer } from './mixer'

/** What is heard among the ice: wind, old air popping out of melting ice, and the far groan of a glacier. */
export class PolarAir {
  private fizz = 0
  private groan = 9
  private gust = 0

  constructor(private readonly m: Mixer) {}

  update(now: number, ear: Vec3, below: boolean, roofed: boolean, plan: PolarPlan): void {
    const { m } = this
    if (!below && now >= this.gust) {
      this.gust = now + 1.3
      const force = 0.5 + 0.5 * Math.sin(now * 0.11) * Math.sin(now * 0.047)
      const to = m.stereo(m.nature, 0.5 * Math.sin(now * 0.09))
      m.rush(to, 330 + 190 * force, 0.05 + 0.1 * force, 3.4, 0, 0.45, 1.6)
      m.rush(to, 1250, 0.014 + 0.02 * force, 3, 0, 0.45, 2.2)
    }
    if (now >= this.fizz) {
      this.fizz = now + between(0.35, 0.8)
      let ice = roofed ? 0.25 : 0
      for (const a of plan.brash) {
        const dx = Math.max(a.west - ear.x, 0, ear.x - a.east), dz = Math.max(a.north - ear.z, 0, ear.z - a.south)
        ice = Math.max(ice, limit(1 - Math.hypot(dx, dz) / 45))
      }
      if (ice > 0.05 && Math.abs(ear.y) < 12) {
        const to = m.stereo(below ? m.reef : m.nature, between(-0.8, 0.8))
        const level = ice * (below ? 0.16 : 0.05)
        for (let i = 0; i < (below ? 7 : 4); i++) m.rush(to, between(1400, 7600), level * between(0.3, 1), between(0.006, 0.026), between(0, 0.6), 0.04)
        if (ice > 0.3 && Math.random() < 0.05) m.caption('Ice crackling')
      }
    }
    if (now >= this.groan) {
      this.groan = now + between(18, 46)
      const to = m.stereo(below ? m.reef : m.nature, between(-0.6, 0.6))
      const f = roofed ? between(190, 320) : between(48, 74)
      m.tone(to, f, f * between(0.5, 0.8), below || roofed ? 0.06 : 0.035, between(1.1, 2.2), 0, 0.25, 'triangle')
      m.rush(to, f * 2, 0.25, between(1.6, 3), 0.1, 0.2, 5)
      m.caption(roofed ? 'Sea ice groaning' : 'Glacier creaking')
    }
  }
}

/** A skua, tern or petrel of the nearest flock. Returns false if none is in earshot. */
export function seafowl(m: Mixer, ear: Vec3, site: SiteInfo): boolean {
  const near = (site.birds ?? []).filter((b) => b.kind in CALLS && !b.ashore && Math.hypot(ear.x - b.x, ear.z - b.z) < b.radius + 60)
  const one = near[Math.floor(Math.random() * near.length)]
  if (!one) return false
  const [caption, low, high, long, count] = CALLS[one.kind]!
  const to = m.stereo(m.field.Birds, m.pan(one.x, one.z))
  m.heard?.('Birds')
  m.caption(caption)
  const throat = m.filter(to, 'bandpass', high * 2, 1.4)
  const f = between(0.93, 1.08)
  for (let i = 0; i < count; i++) {
    const t = i * (long + 0.09)
    m.tone(throat, high * f, low * f, 0.05, long, t, 0.18, 'sawtooth')
    m.rush(throat, high * 2, 0.03, long, t, 0.1, 2)
  }
  return true
}

/** What to call it, how deep and how high it goes, how long each cry is, and how many come together. */
const CALLS: Partial<Record<Flight['kind'], readonly [string, number, number, number, number]>> = {
  skua: ['Skua calling', 430, 620, 0.3, 4], tern: ['Terns calling', 2100, 3300, 0.11, 5], snowPetrel: ['Snow petrels chattering', 900, 1350, 0.07, 8],
}

/** A gentoo throws back its head and brays, in and out. */
export function bray(m: Mixer, p: Vec3, size: number): void {
  const to = m.at(m.field.Birds, p, 9)
  const rate = between(0.92, 1.12) / Math.max(0.6, size)
  for (let i = 0; i < 4; i++) {
    const t = i * 0.52
    const throat = m.filter(to, 'bandpass', 1050 * rate, 2.2)
    m.tone(throat, 265 * rate, 330 * rate, 0.16, 0.3, t, 0.2, 'sawtooth')
    m.rush(throat, 1500, 0.16, 0.28, t, 0.2, 2)
    m.tone(throat, 215 * rate, 180 * rate, 0.1, 0.18, t + 0.32, 0.2, 'sawtooth')
  }
  m.heard?.('Birds', p)
  m.caption('Penguin calling')
}

/** Weddell seals send down long falling trills that carry for miles. Leopard seals answer low. */
export function trill(m: Mixer, p: Vec3, species: string, wet: boolean): void {
  const to = m.at(wet ? m.reef : m.nature, p, wet ? 30 : 8)
  if (!wet) {
    const throat = m.filter(to, 'bandpass', 420, 1.5)
    m.tone(throat, 130, 84, 0.16, 0.8, 0, 0.25, 'sawtooth')
    m.rush(throat, 520, 0.24, 0.9, 0.05, 0.3)
    m.caption('Seal grumbling')
    return
  }
  if (species === 'Leopard seal') {
    for (let i = 0; i < 12; i++) m.tone(to, 300, 285, 0.06, 0.09, i * 0.11, 0.3)
    m.caption('Leopard seal trilling')
    return
  }
  let t = 0
  for (let i = 0; i < 26; i++) {
    const f = 4200 * 0.87 ** i
    m.tone(to, f, f * 0.84, 0.05, 0.07 + i * 0.003, t, 0.2)
    t += 0.075 + i * 0.006
  }
  m.caption('Weddell seal trilling')
}
