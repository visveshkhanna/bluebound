import { Equipment } from './gear'
import { Group, Vector2, type Texture, type Vector3 } from 'three/webgpu'
import { uniform } from 'three/tsl'
import type { Swimmer, Vec3 } from '../../sim/types'
import { loadPicture, loadShape, Troop, type MeshInfo } from '../../people/figures'
import { clearance, figureOf, scaleOf, worn } from '../../people/builds'
import { fuller, shoulders } from '../../people/fuller'
import { Damp } from '../../people/damp'
import { SHADE } from '../shadows'
import { personMaterial } from '../../people/materials'
import { openPack, type Slice } from '../../people/pack'
import { Table } from '../../people/table'
import type { Manner, Sex } from '../../people/manner'
import { Animator } from './animator'
import type { Character, Surroundings } from './character'
import { Hair } from './hair'
import type { Motions } from './motion'
import type { Look } from '../../game/profile'
import { hairOf, linear, patternOf, skinOf, swimwearOf } from './looks'
import type { Figure } from '../water/limbs'
import { Build } from './posture'
import { Rig } from './rig'
import { BONE } from './skeleton'
import { TALL } from './tall'

interface AvatarPack {
  sex: Sex
  joints: number[]
  tone: number[]
  mesh: MeshInfo
  textures: Record<'body' | 'head' | 'bodyDetail' | 'headDetail' | 'mask' | 'strands', Slice>
  eyes: { at: number[] }[]
  hair: MeshInfo
  /** Long hair hangs from these. */
  chains?: { points: number[][][]; links: number }
}

/** Metres from the middle that are left out of the view from the eyes: little when the arms reach ahead, and up to the elbows when they hang. */
const CUT = { ahead: 0.17, hanging: 0.34 } as const
const IRIS: Record<Sex, readonly [number, number, number]> = { man: [0.075, 0.085, 0.05], woman: [0.063, 0.059, 0.038] }

/** How far out from its middle a body is left out of the view from its eyes along `yaw`, or -1, on the side whose hand is `ahead` of its shoulder by so many metres. */
export function leftOut(eye: Readonly<Vec3>, centre: Readonly<Vec3>, yaw: number, ahead: number): number {
  const x = eye.x - centre.x
  const z = eye.z - centre.z
  const long = Math.hypot(x, z)
  // In a headfirst dive the horizontal projection can reverse as the stroke rolls.
  if (centre.y - eye.y > long) return CUT.hanging
  // Upright, the eyes are right above the middle of the body.
  if (eye.y - centre.y >= 1.5 * long) return -1
  // Over the shoulder one sees all of oneself.
  const along = -(x * Math.sin(yaw) + z * Math.cos(yaw)) / long
  if (along < 0.2) return -1
  return (CUT.hanging + (CUT.ahead - CUT.hanging) * Math.min(1, Math.max(0, (ahead + 0.1) / 0.2))) * Math.min(1, (along - 0.2) / 0.4)
}

/** The player's own realistic body. */
export class Avatar implements Character {
  readonly object = new Group()
  readonly centre: Vector3
  readonly eye: Vector3
  /** Standing height in metres, as chosen. */
  height: number
  get stepPhase(): number {
    return this.animator.stepPhase
  }

  private readonly gear: Equipment
  private readonly animator: Animator
  private readonly damp = new Damp()
  private inside = false
  private hooded = false
  private under = 0
  manner: Manner | undefined
  /** Something to turn the head to, whatever the body is doing. */
  glance: Vec3 | undefined
  private tone: readonly number[] = [1, 1, 1]
  private cut = swimwearOf()
  private girth = worn(figureOf(), 'man')
  private soft = 0

  private constructor(
    readonly sex: Sex,
    private readonly build: Build,
    private readonly motions: Motions,
    private readonly table: Table,
    private readonly body: Troop,
    private readonly locks: readonly Troop[],
    /** The whole body, head and all, which casts the shadow while the view is from its eyes. */
    private readonly shades: readonly Troop[],
    private readonly hair: Hair | undefined,
    private readonly behind: { value: Vector2 },
    private readonly level: { value: number },
    /** Works out the heavier shape of the body. */
    private fill: (() => void) | undefined,
  ) {
    this.gear = new Equipment(sex === 'woman')
    this.object.add(this.gear.object)
    this.height = build.height
    this.animator = new Animator(sex, build, new Rig(build), motions)
    this.centre = this.animator.centre
    this.eye = this.animator.eye
  }

