import { clearance } from './builds'
import { Frustum, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshBasicNodeMaterial, PlaneGeometry, Quaternion, Sphere, Vector3, type Texture } from 'three/webgpu'
import { attribute, float, length, smoothstep, uv, vec4 } from 'three/tsl'
import { highestOn } from '../sim/tide'
import type { Environment, Intent, Vec3, World } from '../sim/types'
import type { Entry } from '../site/site'
import { Equipment } from '../view/character/gear'
import { Animator } from '../view/character/animator'
import type { Held } from '../view/character/crew'
import type { Motions } from '../view/character/motion'
import { Build } from '../view/character/posture'
import { Rig } from '../view/character/rig'
import { BONE } from '../view/character/skeleton'
import { Interpolated } from '../view/loop'
import type { Carried } from '../view/boards'
import type { Bather, Figure } from '../view/water/limbs'
import type { Frame, Layer, Quality } from '../view/stage'
import { createCast, type Member } from './cast'
import { DRY } from './beach'
import { flying } from './ball'
import { Crowd, type Person } from './crowd'
import { Damp } from './damp'
import { layer, loadLayers, loadShape, Patchwork, Troop, type MeshInfo, type Shape } from './figures'
import type { Sex } from './manner'
import { personMaterial } from './materials'
import { openPack, type Slice } from './pack'
import { DRYSUIT, wrapUp } from './warm'
import { Table } from './table'
import { Things, type Kind } from './things'
import { Towels } from './towels'

interface HeadInfo {
  sex: Sex
  tone: number[]
  layer: number
  cards: number
  eyes: number[]
  mesh: MeshInfo
  hair: MeshInfo | null
}
interface DressedInfo {
  sex: Sex
  tone: number[]
  cloth: number[]
  lower: number[]
  headLayer: number
  cards: number
  eyes: number[]
  layer: number
  worn: number
  mesh: MeshInfo
  hair: MeshInfo | null
}
interface CrowdPack {
  joints: Record<Sex, number[]>
  bodies: Record<Sex, { mesh: MeshInfo; tone: number[]; collar: number[]; chest: number; layer: number; worn: number[] }>
  garments: { shorts: { mesh: MeshInfo } }
  heads: Record<string, HeadInfo>
  dressed: Record<string, DressedInfo>
  /** Metres that a smile and a heavy body span. */
  reach: { face: number; build: number }
  /** `worn` is the relief and the cloth of a body in one cut of swimwear. */
  layers: {
    head: { colour: Slice; detail: Slice }[]
    cards: { colour: Slice }[]
    body: { colour: Slice }[]
    worn: { detail: Slice; mask: Slice }[]
  }
  size: { head: number; headDetail: number; cards: number; body: number }
}

/** How each picture quality spends its time: when detail drops, in metres, and how often people far away move. */
const LEVELS: Record<Quality, { detail: readonly [number, number, number]; calm: number; gear: number }> = {
  low: { detail: [3, 9, 24], calm: 2, gear: 35 },
  medium: { detail: [6, 20, 55], calm: 1, gear: 70 },
  high: { detail: [10, 36, 90], calm: 0.5, gear: 160 },
}
const KINDS: readonly Kind[] = ['straw', 'cap', 'beanie', 'hood', 'glasses', 'mask', 'fin', 'bag', 'umbrella', 'chair', 'tower', 'phone', 'book', 'ball']
const BAGS = [[0.55, 0.45, 0.28], [0.08, 0.14, 0.24], [0.6, 0.55, 0.46], [0.5, 0.14, 0.1], [0.1, 0.25, 0.22]] as const
const SHADES = [[0.5, 0.05, 0.04], [0.04, 0.16, 0.36], [0.03, 0.28, 0.27], [0.66, 0.42, 0.06], [0.08, 0.2, 0.07]] as const
const COVERS = [[0.4, 0.06, 0.04], [0.03, 0.12, 0.3], [0.5, 0.35, 0.06], [0.05, 0.2, 0.12]] as const
const CASES = [[0.015, 0.016, 0.02], [0.45, 0.43, 0.4], [0.25, 0.05, 0.08], [0.04, 0.1, 0.2]] as const
const GEAR = [[0.62, 0.5, 0.03], [0.02, 0.16, 0.42], [0.6, 0.12, 0.03], [0.03, 0.34, 0.33]] as const

/** Size and place of a skull, for fitting hats. */
interface Skull {
  top: number
  z: number
  wide: number
  deep: number
  /** False when there is too much hair for a hat to sit on. */
  fits: boolean
}

