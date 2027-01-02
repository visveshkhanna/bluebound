import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardNodeMaterial,
  Object3D,
  Quaternion,
  TorusGeometry,
  Vector3,
  type Node,
} from 'three/webgpu'
import {
  abs, attribute, cameraViewMatrix, cross, dot, faceDirection, float, Fn, fract, max, mix, modelWorldMatrix, mx_noise_float, normalize,
  positionGeometry, pow, sin, smoothstep, step, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { HULLS, type Craft, type CraftKind } from '../sim/craft'
import { PADDLE, type Held } from './character/crew'
import type { Frame, Layer } from './stage'
import type { Daylight } from './water/sun'

const { PI, sqrt, hypot } = Math
const Y = new Vector3(0, 1, 0)
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))
const ramp = (from: number, to: number, v: number) => {
  const t = clamp((v - from) / (to - from))
  return t * t * (3 - 2 * t)
}

/** The colours of each: the middle of the hull, its ends, and the blades or the top of the sail. */
const LOOKS: Record<CraftKind, readonly (readonly [number, number, number])[]> = {
  kayak: [[0xf2b21c, 0xd8481a, 0xe8541e], [0x2f9fae, 0x0f4f7a, 0xf0f0ea], [0xb7cf3a, 0x2f8a4c, 0x20262b], [0xd23a2a, 0x8e1c20, 0xf3c02c]],
  paddleboard: [[0xf1ede2, 0x1d8a94, 0x14636e], [0xf3eee4, 0xd9642c, 0xe06a2e], [0xe7efe9, 0x35618f, 0x274a70], [0xf6efd8, 0xb23b4a, 0x20262b]],
  sail: [[0xf3f2ec, 0x1b4f78, 0xc8402e], [0xf3f2ec, 0xa82f2c, 0x1b4f78]],
}

