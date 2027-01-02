import { frightening } from '../calm'
import type { Visitor } from '../fish/shoals'
import { TICK, type Bounds, type Terrain, type Vec3, type World } from '../../sim/types'
import type { Sea } from '../../sim/waves'
import type { Ice } from '../../sim/ice'
import { planOf, type PodHome, type SealHome } from '../../site/sealife'
import type { SiteInfo } from '../../site/site'
import { traitsOf, type Species } from '../traits'
import {
  abs, among, atan2, clamp, cos, hypot, max, min, mix, PI, plan, POSE, sin, smooth, still, TURN, turnTo,
  type Animal, type Build, type Kind, type News, type Person, type Scene,
} from './animal'
import { liveDolphin, thinkDolphin } from './dolphin'
import { fend, liveHunter, thinkHunter } from './hunter'
import { liveLeopard, thinkLeopard } from './leopard'
import { liveLion, thinkLion } from './lion'
import { inside, open } from './move'
import { liveEagle, liveStingray, thinkEagle, thinkStingray } from './rays'
import { forget, visibility } from './senses'
import { livePenguin, nestSpots, onWay, thinkPenguin, wayLength } from './penguin'
import { livePod, thinkPod } from './pod'
import { liveSeal, thinkSeal } from './seal'
import { liveTurtle, thinkTurtle } from './turtle'
import { liveWhale, thinkWhale } from './whale'

/** Height of the middle of a resting seal over what it lies on, as a share of its length. */
const LIES = 0.054
/** Ticks between the thoughts of one animal. */
const THINK = 6

const MINDS: Record<Kind, { think(a: Animal, s: Scene): void; live(a: Animal, s: Scene): void }> = {
  turtle: { think: thinkTurtle, live: liveTurtle },
  eagle: { think: thinkEagle, live: liveEagle },
  stingray: { think: thinkStingray, live: liveStingray },
  lion: { think: thinkLion, live: liveLion },
  dolphin: { think: thinkDolphin, live: liveDolphin },
  whale: { think: thinkWhale, live: liveWhale },
  leopard: { think: thinkLeopard, live: liveLeopard },
  hunter: { think: thinkHunter, live: liveHunter },
  penguin: { think: thinkPenguin, live: livePenguin },
  seal: { think: thinkSeal, live: liveSeal },
  pod: { think: thinkPod, live: livePod },
}

const BUILDS: Record<Kind, Omit<Build, 'cruise' | 'burst'>> = {
  turtle: { push: 1.1, turn: 0.55, climb: 0.62, deep: 0.17, wide: 0.42, draft: 0.75, idle: 0.85, stride: 1.45, glide: 0.85, bank: 0.9 },
  eagle: { push: 2.2, turn: 0.7, climb: 0.5, deep: 0.14, wide: 0.5, draft: 2.3, idle: 0.9, stride: 1.5, glide: 0.5, bank: 1.3 },
  stingray: { push: 2.4, turn: 0.9, climb: 0.4, deep: 0.01, wide: 0.5, draft: 0.9, idle: 1.3, stride: 4.2, glide: 0.2, bank: 1 },
  lion: { push: 5, turn: 1.7, climb: 1, deep: 0.11, wide: 0.16, draft: 1.1, idle: 1, stride: 1.25, glide: 0.95, bank: 1.3 },
  dolphin: { push: 3.2, turn: 0.95, climb: 0.7, deep: 0.11, wide: 0.13, draft: 3.2, idle: 2.2, stride: 1.35, glide: 0.4, bank: 1 },
  whale: { push: 0.3, turn: 0.13, climb: 0.5, deep: 0.13, wide: 0.13, draft: 15, idle: 0, stride: 0, glide: 0, bank: 1 },
  leopard: { push: 1.6, turn: 0.85, climb: 0.35, deep: 0.07, wide: 0.1, draft: 1.35, idle: 1.4, stride: 4.7, glide: 0.25, bank: 1 },
  hunter: { push: 2.1, turn: 0.55, climb: 0.5, deep: 0.1, wide: 0.13, draft: 1.5, idle: 0.9, stride: 1.9, glide: 0.25, bank: 1.1 },
  penguin: { push: 5, turn: 2.4, climb: 1.05, deep: 0.14, wide: 0.17, draft: 0.55, idle: 2.5, stride: 3.6, glide: 0.5, bank: 1.4 },
  seal: { push: 2.6, turn: 1, climb: 0.8, deep: 0.12, wide: 0.13, draft: 1.3, idle: 1.4, stride: 1.7, glide: 0.85, bank: 1.1 },
  pod: { push: 1.3, turn: 0.5, climb: 0.5, deep: 0.1, wide: 0.12, draft: 4, idle: 1.1, stride: 1.9, glide: 0.35, bank: 0.6 },
}

const KINDS: Readonly<Partial<Record<string, Kind>>> = {
  'Green turtle': 'turtle', 'Hawksbill turtle': 'turtle', Manatee: 'turtle', 'Suwannee cooter': 'turtle', 'Eagle ray': 'eagle', 'Southern stingray': 'stingray', 'California sea lion': 'lion',
  'Leopard shark': 'leopard', 'Gray whale': 'whale', 'Humpback whale': 'whale', 'Antarctic minke whale': 'whale', 'Spinner dolphin': 'dolphin',
  'Gentoo penguin': 'penguin', 'Weddell seal': 'seal', 'Crabeater seal': 'seal', 'Leopard seal': 'seal', 'Harbour seal': 'seal', 'Ringed seal': 'seal', 'Brown fur seal': 'lion',
  'Harbour porpoise': 'pod', 'Killer whale': 'pod', Beluga: 'pod',
  'Tiger shark': 'hunter', 'White shark': 'hunter', 'Caribbean reef shark': 'hunter',
}