interface Actor {
  member: Member
  animator: Animator
  damp: Damp
  skull: Skull
  /** Part numbers in each patchwork, or -1. */
  head: number
  hair: number
  dressed: number
  lod: number
  /** Set for each crowd. */
  person?: Person
  drawn?: Interpolated
  gone: boolean
  wait: number
  owed: number
  posedAt: Vector3
  /** -1 when out of sight. */
  shown: number
  /** Their surfboard, for those who have one. */
  board?: { at: Carried; ankle: Vector3 }
  held?: Held
}

/** Metres from the player over which real shadows give way to painted ones. */
const LIT = [55, 62] as const
const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
const Z = new Vector3(0, 0, 1)

/** The other people and their things, drawn. */
export class Company implements Layer {
  readonly object = new Group()
  crowd: Crowd | undefined
  buddy?: Person
  private readonly kit = new Equipment(false)
  private level = LEVELS.high
  private towels: Towels | undefined
  private readonly things: Record<Kind, Things>
  private readonly shades: SandMarks
  private readonly lamps: SandMarks
  private readonly sphere = new Sphere(new Vector3(), 1.5)
  private readonly frustum = new Frustum()
  private readonly m = new Matrix4()
  private readonly n = new Matrix4()
  private readonly q = new Quaternion()
  private readonly r = new Quaternion()
  private readonly v = new Vector3()
  private readonly size = new Vector3()
  private me: Readonly<Bather> | undefined

  private constructor(
    private readonly env: Environment,
    private readonly around: { groundAt(x: number, z: number): number; waterAt(x: number, z: number): number },
    private readonly noise: Texture,
    private readonly cast: readonly Member[],
    private readonly actors: readonly Actor[],
    private readonly builds: Record<Sex, Build>,
    private readonly table: Table,
    private readonly bodies: Record<Sex, readonly Troop[]>,
    private readonly shorts: readonly Troop[],
    private readonly heads: Patchwork,
    private readonly hair: Patchwork,
    private readonly dressed: Patchwork,
  ) {
    const room = actors.length * 2 + 4
    this.things = Object.fromEntries(KINDS.map((k) => [k, new Things(k, room, noise)])) as Record<Kind, Things>
    this.shades = new SandMarks(actors.length + 40)
    this.lamps = new SandMarks(actors.length, true)
    for (const troop of [...bodies.man, ...bodies.woman, ...shorts]) this.object.add(troop.mesh)
    this.object.add(this.kit.object, heads.mesh, hair.mesh, ...(cast.some((m) => m.dressed) ? [dressed.mesh] : []), this.shades.mesh, this.lamps.mesh, ...KINDS.map((k) => this.things[k].mesh))
  }

  static async unpack(url: string) {
    const pack = await openPack<CrowdPack>(url)
    const { layers, size } = pack.head
    const textures = await loadLayers({
      headColour: layer(pack, layers.head.map(l => l.colour), size.head, true),
      cards: layer(pack, layers.cards.map(l => l.colour), size.cards, true),
      bodyColour: layer(pack, layers.body.map(l => l.colour), size.body, true),
      headDetail: layer(pack, layers.head.map(l => l.detail), size.headDetail, false),
      bodyDetail: layer(pack, layers.worn.map(l => l.detail), size.body, false),
      mask: layer(pack, layers.worn.map(l => l.mask), size.body, false),
    })
    return { pack, textures }
  }

