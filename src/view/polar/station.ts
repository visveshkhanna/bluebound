import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshStandardNodeMaterial, Quaternion,
  SphereGeometry, Vector3, type Texture,
} from 'three/webgpu'
import { attribute, float, mix, positionWorld, smoothstep, texture, vec3 } from 'three/tsl'
import type { Node } from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { PolarPlan } from '../../site/polar'
import type { Ground } from '../ground'
import type { Layer } from '../stage'
import type { Daylight } from '../water/sun'
import type { SwellNodes } from '../water/swell'

type XYZ = readonly [number, number, number]

/** Painted parts that become one mesh. `glow` from 0 to 1 is how brightly a part is lit from inside after dark. */
class Kit {
  private readonly parts: BufferGeometry[] = []

  add(geometry: BufferGeometry, colour: number, glow = 0): void {
    const g = geometry.index ? geometry.toNonIndexed() : geometry
    g.deleteAttribute('uv')
    if (!g.getAttribute('normal')) g.computeVertexNormals()
    const { r, g: green, b } = new Color(colour)
    const count = g.getAttribute('position').count
    const paint = new Float32Array(count * 4)
    for (let i = 0; i < count; i++) paint.set([r, green, b, glow], i * 4)
    g.setAttribute('paint', new Float32BufferAttribute(paint, 4))
    this.parts.push(g)
  }

  box(colour: number, [x, y, z]: XYZ, [w, h, d]: XYZ, glow = 0, tilt = 0): void {
    this.add(new BoxGeometry(w, h, d).rotateX(tilt).translate(x, y, z), colour, glow)
  }

  rod(a: XYZ, b: XYZ, r: number, colour: number, sides = 8): void {
    const from = new Vector3(...a), to = new Vector3(...b), axis = to.clone().sub(from)
    const g = new CylinderGeometry(r, r, axis.length(), sides)
    g.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), axis.normalize()))
    this.add(g.translate(...from.lerp(to, 0.5).toArray()), colour)
  }

  /** A skin between cross-sections that all have the same number of points. */
  skin(rows: readonly (readonly XYZ[])[], colour: number): void {
    const position: number[] = []
    for (let i = 1; i < rows.length; i++) {
      const p = rows[i - 1]!, q = rows[i]!
      for (let j = 1; j < p.length; j++) position.push(...p[j - 1]!, ...q[j - 1]!, ...q[j]!, ...p[j - 1]!, ...q[j]!, ...p[j]!)
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(position, 3))
    this.add(g, colour)
  }

  mesh(noise: Texture, light: Daylight, rough: number, worn: number): Mesh {
    const m = new MeshStandardNodeMaterial({ side: DoubleSide, roughness: rough })
    const paint = attribute('paint', 'vec4') as unknown as Node<'vec4'>
    const p = positionWorld
    const weather = texture(noise, p.xz.add(p.y.mul(0.7)).mul(0.31)) as unknown as Node<'vec4'>
    m.colorNode = paint.rgb.mul(mix(float(1), weather.b.mul(0.5).add(0.72), float(worn)))
    m.emissiveNode = vec3(1, 0.68, 0.34).mul(paint.w).mul(smoothstep(0.1, 0.7, light.night)).mul(1.6) as never
    const mesh = new Mesh(mergeGeometries(this.parts), m)
    mesh.castShadow = mesh.receiveShadow = true
    return mesh
  }
}