  static async load(sex: Sex, url: string, motions: Motions, noise: Texture): Promise<Avatar> {
    const pack = await openPack<AvatarPack>(url)
    const { head } = pack
    const t = head.textures
    const get = (at: Slice, colour: boolean) => loadPicture(pack, at, colour)
    const [shape, hairShape, body, face, bodyDetail, headDetail, mask, strands] = await Promise.all([
      loadShape(pack, head.mesh),
      loadShape(pack, head.hair),
      get(t.body, true), get(t.head, true), get(t.bodyDetail, false), get(t.headDetail, false), get(t.mask, false),
      get(t.strands, false),
    ])
    const build = new Build(head.joints, TALL[sex])
    const table = new Table(2, true)
    const pics = { body, head: face, bodyDetail, headDetail, mask, noise, strands }
    const behind = uniform(new Vector2(-1, -1))
    const level = uniform(0)
    const skin = new Troop(shape, 0, personMaterial('skin', table, pics, { body: head.tone, reach: head.mesh.reach!, eyes: { at: head.eyes.map((e) => e.at), iris: IRIS[sex] }, behind, shoulders: shoulders(head.joints) }), 1)
    const locks = (['hair', 'fringe'] as const).map((stuff, lod) => new Troop(hairShape, lod, personMaterial(stuff, table, pics, { reach: head.hair.reach!, level }), 1))
    const [solid, fringe] = locks
    const shades = [new Troop(shape, 0, skin.mesh.material, 1), ...(head.chains ? [new Troop(hairShape, 0, solid!.mesh.material, 1)] : [])]
    // Cropped hair shades nothing that the head does not.
    solid!.mesh.castShadow = !!head.chains
    fringe!.mesh.castShadow = false
    // After the water, which would otherwise be painted over it.
    fringe!.mesh.renderOrder = 3
    const hair = head.chains ? new Hair(head.chains.points, head.chains.links, build.pivot) : undefined
    const avatar = new Avatar(sex, build, motions, table, skin, locks, shades, hair, behind, level, () => fuller(shape, head.joints, sex))
    avatar.tone = head.tone
    avatar.dress()
    return avatar
  }

  /** Puts on the looks that were chosen. Anything left out is as the body was modelled. */
  wear(look: Look): void {
    const { table, sex, tone } = this
    const man = sex === 'man'
    const sun = man ? [0.8, 0.76, 0.72] : [0.86, 0.8, 0.74]
    const [r, g, b] = skinOf(look.skin).tint.map((t, i) => t * sun[i]!) as [number, number, number]
    table.set(0, 'skin', tone[0]! * r, tone[1]! * g, tone[2]! * b, 0)
    table.set(0, 'head', r, g, b, 0)
    const dye = hairOf(look.hairColour).colour
    if (dye) table.set(0, 'hair', ...dye, 0.9)
    else if (man) table.set(0, 'hair', 0.07, 0.042, 0.026, 0.5)
    else table.set(0, 'hair', 0.092, 0.046, 0.027, 0.85)
    const own: readonly [number, number, number] = man ? [0.012, 0.035, 0.065] : [0.012, 0.11, 0.12]
    const cloth = look.swimwearColour ? linear(look.swimwearColour) : own
    const pattern = look.swimwearPattern ? patternOf(look.swimwearPattern).kind : man ? 3 : 0
    table.set(0, 'top', ...cloth, pattern)
    table.set(0, 'bottom', ...cloth, pattern)
    // The second colour of a pattern stands apart from the first, and is its own shade by default.
    const light = 0.3 * cloth[0] + 0.59 * cloth[1] + 0.11 * cloth[2] > 0.2
    const accent = !look.swimwearPattern && !look.swimwearColour && man ? [0.03, 0.09, 0.16] : pattern === 3 || pattern === 4 ? cloth.map((c) => (light ? c * 0.3 : c * 0.5 + 0.1)) : light ? [0.03, 0.06, 0.1] : [0.62, 0.55, 0.42]
    table.set(0, 'hat', accent[0]!, accent[1]!, accent[2]!, 0)
    this.cut = swimwearOf(look.swimwear)
    const figure = figureOf(look.build)
    this.girth = worn(figure, sex)
    this.soft = figure.soft
    if (figure.full && this.fill) {
      this.fill()
      this.fill = undefined
    }
    table.set(0, 'build', figure.full, 0, 0, 0)
    this.height = this.build.height * scaleOf(look.height)
    this.animator.girth = clearance(this.girth, figure.full)
    this.gear.fit(this.girth, figure.full)
  }