  static async load(
    { pack, textures }: Awaited<ReturnType<typeof Company.unpack>>, seed: number, motions: Motions, noise: Texture, env: Environment,
    around: { groundAt(x: number, z: number): number; waterAt(x: number, z: number): number },
  ): Promise<Company> {
    const { head } = pack
    const cast = env.ice ? wrapUp(createCast(seed), seed) : createCast(seed)
    const diver = cast.find(m => !m.dressed && m.sex === 'man' && !m.guard)!
    cast.push({ ...diver, id: 'buddy', hat: undefined, glasses: false, trunks: 'short', sleeve: 0.47,
      full: 0, girth: { upper: 1, legs: 1, waist: 1, neck: 1 }, top: [0.96, 0.32, 0.025], topPattern: env.ice ? DRYSUIT : 0, bottom: [0.01, 0.04, 0.06] })
    const shapes = new Map<MeshInfo, Promise<Shape>>()
    const shape = (info: MeshInfo) => {
      if (!shapes.has(info)) shapes.set(info, loadShape(pack, info))
      return shapes.get(info)!
    }
    const { reach } = head
    const { headColour, cards, bodyColour, headDetail, bodyDetail, mask } = textures
    const table = new Table(cast.length)
    const pics = { head: headColour, headDetail, body: bodyColour, bodyDetail, mask, noise }

    const builds = { man: new Build(head.joints.man, 1.8), woman: new Build(head.joints.woman, 1.72) }
    const rigs = { man: new Rig(builds.man), woman: new Rig(builds.woman) }
    const troops = async (info: MeshInfo, material: ReturnType<typeof personMaterial>) => {
      const s = await shape(info)
      return s.lods.map((_, lod) => new Troop(s, lod, material, cast.length))
    }
    const bodyOf = async (sex: Sex) => {
      const b = head.bodies[sex]
      return troops(b.mesh, personMaterial('skin', table, pics, { body: b.tone, chest: b.tone, chestLayer: b.chest, reach: reach.build, builds: true, crowd: true, warm: !!env.ice }))
    }
    const bodies = { man: await bodyOf('man'), woman: await bodyOf('woman') }
    const shorts = await troops(head.garments.shorts.mesh, personMaterial('shorts', table, pics, { reach: reach.build, builds: true, crowd: true }))

    const parts = { heads: [] as { row: number; shape: Shape }[], hair: [] as { row: number; shape: Shape }[], dressed: [] as { row: number; shape: Shape }[] }
    const put = async (list: { row: number; shape: Shape }[], row: number, info: MeshInfo | null) => (info ? list.push({ row, shape: await shape(info) }) - 1 : -1)
    const actors: Actor[] = []
    for (const [row, member] of cast.entries()) {
      const whole = member.dressed ? head.dressed[member.head]! : undefined
      const face = head.heads[member.head]!
      dress(table, row, member, face, whole, head.bodies[member.sex])
      const animator = new Animator(member.sex, builds[member.sex], rigs[member.sex], motions, true)
      animator.girth = clearance(member.girth, member.full, member.trunks === 'loose' || member.dressed)
      actors.push({
        member, animator, damp: new Damp(),
        skull: measure(await shape(face.mesh), face.hair ? await shape(face.hair) : undefined),
        head: whole ? -1 : await put(parts.heads, row, face.mesh),
        hair: await put(parts.hair, row, whole ? whole.hair : face.hair),
        dressed: whole ? await put(parts.dressed, row, whole.mesh) : -1,
        lod: 0, gone: true, wait: 0, owed: 0, posedAt: new Vector3(), shown: -1,
      })
    }
    return new Company(
      env, around, noise, cast, actors, builds, table, bodies, shorts,
      new Patchwork(parts.heads, personMaterial('skin', table, { head: headColour, headDetail, noise }, { reach: reach.face, crowd: true, warm: !!env.ice, collar: [head.bodies.woman.collar, head.bodies.man.collar] })),
      new Patchwork(parts.hair, personMaterial('cards', table, { head: cards, noise })),
      new Patchwork(parts.dressed, personMaterial('skin', table, pics, { dressed: true, reach: reach.face, crowd: true })),
    )
  }

  /** Fills the beach around an entry. */
  enter(seed: number, entry: Entry, date?: number): void {
    const { tide } = this.env
    const crowd = (this.crowd = new Crowd(seed, this.env, entry, this.cast.slice(0, -1), tide ? highestOn(tide, date) : undefined))
    this.buddy = crowd.companion(this.cast.at(-1)!)
    for (const actor of this.actors) {
      const person = actor.member === this.buddy.member ? this.buddy : crowd.people.find((p) => p.member === actor.member)
      if (person) {
        actor.person = person
        actor.drawn = new Interpolated({ time: 0, swimmers: { [person.id]: person.body } }, person.id)
      } else delete actor.person
      actor.gone = true
      actor.damp.reset()
    }
    if (this.towels) {
      this.towels.mesh.removeFromParent()
      this.towels.mesh.geometry.dispose()
      this.towels.mesh.material.dispose()
    }
    this.towels = new Towels(crowd.props.filter((p) => p.kind === 'towel'), this.noise)
    if (this.towels.mesh.geometry.index!.count) this.object.add(this.towels.mesh)
  }

  setQuality(quality: Quality): void {
    this.level = LEVELS[quality]
  }

  /** Runs the crowd for one tick around `step`. */
  tick(world: World, step: (intents: Record<string, Intent>) => void): void {
    const { crowd } = this
    if (!crowd) return step({})
    for (const a of this.actors) a.drawn?.remember()
    const buddy = this.buddy!
    crowd.intents[buddy.id] = buddy.intent
    if (buddy.away) delete world.swimmers[buddy.id]
    else world.swimmers[buddy.id] = buddy.body
    crowd.think(world)
    step(crowd.intents)
    crowd.settle()
  }

  /** The player's body, as drawn. */
  join(me: Readonly<Bather>): void {
    this.me = me
  }

  /** Everyone who can disturb the water. */
  readonly bathers: Iterable<Readonly<Bather>> = {
    [Symbol.iterator]: () => this.swimming(),
  }

