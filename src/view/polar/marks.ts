import {
  BufferAttribute, CustomBlending, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, OneFactor, OneMinusSrcAlphaFactor, ZeroFactor, type Node,
} from 'three/webgpu'
import { attribute, cameraPosition, clamp, cos, dot, float, Fn, If, length, max, min, positionGeometry, positionLocal, sin, smoothstep, varying, vec2, vec3, vec4 } from 'three/tsl'
import { dryEnd, onWay } from '../../life/minds/penguin'
import type { Animal } from '../../life/minds/animal'
import type { Swimmer } from '../../sim/types'
import type { Ice } from '../../sim/ice'
import type { PolarPlan } from '../../site/polar'
import type { Ground } from '../ground'
import type { Medium } from '../medium'
import type { Frame, Layer } from '../stage'

type F = Node<'float'>
type V2 = Node<'vec2'>
type V4 = Node<'vec4'>

const KIND = { boot: 0, foot: 1, hollow: 2, shade: 3 } as const
type What = keyof typeof KIND

interface Mark {
  x: number
  z: number
  yaw: number
  what: What
  /** Half its length and width. */
  long: number
  wide: number
  strong: number
}

/** Prints there is room for near by, how many new ones are kept, and how many bodies get a shade. */
const ROOM = 900, KEPT = 420, BODIES = 90
const REACH = 26
/** Above this, snow covers all but the nesting rises. */
const SNOWY = 3.1
const { hypot, sin: S, cos: C, atan2 } = Math
const luck = (n: number) => {
  const s = S(n * 91.3 + 7.7) * 43758.5453
  return s - Math.floor(s)
}

/** A sheet of marks that lie on the ground, each leaning with it. */
class Sheaf {
  readonly mesh: Mesh
  private readonly geometry = new InstancedBufferGeometry()
  private readonly place: InstancedBufferAttribute
  private readonly form: InstancedBufferAttribute
  private readonly lean: InstancedBufferAttribute
  count = 0

  constructor(room: number, material: MeshBasicNodeMaterial) {
    const side = 6, corners: number[] = [], faces: number[] = []
    for (let j = 0; j <= side; j++) for (let i = 0; i <= side; i++) corners.push((i / side) * 2 - 1, 0, (j / side) * 2 - 1)
    for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
      const a = j * (side + 1) + i
      faces.push(a, a + side + 1, a + 1, a + 1, a + side + 1, a + side + 2)
    }
    this.geometry.setAttribute('position', new BufferAttribute(new Float32Array(corners), 3))
    this.geometry.setIndex(faces)
    const row = (name: string, size: number) => {
      const made = new InstancedBufferAttribute(new Float32Array(room * size), size)
      made.setUsage(DynamicDrawUsage)
      this.geometry.setAttribute(name, made)
      return made
    }
    this.place = row('place', 4)
    this.form = row('form', 4)
    this.lean = row('lean', 3)
    this.mesh = new Mesh(this.geometry, material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 1
  }

  /** `rides`: on the sea ice, whose height is added as it is drawn. */
  put(m: Mark, y: number, leanX: number, leanZ: number, rides: boolean): void {
    if (this.count >= this.place.count) return
    const n = this.count++
    this.place.setXYZW(n, m.x, y, m.z, m.yaw)
    this.form.setXYZW(n, m.long, m.wide, KIND[m.what], m.strong)
    this.lean.setXYZ(n, leanX, leanZ, Number(rides))
  }

  send(): void {
    this.geometry.instanceCount = this.count
    this.mesh.visible = this.count > 0
    this.place.needsUpdate = this.form.needsUpdate = this.lean.needsUpdate = true
  }
}

const oval = (p: V2, x: number, y: number, a: number, b: number) => length(p.sub(vec2(x, y)).div(vec2(a, b)))
const bar = (p: V2, x: number, y: number, r: number): F => {
  const from = vec2(0, -0.55), along = vec2(x, y + 0.55)
  const t = clamp(dot(p.sub(from), along).div(x * x + (y + 0.55) ** 2), 0, 1)
  return length(p.sub(from).sub(along.mul(t))).div(r) as F
}

