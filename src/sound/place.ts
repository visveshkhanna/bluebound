import type { Vec3 } from '../sim/types'
import type { Sea } from '../sim/waves'
import type { SiteInfo } from '../site/site'
import type { Ground } from '../view/ground'
import type { Body } from '../site/waters'
import { between, limit, type Mixer } from './mixer'
import { PolarAir, seafowl } from './polar'

export function breaker(sea: Sea, ear: Vec3, time: number) {
  const field = sea.fieldAt(ear.x, ear.z)
  const { width, height, cell, breaking, waves, swells } = field
  const wave = swells[0]
  const x = Math.round((ear.x - field.x) / cell)
  const z = Math.round((ear.z - field.z) / cell)
  let level = 0, bx = ear.x, bz = ear.z
  const radius = Math.ceil(72 / cell)
  const step = Math.max(1, Math.round(3 / cell))
  for (let j = Math.max(0, z - radius); j < Math.min(height, z + radius); j += step) {
    for (let i = Math.max(0, x - radius); i < Math.min(width, x + radius); i += step) {
      const a = j * width + i
      if (breaking[a]! < 0.02) continue
      const d = Math.hypot((i - x) * cell, (j - z) * cell, ear.y)
      const angle = (time - waves[4 * a]!) * 2 * Math.PI / wave.period + wave.phase
      const crest = Math.max(0, Math.cos(angle)) ** 4
      const power = breaking[a]! * (0.3 + crest) / (1 + d / 18)
      if (power > level) {
        level = power
        bx = field.x + i * cell
        bz = field.z + j * cell
      }
    }
  }
  return { x: bx, z: bz, level, height: level ? Math.max(0, sea.height(bx, bz, time, sea.level - 2) - sea.level) : 0 }
}

export class Place {
  private bed = 0
  private wave = 0
  private bird = 0
  private insect = 0
  private drip = 0
  private boom = 0
  private creak = 0
  private shower = 0
  private lip = 0
  private inside = false
  private readonly surf
  private readonly polar

  constructor(private m: Mixer, private ground: Ground, private sea: Sea) {
    this.surf = m.stereo(m.field.Surf, 0)
    this.polar = new PolarAir(m)
    this.bird = m.context.currentTime + 4
  }

  private rain(now: number, rain: number, below: boolean, depth: number) {
    if (rain <= 0 || now < this.shower) return
    this.shower = now + 0.39
    const m = this.m
    const to = m.stereo(below ? m.reef : m.nature, between(-0.68, 0.68))
    const gain = rain / (1 + depth / 4)
    m.rush(to, below ? 1180 : 3200, gain * 0.064, 1.4, 0, 0.28, 0.55)
    m.rush(to, 390, gain * 0.12, 1.6, 0, 0.32, 0.6)
    for (let i = 0; i < 4; i++) {
      const hz = below ? between(460, 1600) : between(1000, 5100)
      m.rush(to, hz, gain * between(0.025, 0.093), between(0.024, 0.08), Math.random() * 0.39, 0.04, 2)
    }
  }

  /** Small waves lapping at a shore or an edge, with no surf behind them. */
  private lap(now: number, ear: Vec3, floor: number, below: boolean, body: Body) {
    const m = this.m
    if (body === 'pool') m.rush(m.nature, 210, 0.05, 1.4, 0, 0.3, 1.5)
    if (below || now < this.wave) return
    this.wave = now + between(0.5, 1.4)
    const near = 1 / (1 + Math.max(0, Math.abs(floor) - 0.6) * 0.5 + Math.max(0, ear.y - 2) * 0.3)
    const to = m.stereo(m.field.Surf, between(-0.6, 0.6))
    m.rush(to, between(480, 900), 0.12 * near, between(0.5, 0.9), 0, 0.3, 1.1)
    if (Math.random() < 0.6) m.tone(to, between(330, 460), between(520, 760), 0.018 * near, 0.09, between(0.05, 0.3), 0.3)
  }