  private *swimming(): Generator<Readonly<Bather>> {
    if (this.me) yield this.me
    for (const { person, drawn } of this.actors) if (person && drawn && !person.away && person.body.position.y < this.env.sea.level + DRY + 0.2) yield drawn.now
  }

  /** Everyone on their feet, as drawn. */
  *afoot(): Generator<Readonly<Bather>> {
    if (this.me?.mode === 'walk') yield this.me
    for (const { person, drawn } of this.actors) if (person && drawn && !person.away && person.body.mode === 'walk') yield drawn.now
  }

  /** Someone's body as last posed, if they are in sight. */
  figure(id: string): Figure | undefined {
    const a = this.actors.find((a) => a.person?.id === id)
    return a && a.shown >= 0 ? a.animator : undefined
  }

  /** Someone's surfboard where it is now, if they are in sight. */
  carried(id: string): Carried | undefined {
    const a = this.actors.find((a) => a.person?.id === id)
    const last = a && a.shown >= 0 ? a.animator.board : undefined
    if (!last) return undefined
    // The body was posed some frames ago, and both have moved on together since.
    const { x, y, z } = a!.drawn!.now.position
    const by = this.v.set(x, y, z).sub(a!.posedAt)
    const { at, ankle } = (a!.board ??= { at: { board: '', place: new Matrix4() }, ankle: new Vector3() })
    at.board = last.board
    const e = at.place.copy(last.place).elements
    e[12]! += by.x
    e[13]! += by.y
    e[14]! += by.z
    if (last.ankle) at.ankle = ankle.copy(last.ankle).add(by)
    else delete at.ankle
    return at
  }

  /** What someone on a kayak, a board or a dinghy holds, if they are in sight. */
  held(id: string): Held | undefined {
    const a = this.actors.find((a) => a.person?.id === id)
    const last = a && a.shown >= 0 ? a.animator.held : undefined
    if (!last) return undefined
    const { x, y, z } = a!.drawn!.now.position
    const by = this.v.set(x, y, z).sub(a!.posedAt)
    const now = (a!.held ??= { right: new Vector3(), left: new Vector3() })
    now.right.copy(last.right).add(by)
    now.left.copy(last.left).add(by)
    if (last.paddle) {
      const e = (now.paddle ??= new Matrix4()).copy(last.paddle).elements
      e[12]! += by.x
      e[13]! += by.y
      e[14]! += by.z
    } else delete now.paddle
    return now
  }

  /** Places everyone between two ticks. */
  carry(by: (p: Vec3) => void): void {
    for (const a of this.actors) if (a.person && !a.person.away) a.drawn!.carry(by)
  }

  blend(t: number): void {
    for (const a of this.actors) if (a.person && !a.person.away) a.drawn!.blend(t)
  }

  update({ time, dt, camera, focus, light }: Frame): void {
    const sun = light.direction.value
    this.shades.fall.copy(sun).multiplyScalar(-1 / Math.max(0.19, sun.y))
    this.shades.opacity = Math.min(1, light.direct.value.x)
    const { crowd, level, table, sphere } = this
    if (!crowd) return
    this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth)
    for (const sex of ['man', 'woman'] as const) for (const troop of this.bodies[sex]) troop.clear()
    for (const troop of this.shorts) troop.clear()
    for (const kind of KINDS) this.things[kind].clear()
    this.shades.clear()
    this.lamps.clear()
    this.towels!.update(dt, this.around.groundAt)
    this.placeProps(crowd, camera.position, focus, time)

