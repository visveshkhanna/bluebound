import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshStandardNodeMaterial, Quaternion,
  SphereGeometry, Vector3, type Object3D, type Texture,
} from 'three/webgpu'
import { abs, attribute, dot, float, mix, normalize, normalWorldGeometry, positionWorld, sin, smoothstep, texture, vec2, vec3 } from 'three/tsl'
import type { Node } from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { PolarPlan } from '../../site/polar'
import { REFUGE, type Refuge } from '../../site/refuge'
import type { Ground } from '../ground'
import type { Frame, Layer } from '../stage'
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

  with(material: MeshStandardNodeMaterial): Mesh {
    const mesh = new Mesh(mergeGeometries(this.parts), material)
    mesh.castShadow = mesh.receiveShadow = true
    return mesh
  }

  mesh(noise: Texture, light: Daylight, rough: number, worn: number): Mesh {
    const m = new MeshStandardNodeMaterial({ side: DoubleSide, roughness: rough })
    const paint = attribute('paint', 'vec4') as unknown as Node<'vec4'>
    const p = positionWorld
    const weather = texture(noise, p.xz.add(p.y.mul(0.7)).mul(0.31)) as unknown as Node<'vec4'>
    m.colorNode = paint.rgb.mul(mix(float(1), weather.b.mul(0.5).add(0.72), float(worn)))
    m.emissiveNode = vec3(1, 0.68, 0.34).mul(paint.w).mul(smoothstep(0.1, 0.7, light.night)).mul(1.6) as never
    return this.with(m)
  }
}

/** Width, depth and height of the refuge, and how far its floor is above its foot. */
const HUT = { w: 5.4, d: 3.5, h: 2.25, up: 0.55 } as const
const DOOR = { x: REFUGE.door.x, half: REFUGE.door.half, high: 2.04 } as const
const PANES = [0.35, 1.65] as const
const PANE = { half: 0.38, low: 1.02, high: 1.68 } as const

/** The stretches of the front wall that are neither door nor window between two heights over the floor. */
function front(low: number, high: number): [number, number][] {
  const gaps: [number, number][] = []
  if (low < DOOR.high - 0.02) gaps.push([DOOR.x - DOOR.half, DOOR.x + DOOR.half])
  if (high > PANE.low + 0.02 && low < PANE.high - 0.02) for (const x of PANES) gaps.push([x - PANE.half, x + PANE.half])
  const out: [number, number][] = []
  let from = -HUT.w / 2
  for (const [a, b] of gaps) {
    out.push([from, a])
    from = b
  }
  return [...out, [from, HUT.w / 2]]
}