/** How deep a mark is pressed at a point of it, from 0 to 1. */
const pressed = Fn(([p, kind]: [V2, F]) => {
  const deep = float(0).toVar()
  If(kind.lessThan(0.5), () => {
    const sole = min(oval(p, 0, 0.3, 0.72, 0.62), oval(p, 0, -0.6, 0.55, 0.34))
    const tread = sin(p.y.mul(38)).mul(0.14).add(0.86)
    deep.assign(smoothstep(1.12, 0.84, sole).mul(tread))
  }).ElseIf(kind.lessThan(1.5), () => {
    deep.assign(smoothstep(1.3, 0.6, min(min(bar(p, -0.62, 0.55, 0.15), bar(p, 0.62, 0.55, 0.15)), min(bar(p, 0, 0.85, 0.16), oval(p, 0, -0.5, 0.3, 0.3)))))
  }).ElseIf(kind.lessThan(2.5), () => {
    const edge = length(p).add(sin(p.x.mul(7).add(p.y.mul(3))).mul(0.03)).add(sin(p.y.mul(11)).mul(0.02))
    deep.assign(smoothstep(0.97, 0.62, edge))
  }).Else(() => {
    deep.assign(smoothstep(1, 0.1, length(p)))
  })
  return deep
})

function markMaterial(medium: Medium): MeshBasicNodeMaterial {
  const { light } = medium.sky
  // Alpha holds the height of things above the water, so it is left alone.
  const m = new MeshBasicNodeMaterial({
    transparent: true, depthWrite: false,
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
  })
  const place = attribute('place', 'vec4') as unknown as V4
  const form = attribute('form', 'vec4') as unknown as V4
  const lean = attribute('lean', 'vec3') as unknown as Node<'vec3'>
  const spot = varying(positionGeometry.xz) as unknown as V2
  const own = varying(form) as unknown as V4
  const yaw = varying(place.w) as unknown as F
  m.positionNode = Fn(() => {
    const body = form.z.greaterThan(1.5)
    const c = cos(place.w), s = sin(place.w)
    const q = positionLocal.xz.mul(vec2(form.y, form.x))
    const out = vec2(q.x.mul(c).add(q.y.mul(s)), q.y.mul(c).sub(q.x.mul(s))).toVar()
    const at = place.xz.add(out)
    const lies = vec3(at.x, place.y.add(dot(out, lean.xy)).add(lean.z.mul(medium.swell.lift(at))), at.y).toVar()
    // Drawn a little nearer to the eye, as the snow is rougher than the plane it lies on.
    const eye = cameraPosition.sub(lies).toVar(), far = length(eye).toVar()
    return lies.add(eye.div(far).mul(min(far.mul(0.25), body.select(float(0.1), float(0.07)))))
  })()
  m.outputNode = Fn(() => {
    const kind = own.z.add(0.01).toVar()
    const c = cos(yaw), s = sin(yaw)
    const sun = light.direction.xz
    const towards = vec2(sun.x.mul(c).sub(sun.y.mul(s)), sun.x.mul(s).add(sun.y.mul(c)))
    const step = towards.mul(0.11).div(max(vec2(own.y.div(own.x), 1), 0.2)).toVar()
    const deep = pressed(spot, kind).toVar()
    // The wall that faces the sun is lit, and the one that faces away lies in shade.
    const faces = pressed(spot.add(step) as V2, kind).sub(pressed(spot.sub(step) as V2, kind)).toVar()
    const shade = kind.greaterThan(2.5)
    const dark = shade.select(deep.mul(0.85), deep.mul(0.5).add(max(faces.negate(), 0).mul(0.6)).min(0.9)).mul(own.w)
    const lit = shade.select(float(0), max(faces, 0).mul(0.1)).mul(own.w)
    // Light that has gone through snow comes out blue.
    const blue = vec3(0.16, 0.3, 0.44).mul(dark).mul(shade.select(float(0.12), float(0.3)))
    const day = light.direct.mul(0.2).add(light.ambient.mul(0.6))
    return vec4(vec3(1, 0.98, 0.94).mul(lit).add(blue).mul(day), dark)
  })()
  return m
}