    this.kit.object.visible = false
    this.actors.forEach((a, row) => {
      const { person } = a
      if (!person || person.away) {
        a.gone = true
        this.show(a, -1)
        return
      }
      const s = a.drawn!.now
      if (a.gone) {
        a.gone = false
        a.animator.reset()
        a.damp.reset()
        a.drawn!.remember()
        a.drawn!.blend(1)
        a.wait = 0
      }
      const { x, y, z } = s.position
      sphere.center.set(x, y + 0.9 * (1 - s.prone), z)
      const far = sphere.center.distanceTo(camera.position)
      // People just out of view can still throw a shadow into it.
      const seen = this.frustum.intersectsSphere(sphere) || sphere.center.distanceTo(focus) < 9
      a.owed += dt
      if (!seen) {
        this.show(a, -1)
        a.wait = 0
        return
      }
      const [near, mid, distant] = level.detail
      const edge = (at: number, lod: number) => far > at * (a.lod > lod ? 0.92 : 1.05)
      a.lod = edge(distant, 2) ? 3 : edge(mid, 1) ? 2 : edge(near, 0) ? 1 : 0
      const still = s.prone < 0.5 && Math.hypot(s.velocity.x, s.velocity.z) < 0.1
      const quick = s.crew || s.ride && s.ride.phase !== 'paddle' && s.ride.phase !== 'carry'
      const every = Math.min(quick ? 2 : 12, Math.floor((far / 16) * level.calm * (still ? 1.6 : 1)) + 1)
      const { animator, damp, posedAt } = a
      if (a.shown < 0 || --a.wait <= 0) {
        a.wait = a.shown < 0 ? 1 + (row % every) : every
        const floor = person.lifted ? () => person.body.position.y : this.around.groundAt
        const around = { dt: Math.min(0.25, a.owed), time, groundAt: floor, waterAt: this.around.waterAt }
        a.owed = 0
        animator.pose(s, around, person)
        const size = s.height / this.builds[a.member.sex].height
        damp.update(s, around, size, animator.eye.y)
        table.setW(row, 'skin', damp.skin)
        table.setW(row, 'cover', damp.line)
        table.setW(row, 'hat', damp.hairShare)
        table.setW(row, 'head', animator.smile)
        table.bones(row, animator.posture, a.member.girth)
        posedAt.set(x, y, z)
      }
      table.place(row, animator.root, x - posedAt.x, y - posedAt.y, z - posedAt.z)
      this.show(a, a.lod)
      if (!a.member.dressed) {
        this.bodies[a.member.sex][a.lod]!.add(row)
        if (a.member.sex === 'man' && a.member.trunks === 'loose') this.shorts[a.lod]!.add(row)
      }
      if (person === this.buddy && far < level.gear) this.kit.pose(s, animator.root, animator.posture, time)
      else if (far < level.gear) this.adorn(a, person, x - posedAt.x, y - posedAt.y, z - posedAt.z)
      if (person.doing === 'leave' && person.tasks[0]?.kind === 'go' && person.seed < 0.68 && y > this.env.sea.level && light.night.value > 0.05) {
        const hand = this.hang(a, BONE.handR, x - posedAt.x, y - posedAt.y, z - posedAt.z)
        this.things.phone.add(hand, CASES[Math.floor(person.seed * CASES.length)]!)
        const px = hand.elements[12]! - Math.sin(s.yaw) * 0.75
        const pz = hand.elements[14]! - Math.cos(s.yaw) * 0.75
        this.lamps.disc(px, pz, 1.3, light.night.value, this.around.groundAt)
      }
      const away = Math.hypot(x - focus.x, z - focus.z)
      if (y > this.env.sea.level && !person.lifted && !s.crew && s.mode !== 'surface') this.shades.person(x, z, s.yaw, lies(person), s.height, smooth(...LIT, away), this.around.groundAt)
    })
    this.placeBalls(crowd, time)
    for (const sex of ['man', 'woman'] as const) for (const troop of this.bodies[sex]) troop.commit()
    for (const troop of this.shorts) troop.commit()
    for (const kind of KINDS) this.things[kind].commit()
    for (const work of [this.heads, this.hair, this.dressed]) work.commit()
    this.shades.commit()
    this.lamps.commit()
    table.commit()
  }

  private show(a: Actor, lod: number): void {
    a.shown = lod
    if (a.head >= 0) this.heads.want(a.head, lod)
    if (a.hair >= 0) this.hair.want(a.hair, a.member.warm === 'dry' ? -1 : lod)
    if (a.dressed >= 0) this.dressed.want(a.dressed, lod)
  }

  /** Where a bone has carried a point of the body, as a matrix to hang things from. */
  private hang(a: Actor, bone: number, dx: number, dy: number, dz: number): Matrix4 {
    const { posture, root } = a.animator
    const { at, turn } = posture
    this.n.compose(this.v.fromArray(at, bone * 3), this.q.fromArray(turn, bone * 4), this.size.setScalar(1))
    this.n.premultiply(root)
    const e = this.n.elements
    e[12]! += dx
    e[13]! += dy
    e[14]! += dz
    return this.n
  }

  private adorn(a: Actor, person: Person, dx: number, dy: number, dz: number): void {
    const { things, m, q, v, size } = this
    const { member, skull } = a
    const build = this.builds[member.sex]
    const rest = build.at
    const bare = member.hat && !person.surf && !person.outing && skull.fits && !person.geared && person.body.prone < 0.1 && a.damp.hair < 0.3
    const head = BONE.head * 3
    if (member.warm === 'parka') {
      const at = BONE.chest * 3
      m.makeTranslation(-rest[at]!, rest[BONE.neck * 3 + 1]! - rest[at + 1]! - 0.005, rest[BONE.neck * 3 + 2]! - rest[at + 2]! + 0.02)
      things.hood.add(m.premultiply(this.hang(a, BONE.chest, dx, dy, dz)), member.top)
    }
    if (bare || (member.glasses && !person.surf && !person.outing) || person.geared) {
      const on = this.hang(a, BONE.head, dx, dy, dz)
      if (bare) {
        m.compose(
          // The brim stays above the brows.
          v.set(-rest[head]!, Math.max(skull.top - build.pivot, rest[BONE.eyeR * 3 + 1]! + 0.142) - rest[head + 1]!, skull.z - rest[head + 2]! + 0.006),
          q.setFromAxisAngle(X, 0.13), size.set(skull.wide, 1, skull.deep),
        )
        things[member.hat!].add(m.premultiply(on), member.accent)
      }
      if (person.geared || (member.glasses && !person.surf && !person.outing && person.body.prone < 0.1)) {
        const eye = BONE.eyeR * 3
        m.makeTranslation(-rest[head]!, rest[eye + 1]! - rest[head + 1]!, rest[eye + 2]! - rest[head + 2]! - (person.geared ? 0.006 : 0))
        things[person.geared ? 'mask' : 'glasses'].add(m.premultiply(on), GEAR[Math.floor(person.seed * GEAR.length)]!)
      }
    }
    if (person.geared && person.body.prone > 0.1) {
      for (const foot of [BONE.footR, BONE.footL]) things.fin.add(this.hang(a, foot, dx, dy, dz), GEAR[Math.floor(person.seed * GEAR.length)]!)
    }
    this.hold(a, person, dx, dy, dz)
    if (person.carrying && person.place?.bag) {
      const { bag } = person.place
      const e = this.hang(a, BONE.handL, dx, dy, dz).elements
      m.compose(v.set(e[12]!, e[13]! - 0.56, e[14]!), q.setFromAxisAngle(Y, a.drawn!.now.yaw + Math.PI / 2), size.setScalar(1))
      things.bag.add(m, BAGS[Math.floor(bag.seed * BAGS.length)]!)
    }
  }

  /** Puts what someone holds in both hands between them, turned as the chest is. */
  private between(a: Actor, dx: number, dy: number, dz: number, tilt: number): Matrix4 {
    const { posture, root } = a.animator
    const { at, turn } = posture
    const [r, l] = [BONE.fingersR * 3, BONE.fingersL * 3]
    this.v.set((at[r]! + at[l]!) / 2, (at[r + 1]! + at[l + 1]!) / 2, (at[r + 2]! + at[l + 2]!) / 2)
    this.q.fromArray(turn, BONE.chest * 4).multiply(this.r.setFromAxisAngle(X, tilt))
    this.n.compose(this.v, this.q, this.size.setScalar(1)).premultiply(root)
    const e = this.n.elements
    e[12]! += dx
    e[13]! += dy
    e[14]! += dz
    return this.n
  }

  private hold(a: Actor, person: Person, dx: number, dy: number, dz: number): void {
    const { things, m, v, q, size } = this
    const { gesture, act } = person
    const { ease } = a.animator
    if (gesture === 'film' && Math.min(ease.right, ease.left) > 0.6) things.phone.add(this.between(a, dx, dy, dz, 0), CASES[Math.floor(person.seed * CASES.length)]!)
    if (gesture !== 'read') return
    const cover = COVERS[Math.floor(person.seed * COVERS.length)]!
    if (act !== 'prone') {
      if (Math.min(ease.right, ease.left) > 0.6) things.book.add(this.between(a, dx, dy, dz, act === 'supine' ? 0 : -0.75), cover)
      return
    }
    if (ease.sand < 0.95) return
    // Open on the sand under the reader's nose.
    const { position: { x, z }, yaw } = a.drawn!.now
    const bx = x - 0.72 * Math.sin(yaw)
    const bz = z - 0.72 * Math.cos(yaw)
    things.book.add(m.compose(v.set(bx, this.around.groundAt(bx, bz) + 0.03, bz), q.setFromAxisAngle(Y, yaw).multiply(this.r.setFromAxisAngle(X, -Math.PI / 2)), size.setScalar(1)), cover)
  }

  private placeBalls(crowd: Crowd, time: number): void {
    const { things, m, q, r, v, size } = this
    for (const { ball } of crowd.games) {
      const a = ball.holder === undefined ? undefined : this.actors.find((o) => o.person?.id === ball.holder)
      q.setFromAxisAngle(Y, ball.seed * 6)
      if (a) {
        if (a.shown < 0) continue
        const now = a.drawn!.now.position
        const e = this.hang(a, BONE.fingersR, now.x - a.posedAt.x, now.y - a.posedAt.y, now.z - a.posedAt.z)
        // In the palm, which faces inwards on a hanging hand.
        v.set(-0.085, -0.06, 0).applyMatrix4(e)
      } else if (ball.flight) {
        flying(ball.flight, time, v)
        v.y = Math.max(v.y, this.around.groundAt(v.x, v.z) + 0.1)
        q.multiply(r.setFromAxisAngle(X, -7 * (time - ball.flight.at)))
      } else {
        v.copy(ball.lies as Vector3)
        v.y = Math.max(this.around.groundAt(v.x, v.z), this.around.waterAt(v.x, v.z)) + 0.09
      }
      things.ball.add(m.compose(v, q, size.setScalar(1)), SHADES[Math.floor(ball.seed * SHADES.length)]!)
    }
  }

  private placeProps(crowd: Crowd, eye: Vector3, focus: Vector3, time: number): void {
    const { things, m, q, r, v, size } = this
    const { groundAt } = this.around
    for (const p of crowd.props) {
      if (!p.out || p.kind === 'towel') continue
      const y = groundAt(p.x, p.z)
      const d = Math.hypot(p.x - eye.x, p.z - eye.z)
      q.setFromAxisAngle(Y, p.yaw)
      size.setScalar(1)
      const away = smooth(...LIT, Math.hypot(p.x - focus.x, p.z - focus.z))
      if (p.kind === 'gear') {
        if (d > this.level.gear) continue
        const paint = GEAR[Math.floor(crowd.people.find((o) => o.place?.gear === p)!.seed * GEAR.length)]!
        for (const s of [-1, 1]) things.fin.add(m.compose(v.set(p.x + s * 0.11, y + 0.11, p.z), q, size), paint)
        q.multiply(r.setFromAxisAngle(X, 1.35))
        things.mask.add(m.compose(v.set(p.x + 0.34 * Math.cos(p.yaw), y + 0.07, p.z - 0.34 * Math.sin(p.yaw)), q, size), paint)
      } else if (p.kind === 'bag') {
        if (d < this.level.gear) things.bag.add(m.compose(v.set(p.x, y - 0.01, p.z), q, size), BAGS[Math.floor(p.seed * BAGS.length)]!)
      } else if (p.kind === 'umbrella') {
        q.multiply(r.setFromAxisAngle(Z, 0.14))
        // Opens from a closed bundle round the pole.
        const open = smooth(0, 0.9, time - p.since)
        size.set(0.12 + 0.88 * open, 1, 0.12 + 0.88 * open)
        things.umbrella.add(m.compose(v.set(p.x, y, p.z), q, size), SHADES[Math.floor(p.seed * SHADES.length)]!)
        this.shades.disc(p.x + 1.95 * this.shades.fall.x, p.z + 1.95 * this.shades.fall.z, 1.15, away, groundAt)
      } else {
        things[p.kind].add(m.compose(v.set(p.x, y, p.z), q, size), SHADES[Math.floor(p.seed * SHADES.length)]!)
        if (p.kind === 'tower') {
          things.chair.add(m.compose(v.set(p.x, y + 2.1, p.z), q, size), SHADES[1])
          this.shades.disc(p.x + 2.1 * this.shades.fall.x, p.z + 2.1 * this.shades.fall.z, 1.7, away, groundAt)
        } else this.shades.disc(p.x + 0.3 * this.shades.fall.x, p.z + 0.3 * this.shades.fall.z, 0.5, away, groundAt)
      }
    }
  }
}

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const lies = (p: Person) => p.act === 'supine' || p.act === 'prone' || p.act === 'back'