/** Joins rings of as many points each into a skin. `at` gives point `j` of ring `i`. */
function loft(rings: number, round: number, at: (i: number, j: number) => readonly [number, number, number], closed = true): BufferGeometry {
  const points = new Float32Array(rings * round * 3)
  for (let i = 0; i < rings; i++) for (let j = 0; j < round; j++) points.set(at(i, j), (i * round + j) * 3)
  const index: number[] = []
  const last = closed ? round : round - 1
  for (let i = 0; i < rings - 1; i++)
    for (let j = 0; j < last; j++) {
      const a = i * round + j, b = i * round + ((j + 1) % round)
      index.push(a, b, a + round, b, b + round, a + round)
    }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(points, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

/** Small parts of one material, joined into one mesh with a colour and a roughness for each. */
class Parts {
  private readonly list: BufferGeometry[] = []

  add(geometry: BufferGeometry, tint: number, rough = 0.6, metal = 0): this {
    const g = geometry.index ? geometry.toNonIndexed() : geometry
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name)
    const count = g.getAttribute('position').count
    const c = new Color(tint)
    const colours = new Float32Array(count * 3), finish = new Float32Array(count * 2)
    for (let i = 0; i < count; i++) {
      c.toArray(colours, i * 3)
      finish[i * 2] = rough
      finish[i * 2 + 1] = metal
    }
    g.setAttribute('color', new Float32BufferAttribute(colours, 3))
    g.setAttribute('finish', new Float32BufferAttribute(finish, 2))
    this.list.push(g)
    return this
  }

  rod(a: readonly [number, number, number], b: readonly [number, number, number], radius: number, tint: number, rough = 0.5, metal = 0, end = radius): this {
    const from = new Vector3(...a), to = new Vector3(...b)
    const way = to.clone().sub(from)
    const g = new CylinderGeometry(end, radius, way.length(), 10)
    g.applyQuaternion(new Quaternion().setFromUnitVectors(Y, way.clone().normalize()))
    return this.add(g.translate(...from.lerp(to, 0.5).toArray()), tint, rough, metal)
  }

  box(centre: readonly [number, number, number], size: readonly [number, number, number], tint: number, rough = 0.7, tilt = 0): this {
    return this.add(new BoxGeometry(...size).rotateX(tilt).translate(...centre), tint, rough)
  }

  merge(): BufferGeometry {
    return mergeGeometries(this.list)
  }
}

/** Depth of a hollow with soft edges, 0 to 1. */
const well = (x: number, z: number, cx: number, cz: number, wide: number, long: number, soft = 0.05) =>
  ramp(1, 1 - soft / wide, Math.abs(x - cx) / wide) * ramp(1, 1 - soft / long, Math.abs(z - cz) / long)

const KAYAK = {
  half(z: number): number {
    const s = Math.min(1, Math.abs(z) / 1.95)
    return Math.max(0.012, 0.38 * (1 - s ** 2.35) ** 0.8)
  },
  /** Height of the deck over the waterline. */
  deck(x: number, z: number): number {
    const s = z / 1.95
    const sheer = 0.155 + (s < 0 ? 0.19 : 0.13) * Math.abs(s) ** 2.8
    const seat = HULLS.kayak.seat.z
    let y = sheer
    y -= 0.085 * well(x, z, 0, seat + 0.03, 0.235, 0.27, 0.08)
    for (const side of [-1, 1]) y -= 0.12 * well(x, z, side * 0.155, seat - 0.67, 0.095, 0.31, 0.04)
    y -= 0.085 * well(x, z, 0, 1.15, Math.max(0.02, 0.19 * ramp(1.9, 1.2, z)), 0.33, 0.04)
    return y
  },
}

function kayakHull(): BufferGeometry {
  const rows = 150, under = 15, over = 65
  return loft(rows, under + over, (i, j) => {
    const z = -1.95 * Math.cos((PI * i) / (rows - 1))
    const s = Math.abs(z) / 1.95
    const w = KAYAK.half(z)
    const beam = 0.055 + 0.2 * s ** 3
    const keel = -0.11 + (z < 0 ? 0.3 : 0.24) * s ** 4
    if (j < under) {
      const x = (j / (under - 1)) * 2 - 1
      // Three shallow keels, which make it track.
      const ridge = 0.016 * (Math.exp(-((x / 0.12) ** 2)) + Math.exp(-(((Math.abs(x) - 0.62) / 0.14) ** 2))) * (1 - s ** 4)
      return [x * w, keel + (beam - keel) * Math.abs(x) ** 3 - ridge, z]
    }
    const x = 1 - ((j - under + 0.5) / over) * 2
    const edge = sqrt(1 - Math.abs(x) ** 9)
    return [x * w * (0.97 + 0.03 * edge), beam + (KAYAK.deck(x * w, z) - beam) * edge + 0.012 * (1 - x * x), z]
  })
}

function kayakParts(): BufferGeometry {
  const p = new Parts()
  const black = 0x1b1f22, grey = 0x3a4044
  const z = HULLS.kayak.seat.z
  const floor = KAYAK.deck(0, z)
  // A padded seat with a back that is held up by straps.
  p.box([0, floor + 0.022, z + 0.03], [0.37, 0.028, 0.36], black, 0.9)
  p.add(loft(9, 15, (i, j) => {
    const v = i / 8, a = (j / 14) * 2 - 1
    return [a * 0.2 * (1 - 0.12 * v), floor + 0.05 + 0.34 * v - 0.03 * a * a * v, z + 0.25 + 0.05 * v - 0.07 * a * a]
  }, false), black, 0.9)
  p.add(loft(9, 15, (i, j) => {
    const v = i / 8, a = 1 - (j / 14) * 2
    return [a * 0.2 * (1 - 0.12 * v), floor + 0.05 + 0.34 * v - 0.03 * a * a * v, z + 0.285 + 0.05 * v - 0.07 * a * a]
  }, false), grey, 0.9)
  for (const side of [-1, 1]) {
    p.rod([side * 0.18, floor + 0.3, z + 0.22], [side * 0.31, 0.175, z - 0.22], 0.006, grey)
    p.rod([side * 0.17, floor + 0.3, z + 0.28], [side * 0.27, 0.18, z + 0.58], 0.005, grey)
    // Foot rests moulded as ribs, and the drain holes.
    for (let i = 0; i < 4; i++) p.box([side * 0.155, KAYAK.deck(side * 0.155, z - 0.88 + i * 0.11) + 0.012, z - 0.88 + i * 0.11], [0.13, 0.02, 0.022], grey, 0.8, 0.5)
    p.add(new CylinderGeometry(0.014, 0.014, 0.004, 14).translate(side * 0.155, KAYAK.deck(side * 0.155, z - 0.5) + 0.016, z - 0.5), 0x0a0c0d, 1)
    p.add(new CylinderGeometry(0.014, 0.014, 0.004, 14).translate(side * 0.09, KAYAK.deck(side * 0.09, 1.3) + 0.014, 1.3), 0x0a0c0d, 1)
    for (const k of [0, 1, 2]) p.add(new CylinderGeometry(0.011, 0.013, 0.016, 10).translate(side * 0.215, 0.19, 0.86 + k * 0.27), black, 0.5)
    // Handles at the sides.
    p.rod([side * 0.365, 0.14, -0.02], [side * 0.365, 0.14, 0.17], 0.01, black)
  }
  // Elastic cord over the well behind the seat.
  for (const k of [0, 1]) for (const side of [-1, 1]) p.rod([side * 0.215, 0.2, 0.86 + k * 0.27], [-side * 0.215, 0.2, 1.13 + k * 0.27], 0.0045, 0x101214)
  for (const k of [0, 2]) p.rod([-0.215, 0.2, 0.86 + k * 0.27], [0.215, 0.2, 0.86 + k * 0.27], 0.0045, 0x101214)
  // A round hatch on the foredeck.
  const hatch = KAYAK.deck(0, -0.95) + 0.02
  p.add(new CylinderGeometry(0.108, 0.115, 0.022, 32).translate(0, hatch, -0.95), black, 0.55)
  p.add(new TorusGeometry(0.082, 0.006, 6, 32).rotateX(PI / 2).translate(0, hatch + 0.012, -0.95), grey, 0.6)
  p.box([0, hatch + 0.016, -0.95], [0.12, 0.012, 0.02], grey)
  for (const end of [-1, 1]) {
    const e = end * 1.87
    const y = KAYAK.deck(0, e) + 0.01
    p.rod([0, y, e - end * 0.06], [0, y + 0.05, e], 0.004, 0x101214)
    p.rod([-0.05, y + 0.055, e], [0.05, y + 0.055, e], 0.011, black, 0.45)
  }
  return p.merge()
}

const SUP = {
  half(z: number): number {
    const s = Math.min(1, Math.abs(z) / 1.6)
    const narrow = z < 0 ? (1 - s ** 2.5) ** 0.62 : 0.42 + 0.58 * (1 - s ** 3) ** 0.8
    return Math.max(0.01, 0.4 * narrow * sqrt(1 - s ** 40))
  },
  top: (z: number) => 0.065 + (z < 0 ? 0.17 * Math.abs(z / 1.6) ** 3 : 0.035 * (z / 1.6) ** 3),
}

function supHull(): BufferGeometry {
  const rows = 72, across = 17, round = across * 2
  return loft(rows, round, (i, j) => {
    const z = -1.6 * Math.cos((PI * i) / (rows - 1))
    const w = SUP.half(z)
    const below = j < across
    const k = (below ? j : round - 1 - j) / (across - 1)
    const x = -Math.cos(PI * k)
    const edge = sqrt(Math.max(0, 1 - Math.abs(x) ** 5))
    const thick = 0.118 * (1 - 0.5 * Math.abs(z / 1.6) ** 4)
    const top = SUP.top(z)
    return [x * w, below ? top - thick * (0.5 + 0.5 * edge) : top - thick * 0.5 * (1 - edge) + 0.006 * (1 - x * x), z]
  })
}

function supParts(): BufferGeometry {
  const p = new Parts()
  const black = 0x1b1f22
  p.box([0, SUP.top(0) + 0.012, 0], [0.13, 0.016, 0.035], black)
  for (const z of [-1.15, -0.8]) for (const side of [-1, 1]) p.add(new TorusGeometry(0.014, 0.004, 6, 14).translate(side * 0.21, SUP.top(z) + 0.01, z), 0x9aa0a2, 0.3, 0.9)
  for (const side of [-1, 1]) {
    p.rod([side * 0.21, SUP.top(-1.15) + 0.018, -1.15], [-side * 0.21, SUP.top(-0.8) + 0.018, -0.8], 0.0045, black)
    p.rod([side * 0.21, SUP.top(-1.15) + 0.018, -1.15], [side * 0.21, SUP.top(-0.8) + 0.018, -0.8], 0.0045, black)
  }
  p.add(new CylinderGeometry(0.016, 0.016, 0.008, 14).translate(0, SUP.top(1.45) + 0.008, 1.45), black)
  // One deep fin.
  p.add(loft(8, 4, (i, j) => {
    const t = i / 7
    const lead = 1.05 + 0.16 * t ** 1.4, trail = 1.24 + 0.13 * t ** 2
    const at = [[0, lead], [0.007 * (1 - 0.7 * t), (lead + trail) / 2], [0, trail], [-0.007 * (1 - 0.7 * t), (lead + trail) / 2]][j]!
    return [at[0]!, -0.045 - 0.21 * t, at[1]!]
  }), black, 0.4)
  return p.merge()
}

/** Shape of the dinghy by how far back from the stem, 0 to 1. */
const DINGHY = {
  long: HULLS.sail.length,
  half: (t: number) => Math.max(0.014, 0.71 * Math.sin((Math.min(1, t * 1.32) * PI) / 2) ** 0.82 * (1 - 0.13 * ramp(0.6, 1, t))),
  sheer: (t: number) => 0.33 + 0.17 * (1 - t) ** 2,
  keel: (t: number) => -0.14 + 0.52 * (1 - t) ** 5 + 0.06 * ramp(0.65, 1, t),
}
/** Where the cockpit begins behind the stem, and how high its floor lies. */
const WELL = 0.33
const FLOOR = 0.075

function dinghyHull(): BufferGeometry {
  const { long, half, sheer, keel } = DINGHY
  const stations: [number, boolean][] = []
  for (let i = 0; i <= 26; i++) stations.push([(i / 26) ** 1.25 * WELL, false])
  for (let i = 0; i <= 36; i++) stations.push([WELL + 0.002 + ((0.998 - WELL) * i) / 36, true])
  const under = 21
  // From the right gunwale over the side deck and down to the floor.
  const inner = 12
  const round = under + 2 * inner
  const g = loft(stations.length, round, (i, j) => {
    const [t, open] = stations[i]!
    const z = (t - 0.5) * long
    const w = half(t), top = sheer(t), low = keel(t)
    if (j < under) {
      const x = (j / (under - 1)) * 2 - 1
      const a = Math.abs(x)
      // Sharp at the stem, flat under the stern, with a turn of the bilge between.
      const flat = ramp(0.05, 0.6, t)
      const y = (1 - flat) * a ** 1.25 + flat * (0.16 * a + 0.84 * a ** 5)
      return [x * w, low + (top - 0.02 - low) * y, z]
    }
    const side = j < under + inner ? 1 : -1
    const k = side > 0 ? j - under : round - 1 - j
    const deck = Math.min(0.235, w * 0.42)
    const floor = open ? FLOOR : top + 0.035
    const wall = Math.max(0, w - deck)
    const rows: readonly (readonly [number, number])[] = [
      [w + 0.014, top - 0.005], [w + 0.012, top + 0.02], [w - 0.012, top + 0.026], [w - 0.035, top + 0.014],
      [w - deck * 0.6, top + 0.022], [w - deck * 0.2 - deck * 0.7, top + 0.02],
      [wall, open ? top + 0.008 : top + 0.024], [wall - 0.008, open ? top - 0.03 : top + 0.027], [wall - 0.03, open ? floor + 0.05 : floor],
      [Math.max(0, wall - 0.07), floor], [wall * 0.5, floor], [0.001, floor + (open ? 0.006 : 0.004)],
    ]
    const [x, y] = rows[k]!
    return [side * Math.max(0, x), y, z]
  })
  return g
}

function dinghyParts(): BufferGeometry {
  const { half, sheer, keel, long } = DINGHY
  const p = new Parts()
  const white = 0xe9e8e1, black = 0x1a1d20, steel = 0xb9bfc2, wood = 0x8a5a31
  // The transom, closed up to the floor and open above it.
  const w = half(1), low = keel(1)
  const back = new BufferGeometry()
  const points: number[] = []
  const at = (k: number): [number, number, number] => {
    const x = k * 2 - 1
    return [x * w, low + (sheer(1) - 0.02 - low) * (0.16 * Math.abs(x) + 0.84 * Math.abs(x) ** 5), long / 2 - 0.004]
  }
  for (let i = 0; i < 20; i++) {
    const a = at(i / 20), b = at((i + 1) / 20)
    const up = (q: [number, number, number]): [number, number, number] => [q[0], Math.max(q[1], Math.abs(q[0]) > w - 0.24 ? sheer(1) : FLOOR + 0.02), q[2]]
    points.push(...a, ...b, ...up(b), ...a, ...up(b), ...up(a))
  }
  back.setAttribute('position', new Float32BufferAttribute(points, 3))
  back.computeVertexNormals()
  p.add(back, white, 0.3)
  // Wooden rubbing strake along the gunwale.
  for (const side of [-1, 1])
    for (let i = 0; i < 20; i++) {
      const z = (t: number) => (t - 0.5) * long
      const a = 0.02 + (i / 20) * 0.98, b = 0.02 + ((i + 1) / 20) * 0.98
      p.rod([side * (half(a) + 0.014), sheer(a), z(a)], [side * (half(b) + 0.014), sheer(b), z(b)], 0.017, wood, 0.5)
    }
  // Mast step, daggerboard case, hiking strap, sheet block and grip strips.
  p.add(new CylinderGeometry(0.055, 0.07, 0.07, 20).translate(0, sheer(0.3) + 0.05, MAST), black, 0.5)
  p.box([0, 0.2, -0.16], [0.085, 0.26, 0.42], white, 0.35)
  p.box([0, 0.335, -0.16], [0.11, 0.018, 0.46], wood, 0.5)
  p.box([0, 0.165, 0.86], [0.055, 0.008, 1.15], black, 0.9)
  for (const z of [0.3, 1.42]) p.box([0, 0.13, z], [0.05, 0.09, 0.02], black)
  p.add(new CylinderGeometry(0.03, 0.03, 0.022, 16).rotateZ(PI / 2).translate(...BLOCK), black, 0.4)
  p.rod([BLOCK[0], 0.08, BLOCK[2]], [BLOCK[0], BLOCK[1] - 0.02, BLOCK[2]], 0.012, steel, 0.25, 1)
  for (let i = 0; i < 9; i++) for (const side of [-1, 1]) p.box([side * (half(0.62 + i * 0.03) - 0.12), sheer(0.62 + i * 0.03) + 0.024, (0.12 + i * 0.03) * long], [0.15, 0.004, 0.05], 0x6c7478, 0.95)
  for (const y of [0.02, 0.24]) p.box([0, y, long / 2 + 0.018], [0.05, 0.03, 0.05], steel, 0.3)
  p.add(new TorusGeometry(0.025, 0.006, 8, 16).translate(0, sheer(0) + 0.05, -long / 2 + 0.1), steel, 0.25, 1)
  return p.merge()
}

/** Metres behind the middle at which the mast stands, where the boom begins, and the block on the floor. */
const MAST = -0.86
const BOOM = 1.02
const BLOCK = [0, 0.19, 0.5] as const
const SAIL = { tall: 4.85, foot: 2.55, boom: 2.72 }

function spars(): BufferGeometry {
  return new Parts()
    .rod([0, 0.36, 0], [0, 3.2, 0], 0.031, 0xc9ced0, 0.35, 0.85, 0.029)
    .rod([0, 3.2, 0], [0, BOOM + SAIL.tall + 0.08, 0], 0.027, 0xc9ced0, 0.35, 0.85, 0.013)
    .merge()
}

function boom(): BufferGeometry {
  return new Parts()
    .rod([0, BOOM, 0.03], [0, BOOM, SAIL.boom], 0.024, 0xc9ced0, 0.35, 0.85)
    .rod([0, BOOM - 0.55, 0.05], [0, BOOM, 0.72], 0.006, 0x22272b)
    .add(new CylinderGeometry(0.026, 0.026, 0.02, 14).rotateZ(PI / 2).translate(0, BOOM - 0.05, 1.42), 0x1a1d20, 0.4)
    .add(new CylinderGeometry(0.03, 0.03, 0.05, 14).rotateX(PI / 2).translate(0, BOOM, SAIL.boom), 0x1a1d20, 0.5)
    .merge()
}

/** Rudder and tiller, about the line that they turn on. */
function rudder(): BufferGeometry {
  return new Parts()
    .add(loft(9, 6, (i, j) => {
      const t = i / 8
      const wide = 0.25 - 0.07 * t ** 2
      const lead = 0.02 + 0.05 * t
      const at = [[0, 0], [0.013, 0.25], [0.009, 0.65], [0, 1], [-0.009, 0.65], [-0.013, 0.25]][j]!
      return [at[0]! * (1 - 0.4 * t), 0.2 - 0.98 * t, lead + at[1]! * wide]
    }), 0xe9e8e1, 0.3)
    .box([0, 0.33, 0.1], [0.05, 0.3, 0.2], 0x1a1d20, 0.5)
    .rod([0, 0.45, 0.1], [0, 0.49, -TILLER], 0.016, 0x8a5a31, 0.45)
    .merge()
}
const TILLER = 0.86

const board = () =>
  new Parts().add(loft(7, 6, (i, j) => {
    const t = i / 6
    const at = [[0, 0], [0.014, 0.28], [0.01, 0.68], [0, 1], [-0.01, 0.68], [-0.014, 0.28]][j]!
    return [at[0]!, 0.42 - 1.4 * t, -0.3 + at[1]! * (0.28 - 0.05 * t ** 3) + 0.03 * t]
  }), 0xe9e8e1, 0.3).merge()

function vane(): BufferGeometry {
  return new Parts()
    .rod([0, 0, -0.16], [0, 0, 0.2], 0.003, 0x1a1d20)
    .box([0, 0.0, 0.17], [0.003, 0.07, 0.09], 0xd8302a, 0.6)
    .rod([0, -0.1, 0], [0, 0.01, 0], 0.003, 0x1a1d20)
    .merge()
}

/** One blade: a spoon of this length and width that starts at the origin and points along +x. */
function blade(long: number, wide: number, tint: number, drop = 0.06): [BufferGeometry, number, number] {
  const rows = 12, across = 9
  const shape = (i: number, j: number, off: number): readonly [number, number, number] => {
    const t = i / (rows - 1), a = (j / (across - 1)) * 2 - 1
    const w = (wide / 2) * (0.16 + 0.84 * Math.sin((Math.min(1, t * 1.45) * PI) / 2)) * (1 - ramp(0.84, 1, t) * 0.36) * (t === 1 ? 0.86 : 1)
    return [t * long, a * w - 0.02 * t * t, 0.014 * a * a - drop * t * t + off * (1 - 0.8 * a * a)]
  }
  const front = loft(rows, across, (i, j) => shape(i, j, 0.0035), false)
  const back = loft(rows, across, (i, j) => shape(i, across - 1 - j, -0.0035), false)
  return [mergeGeometries([front, back]), tint, 0.35]
}

function kayakPaddle(tint: number): BufferGeometry {
  const p = new Parts()
  const half = PADDLE.kayak / 2, long = 0.46
  p.rod([-half + long - 0.05, 0, 0], [half - long + 0.05, 0, 0], 0.0152, 0x22272b, 0.35)
  for (const side of [1, -1]) {
    const [g, colour, rough] = blade(long, 0.175, tint, -0.035)
    p.add(g.translate(half - long, 0, 0).applyMatrix4(new Matrix4().makeRotationZ(side < 0 ? PI : 0)), colour, rough)
    p.add(new TorusGeometry(0.02, 0.006, 6, 14).rotateY(PI / 2).translate(side * 0.52, 0, 0), 0x101214, 0.8)
  }
  return p.merge()
}

/** The handle is at the origin and the blade hangs below it. */
function supPaddle(tint: number): BufferGeometry {
  const p = new Parts()
  const long = PADDLE.paddleboard, scoop = 0.43
  p.rod([0, -0.01, 0], [0, -long + scoop - 0.04, 0], 0.0146, 0x22272b, 0.35)
  p.rod([-0.055, 0.008, 0], [0.055, 0.008, 0], 0.0165, 0x15181a, 0.7)
  const [g, colour, rough] = blade(scoop, 0.215, tint, 0.075)
  p.add(g.applyMatrix4(new Matrix4().makeRotationZ(-PI / 2)).translate(0, -long + scoop, 0), colour, rough)
  return p.merge()
}

/** A grid from luff to leech and foot to head, kept in `position` as those two shares. */
function cloth(): BufferGeometry {
  const wide = 26, tall = 44
  const at = new Float32Array((wide + 1) * (tall + 1) * 3)
  const index: number[] = []
  for (let j = 0; j <= tall; j++) for (let i = 0; i <= wide; i++) at.set([i / wide, j / tall, 0], (j * (wide + 1) + i) * 3)
  for (let j = 0; j < tall; j++)
    for (let i = 0; i < wide; i++) {
      const a = j * (wide + 1) + i
      index.push(a, a + 1, a + wide + 1, a + 1, a + wide + 2, a + wide + 1)
    }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(at, 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(at.length).fill(1), 3))
  g.setIndex(index)
  return g
}