/** Where a species is built unlike the rest of its kind. */
const OWN: Readonly<Partial<Record<Species, Partial<Build>>>> = {
  Manatee: { push: 0.6, turn: 0.4, deep: 0.12, wide: 0.16, draft: 1.15, stride: 1.9, bank: 0.3 },
  'Killer whale': { turn: 0.24, draft: 9, idle: 0.5, stride: 0.55 },
  Beluga: { turn: 0.34, draft: 5.5, idle: 0.8, stride: 0.9 },
  'Suwannee cooter': { turn: 1.1, deep: 0.16, draft: 0.45, idle: 1.6, stride: 7, bank: 0.3 },
}

/** Minutes between the visits of a dangerous animal, by demand. */
const VISITS = [[14, 26], [12, 24], [9, 20], [5, 11], [2.5, 6]] as const

export interface Place {
  info: Pick<SiteInfo, 'id' | 'bounds' | 'water' | 'honu' | 'grazers' | 'eagleRay' | 'stingrays' | 'offshore' | 'seaLions' | 'leopardSharks' | 'hunter' | 'grayWhale' | 'polar' | 'seals' | 'pods' | 'frost'>
  terrain: Pick<Terrain, 'heightAt' | 'roofAt'> & { ice?: Ice }
  sea: Pick<Sea, 'height' | 'level'>
}

/** What the herd is told about the moment besides what the world says. */
export interface Moment {
  demand: number
  /** The swimmer that animals may bite, and where they look. Everyone else is only looked over. */
  player?: { id: string; yaw: number; pitch: number }
}

interface Start {
  x: number
  z: number
  y?: number
  yaw?: number
  length?: number
  rank?: number
  home?: Partial<Animal['home']>
}

/** An animal between two ticks. Whatever is not blended it reads from the animal itself. */
interface Trail {
  before: Pick<Animal, 'position' | 'yaw' | 'pitch' | 'roll' | 'beat' | 'jaw' | 'clock' | 'pose'>
  now: Animal
}

/** Every large animal of a place: who they are, what they think, and where that takes them. */
export class Herd {
  season?: ReturnType<typeof import('../../site/seasons').season>
  calm = false
  animals: Animal[] = []
  /** The same animals at the moment being drawn. */
  drawn: Animal[] = []
  /** What happened since it was last emptied. */
  readonly news: News[] = []
  private readonly byId = new Map<string, Animal>()
  private readonly trails = new Map<string, Trail>()
  /** The swimmers as the animals perceive them. */
  readonly people = new Map<string, Person>()
  private readonly scene: Scene
  /** World times of bites, for swimmers that keep no record of their own. */
  private readonly wounds = new Map<string, number>()
  private bounds: Bounds['water']
  private ticks = 0
  private made = 0
  private visit = { due: Infinity, dice: 0 }
  private demand = 0

  constructor(private readonly place: Place, private readonly seed: number) {
    const { terrain, sea, info } = place
    this.bounds = info.bounds.water
    this.scene = {
      terrain, sea, water: this.bounds, clear: info.water?.clear ?? [7, 20],
      topAt: (x, z) => terrain.heightAt(x, z),
      time: 0, light: 1, dusk: 0, demand: 3, people: [], boats: [], crafts: [], animals: this.animals, news: this.news,
      find: (id) => this.byId.get(id),
      ...((info.polar ?? info.frost) && { polar: info.polar ?? planOf(info.frost!) }), ...(terrain.ice && { ice: terrain.ice }),
    }
  }

  /** Rocks and corals that stand on the bottom, near enough to a swimmer for it to matter. */
  set bed(bed: { topAt(x: number, z: number): number }) {
    const { terrain } = this.place
    this.scene.topAt = (x, z) => {
      const ground = terrain.heightAt(x, z)
      const { focus } = this
      return ground < max(0, this.place.sea.level) && abs(x - focus.x) < 40 && abs(z - focus.z) < 40 ? max(ground, bed.topAt(x, z)) : ground
    }
  }
  private readonly focus = { x: Infinity, z: Infinity }