  /** Water on its way past banks and trunks, and the push of a spring from below. */
  private river(ear: Vec3, floor: number, below: boolean) {
    const river = this.sea.river!
    const m = this.m
    const flow = { x: 0, y: 0, z: 0 }
    river.add(ear.x, Math.min(ear.y, -0.2), ear.z, floor, flow)
    const pace = limit(Math.hypot(flow.x, flow.z) / 0.9)
    const near = 1 / (1 + Math.max(0, ear.y - 2) * 0.2)
    if (below) {
      m.rush(m.reef, 165, 0.1 + 0.5 * pace, 2.4, 0, 0.3, 0.7)
      m.rush(m.reef, 720, 0.1 * pace, 1.6, 0, 0.35, 0.9)
    } else {
      m.rush(m.nature, 380, (0.02 + 0.06 * pace) * near, 2.8, 0, 0.4, 0.6)
      m.rush(m.nature, 1250, (0.006 + 0.022 * pace) * near, 2.2, 0, 0.4, 0.8)
    }
    const spring = river.springNear(ear.x, ear.z)
    if (!spring || spring.away > 26) return
    const level = limit(spring.amount / 3) * (1 - spring.away / 26) ** 2 * near
    const to = m.stereo(below ? m.reef : m.nature, m.pan(spring.x, spring.z) * 0.7)
    m.rush(to, below ? 96 : 240, (below ? 0.8 : 0.09) * level, 3, 0, 0.3, 0.7)
    if (below && Math.random() < 0.5 * level) m.caption('Water rising from a spring')
  }

  /** A flooded passage: no drips and no waves, only the push of the water and the sound of your own breath coming back. */
  private passage(now: number) {
    const m = this.m
    m.rush(m.close, 62, 0.34, 3.4, 0, 0.4, 0.8)
    if (now < this.boom) return
    this.boom = now + between(7, 16)
    m.tone(m.reef, between(52, 64), between(46, 52), 0.06, 2.8, 0, 0.9)
    m.caption('Water moving through the rock')
  }

  private cave(now: number, level: number) {
    const m = this.m
    if (now >= this.drip) {
      this.drip = now + between(0.33, 2.7)
      const to = m.stereo(m.nature, between(-0.88, 0.88))
      const f = between(670, 1420)
      m.tone(to, f, f * 1.62, 0.065, 0.14)
      m.tone(to, f, f * 1.62, 0.019, 0.24, 0.13)
      m.rush(to, 2300, 0.083, 0.12)
      m.caption('Water dripping')
    }
    if (now >= this.boom) {
      this.boom = now + between(3, 7)
      m.rush(m.close, 99, 0.68 + 0.48 * level, 3.1, 0, 0.09)
      m.rush(m.nature, 315, 0.19, 2.9, 0.23, 0.17, 2.4)
    }
  }

  private reef(now: number, ear: Vec3, floor: number, depth: number, body: Body) {
    const m = this.m
    if (body === 'pool') m.tone(m.reef, 98, 98.5, 0.03, 0.9, 0, 0.3)
    m.rush(m.reef, 78, 0.52, 3.2, 0, 0.28, 0.7)
    m.rush(m.reef, 235, 0.11, 2.9, 0, 0.37, 0.68)
    // Snapping shrimps crackle on a reef, and only in the sea.
    const rough = body === 'sea' ? this.ground.brokenAt(ear.x, ear.z) : 0
    if (rough > 0.25 && !this.ground.site.ice && ear.y - floor < 9) {
      m.heard?.('Snapping shrimp')
      const to = m.stereo(m.field['Snapping shrimp'], between(-0.8, 0.8))
      const level = 0.18 * rough / (1 + Math.max(0, ear.y - floor) / 3)
      for (let i = 0; i < 6; i++) m.rush(to, between(2600, 8200), level, between(0.009, 0.032), between(0, 0.55), 0.05)
    }
    if (body === 'sea' && !this.ground.site.ice && depth > 13 && now >= this.creak) {
      this.creak = now + between(6, 17)
      const to = m.stereo(m.reef, between(-0.7, 0.7))
      const f = between(90, 145)
      m.tone(to, f, f * 0.73, 0.041, 1.12, 0, 0.32, 'triangle')
      m.rush(to, f * 1.8, 0.46, 1.3, 0.13, 0.26, 5)
      m.caption('Deep creaking')
    }
  }

  /** A jay scolding from a pine, or the thin whistles of an osprey. */
  private forest(site: SiteInfo, ear: Vec3) {
    const m = this.m
    m.heard?.('Birds')
    const osprey = site.birds?.find((b) => b.kind === 'osprey' && Math.hypot(ear.x - b.x, ear.z - b.z) < b.radius + 90)
    if (osprey && Math.random() < 0.45) {
      const to = m.stereo(m.field.Birds, m.pan(osprey.x, osprey.z))
      m.caption('Osprey calling')
      for (let i = 0; i < 6; i++) {
        const f = between(2250, 2450) + 130 * Math.sin(i)
        m.tone(to, f, f * 1.24, 0.014, 0.1, i * 0.24, 0.3)
        m.tone(to, f * 1.24, f * 0.9, 0.012, 0.11, i * 0.24 + 0.09, 0.1)
      }
      return
    }
    const to = m.stereo(m.field.Birds, between(-0.8, 0.8))
    m.caption('A jay calling')
    for (let i = 0; i < 4; i++) {
      const rasp = m.filter(to, 'bandpass', between(2500, 2900), 3)
      m.tone(rasp, 690, 560, 0.05, 0.13, i * 0.2, 0.12, 'sawtooth')
      m.rush(rasp, 2700, 0.1, 0.13, i * 0.2, 0.1, 3)
    }
  }