/** A number that each object keeps for itself in `userData`, for materials that several share. */
const own = (key: string) =>
  uniform(0).onObjectUpdate(({ object }: { object?: Object3D | null }) => (object?.userData[key] as number | undefined) ?? 0)

/** Turns wet plastic dark and glossy. */
function soaked(m: MeshStandardNodeMaterial, tint: Node<'vec3'>, rough: Node<'float'>): MeshStandardNodeMaterial {
  const wet = own('wet').mul(mx_noise_float(positionGeometry.mul(7)).mul(0.5).add(0.75)).clamp(0, 1)
  m.colorNode = tint.mul(mix(1, 0.8, wet))
  m.roughnessNode = mix(rough, rough.mul(0.35).add(0.03), wet)
  return m
}

const tone = (c: number) => {
  const { r, g, b } = new Color(c)
  return uniform(new Vector3(r, g, b))
}

function kayakLook([middle, ends]: readonly [number, number, number]): MeshStandardNodeMaterial {
  const p = positionGeometry
  // The two colours run into each other, as where the plastic melted together in the mould.
  const swirl = mx_noise_float(vec3(p.x.mul(5), p.y.mul(7), p.z.mul(1.6))).mul(0.3).add(mx_noise_float(p.mul(vec3(18, 18, 6))).mul(0.08))
  const k = smoothstep(0.62, 1.5, abs(p.z).add(swirl))
  const grain = mx_noise_float(p.mul(160)).mul(0.05).add(1)
  return soaked(new MeshStandardNodeMaterial(), mix(tone(middle), tone(ends), k).mul(grain).toVar(), float(0.5).toVar())
}