function measure(shape: Shape, hair: Shape | undefined): Skull {
  const size = (of: Shape, top: number) => {
    const p = of.attributes.position!
    let [wide, front, back, high] = [0, 0, 0, 0]
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i) * 1.2 + 0.95
      high = Math.max(high, y)
      if (y < top - 0.1 || y > top - 0.07) continue
      wide = Math.max(wide, Math.abs(p.getX(i) * 1.2))
      front = Math.min(front, p.getZ(i) * 1.2)
      back = Math.max(back, p.getZ(i) * 1.2)
    }
    return { wide, front, back, high }
  }
  const top = size(shape, 0).high
  const { wide, front, back } = size(shape, top)
  const locks = hair ? size(hair, top) : undefined
  return {
    top, z: (front + back) / 2, wide: Math.max(wide, Math.min(locks?.wide ?? 0, wide * 1.1)) * 1.05, deep: ((back - front) / 2) * 1.08,
    fits: !locks || (locks.high < top + 0.018 && locks.wide < wide * 1.25),
  }
}

const luma = (c: readonly number[]) => c[0]! * 0.3 + c[1]! * 0.59 + c[2]! * 0.11

/** Writes someone's looks into their row. */
function dress(table: Table, row: number, m: Member, face: HeadInfo, whole: DressedInfo | undefined, body: CrowdPack['bodies'][Sex]): void {
  const [r, g, b] = face.tone as [number, number, number]
  table.set(row, 'skin', r, g, b, 0)
  table.set(row, 'head', 1, 1, 1, 0)
  table.set(row, 'hair', ...m.hair)
  table.set(row, 'top', ...m.top, m.topPattern)
  table.set(row, 'bottom', ...m.bottom, whole ? m.tint : m.bottomPattern)
  const long = Number(m.sex === 'man' ? m.trunks !== 'short' : m.onePiece)
  table.set(row, 'eyes', ...(face.eyes as [number, number, number]), m.iris)
  table.set(row, 'build', m.full, m.age, Number(m.sex === 'man'), whole ? whole.worn : body.worn[long]!)
  if (whole) table.set(row, 'cover', luma(whole.cloth), luma(whole.lower), 0, 0)
  else table.set(row, 'cover', long, m.sleeve, m.softness, 0)
  table.set(row, 'layers', whole ? whole.layer : body.layer, whole ? whole.headLayer : face.layer, Math.max(0, face.cards), (row * 0.618) % 1)
  table.set(row, 'hat', ...m.accent, 0)
}

