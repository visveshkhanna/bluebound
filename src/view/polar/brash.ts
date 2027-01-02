import { Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Vector3, type Node, type Texture } from 'three/webgpu'
import { attribute, cos, float, Fn, length, max, normalGeometry, normalize, normalLocal, positionGeometry, sin, smoothstep, uniform, vec3 } from 'three/tsl'
import type { Ice } from '../../sim/ice'
import type { IceShapes, PolarPlan } from '../../site/polar'
import type { Ground } from '../ground'
import type { Medium } from '../medium'
import type { Frame, Layer, Quality } from '../stage'
import type { Daylight } from '../water/sun'
import { iceMaterial, pieces } from './bergs'

const STEP = 2
/** Room for pieces near by and further off, of each shape. */
const ROOM = [90, 1500] as const

/** Small broken ice, which rides the waves and gives way to whoever swims through it. */
export class Brash implements Layer {
  readonly object = new Group()
  private readonly list: { x: number; z: number; r: number; turn: number; shape: number }[] = []
  private readonly sheets: { geometry: InstancedBufferGeometry; rows: InstancedBufferAttribute }[][]
  private readonly seen = new Vector3(Infinity, 0, 0)
  private readonly swimmer = uniform(new Vector3(0, -99, 0))
  private near = 26
  private share = 1

  constructor(plan: PolarPlan, shapes: IceShapes, ground: Ground, ice: Ice, medium: Medium, noise: Texture, light: Daylight) {
    let seed = 11
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
    for (const a of plan.brash) {
      for (let n = 0, tries = 0; n < a.count && tries < a.count * 4; tries++) {
        // Wind and tide draw it out into streams.
        const x = a.west + random() * (a.east - a.west), z = a.north + random() * (a.south - a.north)
        const stream = Math.sin(x * 0.045 + 2.1 * Math.sin(z * 0.023)) + Math.sin(z * 0.06 - x * 0.021)
        if (random() > 0.16 + Math.max(0, stream) * 0.75) continue
        const r = 0.1 + 0.95 * random() ** 3.4
        if (ground.heightAt(x, z) > -r * 1.5 || ice.cover(x, z) > -r - 0.3 || ice.nearest({ x, y: 0, z }, 6) < r + 0.6) continue
        this.list.push({ x, z, r, turn: random() * 6.28, shape: n % 2 })
        n++
      }
    }
    const forms = pieces(shapes).filter((_, k) => shapes.shapes[k]!.kind === 'bit')
    this.sheets = [1, 2].map((level, far) => {
      const material = iceMaterial(noise, light, medium.swell.level, true)
      const row = attribute('piece', 'vec4') as unknown as Node<'vec4'>
      material.positionNode = Fn(() => {
        const at = row.xy.toVar()
        const away = at.sub(this.swimmer.xz).toVar()
        const gap = length(away).toVar()
        const room = row.z.add(0.42)
        at.addAssign(away.div(max(gap, 0.05)).mul(smoothstep(room.add(0.5), room.mul(0.4), gap).mul(room).mul(smoothstep(-1.4, -0.5, this.swimmer.y))))
        // The ebb leaves some of it lying on the shore.
        const bed = ground.height(at).toVar()
        const level_ = max(medium.swell.height(at, bed), bed.add(row.z.mul(0.3)))
        const sway = sin(medium.time.mul(float(1.3).div(row.z.add(0.5))).add(row.w.mul(7))).mul(0.09)
        const spin = (v: Node<'vec3'>) => {
          const tipped = vec3(v.x.sub(v.y.mul(sway)), v.y.add(v.x.mul(sway)), v.z)
          const c = cos(row.w), s = sin(row.w)
          return vec3(tipped.x.mul(c).add(tipped.z.mul(s)), tipped.y, tipped.z.mul(c).sub(tipped.x.mul(s)))
        }
        // Two shapes make a crowd once each piece is long, flat or thin in its own way.
        const long = sin(row.w.mul(37)).mul(0.34).add(1).toVar()
        const form = vec3(long, sin(row.w.mul(61)).mul(0.3).add(0.82), float(1.06).div(long)).toVar()
        normalLocal.assign(spin(normalize(normalGeometry.div(form))))
        return spin(positionGeometry.mul(form)).mul(row.z).add(vec3(at.x, level_, at.y))
      })()
      return forms.map((levels) => {
        const from = levels[level]!
        const geometry = new InstancedBufferGeometry()
        for (const name of ['position', 'normal', 'worn']) geometry.setAttribute(name, from.getAttribute(name))
        geometry.setIndex(from.getIndex())
        const rows = new InstancedBufferAttribute(new Float32Array(ROOM[far]! * 4), 4)
        geometry.setAttribute('piece', rows)
        geometry.instanceCount = 0
        const mesh = new Mesh(geometry, material)
        mesh.frustumCulled = false
        mesh.receiveShadow = true
        mesh.castShadow = far === 0
        this.object.add(mesh)
        return { geometry, rows }
      })
    })
  }

  setQuality(density: Quality, distance: Quality): void {
    this.near = { low: 10, medium: 18, high: 26 }[distance]
    this.share = { low: 0.4, medium: 0.7, high: 1 }[density]
    this.seen.x = Infinity
  }

  update({ camera: { position: eye }, focus }: Frame): void {
    this.swimmer.value.copy(focus)
    if (eye.distanceToSquared(this.seen) < STEP * STEP) return
    this.seen.copy(eye)
    const counts = [[0, 0], [0, 0]]
    for (let n = 0; n < this.list.length * this.share; n++) {
      const p = this.list[n]!
      const away = Math.hypot(p.x - eye.x, eye.y, p.z - eye.z)
      if (away > 130 + p.r * 700) continue
      let far = away > this.near ? 1 : 0
      if (!far && counts[0]![p.shape]! >= ROOM[0]) far = 1
      if (counts[far]![p.shape]! >= ROOM[far]!) continue
      this.sheets[far]![p.shape]!.rows.setXYZW(counts[far]![p.shape]!++, p.x, p.z, p.r, p.turn)
    }
    this.sheets.forEach((forms, far) => forms.forEach(({ geometry, rows }, k) => {
      geometry.instanceCount = counts[far]![k]!
      rows.needsUpdate = true
    }))
  }
}