  /** Puts everyone who lives here into a new world. */
  enter(world: World): void {
    this.animals = this.scene.animals = []
    this.drawn = []
    this.byId.clear()
    this.trails.clear()
    this.passing = undefined
    this.people.clear()
    this.wounds.clear()
    this.news.length = this.ticks = this.made = 0
    world.creatures = {}
    this.scene.time = world.time
    this.visit = { due: Infinity, dice: (this.seed * 7919 + 17) | 0 }
    this.demand = 0
    const { info, sea } = this.place
    for (const [rank, h] of (info.honu ?? []).entries()) {
      const a = this.add(world, h.species === 'hawksbill' ? 'Hawksbill turtle' : 'Green turtle', { ...h, yaw: h.heading, rank, home: h })
      a.tone = h.tone
      a.plan = rank % 3 ? 'rest' : 'graze'
      a.until = among(a, 4, 60)
      a.air = among(a, 40, 120)
    }
    for (const [rank, h] of (info.grazers ?? []).entries()) {
      const a = this.add(world, h.species, { ...h, yaw: h.heading, rank, home: h })
      a.tone = h.tone
      a.plan = rank % 2 ? 'rest' : 'graze'
      a.until = among(a, 4, 60)
      a.air = among(a, 40, 120)
    }
    for (const [rank, h] of (info.stingrays ?? []).entries()) {
      const a = this.add(world, 'Southern stingray', { x: h.x, z: h.z, yaw: h.offset, length: h.width, rank, home: { radius: h.radius } })
      a.plan = 'rest'
      a.pose.lift = 0
      a.until = among(a, 5, 70)
    }
    if (info.eagleRay) {
      const { x, z, radius, depth } = info.eagleRay
      this.add(world, 'Eagle ray', { x: x + radius, z, y: sea.level - depth, yaw: 0, home: { x, z, radius, depth } })
    }
    for (const [rank, h] of (info.seaLions ?? []).entries()) {
      const a = this.add(world, h.species ?? 'California sea lion', { x: h.x, z: h.z, yaw: h.heading, length: h.length, rank, home: { radius: h.pose === 'swim' ? h.radius : 0 } })
      a.clock = h.offset
      a.tone = ((h.pose === 'swim' ? 0.82 : 0.89) + 0.35 * sin(h.offset)) * (h.species ? 0.72 : 1)
      if (h.pose === 'swim') continue
      a.stance = h.pose
      a.began = -99
      a.until = among(a, 2, 45)
      this.ground(a)
    }
    for (const h of info.leopardSharks ?? []) {
      for (let rank = 0; rank < h.count; rank++) {
        const turn = ((rank + 0.13 * sin(rank * 2.4)) * TURN) / h.count
        const u = h.radius * 0.62 * cos(turn)
        const v = h.radius * sin(turn)
        const a = this.add(world, 'Leopard shark', {
          x: h.x + u * cos(h.heading) + v * sin(h.heading), z: h.z + v * cos(h.heading) - u * sin(h.heading),
          yaw: h.heading + atan2(-0.62 * sin(turn), cos(turn)), rank, length: 1.35 + 0.15 * sin(rank * 2.4 + h.heading), home: h,
        })
        a.clock = turn
        a.tone = 0.94 + 0.17 * sin(rank)
      }
    }
    if (info.grayWhale) {
      const { x, z, run, depth } = info.grayWhale
      const a = this.add(world, 'Gray whale', { x, z, y: -depth, yaw: 0, length: 13.8, home: { heading: 0, radius: 45, run, depth } })
      a.role = 'traveller'
      a.pose.lift = a.home.depth
      a.build.draft = a.length * 1.05
      a.speed = 1.8
    }
    if (info.offshore) this.offshore(world, info.offshore)
    if (info.polar) this.frozen(world, info.polar)
    if (info.frost?.colony) this.frozen(world, this.scene.polar!)
    if (info.seals) this.haul(world, info.seals)
    for (const h of info.pods ?? []) this.pod(world, h)
    if (this.season) {
      const [near, far] = info.water?.clear ?? [7, 20]
      this.scene.clear = [near * this.season.clarity, far * this.season.clarity]
      for (const a of [...this.animals]) if (!this.season.present(a.species, a.rank)) this.remove(world, a)
    }
    if (this.calm) {
      for (const a of [...this.animals]) if (frightening(a.species)) this.remove(world, a)
    }
    this.look(world, { demand: 3 }, true)
    // Everyone takes up the right height and posture before anybody looks.
    for (const a of this.animals) MINDS[a.kind].live(a, this.scene)
    this.remember()
    this.blend(1)
  }

  /** Everyone among the ice: penguins first those that come and go, then those at the nests. */
  private frozen(world: World, { colony, seals, whales = [] }: NonNullable<SiteInfo['polar']>): void {
    const { terrain } = this.place
    const { way, sea, swimming } = colony
    const penguin = (x: number, z: number, rank: number, length?: number) => this.add(world, 'Gentoo penguin', { x, z, rank, yaw: rank * 2.4, y: -0.3, ...(length && { length }) })
    const long = wayLength(way)
    const at = { x: 0, z: 0 }
    for (let rank = 0; rank < swimming; rank++) {
      const turn = rank * 2.4
      const ashore = rank % 2 === 0
      if (ashore) onWay(way, long * (0.25 + (0.7 * rank) / swimming), 0, at)
      const a = penguin(ashore ? at.x : sea.x + sin(turn) * sea.r * 0.5, ashore ? at.z : sea.z + cos(turn) * sea.r * 0.5, rank)
      if (ashore) {
        a.stance = 'sit'
        a.home.run = long * (0.25 + (0.7 * rank) / swimming)
        a.goal.z = [1, 48, 30][rank % 3]!
        plan(a, rank % 4 ? 'descend' : 'climb', world)
      } else plan(a, 'raft', world, among(a, 2, 30))
    }
    let rank = swimming
    for (const [n, { x, z }] of nestSpots(colony, (x, z) => terrain.heightAt(x, z)).entries()) {
      const a = penguin(x, z, rank++)
      a.stance = 'sit'
      a.nest = 'parent'
      plan(a, 'sit', world, among(a, 1, 40))
      if (n % 2) continue
      const c = penguin(x + 0.55 * sin(n), z + 0.55 * cos(n), rank++, 0.34 + 0.1 * abs(sin(n * 1.7)))
      c.stance = 'sit'
      c.nest = 'chick'
      c.age = 0.1
      plan(c, 'potter', world, among(c, 1, 9))
    }
    this.haul(world, seals)
    for (const a of this.animals) if (a.kind === 'penguin' && a.stance) a.position.y = terrain.heightAt(a.position.x, a.position.z) + a.length * (a.stance === 'sit' ? 0.12 : 0.315)
    for (const h of whales) {
      const a = this.add(world, h.species ?? 'Humpback whale', { x: h.x, z: h.z, y: -h.depth, yaw: h.heading, length: h.length, home: h })
      a.role = 'traveller'
      a.tone = 0.9
      if (h.species) a.clock = 290
      a.pose.lift = h.depth
      a.build.draft = h.length * 1.05
      a.speed = 1.2
    }
  }