/** A refuge of painted boards on stilts, tied down against the wind, with its door towards the water. */
function hut(): Kit {
  const k = new Kit()
  const red = 0xb9441f, trim = 0xe9e4d6, snow = 0xe6eef5, dark = 0x1d2326, wood = 0x6d5a45
  const { w, d, h, up } = HUT
  for (const x of [-2.4, 0, 2.4]) for (const z of [-1.5, 1.5]) k.rod([x, -1.6, z], [x, up, z], 0.1, wood)
  k.box(wood, [0, up - 0.06, 0], [w + 0.16, 0.16, d + 0.16])
  const rows = 17
  for (let i = 0; i < rows; i++) {
    const tall = h / rows, y = i * tall
    for (const [a, b] of front(y, y + tall)) k.box(red, [(a + b) / 2, up + y + tall / 2, -d / 2], [b - a, tall - 0.012, 0.07])
    k.box(red, [0, up + y + tall / 2, d / 2], [w, tall - 0.012, 0.07])
    for (const s of [-1, 1]) k.box(red, [s * w / 2, up + y + tall / 2, 0], [0.07, tall - 0.012, d])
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
  // Frames of the door and the windows, in the wall that looks at the bay.
  const z = -d / 2 - 0.02
  for (const s of [-1, 1]) k.box(trim, [DOOR.x + s * (DOOR.half + 0.04), up + DOOR.high / 2, z], [0.09, DOOR.high + 0.1, 0.13])
  k.box(trim, [DOOR.x, up + DOOR.high + 0.05, z], [DOOR.half * 2 + 0.17, 0.1, 0.13])
  for (const x of PANES) {
    const y = up + (PANE.low + PANE.high) / 2, tall = PANE.high - PANE.low
    for (const s of [-1, 1]) {
      k.box(trim, [x + s * (PANE.half + 0.03), y, z], [0.09, tall + 0.15, 0.13])
      k.box(trim, [x, y + s * (tall / 2 + 0.03), z], [PANE.half * 2, 0.09, 0.13])
    }
    k.box(trim, [x, y, -d / 2], [0.035, tall, 0.04])
    k.box(trim, [x, y, -d / 2], [PANE.half * 2, 0.035, 0.04])
  }
  const { landing, steps, tread, rise } = REFUGE
  k.box(wood, [DOOR.x, up - 0.02, -d / 2 - landing / 2 - 0.05], [1.7, 0.1, landing])
  for (let i = 0; i < steps; i++) k.box(wood, [DOOR.x, up + 0.02 - (i + 0.5) * rise, -d / 2 - landing - (i + 0.5) * tread], [1.4, 0.05, tread])
  for (const s of [-1, 1]) {
    k.rod([DOOR.x + s * 0.82, -0.4, -d / 2 - landing], [DOOR.x + s * 0.82, up + 0.95, -d / 2 - landing], 0.03, wood, 6)
    k.rod([DOOR.x + s * 0.82, up + 0.93, -d / 2 - landing], [DOOR.x + s * 0.82, up + 0.93 - 5 * rise, -d / 2 - landing - 5 * tread], 0.024, wood, 6)
    k.rod([DOOR.x + s * 0.82, up + 0.93 - 5 * rise, -d / 2 - landing - 5 * tread], [DOOR.x + s * 0.82, up - 1.6, -d / 2 - landing - 5 * tread], 0.03, wood, 6)
    k.rod([DOOR.x + s * 0.82, up + 0.93, -d / 2 - landing], [DOOR.x + s * 0.82, up + 0.93, -d / 2], 0.024, wood, 6)
  }
  k.rod([-2.25, ridge - 0.6, 1.25], [-2.25, ridge + 0.75, 1.25], 0.085, 0x3a3f42)
  k.add(new CylinderGeometry(0.02, 0.17, 0.12, 10).translate(-2.25, ridge + 0.84, 1.25), 0x3a3f42)
  // Supplies under the windows, and wires to the rock.
  for (const [x, c] of [[2.0, 0x2f5d8a], [2.45, 0x2f5d8a], [1.5, 0xc9ab2c]] as const) k.box(c, [x, 0.15, -d / 2 - 0.45], [0.36, 0.5, 0.3])
  k.box(wood, [0.75, 0.12, -d / 2 - 0.5], [0.8, 0.45, 0.55])
  for (const x of [-1, 1]) for (const s of [-1, 1]) k.rod([x * w / 2, eaves, s * d / 2], [x * (w / 2 + 1.6), -0.6, s * (d / 2 + 1.3)], 0.012, 0x777d80, 5)
  k.rod([-w / 2 - 0.3, -0.5, 0.9], [-w / 2 - 0.3, ridge + 1.9, 0.9], 0.035, 0xc8ccce)
  k.box(0xd8442c, [-w / 2 - 0.3, ridge + 1.62, 1.28], [0.015, 0.44, 0.72])
  return k
}

/** Where the lamp hangs and the stove burns. */
const LAMP: XYZ = [0.25, HUT.up + 1.72, 0.1]
const FIRE: XYZ = [-2.0, HUT.up + 0.42, 1.0]

/** Inside: a stove with a kettle, a table, bunks, and wet things hung up to dry. */
function room(): Kit {
  const k = new Kit()
  const pine = 0xc9a673, board = 0xd9bd8d, iron = 0x24272a, tin = 0xa9b0b2, cream = 0xeee5cf
  const { w, d, h, up } = HUT
  const x1 = w / 2 - 0.05, z1 = d / 2 - 0.05, floor = up + 0.05
  for (let i = 0; i < 18; i++) k.box(i % 3 ? 0x8a6c49 : 0x7d6141, [-x1 + (i + 0.5) * (2 * x1 / 18), floor, 0], [2 * x1 / 18 - 0.006, 0.05, 2 * z1])
  k.box(cream, [0, up + h - 0.06, 0], [2 * x1, 0.03, 2 * z1])
  for (let i = -2; i <= 2; i++) k.box(pine, [i * 1.1, up + h - 0.11, 0], [0.07, 0.09, 2 * z1])
  const rows = 9
  for (let i = 0; i < rows; i++) {
    const tall = h / rows, y = i * tall, colour = i % 2 ? board : 0xd2b583
    for (const [a, b] of front(y, y + tall)) k.box(colour, [(a + b) / 2, up + y + tall / 2, -z1], [b - a, tall, 0.02])
    k.box(colour, [0, up + y + tall / 2, z1], [2 * x1, tall, 0.02])
    for (const s of [-1, 1]) k.box(colour, [s * x1, up + y + tall / 2, 0], [0.02, tall, 2 * z1])
  }
  // Two bunks, one over the other.
  for (const [y, bag, flap] of [[0.42, 0x2c4f7c, 0xd9a441], [1.32, 0xa63a28, 0x38658f]] as const) {
    k.box(pine, [2.2, up + y, 0], [0.86, 0.07, 3.3])
    k.box(pine, [1.77, up + y + 0.08, 0], [0.04, 0.16, 3.3])
    k.box(0x8e8a80, [2.2, up + y + 0.09, 0], [0.8, 0.11, 3.2])
    k.add(new CylinderGeometry(0.3, 0.27, 2, 14).scale(1, 1, 0.42).rotateX(Math.PI / 2).translate(2.2, up + y + 0.2, 0.25), bag)
    k.box(flap, [2.2, up + y + 0.3, -0.72], [0.5, 0.05, 0.22])
    k.add(new SphereGeometry(0.2, 12, 8).scale(1.3, 0.5, 0.9).translate(2.2, up + y + 0.22, -1.25), cream)
  }
  for (const z of [-1.62, 1.62]) k.rod([1.8, up, z], [1.8, up + 1.75, z], 0.04, pine, 6)
  for (let i = 0; i < 4; i++) k.rod([1.74, up + 0.3 + i * 0.27, -0.2], [1.74, up + 0.3 + i * 0.27, 0.2], 0.016, pine, 6)
  // The table: a flask, mugs, a book of names and somebody's cards.
  k.box(0xa98457, [0.17, up + 0.74, 1.35], [1.8, 0.05, 0.64])
  for (const x of [-0.66, 1.0]) for (const z of [1.1, 1.62]) k.rod([x, up, z], [x, up + 0.73, z], 0.028, pine, 6)
  k.box(pine, [0.17, up + 0.42, 0.82], [1.5, 0.05, 0.26])
  for (const x of [-0.45, 0.8]) k.box(pine, [x, up + 0.22, 0.82], [0.05, 0.4, 0.22])
  k.add(new CylinderGeometry(0.045, 0.05, 0.27, 14).translate(-0.35, up + 0.9, 1.45), 0x1e6a4a)
  k.add(new CylinderGeometry(0.036, 0.04, 0.05, 14).translate(-0.35, up + 1.06, 1.45), tin)
  for (const [x, z, c] of [[-0.1, 1.3, 0xd8442c], [0.12, 1.48, 0xf0ead8], [0.62, 1.28, 0x2c6ea3]] as const) {
    k.add(new CylinderGeometry(0.042, 0.038, 0.09, 14, 1, true).translate(x, up + 0.81, z), c)
    k.add(new CylinderGeometry(0.038, 0.038, 0.01, 14).translate(x, up + 0.84, z), 0x5b2c12)
  }
  k.box(0x6b2420, [0.4, up + 0.775, 1.42], [0.2, 0.025, 0.27])
  for (let i = 0; i < 5; i++) k.box(cream, [0.78 + i * 0.03, up + 0.768 + i * 0.001, 1.5 - i * 0.02], [0.06, 0.002, 0.09])
  // The stove, its pipe, a kettle and dry wood.
  k.box(iron, [-2.24, up + 0.5, 1.3], [0.62, 0.62, 0.6])
  for (const x of [-2.48, -2.0]) for (const z of [1.06, 1.54]) k.rod([x, up, z], [x, up + 0.2, z], 0.025, iron, 6)
  k.box(0x8c2f10, [-2.2, up + 0.47, 0.995], [0.32, 0.24, 0.012], 0.4)
  for (let i = -1; i <= 1; i++) k.box(iron, [-2.2 + i * 0.1, up + 0.47, 0.985], [0.014, 0.26, 0.012])
  k.rod([-2.25, up + 0.8, 1.25], [-2.25, up + h, 1.25], 0.07, iron, 12)
  k.add(new SphereGeometry(0.13, 16, 10).scale(1, 0.75, 1).translate(-2.1, up + 0.9, 1.42), tin)
  k.rod([-2.2, up + 1.02, 1.42], [-2.0, up + 1.02, 1.42], 0.01, iron, 6)
  k.rod([-2.02, up + 0.9, 1.36], [-1.9, up + 0.98, 1.3], 0.016, tin, 6)
  for (let i = 0; i < 7; i++) k.rod([-1.72 + (i % 3) * 0.1, up + 0.08 + Math.floor(i / 3) * 0.1, 1.25], [-1.72 + (i % 3) * 0.1, up + 0.08 + Math.floor(i / 3) * 0.1, 1.65], 0.048, 0x8a6542, 7)
  // Shelves of tins over the table, a chart of the bay, and jackets on their pegs.
  for (const y of [1.45, 1.8]) {
    k.box(pine, [0.55, up + y, 1.57], [1.5, 0.03, 0.2])
    for (let i = 0; i < 11; i++) k.add(new CylinderGeometry(0.042, 0.042, 0.1 + 0.04 * (i % 3), 10).translate(-0.1 + i * 0.13, up + y + 0.065 + 0.02 * (i % 3), 1.57), [0xb23a2a, 0xd9b23c, 0x3b7a57, 0xc9ced0, 0x2f5d8a][(i * 3 + Math.round(y * 10)) % 5]!)
  }
  k.box(0xe7efe9, [-0.9, up + 1.55, 1.685], [0.7, 0.5, 0.008])
  k.box(0x9fc4cf, [-0.95, up + 1.52, 1.679], [0.42, 0.3, 0.008])
  k.box(pine, [-2.63, up + 1.72, -0.35], [0.03, 0.08, 1.5])
  for (const [z, c] of [[-0.9, 0xe0662a], [-0.45, 0xd9b23c], [0.05, 0x2f5d8a]] as const) {
    k.add(new CylinderGeometry(0.1, 0.21, 0.72, 12).scale(0.55, 1, 1).translate(-2.55, up + 1.32, z), c)
    k.add(new SphereGeometry(0.1, 10, 7).translate(-2.55, up + 1.68, z), c)
  }
  for (const z of [-0.9, -0.5, -0.1]) for (const s of [0, 0.13]) k.add(new CylinderGeometry(0.05, 0.055, 0.28, 10).translate(-2.5, up + 0.22, z + s), 0x2d3336)
  // The lamp.
  const [lx, ly, lz] = LAMP
  k.rod([lx, ly + 0.2, lz], [lx, up + h, lz], 0.006, iron, 5)
  k.add(new CylinderGeometry(0.05, 0.16, 0.1, 16, 1, true).translate(lx, ly + 0.13, lz), iron)
  k.add(new SphereGeometry(0.055, 14, 10).scale(1, 1.3, 1).translate(lx, ly, lz), 0xfff0cf, 3)
  return k
}

/** What lamp and stove light is lit here, as their light would be lost among that of the day. */
function warmMaterial(noise: Texture, light: Daylight, time: Node<'float'>, at: Object3D): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial({ side: DoubleSide, roughness: 0.8 })
  const paint = attribute('paint', 'vec4') as unknown as Node<'vec4'>
  const p = positionWorld
  const grain = texture(noise, p.xz.mul(vec2(1.1, 0.23)).add(p.y.mul(vec2(0.9, 1.4)))) as unknown as Node<'vec4'>
  const colour = paint.rgb.mul(grain.b.mul(0.55).add(0.7)).toVar()
  m.colorNode = colour
  // The sky reaches in only through the door and the panes.
  m.aoNode = float(0.3)
  at.updateMatrixWorld()
  const from = ([x, y, z]: XYZ, power: number, reach: number) => {
    const to = vec3(...at.localToWorld(new Vector3(x, y, z)).toArray()).sub(p).toVar()
    const far = dot(to, to).add(reach).toVar()
    return abs(dot(normalize(to), normalWorldGeometry)).mul(0.7).add(0.3).mul(power).div(far)
  }
  const flicker = sin(time.mul(7.3)).mul(sin(time.mul(4.1).add(1))).mul(0.12).add(0.9)
  const warm = vec3(1, 0.74, 0.43).mul(from(LAMP, 1.5, 0.35)).add(vec3(1, 0.4, 0.13).mul(from(FIRE, 0.34, 0.15)).mul(flicker))
  m.emissiveNode = colour.mul(warm).add(mix(vec3(1, 0.3, 0.05), vec3(1, 0.68, 0.34), smoothstep(0.5, 2, paint.w)).mul(paint.w.mul(1.1))).mul(mix(float(1), float(0.75), light.night)) as never
  return m
}

