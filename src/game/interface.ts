import { Vector3 } from 'three/webgpu'
import { ROW, X, Y, Z } from '../life/fish/shoals'
import type { Region } from '../site/site'
import type { Creature, Vec3 } from '../sim/types'
import type { Point } from '../ui/compass'
import { CreaturePanel, type Subject } from '../ui/creature'
import type { Found } from '../ui/map'
import { defence, recognitionRange } from '../ui/study'
import { entryOf, pageOf } from '../ui/traits'
import { warmthAt, watersOf, type Waters } from '../site/waters'
import { nameOf, physical } from '../input/keys'
import { CRAFTS } from '../sim/craft'
import { activities } from './activities'
import { CALLED } from './crafts'
import { ASIDE, aside } from './lookout'
import type { Feature, Game } from './game'
import { diveData } from './dive'
import { gearList } from './gear'
import { nextBuoy, trackedGoal } from './progress'
import { requestBoat } from './travel'

/** An animal that can be followed with the eye. */
interface Watched {
  species: string
  length: number
  creature?: Creature
  /** False once it is gone. */
  where(out: Vector3): boolean
}

const THREATS: Partial<Record<Creature['mood'], number>> = { warn: 0.35, stalk: 0.55, charge: 1, bite: 1 }
/** Radians from the middle of the view within which an animal can be picked out. */
const CONE = 0.3
/** A press longer than this is a hold, and ends the study when let go. */
const HOLD = 400
const WATCHED = 'watched:'
const visitKey = (site: string, region: string) => `visited:${site}:${region}`

/** What the screens over the swim show of the world, and the study of animals. */
export class Interface implements Feature {
  /** Where animals were met on this visit, for the map. */
  readonly found: Found[] = []
  private readonly panel: CreaturePanel
  private readonly spot = new Vector3()
  private readonly before = new Vector3()
  private readonly points: Point[] = []
  private readonly threats: { angle: number; press: number; unseen: boolean }[] = []
  /** Animals the swimmer has been warned about. */
  private readonly alarms = new Set<string>()
  private studying = false
  private pressedAt = 0
  private watched: Watched | undefined
  private lost = 0
  private speed = 0
  private since = 0
  private width = 0
  private drawnWidth = 0
  private recognised = false
  private activity = ''
  private region: Region | undefined
  private coming = false
  private lastRegion = -Infinity

  private readonly waters: Waters

  constructor(private readonly game: Game) {
    this.waters = watersOf(game.site.info)
    this.panel = new CreaturePanel(game.settings, game.me)
    game.hud.root.append(this.panel.root)
    const { hud, events } = game
    events.on('goal', ({ name }) => hud.toast({ title: name, text: 'Goal reached' }))
    events.on('unlocked', ({ name }) => hud.toast({ title: name, text: 'Now available in Swimmer.' }))
    events.on('skill', ({ id, level }) => {
      const points = Math.round(level * 100)
      if (points % 5 === 0) hud.toast({ title: SKILLS[id] ?? id, text: `Better with practice, now ${points} of 100` })
    })
    const from = (id: string) => {
      const at = game.herd.find(id)?.position
      const left = at ? aside(game.swimmer.position, game.controls.yaw, at) : 0
      return Math.abs(left) < ASIDE ? '' : Math.abs(left) > 2.3 ? ' from behind' : left > 0 ? ' from the left' : ' from the right'
    }
    events.on('seen', ({ species }) => this.met(species))
    events.on('rescued', () => this.alarms.clear())
    events.on('defended', ({ species }) => {
      game.sound.ui('chime')
      game.sound.active?.caption('A splash as you push away')
      hud.say('You pushed the ' + spoken(entryOf(species)?.name ?? species) + ' away. Back away slowly.', 4, true)
    })
    events.on('noticed', ({ creature, species, mood }) => {
      const name = spoken(entryOf(species)?.name ?? species), one = `${/^[aeiou]/.test(name) ? 'An' : 'A'} ${name}`
      if (mood === 'curious') return
      if (mood === 'gone') {
        const { hurt } = game.swimmer.vitals ?? {}
        // Somebody who has just been bitten is being told what to do about that.
        return this.alarms.delete(creature) && !(hurt && game.world.time - hurt.at < 8) && hud.say(`The ${name} has turned away.`, 4, true)
      }
      this.alarms.add(creature)
      const does = { warn: 'wants you to leave.', stalk: 'is following you.', charge: `is coming straight at you${from(creature)}!` }[mood]
      hud.say(`${one} ${does} ${defence(mood, nameOf(game.settings.keys.defend))}`, mood === 'charge' ? 4 : 6, true)
    })
    window.addEventListener('keyup', (e) => {
      if (physical(e.code) === game.settings.keys.inspect && this.studying && performance.now() - this.pressedAt > HOLD) this.stop()
    })
  }