function supLook([deck, stripe, pad]: readonly [number, number, number]): MeshStandardNodeMaterial {
  const p = positionGeometry
  const top = step(0.02, p.y)
  const line = (at: number, wide: number) => smoothstep(0.004, 0.0, abs(p.z.sub(at)).sub(wide))
  const wide = float(0.33)
  // A soft pad with fine grooves, to stand on.
  const inside = top.mul(smoothstep(0.004, 0, abs(p.x).sub(wide))).mul(smoothstep(0.004, 0, abs(p.z.sub(0.36)).sub(0.98)))
  const grooves = smoothstep(0.1, 0.24, abs(fract(p.x.add(p.z).mul(38)).sub(0.5))).mul(smoothstep(0.1, 0.24, abs(fract(p.x.sub(p.z).mul(38)).sub(0.5))))
  const bands = max(line(-1.32, 0.05), line(-1.2, 0.018)).add(smoothstep(0.006, 0, abs(abs(p.x).sub(0.37)).sub(0.008)).mul(top)).clamp(0, 1)
  const shell = mix(tone(deck), tone(stripe), max(bands, step(p.y, float(-0.015))))
  const rough = mix(float(0.28), float(0.92), inside).toVar()
  return soaked(new MeshStandardNodeMaterial(), mix(shell, tone(pad).mul(grooves.mul(0.4).add(0.62)), inside).toVar(), rough)
}