  private pod(world: World, { species, x, z, heading, run, radius, depth, count }: PodHome): void {
    let chief: Animal | undefined
    for (let rank = 0; rank < count; rank++) {
      const a = this.add(world, species, { x: x + rank * 2, z: z + rank * 2, y: this.place.sea.level - depth, yaw: heading, rank, home: { x, z, radius, heading, run, depth } })
      a.tone = 0.94 + 0.1 * sin(rank * 2.4 + x)
      a.speed = a.build.cruise
      a.pose.dive = depth
      if (species === 'Killer whale') {
        // Only grown males have the tallest fin.
        a.sex = rank === 1 ? 'male' : 'female'
        a.length = a.sex === 'male' ? 7.2 : 5.4 + (rank % 3) * 0.3
      }
      if (chief) a.leader = chief.id
      else {
        chief = a
        a.pod = { x, z, yaw: heading, speed: a.build.cruise }
        a.goal.x = x + sin(heading) * run * 0.5
        a.goal.z = z + cos(heading) * run * 0.5
        plan(a, 'lane', world)
      }
      a.clock = 20
    }
  }

  private haul(world: World, seals: readonly SealHome[]): void {
    const { terrain } = this.place
    for (const [rank, h] of seals.entries()) {
      const { radius = 20, depth = 4 } = h
      const a = this.add(world, h.species, { x: h.x, z: h.z, yaw: h.heading, length: h.length, rank, ...(h.on === 'sea' && { y: -depth, home: { radius, depth } }) })
      a.air = among(a, 40, 90)
      if (h.on === 'sea') {
        if (h.species === 'Weddell seal') a.build.ice = true
        a.speed = a.build.cruise
        continue
      }
      a.stance = 'lie'
      const { ice } = terrain
      const floe = h.on === 'floe' ? ice?.floeAt(h.x, h.z) : undefined
      const ground = floe ? ice!.deckAt(h.x, h.z) : h.on === 'sheet' ? ice?.sheet.top : undefined
      a.home.depth = a.position.y = (ground ?? terrain.heightAt(h.x, h.z)) + h.length * LIES
      if (floe) {
        a.on = floe
        a.home.radius = floe.size
        a.home.run = 1
      } else if (h.on === 'sheet') a.on = 'sheet'
      if (h.on === 'shore' && h.door) {
        a.door = h.door
        a.home.depth = depth
        a.home.radius = radius
      }
      if (h.on === 'snow' || h.on === 'shore') {
        const r = h.length * 0.4
        a.pitch = atan2(terrain.heightAt(h.x + r * sin(h.heading), h.z + r * cos(h.heading)) - terrain.heightAt(h.x - r * sin(h.heading), h.z - r * cos(h.heading)), 2 * r)
      }
      plan(a, 'doze', world, among(a, 2, 30))
    }
  }

  private offshore(world: World, { nursery, singer, traveller, spinners }: NonNullable<SiteInfo['offshore']>): void {
    const whale = (role: NonNullable<Animal['role']>, home: NonNullable<typeof nursery> & { radius?: number; run?: number }, length: number, out: number) => {
      const a = this.add(world, 'Humpback whale', { x: home.x + out, z: home.z, y: this.place.sea.level - home.depth, yaw: home.heading, length, home: { radius: 34, ...home } })
      a.role = role
      a.tone = { mother: 1, calf: 1.4, traveller: 0.9, singer: 0.81 }[role]
      a.pose.lift = home.depth
      a.build.draft = length * 1.05
      a.sex = role === 'singer' ? 'male' : role === 'mother' ? 'female' : a.sex
      if (role === 'calf') a.age = 0.1
      a.speed = 1.2
      return a
    }
    if (nursery) {
      const mother = whale('mother', nursery, 15, 34)
      const calf = whale('calf', { ...nursery, depth: nursery.depth + 1.3 }, 4.8, 39)
      calf.leader = mother.id
      calf.goal.y = calf.side
      calf.build.turn = 0.5
      calf.build.push = 0.9
    }
    if (traveller) whale('traveller', traveller, 14.2, 0)
    if (singer) whale('singer', singer, 13.4, 34)
    if (!spinners) return
    let chief: Animal | undefined
    for (let rank = 0; rank < 12; rank++) {
      const a = this.add(world, 'Spinner dolphin', {
        x: spinners.x + (rank % 3) * 3, z: spinners.z - Math.floor(rank / 3) * 4, y: this.place.sea.level - spinners.depth, yaw: spinners.heading, rank,
        length: 1.9 + 0.17 * cos(rank * 2.4), home: spinners,
      })
      a.pose.dive = spinners.depth
      a.tone = 1 + 0.1 * sin(rank)
      a.speed = a.build.cruise
      if (chief) a.leader = chief.id
      else {
        chief = a
        a.pod = { x: a.position.x, z: a.position.z, yaw: a.yaw, speed: a.build.cruise }
        a.goal.x = spinners.x + sin(spinners.heading) * spinners.run * 0.5
        a.goal.z = spinners.z + cos(spinners.heading) * spinners.run * 0.5
        a.plan = 'lane'
      }
    }
  }