/** A refuge of painted boards on stilts, tied down against the wind, with its door towards the water. */
function hut(): Kit {
  const k = new Kit()
  const red = 0xb9441f, trim = 0xe9e4d6, snow = 0xe6eef5, dark = 0x1d2326, wood = 0x6d5a45
  const [w, d, h, up] = [5.4, 3.5, 2.25, 0.55]
  for (const x of [-2.4, 0, 2.4]) for (const z of [-1.5, 1.5]) k.rod([x, -1.6, z], [x, up, z], 0.1, wood)
  k.box(wood, [0, up - 0.06, 0], [w + 0.16, 0.16, d + 0.16])
  for (let i = 0; i < 15; i++) {
    const y = up + 0.1 + i * (h / 15)
    for (const s of [-1, 1]) {
      k.box(red, [0, y + 0.05, s * d / 2], [w, h / 15 - 0.012, 0.07])
      k.box(red, [s * w / 2, y + 0.05, 0], [0.07, h / 15 - 0.012, d])
    }
  }
  const eaves = up + h, ridge = eaves + 0.95
  for (const s of [-1, 1]) {
    const gable = new BufferGeometry()
    gable.setAttribute('position', new Float32BufferAttribute([s * w / 2, eaves, -d / 2, s * w / 2, eaves, d / 2, s * w / 2, ridge, 0], 3))
    k.add(gable, red)
    const lean = Math.atan2(ridge - eaves, d / 2)
    const long = Math.hypot(ridge - eaves, d / 2) + 0.32
    const mid: XYZ = [0, (eaves + ridge) / 2 + 0.02, s * (d / 4 + 0.09)]
    k.box(dark, mid, [w + 0.5, 0.07, long], 0, s * lean)
    k.box(snow, [0, mid[1] + 0.1, mid[2] * 0.94], [w + 0.42, 0.15, long * 0.9], 0, s * lean)
    for (const x of [-w / 2, w / 2]) k.box(trim, [x, up + h / 2, s * d / 2], [0.12, h, 0.12])
  }
  // Door and windows, in the wall that looks at the bay.
  k.box(trim, [-1.3, up + 1, -d / 2 - 0.03], [1.02, 2.08, 0.06])
  k.box(0x2d4a58, [-1.3, up + 1, -d / 2 - 0.06], [0.86, 1.94, 0.06])
  k.box(0xd8c27a, [-0.98, up + 0.98, -d / 2 - 0.11], [0.05, 0.14, 0.05])
  for (const x of [0.35, 1.65]) {
    k.box(trim, [x, up + 1.35, -d / 2 - 0.03], [0.92, 0.82, 0.06])
    k.box(0x18262c, [x, up + 1.35, -d / 2 - 0.055], [0.76, 0.66, 0.05], 1)
    k.box(trim, [x, up + 1.35, -d / 2 - 0.085], [0.04, 0.66, 0.03])
  }
  k.box(wood, [-1.3, up - 0.06, -d / 2 - 0.62], [1.7, 0.1, 1.15])
  for (let i = 0; i < 3; i++) k.box(wood, [-1.3, up - 0.24 - i * 0.2, -d / 2 - 1.3 - i * 0.26], [1.3, 0.05, 0.27])
  k.rod([1.6, ridge - 0.5, 0.5], [1.6, ridge + 0.75, 0.5], 0.085, 0x3a3f42)
  k.add(new CylinderGeometry(0.02, 0.17, 0.12, 10).translate(1.6, ridge + 0.84, 0.5), 0x3a3f42)
  // Supplies under a tarpaulin edge, and wires to the rock.
  for (const [x, c] of [[2.0, 0x2f5d8a], [2.45, 0x2f5d8a], [1.5, 0xc9ab2c]] as const) k.box(c, [x, 0.15, -d / 2 - 0.45], [0.36, 0.5, 0.3])
  k.box(wood, [0.55, 0.12, -d / 2 - 0.5], [0.8, 0.45, 0.55])
  for (const x of [-1, 1]) for (const z of [-1, 1]) k.rod([x * w / 2, eaves, z * d / 2], [x * (w / 2 + 1.6), -0.6, z * (d / 2 + 1.3)], 0.012, 0x777d80, 5)
  k.rod([-w / 2 - 0.3, -0.5, 0.9], [-w / 2 - 0.3, ridge + 1.9, 0.9], 0.035, 0xc8ccce)
  k.box(0xd8442c, [-w / 2 - 0.3, ridge + 1.62, 1.28], [0.015, 0.44, 0.72])
  return k
}