function dinghyLook([gel, stripe]: readonly [number, number, number]): MeshStandardNodeMaterial {
  const p = positionGeometry
  // The bottom is painted up to just over the waterline, with a band along the top of the side.
  const outside = step(float(0), abs(p.x).sub(0.02)).mul(step(p.y, float(0.31)))
  const below = smoothstep(0.003, 0, p.y.sub(0.035)).mul(smoothstep(-0.05, 0.0, float(FLOOR - 0.01).sub(p.y)))
  const band = smoothstep(0.004, 0, abs(p.y.sub(0.235).sub(pow(max(p.z.negate().sub(0.3), 0), float(2)).mul(0.035))).sub(0.03)).mul(outside)
  const inner = smoothstep(0.66, 0.5, abs(p.x)).mul(step(-0.72, p.z)).mul(step(p.y, float(0.3)))
  const m = new MeshStandardNodeMaterial({ side: DoubleSide })
  return soaked(m, mix(tone(gel), tone(stripe), max(below, band.mul(inner.oneMinus()))).toVar(), float(0.26).toVar())
}

const plain = (): MeshStandardNodeMaterial => {
  const finish = attribute('finish', 'vec2')
  const m = soaked(new MeshStandardNodeMaterial({ side: DoubleSide }), vec3(attribute('color', 'vec3')).toVar(), finish.x.toVar())
  m.metalnessNode = finish.y
  return m
}