/** Soft shadows and pools of light fitted to the slope of the sand. */
class SandMarks {
  readonly fall = new Vector3()
  opacity = 1
  readonly mesh: InstancedMesh
  private readonly strength: InstancedBufferAttribute
  private count = 0
  private readonly m = new Matrix4()
  private readonly x = new Vector3()
  private readonly y = new Vector3()
  private readonly z = new Vector3()

  constructor(private readonly room: number, lamp = false) {
    const shape = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
    this.strength = new InstancedBufferAttribute(new Float32Array(room), 1)
    shape.setAttribute('strength', this.strength)
    const material = new MeshBasicNodeMaterial()
    const d = length(uv().sub(0.5).mul(2))
    const alpha = smoothstep(1, lamp ? 0 : 0.25, d).mul(attribute<'float'>('strength', 'float'))
    material.colorNode = lamp ? vec4(0.9, 0.8, 0.6, alpha.mul(0.42)) : vec4(0.05, 0.045, 0.05, alpha.mul(float(0.62)))
    material.transparent = true
    material.depthWrite = false
    material.polygonOffset = true
    material.polygonOffsetFactor = -2
    material.polygonOffsetUnits = -2
    this.mesh = new InstancedMesh(shape, material, room)
    this.mesh.frustumCulled = false
    this.mesh.visible = false
  }

