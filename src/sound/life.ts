import { PITCH, ROW, X, Y, Z } from '../life/fish/shoals'
import { bark, type SeaLion } from '../life/large/cove'
import type { Creature, Vec3, World } from '../sim/types'
import type { Sea } from '../sim/waves'
import type { Fish } from '../view/life/fish/fish'
import { between, limit, type Mixer } from './mixer'

export function threat(c: Pick<Creature, 'species' | 'target' | 'mood'>, distance: number, me: string): number {
  if (!/shark/i.test(c.species) || (c.target && c.target !== me)) return 0
  const strength = c.mood === 'charge' || c.mood === 'bite' ? 1 : c.mood === 'stalk' ? 0.51 : 0
  return strength * limit((60 - distance) / 44)
}

export class Life {
  private next = 0
  private dolphin = 0
  private lion = 0
  private scrape = 0
  private pulse = 0
  private danger = 0
  private readonly breathing = new Set<string>()
  private readonly crowd
  private readonly side
  private talk = 0
  private music = 0

  constructor(private m: Mixer, private sea: Sea, private lions?: SeaLion[]) {
    this.side = m.stereo(m.voices, 0)
    this.crowd = m.bus(this.side, 0)
    if (lions?.length) m.prepare('bark')
  }

  private call(p: Vec3, size: number, wet: boolean) {
    const m = this.m
    const to = m.at(wet ? m.reef : m.nature, p, 12)
    const rate = between(1.3, 1.6) / Math.max(1, size)
    if (!m.sample(to, 'bark', 0.43, rate)) {
      const throat = m.filter(to, 'bandpass', 650 * rate, 1.6)
      m.tone(throat, 210 * rate, 107 * rate, 0.25, 0.41, 0, 0.17, 'sawtooth')
      m.rush(throat, 730, 0.3, 0.31, 0, 0.22)
    }
    m.caption('Sea lion barking')
  }

  private pod(p: Vec3) {
    const m = this.m
    const to = m.at(m.reef, p, 25)
    for (let i = 0; i < 8; i++) m.rush(to, between(3900, 7400), 0.17, 0.012, i * (0.071 - i * 0.003), 0.08)
    const pitch = between(2450, 3700)
    m.tone(to, pitch, pitch * 1.64, 0.044, 0.49, 0.52, 0.63)
    m.tone(to, pitch * 1.48, pitch * 0.79, 0.032, 0.43, 0.87, 0.18)
    m.caption('Dolphin clicks and whistles')
  }

  private graze(fish: Fish, now: number) {
    const m = this.m
    const { shoals, residents } = fish
    const p = { x: 0, y: 0, z: 0 }
    for (let i = 0; i < shoals.top; i++) {
      if (!shoals.alive[i] || shoals.now[ROW * i + PITCH]! > -0.48) continue
      const id = residents[shoals.who[i]!]!.id
      if (id !== 'palenose' && id !== 'redlip' && id !== 'stoplight') continue
      p.x = shoals.now[ROW * i + X]!
      p.y = shoals.now[ROW * i + Y]!
      p.z = shoals.now[ROW * i + Z]!
      if (m.distance(p) > 7) continue
      const to = m.at(m.reef, p, 2.5)
      m.rush(to, 780, 0.25, 0.23)
      for (let k = 0; k < 4; k++) m.rush(to, between(1360, 3150), 0.15, 0.052, k * 0.032)
      m.caption('Parrotfish scraping rock')
      this.scrape = now + between(0.55, 2.3)
      return
    }
  }

  private people(world: World, me: string, now: number, night: number) {
    const m = this.m
    let people = 0, pan = 0
    for (const id in world.swimmers) {
      const other = world.swimmers[id]!
      if (id === me || other.mode === 'underwater' || other.passage) continue
      const p = other.position
      const near = limit(1 - m.distance(p) / 31)
      people += near * near
      pan += near * near * m.pan(p.x, p.z)
    }
    m.target(this.side.pan, people ? pan / people : 0, 0.32)
    m.target(this.crowd.gain, limit(people / 3) * (1 - night * 0.93), 0.35)
    if (people > 0.35 && now >= this.talk) {
      this.talk = now + (m.sample(this.crowd, 'crowd', 0.34, between(0.96, 1.03), 7) ? 5.65 : 0.65)
    }
  }

  private score(now: number, danger: number, below: boolean) {
    const m = this.m
    if (danger !== this.danger) {
      m.target(m.calm.gain, danger ? 0 : 1, danger ? 0.3 : 2)
      if (!this.danger && danger) m.caption('Low rumble builds')
      this.danger = danger
    }
    if (danger && now >= this.pulse) {
      this.pulse = now + 0.89 - danger * 0.56
      m.rush(m.close, 77, 0.72 * danger, 1.5, 0, 0.23)
      m.tone(m.music, 55, 53, 0.21 * danger, 2.4, 0, 0.29, 'triangle')
      m.tone(m.music, 111, 115, 0.099 * danger, 1.9, 0.12, 0.39)
    } else if (!danger && below && now >= this.music) {
      m.pad()
      this.music = now + between(85, 155)
    }
  }

  update(world: World, me: string, time: number, previous: number, below: boolean, drone: boolean, night: number, fish?: Fish) {
    const m = this.m
    const now = m.context.currentTime
    const dt = time - previous
    if (this.lions && dt > 0 && dt < 0.5) {
      for (const h of this.lions) {
        if (bark(h, time) >= dt) continue
        const p = { x: h.x, y: 0.7, z: h.z }
        if (m.distance(p) < 105) this.call(p, h.length, false)
      }
    }
    if (now < this.next) return
    this.next = now + 0.15
    if (below && fish && now >= this.scrape) this.graze(fish, now)
    this.people(world, me, now, night)
    let danger = 0
    for (const id in world.creatures) {
      const c = world.creatures[id]!
      const p = c.position
      const distance = m.distance(p)
      if (distance > 120) continue
      if (!drone) danger = Math.max(danger, threat(c, distance, me))
      if (below && now >= this.dolphin && /dolphin/i.test(c.species)) {
        this.pod(p)
        this.dolphin = now + between(4, 11)
      } else if (below && now >= this.lion && /sea lion/i.test(c.species) && p.y < -0.35 && distance < 32) {
        this.call(p, c.length, true)
        this.lion = now + between(8, 23)
      } else if (distance < 12 && /turtle/i.test(c.species)) {
        const head = p.y + c.length * 0.56 * Math.sin(c.pitch) - this.sea.height(p.x, p.z, time, -2)
        if (head < -0.32) this.breathing.delete(id)
        if (head > -0.07 && !this.breathing.has(id)) {
          this.breathing.add(id)
          const to = m.at(m.nature, p, 2.8)
          m.rush(to, 1550, 0.28, 0.29)
          m.rush(to, 860, 0.15, 0.61, 0.21, 0.38)
          m.caption('Turtle taking a breath')
        }
      }
    }
    this.score(now, danger, below)
  }
}