/** Points along a broken line, a step apart, with the way it runs there. */
function* paces(line: readonly (readonly [number, number])[], step: number): Generator<{ x: number; z: number; yaw: number }> {
  for (let i = 1; i < line.length; i++) {
    const [a, b] = line[i - 1]!, [c, d] = line[i]!
    const long = hypot(c - a, d - b)
    for (let at = 0; at < long; at += step) yield { x: a + ((c - a) * at) / long, z: b + ((d - b) * at) / long, yaw: atan2(c - a, d - b) }
  }
}

export interface Walkers {
  people: () => Iterable<Pick<Swimmer, 'id' | 'position' | 'mode'>>
  animals: () => readonly Animal[]
}

/** Footprints in the snow, old and new, the hollows that seals melt, and the shade where a body meets the ground. */
export class Marks implements Layer {
  readonly object = new Group()
  /** Who walks about, once they have all arrived. */
  walkers?: Walkers
  private readonly old: Mark[] = []
  private readonly fresh: Mark[] = []
  private next = 0
  private stale = true
  private readonly prints: Sheaf
  private readonly bodies: Sheaf
  private readonly trails = new Map<string, { x: number; z: number; side: number }>()
  private seenX = Infinity
  private seenZ = 0

  constructor(private readonly plan: PolarPlan, landing: { x: number; z: number }, private readonly ground: Ground, private readonly ice: Ice, medium: Medium) {
    const material = markMaterial(medium)
    this.prints = new Sheaf(ROOM, material)
    this.bodies = new Sheaf(BODIES, material)
    this.object.add(this.prints.mesh, this.bodies.mesh)

    const { hut, flags, colony, sheet: { hole, halfway } } = plan
    let n = 0
    const walk = (line: readonly (readonly [number, number])[], aside: number) => {
      for (const { x, z, yaw } of paces(line, 0.68)) {
        const side = n++ % 2 ? 1 : -1, off = aside + side * 0.12 + 0.5 * S(n * 0.05 + aside * 4) + 0.1 * (luck(n) - 0.5)
        this.old.push({ x: x + C(yaw) * off, z: z - S(yaw) * off, yaw: yaw + side * -0.12 + 0.2 * (luck(n + 0.5) - 0.5), what: 'boot', long: 0.15, wide: 0.062, strong: 0.55 + 0.35 * luck(n + 0.2) })
      }
    }
    const up: [number, number][] = [[landing.x, landing.z], ...flags]
    for (const aside of [-0.75, -0.1, 0.6]) walk(up, aside)
    walk([...up].reverse(), 0.25)
    const door: [number, number] = [hut.x - 4.4 * S(hut.yaw) - 1.3 * C(hut.yaw), hut.z - 4.4 * C(hut.yaw) + 1.3 * S(hut.yaw)]
    for (const aside of [-0.4, 0.45]) {
      walk([flags[0]!, door], aside)
      walk([door, [100, 20], [112, -4], [halfway.x + 3, halfway.z + 4], [hole.x - 1, hole.z + 2.4]], aside)
    }
    for (let i = 0; i < 46; i++) {
      const turn = luck(i * 3.1) * 6.28, r = hole.r + 0.6 + 2.6 * luck(i * 1.7)
      this.old.push({ x: hole.x + S(turn) * r, z: hole.z + C(turn) * r, yaw: luck(i * 5.3) * 6.28, what: 'boot', long: 0.15, wide: 0.062, strong: 0.8 })
    }
    const at = { x: 0, z: 0 }, ahead = { x: 0, z: 0 }
    const end = dryEnd(colony.way, { topAt: (x, z) => ground.heightAt(x, z), sea: { level: 1 } as never })
    for (let lane = 0; lane < 7; lane++) for (let d = 2 + lane * 0.05; d < end; d += 0.115) {
      const side = n++ % 2 ? 1 : -1
      if (luck(n * 0.7) < 0.25) continue
      const off = (lane - 3) * 0.27 + side * 0.055 + 0.2 * S(d * 0.9 + lane * 2)
      onWay(colony.way, d, off, at)
      onWay(colony.way, d + 0.4, off, ahead)
      const yaw = atan2(ahead.x - at.x, ahead.z - at.z) + (lane % 2 ? Math.PI : 0)
      this.old.push({ x: at.x, z: at.z, yaw: yaw + side * 0.2, what: 'foot', long: 0.052, wide: 0.044, strong: 0.5 + 0.4 * luck(n) })
    }
  }