  /** One more animal. Numbers that nobody gave are drawn from its own luck. */
  private add(world: World, species: Species, start: Start): Animal {
    const kind = KINDS[species]!
    const traits = traitsOf(species)!
    const n = this.made++
    const luck = { dice: (Math.imul(this.seed + 11, 83492791) ^ Math.imul(n + 1, 73856093)) | 0 }
    const length = start.length ?? among(luck, ...(traits.length as [number, number]))
    const build: Build = { ...BUILDS[kind], ...OWN[species], cruise: traits.cruise, burst: traits.burst }
    if (kind === 'hunter') build.draft = 0.9 + length * 0.24
    const { x, z } = start
    const a: Animal = {
      id: `${species.toLowerCase().replaceAll(' ', '-')}-${n}`, species, kind, build,
      position: { x, y: start.y ?? this.place.terrain.heightAt(x, z) + length * build.deep + 0.02, z },
      velocity: { x: 0, y: 0, z: 0 },
      yaw: start.yaw ?? 0, pitch: 0, roll: 0, length,
      mood: 'cruise', since: world.time, health: 1, stamina: 1, jaw: 0, beat: among(luck, 0, TURN),
      home: { radius: 10, heading: start.yaw ?? 0, depth: 2, ...pick(start.home), x: start.home?.x ?? x, z: start.home?.z ?? z },
      rank: start.rank ?? 0, pose: still(), plan: 'idle', began: world.time, until: world.time,
      goal: { x: 0, y: 0, z: 0 }, aim: { yaw: start.yaw ?? 0, speed: 0, y: start.y ?? -2 },
      speed: 0, turning: 0, rise: 0, side: luck.dice & 1 ? 1 : -1,
      hunger: among(luck, 0.2, 0.7), air: kind === 'turtle' || kind === 'lion' || kind === 'seal' ? among(luck, 15, 45) : Infinity,
      memory: {}, dice: luck.dice, calm: world.time + among(luck, 4, 14), clock: 0, nerve: 0, pushed: 0, shown: 0, sight: 0, looked: -Infinity, blind: false,
      sex: among(luck, 0, 1) < 0.5 ? 'female' : 'male',
      age: Math.round(traits.lifespan * mix(0.25, 0.7, among(luck, 0, 1))),
      effort: 0, tone: 1,
    }
    this.animals.push(a)
    this.byId.set(a.id, a)
    world.creatures![a.id] = a
    const trail: Trail = {
      before: { position: { ...a.position }, yaw: a.yaw, pitch: 0, roll: 0, beat: a.beat, jaw: 0, clock: 0, pose: { ...a.pose } },
      now: Object.assign(Object.create(a) as Animal, { position: { ...a.position }, yaw: a.yaw, pitch: 0, roll: 0, beat: a.beat, jaw: 0, clock: 0, pose: { ...a.pose } }),
    }
    this.trails.set(a.id, trail)
    this.drawn.push(trail.now)
    return a
  }

  private remove(world: World, a: Animal): void {
    this.animals.splice(this.animals.indexOf(a), 1)
    this.drawn.splice(this.drawn.indexOf(this.trails.get(a.id)!.now), 1)
    this.byId.delete(a.id)
    this.trails.delete(a.id)
    delete world.creatures![a.id]
  }

  /** Lays an animal ashore against the slope of its ledge. */
  private ground(a: Animal): void {
    const { terrain } = this.place
    const { x, z } = a.position
    const along = (d: number) => terrain.heightAt(x + d * sin(a.yaw), z + d * cos(a.yaw))
    const across = (d: number) => terrain.heightAt(x + d * cos(a.yaw), z - d * sin(a.yaw))
    a.position.y = along(0)
    a.pitch = atan2(along(0.45) - along(-0.45), 0.9)
    a.roll = atan2(across(0.4) - across(-0.4), 0.8)
  }

  find(id: string): Animal | undefined {
    return this.byId.get(id)
  }

  /** An animal as it is being drawn. */
  seen(id: string): Animal | undefined {
    return this.trails.get(id)?.now
  }

  private remember(): void {
    for (const a of this.animals) {
      const { before } = this.trails.get(a.id)!
      Object.assign(before.position, a.position)
      Object.assign(before.pose, a.pose)
      before.yaw = a.yaw
      before.pitch = a.pitch
      before.roll = a.roll
      before.beat = a.beat
      before.jaw = a.jaw
      before.clock = a.clock
    }
  }

  /** Brings `drawn` to a point between the last two ticks. */
  carry(by: (p: Vec3) => void): void {
    for (const a of this.animals) {
      const { before, now } = this.trails.get(a.id)!
      for (const { position } of [a, before, now]) by(position)
    }
  }

  blend(t: number): void {
    for (const a of this.animals) {
      const { before, now } = this.trails.get(a.id)!
      now.position.x = mix(before.position.x, a.position.x, t)
      now.position.y = mix(before.position.y, a.position.y, t)
      now.position.z = mix(before.position.z, a.position.z, t)
      now.yaw = before.yaw + turnTo(before.yaw, a.yaw) * t
      now.roll = before.roll + turnTo(before.roll, a.roll) * t
      now.pitch = mix(before.pitch, a.pitch, t)
      now.beat = mix(before.beat, a.beat, t)
      now.jaw = mix(before.jaw, a.jaw, t)
      now.clock = mix(before.clock, a.clock, t)
      // A great change is a round starting over.
      for (const key of POSE) now.pose[key] = abs(a.pose[key] - before.pose[key]) > 2 ? a.pose[key] : mix(before.pose[key], a.pose[key], t)
    }
  }

  tick(world: World, moment: Moment): void {
    const { scene } = this
    const turn = this.ticks++ % THINK
    scene.time = world.time
    scene.boats = world.boats ?? []
    scene.crafts = world.crafts ?? []
    scene.demand = moment.demand
    const { hour } = world.day
    scene.light = max(0.05, smooth(5.5, 7.1, hour) * smooth(19, 17.3, hour))
    scene.dusk = max(smooth(4.9, 6, hour) * smooth(7.8, 6.6, hour), smooth(16.4, 17.8, hour) * smooth(20, 18.8, hour))
    this.look(world, moment, this.ticks % 20 === 1)
    this.remember()
    for (let i = this.animals.length - 1; i >= 0; i--) {
      const a = this.animals[i]!
      const mind = MINDS[a.kind]
      if (i % THINK === turn) mind.think(a, scene)
      const { x, y, z } = a.position
      mind.live(a, scene)
      if (scene.ice && !a.stance && (a.kind === 'penguin' || a.kind === 'seal') && a.plan !== 'haul' && a.plan !== 'slip') scene.ice.keepOut(a.position, a.length * a.build.deep + 0.12)
      if (a.snagged) {
        a.position.x = mix(x, a.position.x, 0.12)
        a.position.z = mix(z, a.position.z, 0.12)
      }
      a.velocity.x = (a.position.x - x) / TICK
      a.velocity.y = (a.position.y - y) / TICK
      a.velocity.z = (a.position.z - z) / TICK
      a.effort = a.pose.effort
      if (i % 600 === this.ticks % 600) forget(a, scene)
    }
    if (this.passing && moment.player && this.ticks % 60 === 0) {
      const me = world.swimmers[moment.player.id]?.position
      const p = this.passing.position
      if (me && hypot(me.x - p.x, me.z - p.z) > 90) {
        this.remove(world, this.passing)
        this.passing = undefined
      }
    }
    if (!this.calm) this.call(world, moment)
    this.part(world)
    for (const n of this.news) if (n.kind === 'struck' && n.harm! > 0.05) this.wounds.set(n.swimmer!, world.time)
  }