/** Sailcloth. It takes its shape from the wind in the vertex stage, so that one grid does for every trim. */
function sailLook(light: Pick<Daylight, 'direction' | 'direct'>, colours: readonly [number, number, number]): MeshStandardNodeMaterial {
  const fill = own('fill'), luff = own('luff'), time = own('time')
  const shape = Fn(([u, v]: [Node<'float'>, Node<'float'>]) => {
    const chord = float(SAIL.foot).mul(v.oneMinus().add(sin(v.mul(PI)).mul(0.13))).add(0.06)
    const along = u.mul(chord)
    // Fullest a little ahead of the middle, flat at the foot and the head.
    const belly = sin(pow(u, float(0.78)).mul(PI)).mul(chord).mul(0.115).mul(sin(v.mul(2.5).add(0.45)))
    const open = fill.mul(v.mul(v)).mul(0.3)
    const wave = sin(time.mul(17).sub(u.mul(8)).add(v.mul(5))).mul(0.6).add(sin(time.mul(27).sub(u.mul(13)).sub(v.mul(9))).mul(0.4))
    const shake = luff.mul(wave).mul(u).mul(u.mul(0.5).add(0.5)).mul(chord).mul(0.085).mul(smoothstep(0, 0.12, v))
    const off = belly.mul(fill).add(along.mul(open)).add(shake)
    const sag = sin(u.mul(PI)).mul(v.oneMinus()).mul(0.02)
    return vec3(off.negate(), v.mul(SAIL.tall).add(BOOM + 0.05).add(u.mul(v.oneMinus()).mul(0.02)).sub(sag), along.add(0.02))
  })
  const u = positionGeometry.x, v = positionGeometry.y
  const at = shape(u, v).toVar()
  const e = 0.012
  const du = shape(u.add(e), v).sub(at), dv = shape(u, v.add(e)).sub(at)
  const facing = varying(normalize(cross(dv, du)))
  const uv = varying(vec2(u, v))
  const chord = float(SAIL.foot).mul(uv.y.oneMinus().add(sin(uv.y.mul(PI)).mul(0.13))).add(0.06)
  const x = uv.x.mul(chord), y = uv.y.mul(SAIL.tall)

  const m = new MeshStandardNodeMaterial({ side: DoubleSide, roughness: 0.62 })
  m.positionNode = at
  const seams = smoothstep(0.011, 0.004, abs(fract(y.add(x.mul(0.1)).div(0.62)).sub(0.5)).mul(0.62)).mul(0.13)
  const batten = [0.3, 0.55, 0.78].reduce<Node<'float'>>((sum, h) => sum.add(smoothstep(0.016, 0.01, abs(y.sub(h * SAIL.tall).sub(x.sub(chord).mul(0.1)))).mul(step(chord.sub(0.62), x))), float(0))
  const hem = max(smoothstep(0.03, 0.024, chord.sub(x)), smoothstep(0.03, 0.024, y))
  const weave = mx_noise_float(vec3(x.mul(3), y.mul(3), 0)).mul(0.025).add(1)
  // Ribbons near the luff that stream back while the air runs smoothly over the sail.
  const ribbon = [0.3, 0.52].reduce<Node<'float'>>((sum, h) => {
    const a = x.sub(0.24)
    const rise = a.mul(luff.mul(1.6)).add(sin(a.mul(30).sub(time.mul(14))).mul(0.012).mul(a.mul(5)))
    return sum.add(step(0, a).mul(step(a, float(0.22))).mul(smoothstep(0.009, 0.005, abs(y.sub(h * SAIL.tall).sub(rise)))))
  }, float(0)).clamp(0, 1)
  const top = smoothstep(0.0, 0.01, y.add(x.mul(0.5)).sub(SAIL.tall * 0.76))
  const base = mix(vec3(0.86, 0.865, 0.85), tone(colours[2]), top)
  const dyed = mix(base, vec3(0.78, 0.05, 0.03), ribbon).mul(weave).mul(float(1).sub(seams).sub(batten.clamp(0, 1).mul(0.1)).sub(hem.mul(0.08))).toVar()
  m.colorNode = dyed
  // The hull and the boom turn without stretching, so the model's own matrix serves for directions too.
  const world = normalize(modelWorldMatrix.mul(vec4(facing, 0)).xyz).mul(faceDirection).toVar()
  m.normalNode = normalize(cameraViewMatrix.mul(vec4(world, 0)).xyz)
  // Thin enough for the sun to shine through.
  const through = max(dot(world, light.direction).negate(), 0)
  m.emissiveNode = dyed.mul(light.direct).mul(through).mul(0.16)
  return m
}