  /** Lays a mark on whatever is there, if that takes one. */
  private lay(sheaf: Sheaf, m: Mark, anywhere = false): void {
    const { ground, ice } = this
    if (ground.site.refuge && ground.site.refuge.deckAt(m.x, m.z) > -Infinity) return
    const onIce = ice.cover(m.x, m.z) > 0.15
    if (onIce) return sheaf.put(m, ice.sheet.top, 0, 0, true)
    const y = ground.heightAt(m.x, m.z), d = Math.max(0.15, m.long * 0.7)
    if (!anywhere && (y < SNOWY || this.plan.colony.nests.some((n) => hypot(n.x - m.x, n.z - m.z) < n.r * 0.9))) return
    sheaf.put(m, y, (ground.heightAt(m.x + d, m.z) - ground.heightAt(m.x - d, m.z)) / (2 * d), (ground.heightAt(m.x, m.z + d) - ground.heightAt(m.x, m.z - d)) / (2 * d), false)
  }

  /** Adds a print where somebody has gone a step further. */
  private tread(id: string, x: number, z: number, step: number, what: What, long: number, wide: number, apart: number): void {
    const last = this.trails.get(id)
    if (!last) {
      this.trails.set(id, { x, z, side: 1 })
      return
    }
    const dx = x - last.x, dz = z - last.z, gone = hypot(dx, dz)
    if (gone < step) return
    last.x = x
    last.z = z
    last.side = -last.side
    if (gone > step * 4) return
    const ux = dx / gone, uz = dz / gone
    this.fresh[this.next++ % KEPT] = { x: x + uz * last.side * apart, z: z - ux * last.side * apart, yaw: atan2(ux, uz), what, long, wide, strong: 1 }
    this.stale = true
  }

  update({ camera: { position: eye } }: Frame): void {
    const { bodies, prints, walkers, ice } = this
    bodies.count = 0
    if (walkers) {
      for (const s of walkers.people()) {
        const { x, z } = s.position
        if (s.mode !== 'walk' || hypot(x - eye.x, z - eye.z) > REACH) continue
        this.tread(s.id, x, z, 0.66, 'boot', 0.15, 0.062, 0.11)
        this.lay(bodies, { x, z, yaw: 0, what: 'shade', long: 0.34, wide: 0.34, strong: 0.5 }, true)
      }
      for (const a of walkers.animals()) {
        const { x, y, z } = a.position
        if (!a.stance || hypot(x - eye.x, z - eye.z) > REACH * 1.6) continue
        if (a.species === 'Gentoo penguin') {
          const down = a.pose.shift > 0.4 || a.pose.lift > 0.5
          if (!down) this.tread(a.id, x, z, 0.1, 'foot', 0.05, 0.043, 0.045)
          this.lay(bodies, { x, z, yaw: a.yaw, what: 'shade', long: a.length * (down ? 0.52 : 0.25), wide: a.length * (down ? 0.3 : 0.23), strong: 0.85 }, true)
          continue
        }
        const hollow: Mark = { x, z, yaw: a.yaw, what: 'hollow', long: a.length * 0.6, wide: a.length * 0.23, strong: 0.75 }
        const shade: Mark = { ...hollow, what: 'shade', long: a.length * 0.5, wide: a.length * 0.17, strong: 1.25 }
        for (const m of [hollow, shade]) {
          if (ice.floeAt(x, z)) bodies.put(m, y - a.length * 0.042, S(a.pitch) * S(a.yaw), S(a.pitch) * C(a.yaw), false)
          else this.lay(bodies, m, true)
        }
      }
    }
    bodies.send()
    if (!this.stale && hypot(eye.x - this.seenX, eye.z - this.seenZ) < 2.5) return
    this.stale = false
    this.seenX = eye.x
    this.seenZ = eye.z
    prints.count = 0
    for (const list of [this.fresh, this.old]) for (const m of list) {
      if (hypot(m.x - eye.x, m.z - eye.z) < (m.what === 'foot' ? 12 : REACH)) this.lay(prints, m)
    }
    prints.send()
  }
}