  /** Sees everybody in and near the water as an animal would. */
  private look(world: World, { player }: Moment, count: boolean): void {
    const { scene, people } = this
    for (const id of people.keys()) if (!world.swimmers[id]) people.delete(id)
    scene.people.length = 0
    for (const id in world.swimmers) {
      const s = world.swimmers[id]!
      let p = people.get(id)
      if (!p) people.set(id, (p = { id, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, speed: 0, lookX: 0, lookY: 0, lookZ: 0, over: false, height: 1.8, wet: false, noise: 0, blood: 0, company: 0, hunted: false, health: 1 }))
      const mine = player?.id === id ? player : undefined
      p.x = s.position.x
      p.y = s.position.y + (1 - s.prone) * s.height * 0.5
      p.z = s.position.z
      p.vx = s.velocity.x
      p.vy = s.velocity.y
      p.vz = s.velocity.z
      p.speed = hypot(p.vx, p.vy, p.vz)
      const yaw = mine?.yaw ?? s.yaw
      const pitch = mine?.pitch ?? s.pitch
      p.lookX = -sin(yaw) * cos(pitch)
      p.lookY = sin(pitch)
      p.lookZ = -cos(yaw) * cos(pitch)
      p.over = s.mode === 'surface' && s.activity !== 'snorkel'
      p.height = s.height
      const aboard = s.passage && s.passage.phase !== 'flight' && s.passage.phase !== 'glide'
      p.wet = s.immersion > 0.25 && !aboard
      const crawl = s.stroke === 'freestyle' ? 0.62 : 0.3
      const noise = s.powered ? 1 : s.passage?.phase === 'glide' ? 1 : s.mode === 'underwater' ? 0.16 * s.effort : s.effort * (crawl + 0.35 * smooth(1.45, 1.8, p.speed))
      p.noise += (noise - p.noise) * (noise > p.noise ? 0.2 : 0.02)
      const hurt = (s.vitals ? s.vitals.bled : this.wounds.get(id)) ?? -Infinity
      p.blood = clamp(1 - (world.time - hurt) / 110)
      p.hunted = !!mine
      p.health = s.vitals?.health ?? 1
      if (mine) {
        this.focus.x = p.x
        this.focus.z = p.z
      }
      scene.people.push(p)
    }
    if (!count) return
    for (const p of scene.people) {
      p.company = 0
      for (const q of scene.people) if (q !== p && q.wet && abs(q.x - p.x) < 11 && abs(q.z - p.z) < 11) p.company++
    }
  }

  /** Dangerous animals come by on their own now and then, and are gone again once nobody can see them. */
  private call(world: World, { demand, player }: Moment): void {
    const { visit, scene } = this
    const species = this.place.info.hunter
    if (demand !== this.demand) {
      this.demand = demand
      const first = demand >= 3 && !this.animals.some(a => a.kind === 'hunter') ? among(visit, 90, 180) / (demand - 2) : 60 * gap(visit, demand)
      visit.due = world.time + first
    }
    if (this.ticks % 60) return
    const me = player && this.people.get(player.id)
    for (const a of this.animals) {
      if (a.plan !== 'leave' || !a.visitor) continue
      const far = scene.people.every((p) => hypot(p.x - a.position.x, p.z - a.position.z) > (p.hunted ? 1.5 : 1.1) * visibility(scene, a.position.x, a.position.z) + 8)
      if (far) return this.remove(world, a)
    }
    visit.due -= scene.dusk * 0.8
    if (!species || world.time < visit.due) return
    if (!me?.wet || this.place.sea.level - this.place.terrain.heightAt(me.x, me.z) < 3 || this.animals.some((a) => a.kind === 'hunter')) {
      visit.due = world.time + 15
      return
    }
    const a = this.come(world, species, me, clamp(visibility(scene, me.x, me.z) * 1.4 + 9, 24, 44))
    visit.due = world.time + (a ? 60 * gap(visit, demand) : 30)
    if (a) a.home.run = world.time + among(a, 170, 290)
  }

  /** A single visitor from deeper water. Keep it until it is well beyond sight again. */
  private passing?: Animal

  visitor(species: string) {
    return this.passing?.species === species ? this.seen(this.passing.id) : undefined
  }

  pass(world: World, species: 'Green turtle' | 'Eagle ray', from: { x: number; z: number }, yaw: number, speed: number, side: number) {
    const { info } = this.place
    const turtle = species === 'Green turtle'
    if (this.passing || !(turtle ? info.honu?.length : info.eagleRay)) return
    const ahead = max(48, this.scene.clear[1] * 2.5)
    const time = (ahead - 6) / speed
    const across = side * ((turtle ? 0.55 : 0.83) * time + (turtle ? 4 : 0))
    const x = from.x - sin(yaw) * ahead + cos(yaw) * across
    const z = from.z - cos(yaw) * ahead - sin(yaw) * across
    if (!inside(this.bounds, x, z) || this.scene.topAt(x, z) > this.place.sea.level - 5) return
    if (this.animals.some(a => a.species === species && hypot(a.position.x - x, a.position.z - z) < 65)) return
    const angle = yaw - side * PI / 2
    const depth = turtle ? 2 : 3.6
    const a = this.add(world, species, { x, z, y: this.place.sea.level - depth, yaw: angle, home: { radius: 15, depth } })
    this.passing = a
    a.speed = a.build.cruise
    a.goal.x = x + sin(angle) * 80
    a.goal.z = z + cos(angle) * 80
    a.goal.y = -depth
    if (turtle) a.air = 24 + max(0, time - 5)
    plan(a, 'travel', this.scene, time + 22)
    return a
  }