  arrive(): void {
    this.stop()
    this.found.length = this.points.length = this.threats.length = 0
    this.lastRegion = -Infinity
    this.alarms.clear()
    this.activity = ''
    this.region = undefined
    this.coming = false
  }

  action(action: string): boolean {
    if (action === 'call') {
      this.coming = false
      requestBoat(this.game)
      return true
    }
    if (action !== 'inspect') return false
    if (this.studying) this.stop()
    else {
      this.studying = true
      this.pressedAt = performance.now()
      this.lost = 0
    }
    return true
  }

  frame(dt: number): void {
    const { game } = this
    if (game.mode !== 'play' || game.flying) return
    this.since += dt
    const due = this.since > 0.2
    if (due) {
      this.since = 0
      this.look()
    }
    this.readings(dt)
    if (this.studying && nextBuoy()) this.stop()
    if (this.studying) this.study(dt, due)
  }

  /** The picture is on the canvas: the page takes its photograph from it. */
  drawn(): void {
    const { game, panel, watched } = this
    // A better look replaces the last one.
    if (!this.studying || !watched || game.mode !== 'play' || this.width < 36) return
    if (!this.project(watched)) return
    watched.where(this.spot)
    const away = this.spot.distanceTo(game.cameras.camera.position)
    const close = watched.creature && away <= recognitionRange(watched.length)
    if (this.width < this.drawnWidth * 1.25 && (!close || this.recognised)) return
    if (!game.sees(this.spot)) return
    if (close) this.recognised = true
    this.drawnWidth = this.width
    const { canvas } = this
    const sharp = canvas.width / window.innerWidth
    const wide = Math.min(canvas.width, Math.max(this.width * 2.6, 90) * sharp)
    const tall = Math.min(canvas.height, (wide * panel.picture.height) / panel.picture.width)
    const left = Math.min(canvas.width - wide, Math.max(0, this.at.x * sharp - wide / 2))
    const top = Math.min(canvas.height - tall, Math.max(0, this.at.y * sharp - tall / 2))
    panel.picture.getContext('2d')!.drawImage(canvas, left, top, wide, tall, 0, 0, panel.picture.width, panel.picture.height)
    if (watched.creature) game.notebook.recognise(watched.creature, away, panel.picture)
    panel.picture.classList.add('taken')
  }

  visited(region: Region): boolean {
    return !!this.game.profile.totals[visitKey(this.game.site.info.id, region.name)]
  }

  private get canvas(): HTMLCanvasElement {
    return this.game.stage.renderer.domElement
  }

  private met(species: string): void {
    const { x, z } = this.game.drawn.position
    const name = entryOf(species)?.name ?? species
    if (!this.found.some((f) => f.name === name && Math.hypot(f.x - x, f.z - z) < 60)) this.found.push({ name, x, z })
  }