  /** A wren that sings out of proportion to its size, a limpkin or heron at the edge, and cicadas in the heat. */
  private swamp() {
    const m = this.m
    m.heard?.('Birds')
    const to = m.stereo(m.field.Birds, between(-0.8, 0.8))
    const which = Math.random()
    if (which < 0.5) {
      m.caption('A wren singing')
      const f = between(2300, 2900)
      for (let i = 0; i < 4; i++) {
        const t = i * 0.34
        m.tone(to, f * 1.3, f * 0.84, 0.026, 0.1, t, 0.15)
        m.tone(to, f * 0.9, f * 1.36, 0.022, 0.09, t + 0.11, 0.15)
        m.tone(to, f * 1.1, f * 1.02, 0.018, 0.08, t + 0.21, 0.15)
      }
    } else if (which < 0.7) {
      m.caption('A heron croaking')
      const rasp = m.filter(to, 'bandpass', between(620, 800), 2.4)
      for (let i = 0; i < 2; i++) {
        m.tone(rasp, 182, 138, 0.11, 0.36, i * 0.55, 0.1, 'sawtooth')
        m.rush(rasp, 760, 0.12, 0.34, i * 0.55, 0.1, 2)
      }
    } else {
      m.caption('Cicadas buzzing')
      const buzz = m.filter(to, 'bandpass', between(4300, 5200), 5)
      m.tone(buzz, 172, 168, 0.035, 5.5, 0, 0.45, 'sawtooth')
      m.rush(buzz, 4700, 0.045, 5.5, 0, 0.45, 4)
    }
  }

  /** The eight notes of a barred owl, or a pond of frogs. */
  private swampNight() {
    const m = this.m
    const to = m.stereo(m.nature, between(-0.8, 0.8))
    if (Math.random() < 0.4) {
      m.caption('A barred owl calling')
      const notes = [0, 0.26, 0.5, 0.98, 1.9, 2.16, 2.4, 2.86]
      notes.forEach((t, i) => m.tone(to, i % 4 === 3 ? 330 : 290, i === 7 ? 205 : 285, 0.05, i % 4 === 3 ? 0.46 : 0.17, t, 0.2))
      return
    }
    m.caption('Frogs calling')
    const f = between(2300, 2900)
    for (let i = 0; i < 9; i++) m.tone(to, f, f * 1.12, 0.008, 0.06, i * 0.19 + Math.random() * 0.03, 0.3)
  }

  private garden() {
    const m = this.m
    const to = m.stereo(m.nature, between(-0.8, 0.8))
    m.caption('Birds singing')
    const f = between(3000, 4200)
    for (let i = 0; i < 5; i++) m.tone(to, f * between(0.86, 1.2), f * between(0.86, 1.25), 0.008, between(0.06, 0.13), i * 0.13, 0.3)
  }