  /** A hunter out of sight of a swimmer, on its way in. */
  private come(world: World, species: Species, near: { x: number; z: number }, far: number): Animal | undefined {
    const luck = this.visit
    const length = among(luck, ...(traitsOf(species)!.length as [number, number]))
    const build = { ...BUILDS.hunter, draft: 1.4 + length * 0.24, cruise: 1, burst: 1 }
    const from = among(luck, 0, TURN)
    let best: { x: number; z: number; deep: number } | undefined
    for (let n = 0; n < 24; n++) {
      const turn = from + (n * TURN) / 24
      const x = near.x + sin(turn) * far
      const z = near.z + cos(turn) * far
      const deep = this.place.sea.level - this.place.terrain.heightAt(x, z)
      if (!open({ build }, this.scene, x, z) || deep <= (best?.deep ?? 0) + 0.5) continue
      if (!open({ build }, this.scene, mix(x, near.x, 0.5), mix(z, near.z, 0.5))) continue
      best = { x, z, deep }
    }
    if (!best) return undefined
    const { x, z, deep } = best
    const a = this.add(world, species, {
      x, z, y: this.place.sea.level - min(deep * 0.6, deep - length * 0.3), yaw: atan2(near.x - x, near.z - z) + 0.5, length,
      home: { x: mix(x, near.x, 0.7), z: mix(z, near.z, 0.7), radius: 26, depth: min(6, deep * 0.55) },
    })
    a.visitor = true
    a.speed = a.build.cruise
    a.goal.x = a.home.x
    a.goal.z = a.home.z
    a.until = world.time + 60
    a.plan = 'patrol'
    a.calm = world.time + 6
    return a
  }

  /** Puts an animal of any kind near a swimmer, wherever there is water for it. For trying things out. */
  summon(world: World, species: string, near: { x: number; z: number; yaw: number }): Animal | undefined {
    if (this.calm && frightening(species)) return
    const kind = KINDS[species]
    if (!kind) return undefined
    if (kind === 'hunter') {
      const far = clamp(visibility(this.scene, near.x, near.z), 12, 24)
      const a = this.come(world, species as Species, near, far) ?? this.come(world, species as Species, near, far * 2)
      if (!a) return undefined
      a.calm = world.time + 1
      a.home.run = world.time + 240
      return a
    }
    const length = among(this.visit, ...(traitsOf(species)!.length as [number, number]))
    const build: Build = { ...BUILDS[kind], cruise: 1, burst: 1 }
    if (kind === 'whale') build.draft = length * 1.05
    for (let far = kind === 'whale' ? 24 : 8; far < 900; far *= 1.25) {
      for (const turn of [0, 0.4, -0.4, 0.9, -0.9, 1.5, -1.5, 2.3, -2.3, PI]) {
        const x = near.x - sin(near.yaw + turn) * far
        const z = near.z - cos(near.yaw + turn) * far
        if (!open({ build }, this.scene, x, z)) continue
        const deep = this.place.sea.level - this.place.terrain.heightAt(x, z)
        const a = this.add(world, species as Species, {
          x, z, y: kind === 'stingray' ? undefined : this.place.sea.level - deep * 0.5, yaw: near.yaw + 1.6, length,
          home: { radius: kind === 'whale' ? 40 : kind === 'lion' ? 11 : 9, depth: clamp(deep * 0.45, 1, 12), run: 90 },
        })
        a.calm = world.time + 1
        a.build.draft = build.draft
        if (kind === 'whale') {
          a.role = 'traveller'
          a.pose.lift = a.home.depth
          // Just about to come up.
          a.clock = 15 - 30
        }
        if (kind === 'stingray') a.plan = 'rest'
        return a
      }
    }
    return undefined
  }

  inReach({ id, yaw, pitch }: NonNullable<Moment['player']>): Animal | undefined {
    const p = this.people.get(id)
    if (!p?.wet) return undefined
    let best: Animal | undefined
    let nearest = Infinity
    for (const a of this.animals) {
      if (a.stance) continue
      const r = a.length * 0.45
      const u = p.x - a.position.x
      const v = p.z - a.position.z
      const along = clamp(u * sin(a.yaw) + v * cos(a.yaw), -r, r)
      const dx = a.position.x + sin(a.yaw) * along - p.x
      const dy = a.position.y + sin(a.pitch) * along - p.y
      const dz = a.position.z + cos(a.yaw) * along - p.z
      const gap = hypot(dx, dy, dz)
      if (a.target === id && this.scene.time < (a.deflectedUntil ?? 0) && gap < 6) return a
      // Hands go out early against something that comes fast.
      if (gap > (a.plan === 'charge' ? 3.4 : 1.5 + a.length * a.build.wide) || gap > nearest) continue
      if ((-dx * sin(yaw) * cos(pitch) + dy * sin(pitch) - dz * cos(yaw) * cos(pitch)) / max(0.2, gap) < 0.1) continue
      nearest = gap
      best = a
    }
    return best
  }