  /** Things that change slowly enough to be looked up a few times a second. */
  private look(): void {
    const { game, points, threats } = this
    const { site, drawn, world, hud, profile } = game
    const { position: me } = drawn
    points.length = 0
    const add = (name: string, kind: Point['kind'], at: { x: number; z: number }, dy = 0) => {
      const dx = at.x - me.x, dz = at.z - me.z
      points.push({ name, kind, bearing: Math.atan2(dx, -dz), away: Math.hypot(dx, dz, dy) })
    }
    const away = (at: { x: number; z: number }) => Math.hypot(at.x - me.x, at.z - me.z)
    const way = [...site.info.entries].sort((a, b) => away(a) - away(b))[0]!
    if (drawn.mode !== 'walk') add(way.name, 'way', way)
    const boat = world.boats?.[0]
    if (boat && !drawn.passage && (away(boat) < 600 || boat.pickup)) {
      add(boat.pickup ? 'Boat on its way' : 'Boat', boat.pickup && !nextBuoy() ? 'goal' : 'boat', boat)
    }
    if (this.coming && boat && !boat.pickup && !drawn.passage && away(boat) < 12) hud.say('Boat nearby. Swim to the ladder.', 4)
    this.coming = !!boat?.pickup
    world.crafts?.forEach((c, i) => {
      // Those still waiting on the beach are no news to someone far from it.
      if (i < CRAFTS.length && c.rider !== game.me && away(c) < (c.ashore ? 60 : 900)) add(CALLED[c.kind].on, 'boat', c)
    })
    hud.boatCall = !boat || drawn.passage || drawn.ride || drawn.crew || nextBuoy() ? '' : this.coming ? 'stop boat'
      : away(way) > 90 && away(boat) > 20 && drawn.prone > 0.5 ? 'call boat' : ''
    for (const r of site.info.regions) if (away(r) < 320 && away(r) > r.radius) add(r.name, 'water', r)
    threats.length = 0
    for (const id in world.creatures) {
      const c = game.herd.seen(id) ?? world.creatures[id]!
      const press = c.target === game.me ? THREATS[c.mood] : undefined
      if (press === undefined) continue
      const bearing = Math.atan2(c.position.x - me.x, me.z - c.position.z)
      const angle = bearing + game.cameras.camera.rotation.y
      threats.push({ angle, press, unseen: c.mood === 'charge' && Math.cos(angle) < Math.cos(ASIDE) })
    }
    threats.sort((a, b) => b.press - a.press)
    hud.warn(threats)
    const goal = trackedGoal(), buoy = nextBuoy()
    const search = !game.guidance && !this.coming && !buoy && game.notebook.habitat.area()
    if (buoy) add(hud.raceTarget, 'goal', buoy)
    else if (game.guidance) {
      if (game.guidance.at) add('', 'goal', game.guidance.at)
      else points.length = 0
    } else if (search) {
      if (!search.inside) {
        points.push({ name: '', kind: 'goal', bearing: Math.atan2(search.x - me.x, me.z - search.z),
          away: away(search), radius: search.radius })
      }
    } else if (!this.coming && game.errand && (!goal?.at || ['release', 'ring', 'tidy'].includes(profile.tracked ?? ''))) {
      add(game.settings.hints ? '' : game.errand.name, 'goal', game.errand.at, game.errand.at.y - me.y)
    } else if (!this.coming && goal?.at) add('', 'goal', goal.at)
    if (search) hud.search(search.name, search.hint ?? '', search.inside, search.radius)
    else hud.follow(this.coming ? undefined : goal, !!game.guidance || !!goal?.at)
    hud.gauge.read(drawn.activity === 'scuba' ? diveData : undefined, game.settings.units)

    const region = drawn.mode === 'walk' && !this.game.swimmer.tube ? undefined : site.info.regions.find((r) => away(r) < r.radius)
    if (region && region !== this.region) {
      profile.totals[visitKey(site.info.id, region.name)] = 1
      // Drifting along an edge should not name the same water again and again.
      if (!buoy && !game.guidance && (game.world.time - this.lastRegion > 20 || game.world.time < this.lastRegion)) hud.say(region.name, 3)
      this.lastRegion = game.world.time
    }
    if (region) this.region = region

    if (drawn.activity !== this.activity) {
      const first = !this.activity
      this.activity = drawn.activity
      if (!first) this.outfit()
    }
  }