interface Made {
  kind: CraftKind
  look: number
  root: Group
  paddle?: Mesh
  /** Everything that gets wet. */
  skins: Mesh[]
  rig?: { boom: Group; sail: Mesh; rudder: Object3D; board: Object3D; vane: Object3D }
}

/** Where each fist of a rider is, and their paddle, if they are in sight. */
export type Hands = (id: string) => Held | undefined

/** Most pieces of rope in the picture at once. */
const ROPES = 48

/** Kayaks, paddleboards and dinghies with what belongs to them, on the water and on the sand. */
export class CraftsView implements Layer {
  readonly object = new Group()
  private readonly shapes = new Map<string, BufferGeometry>()
  private readonly looks = new Map<string, MeshStandardNodeMaterial>()
  private readonly made: (Made | undefined)[] = []
  private readonly ropes = new InstancedMesh(new CylinderGeometry(1, 1, 1, 7), new MeshStandardNodeMaterial({ color: 0xe4e0d4, roughness: 0.85 }), ROPES)
  private readonly anchors = new InstancedMesh(anchor(), plain(), 8)
  private readonly m = new Matrix4()
  private readonly q = new Quaternion()
  private readonly a = new Vector3()
  private readonly b = new Vector3()
  private readonly c = new Vector3()

  constructor(
    private readonly crafts: () => readonly Craft[],
    private readonly hands: Hands,
    private readonly groundAt: (x: number, z: number) => number,
    private readonly light: Pick<Daylight, 'direction' | 'direct'>,
  ) {
    this.ropes.count = this.anchors.count = 0
    this.ropes.frustumCulled = this.anchors.frustumCulled = false
    this.object.add(this.ropes, this.anchors)
  }

  private shape(name: string, make: () => BufferGeometry): BufferGeometry {
    let g = this.shapes.get(name)
    if (!g) this.shapes.set(name, (g = make()))
    return g
  }

  private skin(name: string, make: () => MeshStandardNodeMaterial): MeshStandardNodeMaterial {
    let m = this.looks.get(name)
    if (!m) this.looks.set(name, (m = make()))
    return m
  }

  private make(kind: CraftKind, look: number): Made {
    const root = new Group()
    const skins: Mesh[] = []
    const n = look % LOOKS[kind].length
    const colours = LOOKS[kind][n]!
    const put = (to: Object3D, geometry: BufferGeometry, material: MeshStandardNodeMaterial) => {
      const mesh = new Mesh(geometry, material)
      mesh.castShadow = mesh.receiveShadow = true
      skins.push(mesh)
      to.add(mesh)
      return mesh
    }
    const fittings = this.skin('plain', plain)
    const made: Made = { kind, look, root, skins }
    if (kind === 'sail') {
      put(root, this.shape('dinghy', dinghyHull), this.skin(`dinghy ${n}`, () => dinghyLook(colours)))
      put(root, this.shape('dinghy parts', dinghyParts), fittings)
      const mast = new Group()
      mast.position.z = MAST
      put(mast, this.shape('spars', spars), fittings)
      const swing = new Group()
      put(swing, this.shape('boom', boom), fittings)
      const sail = put(swing, this.shape('cloth', cloth), this.skin(`sail ${n}`, () => sailLook(this.light, colours)))
      sail.frustumCulled = false
      mast.add(swing)
      const pointer = put(mast, this.shape('vane', vane), fittings)
      pointer.position.y = BOOM + SAIL.tall + 0.2
      const stern = put(root, this.shape('rudder', rudder), fittings)
      stern.position.set(0, 0, DINGHY.long / 2 + 0.05)
      const fin = put(root, this.shape('board', board), fittings)
      root.add(mast)
      made.rig = { boom: swing, sail, rudder: stern, board: fin, vane: pointer }
    } else {
      const kayak = kind === 'kayak'
      put(root, this.shape(kind, kayak ? kayakHull : supHull), this.skin(`${kind} ${n}`, () => (kayak ? kayakLook(colours) : supLook(colours))))
      put(root, this.shape(`${kind} parts`, kayak ? kayakParts : supParts), fittings)
      made.paddle = put(this.object, this.shape(`${kind} paddle ${n}`, () => (kayak ? kayakPaddle : supPaddle)(colours[2])), fittings)
      made.paddle.matrixAutoUpdate = false
    }
    return made
  }

  /** One of each, to compile the shaders with before any is seen. */
  get sample(): Object3D {
    const g = new Group()
    for (const kind of ['kayak', 'paddleboard', 'sail'] as const) {
      const { root, paddle } = this.make(kind, 0)
      g.add(root)
      if (paddle) g.add(paddle)
    }
    return g
  }