  private dress(): void {
    const { body, locks } = this
    this.wear({})
    for (const troop of [body, ...locks]) {
      troop.add(0)
      troop.commit()
      this.object.add(troop.mesh)
    }
    for (const troop of this.shades) {
      troop.add(1)
      troop.commit()
      troop.mesh.layers.set(SHADE)
      troop.mesh.visible = false
      this.object.add(troop.mesh)
    }
  }

  replayBody() {
    return { geometry: this.body.mesh.geometry, animator: new Animator(this.sex, this.build, new Rig(this.build), this.motions) }
  }

  /** The body as last posed. */
  get figure(): Figure & Pick<Animator, 'board' | 'held'> {
    return this.animator
  }

  setFirstPerson(on: boolean, yaw = 0): void {
    const { at } = this.animator.posture
    const side = (hand: number, shoulder: number) => (on ? leftOut(this.eye, this.centre, yaw, at[hand * 3 + 1]! - at[shoulder * 3 + 1]!) : -1)
    this.behind.value.set(side(BONE.handR, BONE.armR), side(BONE.handL, BONE.armL))
    this.gear.inside(on)
    this.inside = this.animator.inside = on
    this.body.mesh.castShadow = !on
    this.show()
  }

  private show(): void {
    const { inside, hooded } = this
    for (const { mesh } of this.locks) mesh.visible = !inside && !hooded
    this.shades.forEach(({ mesh }, i) => (mesh.visible = inside && !(i && hooded)))
  }

  reset(): void {
    this.animator.reset()
    this.hair?.reset()
    this.damp.reset()
  }

  pose(s: Readonly<Swimmer>, around: Surroundings): void {
    const { animator, table, hair } = this
    animator.glance = this.glance
    animator.pose(s, around, this.manner)
    if (s.vitals?.resting) this.gear.object.visible = false
    else this.gear.pose(s, animator.root, animator.posture, around.time)
    const size = s.height / this.build.height
    this.soak(s, around, size)
    table.place(0, animator.root)
    table.bones(0, animator.posture, this.girth)
    const hooded = (this.hooded = s.gear?.suit === 'dry')
    this.show()
    if (hair && !hooded) {
      hair.update(animator.posture, animator.root, size, this.damp.hair, around, s.gear?.tank === 'tank')
      hair.write(table, 0, animator.root)
    } else hair?.reset()
    if (this.inside) {
      table.copy(0, 1)
      table.bones(0, animator.posture, this.girth, true)
    }
    table.commit()
  }

  private soak(s: Readonly<Swimmer>, around: Surroundings, size: number): void {
    const { damp, table } = this
    damp.update(s, around, size, this.eye.y)
    table.setW(0, 'skin', damp.skin)
    const { long, shirt } = this.cut
    table.set(0, 'cover', Number(long?.[this.sex] ?? this.sex === 'man'), Number(!!shirt), this.soft, damp.line)
    table.setW(0, 'hat', damp.hairShare)
    const { x, y, z } = this.eye
    this.level.value = around.waterAt(x, z)
    this.under += (Number(y < this.level.value - 0.05) - this.under) * (1 - Math.exp(-3 * around.dt))
    table.set(0, 'layers', this.under, s.gear?.suit === 'dry' ? 3 : s.gear?.suit === 'full' ? 2 : s.gear?.suit === 'shorty' ? 1 : 0, s.gear?.fins && s.prone > 0.45 ? -this.build.height : this.build.height, 0.37)
    table.setW(0, 'head', this.animator.smile)
  }
}
