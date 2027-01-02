import { bray, trill } from './polar'
import { Music } from './music'
import { PITCH, ROW, X, Y, Z } from '../life/fish/shoals'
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
  private scrape = 0
  private pulse = 0
  private heard = -1
  private readonly crowd
  private readonly side
  private talk = 0
  readonly music = new Music()

  constructor(private m: Mixer, private readonly sea: Pick<Sea, 'level' | 'field'>) {
    this.side = m.stereo(m.voices, 0)
    this.crowd = m.bus(this.side, 0)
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
      m.heard?.('Parrotfish', p)
      const to = m.at(m.field.Parrotfish, p, 2.5)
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

  update(world: World, me: string, time: number, previous: number, below: boolean, drone: boolean, night: number, fish?: Fish) {
    const m = this.m
    const now = m.context.currentTime
    const dt = time - previous
    if (dt > 0 && dt < 0.5) {
      for (const id in world.creatures) {
        const { species, called, position, length } = world.creatures[id]!
        if (called === undefined || called <= previous || called > time) continue
        if (species === 'Gentoo penguin') {
          if (!below && m.distance(position) < 70) bray(m, position, length / 0.75)
          continue
        }
        if (/seal$/.test(species)) {
          const wet = position.y < this.sea.level - 0.35
          if (wet ? below && m.distance(position) < 160 : m.distance(position) < 40) trill(m, position, species, wet)
          continue
        }
        if (species !== 'California sea lion') continue
        const wet = position.y < this.sea.level - 0.35
        if (m.distance(position) < (wet ? 32 : 105)) this.call(position, length, wet)
      }
    }
    if (now < this.next) return
    this.next = now + 0.15
    const heard = time - this.heard < 1 ? this.heard : time
    this.heard = time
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
      } else if (distance < 12 && /turtle|cooter|manatee/i.test(c.species) && c.breathed !== undefined && c.breathed > heard && c.breathed <= time) {
        const to = m.at(m.nature, p, 2.8)
        const large = c.species === 'Manatee'
        m.rush(to, large ? 980 : 1550, large ? 0.42 : 0.28, large ? 0.55 : 0.29)
        m.rush(to, large ? 520 : 860, large ? 0.26 : 0.15, large ? 0.9 : 0.61, large ? 0.45 : 0.21, 0.38)
        m.caption(large ? 'Manatee taking a breath' : 'Turtle taking a breath')
      }
    }
    if (danger && now >= this.pulse) {
      this.pulse = now + 0.89 - danger * 0.56
      m.rush(m.close, 77, 0.72 * danger, 1.5, 0, 0.23)
    }
    if (m.music.gain.value > 0.001) {
      const depth = this.sea.level - (world.swimmers[me]?.position.y ?? this.sea.level)
      this.music.play(m, now, danger, night, below, depth, this.sea.field.peel?.spot.height)
    }
  }
}
