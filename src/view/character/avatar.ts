import { Group, type Texture, type Vector3 } from 'three/webgpu'
import type { Swimmer } from '../../sim/types'
import { loadPicture, loadShape, Troop, type MeshInfo } from '../../people/figures'
import { Damp } from '../../people/damp'
import { personMaterial } from '../../people/materials'
import { openPack, type Slice } from '../../people/pack'
import { Table } from '../../people/table'
import type { Manner, Sex } from '../../people/manner'
import { Animator } from './animator'
import type { Character, Surroundings } from './character'
import { Hair } from './hair'
import type { Motions } from './motion'
import type { Figure } from '../water/limbs'
import { Build } from './posture'
import { Rig } from './rig'

interface AvatarPack {
  sex: Sex
  joints: number[]
  tone: number[]
  mesh: MeshInfo
  textures: Record<'body' | 'head' | 'bodyDetail' | 'headDetail' | 'mask' | 'strands', Slice>
  hair?: { mesh: MeshInfo; chains: number[][][]; links: number }
}

/** Standing heights of the two modelled bodies. */
export const TALL: Record<Sex, number> = { man: 1.8, woman: 1.72 }

/** The player's own realistic body. */
export class Avatar implements Character {
  readonly object = new Group()
  readonly centre: Vector3
  readonly eye: Vector3
  readonly height: number
  get stepPhase(): number {
    return this.animator.stepPhase
  }

  private readonly animator: Animator
  private readonly damp = new Damp()
  private inside = false
  manner: Manner | undefined

  private constructor(
    readonly sex: Sex,
    private readonly build: Build,
    motions: Motions,
    private readonly table: Table,
    private readonly body: Troop,
    private readonly locks: Troop | undefined,
    private readonly hair: Hair | undefined,
  ) {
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
      head.hair ? loadShape(pack, head.hair.mesh) : undefined,
      get(t.body, true), get(t.head, true), get(t.bodyDetail, false), get(t.headDetail, false), get(t.mask, false),
      head.hair ? get(t.strands, false) : undefined,
    ])
    const build = new Build(head.joints, TALL[sex])
    const table = new Table(1, true)
    const pics = { body, head: face, bodyDetail, headDetail, mask, noise, ...(strands ? { strands } : {}) }
    const skin = new Troop(shape, 0, personMaterial('skin', table, pics, { body: head.tone }), 1)
    const locks = hairShape ? new Troop(hairShape, 0, personMaterial('hair', table, pics), 1) : undefined
    const hair = head.hair ? new Hair(head.hair.chains, head.hair.links, build.pivot) : undefined
    const avatar = new Avatar(sex, build, motions, table, skin, locks, hair)
    avatar.dress(head.tone)
    return avatar
  }

  private dress(tone: readonly number[]): void {
    const { table, sex, body, locks } = this
    const sun = sex === 'man' ? [0.8, 0.76, 0.72] : [0.86, 0.8, 0.74]
    table.set(0, 'skin', tone[0]! * sun[0]!, tone[1]! * sun[1]!, tone[2]! * sun[2]!, 0)
    table.set(0, 'head', sun[0]!, sun[1]!, sun[2]!, 0)
    if (sex === 'man') {
      table.set(0, 'hair', 0.05, 0.03, 0.018, 0.35)
      table.set(0, 'top', 0.01, 0.03, 0.06, 3)
      table.set(0, 'bottom', 0.012, 0.035, 0.065, 3)
      table.set(0, 'hat', 0.03, 0.09, 0.16, 0)
    } else {
      table.set(0, 'hair', 0.17, 0.085, 0.045, 0.85)
      table.set(0, 'top', 0.012, 0.11, 0.12, 0)
      table.set(0, 'bottom', 0.012, 0.11, 0.12, 0)
      table.set(0, 'hat', 0.6, 0.5, 0.36, 0)
    }
    table.set(0, 'layers', 0, 0, 0, 0.37)
    for (const troop of [body, locks]) {
      if (!troop) continue
      troop.add(0)
      troop.commit()
      this.object.add(troop.mesh)
    }
  }

  /** The body as last posed. */
  get figure(): Figure {
    return this.animator
  }

  setFirstPerson(on: boolean): void {
    this.inside = this.animator.inside = on
    if (this.locks) this.locks.mesh.visible = !on
  }

  reset(): void {
    this.animator.reset()
    this.hair?.reset()
    this.damp.reset()
  }

  pose(s: Readonly<Swimmer>, around: Surroundings): void {
    const { animator, table, hair } = this
    animator.pose(s, around, this.manner)
    const size = s.height / this.build.height
    this.soak(s, around, size)
    table.place(0, animator.root)
    table.bones(0, animator.posture, undefined, this.inside)
    if (hair && !this.inside) {
      hair.update(animator.posture, animator.root, size, this.damp.hair, around)
      hair.write(table, 0, animator.root)
    } else hair?.reset()
    table.commit()
  }

  private soak(s: Readonly<Swimmer>, around: Surroundings, size: number): void {
    const { damp, table } = this
    damp.update(s, around, size, this.eye.y)
    table.setW(0, 'skin', damp.skin)
    table.set(0, 'cover', this.sex === 'man' ? 1 : 0, 0, 0, damp.line)
    table.setW(0, 'hat', damp.hairShare)
  }
}