/** An expedition ship of ninety metres, at anchor. Her bow points to -z. */
function ship(): Kit {
  const k = new Kit()
  const navy = 0x15304a, white = 0xe8ebec, glass = 0x15222b, orange = 0xe0662a, grey = 0x7f898e
  // Distance from the middle, half beam at the deck and at the waterline, height of the deck.
  const along: [number, number, number, number][] = [
    [-47, 0.25, 0.05, 9.2], [-44, 2.6, 0.9, 8.9], [-39, 5, 2.9, 8.4], [-32, 6.9, 5.3, 7.8], [-22, 7.7, 7.1, 7.1], [-6, 7.8, 7.6, 6.6], [18, 7.8, 7.6, 6.4], [34, 7.6, 7, 6.5], [43, 6.9, 5.4, 6.7], [45.5, 6.5, 4.4, 6.8],
  ]
  for (const side of [-1, 1]) {
    const row = (from: number, to: number) => along.map(([z, deck, low, y]) => [from, (from + to) / 2, to].map((t) => {
      const wide = low + (deck - low) * t ** 1.5
      return [side * wide, -1.2 + (y + 1.2) * t, z * (1 - 0.045 * (1 - t) * (z < 0 ? 1 : 0.6))] as XYZ
    }))
    k.skin(row(0, 0.2), 0x7c2a22)
    k.skin(row(0.2, 0.9), navy)
    k.skin(row(0.9, 1), white)
    for (let i = 0; i < 24; i++) {
      const z = -24 + i * 2.6
      k.add(new CylinderGeometry(0.3, 0.3, 0.1, 10).rotateZ(Math.PI / 2).translate(side * 7.62, 4.1, z), glass, 0.7)
    }
  }
  const stern: XYZ[][] = [[[-4.4, -1.2, 45], [-6.5, 6.8, 45.5]], [[4.4, -1.2, 45], [6.5, 6.8, 45.5]]]
  k.skin(stern, navy)
  k.skin([along.map(([z, w, , y]) => [-w, y - 0.15, z] as XYZ), along.map(([z, w, , y]) => [w, y - 0.15, z] as XYZ)], 0x5d7568)
  // Decks, each a little shorter than the one below.
  const decks: [number, number, number][] = [[-22, 30, 7.1], [-21, 27, 6.8], [-20, 20, 6.5], [-19, 10, 6.1]]
  decks.forEach(([from, to, half], n) => {
    const y = 6.7 + n * 2.75, z = (from + to) / 2, long = to - from
    k.box(white, [0, y + 1.3, z], [half * 2, 2.6, long])
    k.box(white, [0, y + 2.7, z + 0.6], [half * 2 + 1, 0.16, long + 2.2])
    for (const side of [-1, 1]) for (let i = 0; i < Math.floor(long / 2.4); i++) {
      k.box(glass, [side * half, y + 1.45, from + 1.5 + i * 2.4], [0.08, 1, n === 3 ? 2.1 : 1.45], (i * 7 + n * 3) % 5 ? 1 : 0)
    }
    k.box(glass, [0, y + 1.5, from], [half * 1.75, n === 3 ? 1.15 : 0.9, 0.1], n === 3 ? 0.25 : 1)
  })
  k.box(white, [0, 16.9, -17.5], [15.2, 0.22, 4.6])
  k.box(navy, [0, 19.6, 8], [4.2, 4.6, 6.4], 0, -0.08)
  k.box(orange, [0, 20.3, 8], [4.28, 0.9, 6.46], 0, -0.08)
  k.rod([0, 17.6, -12], [0, 28.5, -11], 0.28, white)
  for (const [y, w] of [[22, 5.4], [25, 3.4]] as const) k.rod([-w / 2, y, -11.6], [w / 2, y, -11.6], 0.09, white)
  k.add(new SphereGeometry(1.15, 14, 10).translate(0, 19.3, -5), white)
  for (const side of [-1, 1]) {
    for (const z of [-4, 5, 14]) {
      const boat = new SphereGeometry(1, 14, 8)
      boat.scale(1.35, 1.25, 3.7)
      k.add(boat.translate(side * 7.9, 12.9, z), orange)
      for (const e of [-2.4, 2.4]) k.rod([side * 7.2, 15.2, z + e], [side * 8.2, 14, z + e], 0.12, white)
    }
    for (let z = -43; z < 44; z += 2.2) {
      const i = along.findIndex(([a]) => a > z), [a, w, , y] = along[i - 1]!, [b, v, , t] = along[i]!
      const f = (z - a) / (b - a)
      k.rod([side * (w + (v - w) * f) * 0.985, y + (t - y) * f, z], [side * (w + (v - w) * f) * 0.985, y + (t - y) * f + 1.1, z], 0.035, white, 5)
    }
  }
  for (const side of [-1, 1]) k.skin([along.map(([z, w, , y]) => [side * w * 0.985, y + 1.02, z] as XYZ), along.map(([z, w, , y]) => [side * w * 0.985, y + 1.12, z] as XYZ)], white)
  k.rod([2.5, 8, 33], [2.5, 15, 33], 0.3, white)
  k.rod([2.5, 15, 33], [-3.5, 18, 42], 0.2, white)
  k.rod([-2.2, 5.4, -42.6], [-7, -2, -55], 0.09, grey)
  // The gangway, where the inflatables come alongside.
  k.box(grey, [-8.1, 3.3, 12], [0.9, 0.12, 9.5], 0, 0.52)
  k.box(grey, [-8.2, 0.7, 17], [1.6, 0.14, 2.2])
  return k
}

/** The ship that brought everybody, at anchor. */
export class Ship implements Layer {
  readonly object: Mesh

  constructor({ ship: { x, z, yaw } }: PolarPlan, noise: Texture, light: Daylight, private readonly swell: SwellNodes) {
    this.object = ship().mesh(noise, light, 0.42, 0.35)
    this.object.position.set(x, 0, z)
    this.object.rotation.y = yaw
  }

  update(): void {
    this.object.position.y = this.swell.level.value
  }
}

/** What people have put here: the refuge and the flags beside the way. */
export class Station implements Layer {
  readonly object = new Group()

  constructor(plan: PolarPlan, ground: Ground, noise: Texture, light: Daylight) {
    const refuge = hut().mesh(noise, light, 0.72, 0.8)
    refuge.position.set(plan.hut.x, ground.heightAt(plan.hut.x, plan.hut.z) + 0.35, plan.hut.z)
    refuge.rotation.y = plan.hut.yaw
    const flags = new Kit()
    for (const [i, [x, z]] of plan.flags.entries()) {
      const y = ground.heightAt(x, z), lean = 0.05 * Math.sin(i * 5)
      flags.rod([x, y - 0.3, z], [x + lean, y + 1.5, z], 0.012, 0x23282b, 6)
      const cloth: XYZ[][] = [0, 1, 2, 3, 4].map((j) => [0, 1].map((k) => [x + lean + j * 0.085, y + 1.46 - k * 0.27 - j * 0.02, z + 0.03 * Math.sin(j * 1.7 + i + k)] as XYZ))
      flags.skin(cloth, 0xe2401f)
    }
    this.object.add(refuge, flags.mesh(noise, light, 0.8, 0.3))
  }
}