  private shore(now: number, ear: Vec3, floor: number, night: number, rain: number, site?: SiteInfo) {
    const m = this.m
    const palms = site?.plants.palms
    if (palms && ear.x > palms.west && ear.x < palms.east && ear.z > palms.north && ear.z < palms.south && floor > -0.8) {
      const wind = m.stereo(m.nature, 0.56 * Math.sin(now * 0.35))
      m.rush(wind, 920, 0.045 + 0.046 * rain, 3.6, 0, 0.43)
      m.rush(wind, 4100, 0.02 + 0.012 * Math.sin(now), 2.3, 0, 0.38)
    }
    const pines = site?.pines?.near
    if (pines && ear.x > pines.west && ear.x < pines.east && ear.z > pines.north && ear.z < pines.south) {
      // Needles hiss where broad leaves rattle.
      const share = floor > -0.5 ? 1 : 0.45
      const gust = 0.6 + 0.4 * Math.sin(now * 0.23) * Math.sin(now * 0.061)
      m.rush(m.stereo(m.nature, 0.5 * Math.sin(now * 0.17)), 1500, 0.05 * gust * share, 3.4, 0, 0.45, 0.5)
      m.rush(m.nature, 560, 0.05 * gust * share, 3.4, 0, 0.45, 0.6)
    }
    if (night > 0 && floor > -2 && !site?.polar && now >= this.insect) {
      this.insect = now + between(0.8, 2.6)
      const pitch = between(3600, 4550)
      const level = 0.005 * night / (1 + Math.abs(ear.y - floor) / 7)
      for (let i = 0; i < 5; i++) m.tone(m.nature, pitch, pitch * 1.045, level, 0.045, i * 0.074)
    }
    if (m.listening === 'Birds' && this.bird > now + 4) this.bird = now
    const river = site?.waters?.body === 'river'
    if (river && night > 0.45 && now >= this.bird) {
      this.bird = now + between(7, 22)
      return this.swampNight()
    }
    if (night > 0.45 || now < this.bird || floor < -4) return
    this.bird = now + (m.listening === 'Birds' ? 3 : between(13, 35))
    if (site?.waters?.body === 'lake') return this.forest(site, ear)
    if (river) return this.swamp()
    if (site?.waters?.body === 'pool') return this.garden()
    if (site?.polar && seafowl(m, ear, site)) return
    const gull = site?.birds?.find(b => b.kind === 'gull' && Math.hypot(ear.x - b.x, ear.z - b.z) < b.radius + 120)
    m.heard?.('Birds')
    const to = m.stereo(m.field.Birds, gull ? m.pan(gull.x, gull.z) : between(-0.79, 0.79))
    m.caption(gull ? 'Gulls calling' : 'Shorebirds calling')
    if (gull && m.sample(to, 'gull', 0.11, between(0.88, 1.09), between(1.9, 3.9))) return
    const f = gull ? between(690, 920) : between(1700, 2600)
    for (let i = 0; i < 3; i++) {
      const t = i * (gull ? 0.44 : 0.22)
      m.tone(to, f, f * 1.31, gull ? 0.026 : 0.011, gull ? 0.34 : 0.19, t, 0.32, 'triangle')
      m.tone(to, f * 1.23, f * 0.86, gull ? 0.02 : 0.007, gull ? 0.27 : 0.13, t + (gull ? 0.16 : 0.06))
    }
  }

  update(ear: Vec3, time: number, floor: number, depth: number, night: number, rain: number, site?: SiteInfo) {
    const m = this.m
    const now = m.context.currentTime
    const below = depth > 0
    if (now >= this.bed) {
      const roof = this.ground.site.roofAt(ear.x, ear.z)
      this.inside = Number.isFinite(roof) && ear.y < roof
    }
    if (!this.inside && !site?.polar) this.rain(now, rain, below, Math.max(0, depth))
    if (now < this.bed) return
    this.bed = now + between(0.39, 0.56)
    const b = breaker(this.sea, ear, time)
    m.target(this.surf.pan, m.pan(b.x, b.z) * 0.74, 0.32)
    const big = limit((b.height - 0.56) / 1.9) * b.level
    const body = site?.waters?.body ?? 'sea'
    if (body !== 'sea') this.lap(now, ear, floor, below, body)
    else {
      m.rush(m.nature, 610, between(0.045, 0.073), 3.4, 0, 0.37)
      m.rush(this.surf, 148, 0.11 + 0.32 * b.level + big * 0.54, 2.6, 0, 0.29)
      if (now >= this.wave) {
        this.wave = now + between(0.86, 1.52)
        m.wave(this.surf, 0.13 + 0.28 * b.level + big * 0.21)
      }
      if (big > 0.12 && now >= this.lip) {
        this.lip = now + 2.4
        m.rush(this.surf, 84, big * 1.8, 3.1, 0, 0.094)
        m.rush(this.surf, 945, big * 0.32, 2.7, 0.09, 0.16)
        m.caption('Breaker thundering')
      }
      if (Math.abs(floor) < 1) m.rush(m.nature, 3200, 0.046 * (1 - Math.abs(floor)), 2.3, 0, 0.27)
    }
    if (this.sea.river) this.river(ear, floor, below)
    if (site?.polar) this.polar.update(now, ear, below, this.inside, site.polar)
    else if (this.inside) below && this.sea.river ? this.passage(now) : this.cave(now, b.level)
    if (below) this.reef(now, ear, floor, depth, body)
    else if (!this.inside) this.shore(now, ear, floor, night, rain, site)
  }
}