/** The leaf of the door, hung at its edge. */
function leaf(): Kit {
  const k = new Kit()
  const wide = DOOR.half * 2 - 0.02
  k.box(0x2d4a58, [wide / 2, DOOR.high / 2, 0], [wide, DOOR.high - 0.03, 0.05])
  for (const y of [0.35, 1.0, 1.68]) k.box(0x38596a, [wide / 2, y, -0.03], [wide - 0.1, 0.1, 0.02])
  for (const z of [-0.06, 0.06]) k.box(0xd8c27a, [wide - 0.1, 0.98, z], [0.05, 0.14, 0.05])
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

/** The door of the refuge. Whoever comes up to it finds it opening. */
export class Door implements Layer {
  readonly object: Mesh
  /** From 0 shut to 1 wide open. */
  open = 0
  private readonly at: [number, number]
  /** Called as it begins to open, and as it falls shut. */
  onMove?: (opens: boolean) => void
  private wanted = false

  constructor({ hut: { yaw } }: PolarPlan, private readonly refuge: Refuge, noise: Texture, light: Daylight, private readonly turn = yaw) {
    this.object = leaf().mesh(noise, light, 0.6, 0.6)
    const [x, z] = refuge.world(DOOR.x - DOOR.half + 0.01, -HUT.d / 2)
    this.object.position.set(x, refuge.floor - 0.03, z)
    this.at = refuge.world(DOOR.x, -HUT.d / 2)
  }

  update({ focus, dt }: Frame): void {
    const near = Math.hypot(focus.x - this.at[0], focus.z - this.at[1]) < 1.9 && Math.abs(focus.y - this.refuge.floor) < 2.6
    if (near !== this.wanted && dt) this.onMove?.(near)
    if (dt) this.wanted = near
    this.open += (Number(this.wanted) - this.open) * (1 - Math.exp(-dt * (this.wanted ? 5 : 2.6)))
    // Inwards, as the snow lies against it outside.
    this.object.rotation.y = this.turn - this.open * 1.75
  }
}

/** What people have put here: the refuge and the flags beside the way. */
export class Station implements Layer {
  readonly object = new Group()

  constructor(plan: PolarPlan, ground: Ground, noise: Texture, light: Daylight, time: Node<'float'>) {
    const refuge = hut().mesh(noise, light, 0.72, 0.8)
    refuge.position.set(plan.hut.x, ground.site.refuge!.base + 0.35, plan.hut.z)
    refuge.rotation.y = plan.hut.yaw
    refuge.add(room().with(warmMaterial(noise, light, time, refuge)))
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