  push(world: World, player: NonNullable<Moment['player']>): Animal | undefined {
    const { id } = player
    const best = this.inReach(player)
    const p = this.people.get(id)!
    if (!best) return undefined
    const a = best
    if (a.kind === 'hunter') {
      if (!fend(a, this.scene)) return undefined
    } else {
      const memory = a.memory[id]
      if (memory) memory.trust = 0
      a.speed = max(a.speed, 1)
      a.aim.yaw = atan2(a.position.x - p.x, a.position.z - p.z)
      a.calm = world.time + 40
      if (a.kind === 'lion') {
        a.goal.x = a.aim.yaw
        plan(a, 'veer', this.scene, 2)
      }
      if (a.kind === 'seal') plan(a, 'roam', this.scene, 12)
    }
    this.news.push({ kind: 'defended', animal: a, swimmer: id })
    return a
  }

  /** Keeps swimmers and walkers out of the bodies of animals. */
  private part(world: World): void {
    const { terrain } = this.place
    for (const a of this.animals) {
      if (a.kind === 'stingray') continue
      const ashore = !!a.stance
      const r = a.length * (ashore ? 0.3 : 0.4)
      const wide = a.length * (ashore ? 0.2 : a.build.wide)
      const reach = a.length + 3
      const u = sin(a.yaw)
      const v = cos(a.yaw)
      for (const id in world.swimmers) {
        const s = world.swimmers[id]!
        const at = s.position
        if (s.passage || s.crew || abs(at.x - a.position.x) > reach || abs(at.z - a.position.z) > reach) continue
        const body = s.height * (0.5 - s.prone * 0.38)
        const middle = at.y + (1 - s.prone) * s.height * 0.5
        let most = 0
        let outX = 0
        let outZ = 0
        // A lying swimmer is long too, so the head and the legs are tried as well.
        for (const k of s.prone > 0.5 ? [0, 0.55, -0.55] : [0]) {
          const x = at.x - sin(s.yaw) * k * cos(s.pitch)
          const z = at.z - cos(s.yaw) * k * cos(s.pitch)
          const along = clamp((x - a.position.x) * u + (z - a.position.z) * v, -r, r)
          const dx = x - a.position.x - u * along
          const dz = z - a.position.z - v * along
          const dy = abs(middle + sin(s.pitch) * k - a.position.y - (ashore ? a.length * 0.21 : sin(a.pitch) * along))
          const tall = body + a.length * (ashore ? 0.22 : a.build.deep)
          if (dy >= tall) continue
          const gap = hypot(dx, dz)
          const into = (wide + 0.26) * Math.sqrt(1 - (dy / tall) ** 4) - gap
          if (into <= most) continue
          most = into
          outX = gap > 1e-3 ? dx / gap : v
          outZ = gap > 1e-3 ? dz / gap : -u
        }
        if (!most) continue
        const ground = terrain.heightAt(at.x, at.z)
        const step = min(most, ashore || s.grounded ? most : 0.12)
        at.x += outX * step
        at.z += outZ * step
        const floor = terrain.heightAt(at.x, at.z)
        if (s.grounded) at.y = floor
        else at.y = max(at.y, floor)
        // Not up a cliff.
        if (floor > ground + 1.2) {
          at.x -= outX * step
          at.z -= outZ * step
          at.y = max(ground, at.y)
        }
      }
    }
  }

  /** Everybody in the water, as small fish see them. */
  visitors(world: World, out: Visitor[]): void {
    let n = 0
    for (const p of this.people.values()) {
      const s = world.swimmers[p.id]
      if (!s || (!p.wet && s.immersion < 0.1)) continue
      const v = (out[n++] ??= { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ux: 0, uy: 0, uz: 0, half: 0, stir: 0 })
      v.x = p.x
      v.y = p.y
      v.z = p.z
      v.vx = p.vx
      v.vy = p.vy
      v.vz = p.vz
      const flat = s.prone * cos(s.pitch)
      v.ux = -sin(s.yaw) * flat
      v.uy = s.prone * sin(s.pitch) + 1 - s.prone
      v.uz = -cos(s.yaw) * flat
      const long = hypot(v.ux, v.uy, v.uz)
      v.ux /= long
      v.uy /= long
      v.uz /= long
      v.half = s.height * 0.42
      v.stir = clamp(0.7 * smooth(0.5, 1.9, p.speed) + 0.55 * p.noise)
    }
    out.length = n
  }

  /** What small fish get out of the way of. */
  threats(out: { x: number; y: number; z: number; r: number }[]): void {
    let n = 0
    for (const a of this.animals) {
      if (a.stance || (a.kind !== 'hunter' && a.kind !== 'lion' && a.kind !== 'dolphin' && a.kind !== 'seal' && a.kind !== 'pod')) continue
      const t = (out[n++] ??= { x: 0, y: 0, z: 0, r: 0 })
      t.x = a.position.x
      t.y = a.position.y
      t.z = a.position.z
      t.r = (a.kind === 'hunter' ? 2.6 : 1.8) + a.length * 0.5 + a.speed * 0.5
      const prey = a.plan === 'charge' && a.blind && this.people.get(a.target ?? '')
      if (!prey) continue
      // Fish see it coming before the swimmer does, and stream past them out of its way.
      const gap = max(1, hypot(t.x - prey.x, t.z - prey.z))
      const near = (out[n++] ??= { x: 0, y: 0, z: 0, r: 0 })
      const back = min(gap, 3.5) / gap
      near.x = prey.x + (t.x - prey.x) * back
      near.y = prey.y
      near.z = prey.z + (t.z - prey.z) * back
      near.r = 9
    }
    out.length = n
  }
}

function gap(visit: { dice: number }, demand: number): number {
  const [from, to] = VISITS[clamp(demand, 1, 5) - 1]!
  return among(visit, from, to)
}

function pick(home: Partial<Animal['home']> = {}): Partial<Animal['home']> {
  const out: Partial<Animal['home']> = {}
  for (const key of ['radius', 'heading', 'depth', 'run'] as const) if (home[key] !== undefined) out[key] = home[key]
  return out
}