  clear(): void {
    this.count = 0
  }

  /** `yaw` is the way the long side points. */
  private add(x: number, z: number, yaw: number, wide: number, long: number, strength: number, groundAt: (x: number, z: number) => number): void {
    if (strength < 0.02 || this.count >= this.room) return
    const s = Math.sin(yaw)
    const c = Math.cos(yaw)
    const h = (dx: number, dz: number) => groundAt(x + dx, z + dz)
    const e = long / 2
    this.z.set(s * e * 2, h(s * e, c * e) - h(-s * e, -c * e), c * e * 2)
    this.x.set(c * wide, h((c * wide) / 2, (-s * wide) / 2) - h((-c * wide) / 2, (s * wide) / 2), -s * wide)
    this.y.crossVectors(this.z, this.x).normalize()
    this.m.makeBasis(this.x, this.y, this.z).setPosition(x, groundAt(x, z) + 0.035, z)
    this.mesh.setMatrixAt(this.count, this.m)
    this.strength.setX(this.count++, strength * this.opacity)
  }

  person(x: number, z: number, yaw: number, lying: boolean, height: number, strength: number, groundAt: (x: number, z: number) => number): void {
    if (lying) this.add(x, z, yaw, 0.8, 1.9, strength, groundAt)
    else {
      const { x: dx, z: dz } = this.fall
      const span = height * Math.hypot(dx, dz)
      this.add(x + dx * height / 2, z + dz * height / 2, Math.atan2(dx, dz), 0.55, span + 0.24, strength, groundAt)
    }
  }

  disc(x: number, z: number, r: number, strength: number, groundAt: (x: number, z: number) => number): void {
    this.add(x, z, 0, r * 2, r * 2, strength, groundAt)
  }

  commit(): void {
    const { mesh } = this
    mesh.visible = this.count > 0
    mesh.count = Math.max(1, this.count)
    mesh.instanceMatrix.needsUpdate = this.strength.needsUpdate = mesh.visible
  }
}