  update({ time, camera }: Frame): void {
    const { made, object, m, q, a, b, c: v } = this
    const crafts = this.crafts()
    this.ropes.count = this.anchors.count = 0
    for (let i = crafts.length; i < made.length; i++) this.drop(i)
    crafts.forEach((c, i) => {
      let it = made[i]
      if (it && (it.kind !== c.kind || it.look !== c.look)) {
        this.drop(i)
        it = undefined
      }
      if (!it) {
        it = made[i] = this.make(c.kind, c.look)
        object.add(it.root)
      }
      const { root, paddle, rig } = it
      const seen = !c.stored && hypot(c.x - camera.position.x, c.z - camera.position.z) < (c.kind === 'sail' ? 1600 : 700)
      root.visible = seen
      if (paddle) paddle.visible = seen
      if (!seen) return
      root.position.set(c.x, c.y, c.z)
      root.rotation.set(c.pitch, c.yaw, c.roll, 'YXZ')
      for (const s of it.skins) s.userData.wet = c.wet
      const held = c.rider ? this.hands(c.rider) : undefined
      if (paddle) {
        if (held?.paddle) paddle.matrix.copy(held.paddle)
        else {
          root.updateMatrix()
          // Left on deck, under the cords.
          if (c.kind === 'kayak') m.makeRotationFromEuler(lies.set(0.5, PI / 2 - 0.05, 0, 'YXZ')).setPosition(0.2, 0.235, 0.12)
          else m.makeRotationX(PI / 2).setPosition(0.12, 0.112, 0.95)
          paddle.matrix.multiplyMatrices(root.matrix, m)
        }
        paddle.matrixWorldNeedsUpdate = true
      }
      if (rig) {
        rig.boom.rotation.y = -c.boom
        Object.assign(rig.sail.userData, { fill: c.fill, luff: c.luff, time: time + i * 7 })
        rig.rudder.rotation.y = -0.62 * c.rudder
        rig.board.position.y = c.ashore ? 0.86 : 0
        root.updateMatrixWorld()
        this.sheet(c, rig.boom, root, rig.rudder, held)
      }
      if (c.anchor) {
        const { length } = HULLS[c.kind]
        a.set(0, c.kind === 'sail' ? 0.5 : 0.28, -length / 2 + 0.06).applyEuler(root.rotation).add(root.position)
        const floor = this.groundAt(c.anchor.x, c.anchor.z) + 0.05
        b.set(c.anchor.x, floor, c.anchor.z)
        // The line hangs steeply near the anchor.
        v.lerpVectors(a, b, 0.5).y -= 0.12 * (a.y - b.y)
        this.rope(a, v, 0.0055)
        this.rope(v, b, 0.0055)
        if (this.anchors.count < 8) {
          q.setFromAxisAngle(Y, Math.atan2(a.x - b.x, a.z - b.z))
          this.anchors.setMatrixAt(this.anchors.count++, m.compose(b, q, one))
        }
      }
    })
    this.ropes.instanceMatrix.needsUpdate = this.anchors.instanceMatrix.needsUpdate = true
  }

  /** The line that holds the boom, by way of the block on the floor to the front hand, and the stick in the other. */
  private sheet(c: Craft, swing: Object3D, root: Object3D, stern: Object3D, held: Held | undefined): void {
    const { a, b, c: v } = this
    a.set(0, BOOM - 0.06, 1.42).applyMatrix4(swing.matrixWorld)
    b.set(...BLOCK).applyMatrix4(root.matrixWorld)
    this.rope(a, b, 0.0048)
    a.set(0.03, BOOM - 0.06, 1.44).applyMatrix4(swing.matrixWorld)
    this.rope(a, b, 0.0048)
    v.set(0, 0.49, -TILLER).applyMatrix4(stern.matrixWorld)
    if (!held) {
      // The end of the sheet lies on the floor.
      a.set(0.18, 0.09, 0.95).applyMatrix4(root.matrixWorld)
      this.rope(b, a, 0.0048)
      return
    }
    // The hand nearer to the bow has the sheet.
    const fore = (p: Vector3) => p.x * Math.sin(c.yaw) + p.z * Math.cos(c.yaw)
    const [front, back] = fore(held.right) < fore(held.left) ? [held.right, held.left] : [held.left, held.right]
    this.rope(b, front, 0.0048)
    a.copy(front)
    a.y -= 0.34
    a.lerp(b, 0.3)
    this.rope(front, a, 0.0048)
    this.rope(v, a.copy(back).addScaledVector(b.copy(back).sub(v).normalize(), 0.09), 0.009)
  }

  private rope(from: Vector3, to: Vector3, thick: number): void {
    const { ropes, m, q } = this
    if (ropes.count >= ROPES) return
    const d = way.copy(to).sub(from)
    const long = d.length()
    q.setFromUnitVectors(Y, d.divideScalar(Math.max(1e-5, long)))
    ropes.setMatrixAt(ropes.count++, m.compose(middle.copy(from).add(to).multiplyScalar(0.5), q, size.set(thick, long, thick)))
  }

  private drop(i: number): void {
    const it = this.made[i]
    if (!it) return
    it.root.removeFromParent()
    it.paddle?.removeFromParent()
    this.made[i] = undefined
  }
}

const one = new Vector3(1, 1, 1)
const way = new Vector3()
const middle = new Vector3()
const size = new Vector3()
const lies = new Euler()

/** A small folding anchor, lying on its side. */
function anchor(): BufferGeometry {
  const p = new Parts()
  const steel = 0x8f979b
  p.rod([0, 0.05, 0], [0, 0.12, 0.34], 0.011, steel, 0.4, 0.9)
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * 2 * PI + 0.5
    p.rod([0, 0.05, 0], [Math.cos(a) * 0.11, 0.05 + Math.sin(a) * 0.11, 0.09], 0.009, steel, 0.4, 0.9)
    p.add(new BoxGeometry(0.05, 0.006, 0.07).rotateZ(a).translate(Math.cos(a) * 0.12, 0.05 + Math.sin(a) * 0.12, 0.11), steel, 0.4, 0.9)
  }
  p.add(new TorusGeometry(0.02, 0.005, 6, 14).translate(0, 0.125, 0.36), steel, 0.4, 0.9)
  return p.merge()
}