  outfit(): void {
    const { drawn, profile, hud } = this.game
    const gear = Object.values(drawn.gear ?? profile.gear)
    hud.outfit(activities.find((a) => a.id === drawn.activity)?.name ?? '', gearList.filter((g) => gear.includes(g.id)).map((g) => g.name).join(', '))
  }

  private readings(dt: number): void {
    const { game } = this
    const { hud, drawn, human, stage } = game
    hud.point(game.cameras.camera.rotation.y, this.points, dt)
    const { x, y, z } = human.centre
    const level = stage.waterAt(x, z)
    const depth = level - y
    hud.gauge.update(depth, level - stage.groundAt(x, z), warmthAt(this.waters, depth, this.seasonal(x, y, z)), game.settings.units, drawn.mode === 'underwater' && !drawn.passage, dt, performance.now() / 1000)
  }

  /** Degrees that the season adds to the water. A spring keeps the same all year. */
  private seasonal(x: number, y: number, z: number): number {
    const { herd, environment } = this.game
    return (herd.season?.temperature ?? 0) * (environment.sea.river?.brownAt(x, z, y) ?? 1)
  }

  private stop(): void {
    this.studying = false
    this.watched = undefined
    this.panel.hide()
  }

  private readonly at = { x: 0, y: 0 }

  /** Leaves its place on screen in `at`, its distance in `spot` and its width in pixels in `width`. False when it is out of view. */
  private project(w: Watched): boolean {
    const { camera } = this.game.cameras
    const { spot } = this
    if (!w.where(spot)) return false
    const away = spot.distanceTo(camera.position)
    spot.applyMatrix4(camera.matrixWorldInverse)
    if (spot.z > -0.2) return false
    spot.applyMatrix4(camera.projectionMatrix)
    this.at.x = (spot.x * 0.5 + 0.5) * window.innerWidth
    this.at.y = (0.5 - spot.y * 0.5) * window.innerHeight
    this.width = (w.length / Math.max(0.3, away) / (2 * Math.tan((camera.fov * Math.PI) / 360))) * window.innerHeight
    return Math.abs(spot.x) < 0.98 && Math.abs(spot.y) < 0.98
  }

  /** Whether the water is clear enough to make it out. Leaves its place in `spot`. */
  private near(w: Watched, ease: number): boolean {
    const eye = this.game.cameras.camera.position
    const { level } = this.game.site.sea
    w.where(this.spot)
    const wet = eye.y < level + 0.1 || this.spot.y < level - 0.3
    return !wet || this.spot.distanceTo(eye) < this.game.murk * (1 + w.length / 5) * ease
  }

  private *all(): Iterable<Watched> {
    const { world, sights, fish } = this.game
    const minded = new Set<string>()
    for (const id in world.creatures) {
      const first = world.creatures[id]!
      minded.add(first.species)
      const now = () => this.game.herd.seen(id)
      yield { species: first.species, length: first.length, creature: first, where: (out) => { const c = now(); if (c) out.copy(c.position as Vector3); return !!c } }
    }
    for (const s of sights) {
      const species = s.species ?? s.name
      if (minded.has(species)) continue
      yield { species, length: pageOf(species).length ?? s.size ?? 1.2, where: (out) => { const { x, y, z } = s.where(); out.set(x, y, z); return Number.isFinite(x) } }
    }
    if (!fish) return
    const { shoals, residents } = fish
    const eye = this.game.cameras.camera.position
    for (let i = 0; i < shoals.top; i++) {
      if (!shoals.alive[i]) continue
      const o = i * ROW
      if (Math.hypot(shoals.now[o + X]! - eye.x, shoals.now[o + Y]! - eye.y, shoals.now[o + Z]! - eye.z) > 9) continue
      const who = shoals.who[i]!
      yield {
        species: residents[who]!.id, length: shoals.length[i]!,
        where(out) {
          out.set(shoals.now[o + X]!, shoals.now[o + Y]!, shoals.now[o + Z]!)
          return !!shoals.alive[i] && shoals.who[i] === who
        },
      }
    }
  }

  /** The animal nearest to the middle of the view that can be seen, larger ones from further off the middle. */
  private choose(): Watched | undefined {
    const { camera } = this.game.cameras
    const middle = { x: window.innerWidth / 2, y: window.innerHeight / 2 }
    const perRadian = window.innerHeight / ((camera.fov * Math.PI) / 180)
    const all: { w: Watched; score: number }[] = []
    for (const w of this.all()) {
      if (!this.project(w) || this.width < 12 || !this.near(w, 1)) continue
      const off = Math.max(0, Math.hypot(this.at.x - middle.x, this.at.y - middle.y) - this.width / 2) / perRadian
      if (off < CONE) all.push({ w, score: off - Math.min(0.1, (this.width / window.innerHeight) * 0.2) })
    }
    all.sort((a, b) => a.score - b.score)
    return all.slice(0, 12).find(({ w }) => w.where(this.spot) && this.game.sees(this.spot))?.w
  }

  private study(dt: number, due: boolean): void {
    const { game, panel } = this
    if (!this.watched && due) {
      this.watched = this.choose()
      if (this.watched) {
        this.recognised = false
        this.lost = this.speed = this.drawnWidth = 0
        this.watched.where(this.before)
      }
    }
    const { watched } = this
    if (!watched) {
      this.lost += dt
      if (this.lost > 0.4 && !this.alarms.size) game.hud.say('Look at an animal to study it', 1)
      if (this.lost > 4) this.stop()
      return
    }
    const seen = this.project(watched) && this.near(watched, 1.4)
    if (!watched.where(this.spot)) return this.stop()
    if (dt > 0) {
      const now = watched.creature ? speedOf(watched.creature.velocity) : this.spot.distanceTo(this.before) / dt
      // Animals on a path move in whole steps of the world, which would make this jump about.
      this.speed += (Math.min(now, 20) - this.speed) * (1 - Math.exp(-3 * dt))
      this.before.copy(this.spot)
    }
    const { totals } = game.profile
    const key = WATCHED + watched.species
    if (seen) totals[key] = (totals[key] ?? 0) + dt
    if (due || panel.root.hidden) {
      const subject: Subject = { species: watched.species, length: watched.length, speed: this.speed, away: this.spot.distanceTo(game.human.centre), creature: watched.creature && game.world.creatures?.[watched.creature.id], page: pageOf(watched.species) }
      subject.lens = this.spot.distanceTo(game.cameras.camera.position)
      if (!seen) {
        const turn = aside(game.swimmer.position, game.controls.yaw, this.spot)
        subject.direction = Math.abs(turn) < 0.3 ? 'Out of view ahead' : turn > 0 ? 'Look left' : 'Look right'
      }
      panel.show(subject, totals[key] ?? 0)
    }
    const half = Math.min(window.innerHeight * 0.36, Math.max(26, this.width * 0.62))
    panel.hold(seen ? { ...this.at, w: half, h: Math.max(22, half * 0.62) } : undefined)
  }
}

const SKILLS: Readonly<Record<string, string>> = { breath: 'Breath', depth: 'Depth', stamina: 'Strength', swimming: 'Swimming', surfing: 'Surfing', paddling: 'Paddling', sailing: 'Sailing', calm: 'Calm' }
/** An animal's name inside a sentence, where only names of places keep their capital. */
const spoken = (name: string) => (/^Cali|^Carib/.test(name) ? name : name.toLowerCase())
const speedOf = ({ x, y, z }: Vec3) => Math.hypot(x, y, z)
