import {
  BoxGeometry, BufferAttribute, CatmullRomCurve3, CylinderGeometry, DoubleSide, Euler, InstancedBufferAttribute, InstancedMesh, LatheGeometry,
  MeshStandardNodeMaterial, Quaternion, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3, type BufferGeometry, type Matrix4, type Texture,
} from 'three/webgpu'
import { attribute, float, mix, texture, uv, vec2 } from 'three/tsl'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

type Three = readonly [number, number, number]
/** Marks a part that takes the colour of whoever owns the thing. */
const OWN = undefined
const { PI, sin, cos } = Math

function part(shape: BufferGeometry, colour: Three | undefined, rough: number, at: Three = [0, 0, 0], turn: Three = [0, 0, 0], size: Three = [1, 1, 1]): BufferGeometry {
  const g = shape.index ? shape.toNonIndexed() : shape
  g.scale(...size)
  g.applyQuaternion(new Quaternion().setFromEuler(new Euler(...turn)))
  g.translate(...at)
  const n = g.getAttribute('position').count
  const look = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) look.set(colour ? [...colour, rough] : [-1, 0, 0, rough], i * 4)
  g.setAttribute('look', new BufferAttribute(look, 4))
  return g
}

const join = (...parts: BufferGeometry[]): BufferGeometry => mergeGeometries(parts)
const lathe = (points: readonly (readonly [number, number])[], around = 28) => new LatheGeometry(points.map(([x, y]) => new Vector2(x, y)), around)
const tube = (points: readonly Three[], r: number, steps = 24) => new TubeGeometry(new CatmullRomCurve3(points.map((p) => new Vector3(...p))), steps, r, 7)
const rod = (a: Three, b: Three, r: number, colour: Three | undefined, rough = 0.6) => {
  const from = new Vector3(...a)
  const to = new Vector3(...b)
  const way = to.clone().sub(from)
  const g = new CylinderGeometry(r, r, way.length(), 7)
  const turn = new Euler().setFromQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), way.normalize()))
  const mid = from.add(to).multiplyScalar(0.5)
  return part(g, colour, rough, [mid.x, mid.y, mid.z], [turn.x, turn.y, turn.z])
}

const BLACK: Three = [0.012, 0.013, 0.015]
const WOOD: Three = [0.36, 0.27, 0.17]
const PAINT: Three = [0.62, 0.5, 0.2]
const METAL: Three = [0.55, 0.57, 0.6]

/**
 * Worn on a head, hats and eyewear are measured in the head's own frame: x and z from the middle of
 * the skull in units of its half width and depth, y in metres from the crown.
 */
export const THINGS = {
  straw: () => join(
    part(lathe([[0, 0.034], [0.55, 0.031], [0.88, 0.014], [0.99, -0.035], [1.06, -0.088], [1.4, -0.096], [1.8, -0.108], [2.04, -0.128], [2.05, -0.132], [1.8, -0.114], [1.4, -0.103], [1.05, -0.096]], 40), [0.58, 0.43, 0.22], 0.9),
    part(lathe([[1.0, -0.058], [1.09, -0.058], [1.1, -0.088], [1.07, -0.09]], 40), OWN, 0.8),
  ),
  cap: () => join(
    part(lathe([[0, 0.026], [0.42, 0.022], [0.78, 0.004], [0.99, -0.036], [1.07, -0.09], [1.03, -0.09]], 32), OWN, 0.85),
    part(new SphereGeometry(1, 20, 6, PI, PI, 0, PI / 2), OWN, 0.85, [0, -0.092, -0.72], [0, 0, 0], [0.92, 0.014, 1.15]),
    part(new SphereGeometry(0.1, 8, 6), OWN, 0.85, [0, 0.027, 0], [0, 0, 0], [1, 0.05, 1]),
  ),
  /** A ribbed knitted hat, turned up at the edge. */
  beanie: () => {
    const knit = lathe([[0, 0.045], [0.3, 0.043], [0.62, 0.03], [0.88, 0.004], [1.03, -0.034], [1.1, -0.078], [1.19, -0.08], [1.21, -0.1], [1.2, -0.124], [1.11, -0.126]], 72)
    const p = knit.getAttribute('position')
    for (let i = 0; i < p.count; i++) {
      const r = 1 + 0.012 * sin(36 * Math.atan2(p.getZ(i), p.getX(i)))
      p.setXYZ(i, p.getX(i) * r, p.getY(i), p.getZ(i) * r)
    }
    knit.computeVertexNormals()
    return join(part(knit, OWN, 0.95), part(new SphereGeometry(1, 12, 8), OWN, 1, [0, 0.062, 0], [0, 0, 0], [0.3, 0.028, 0.26]))
  },
  /** A hood let down behind the neck, in metres from the base of the neck. */
  hood: () => join(
    part(new SphereGeometry(1, 18, 10, 0, PI), OWN, 0.9, [0, 0.0, 0.035], [0.35, 0, 0], [0.135, 0.085, 0.085]),
    part(tube([[-0.1, -0.02, -0.075], [-0.125, 0.03, 0.01], [-0.085, 0.062, 0.085], [0, 0.072, 0.115], [0.085, 0.062, 0.085], [0.125, 0.03, 0.01], [0.1, -0.02, -0.075]], 0.026, 26), OWN, 0.9),
  ),
  /** Eyewear is in metres from the point between the eyes. */
  glasses: () => join(
    ...[-1, 1].flatMap((s) => [
      part(new SphereGeometry(1, 16, 10), BLACK, 0.12, [s * 0.034, -0.004, -0.036], [0.06, s * -0.16, 0], [0.028, 0.0215, 0.005]),
      part(new TorusGeometry(1, 0.07, 6, 24), BLACK, 0.35, [s * 0.034, -0.004, -0.036], [0.06, s * -0.16, 0], [0.028, 0.0215, 0.02]),
      rod([s * 0.061, 0.004, -0.031], [s * 0.076, 0.006, 0.068], 0.002, BLACK, 0.35),
    ]),
    rod([-0.008, 0, -0.04], [0.008, 0, -0.04], 0.002, BLACK, 0.35),
  ),
  mask: () => join(
    part(new SphereGeometry(1, 20, 12), [0.05, 0.075, 0.085], 0.06, [0, -0.004, -0.047], [0, 0, 0], [0.076, 0.043, 0.014]),
    part(new TorusGeometry(1, 0.11, 8, 32), OWN, 0.4, [0, -0.004, -0.045], [0, 0, 0], [0.078, 0.046, 0.09]),
    part(new CylinderGeometry(1, 1, 1, 24, 1, true), BLACK, 0.5, [0, -0.008, -0.022], [PI / 2, 0, 0], [0.076, 0.045, 0.044]),
    part(new TorusGeometry(1, 0.045, 5, 36), BLACK, 0.6, [0, 0.004, 0.052], [PI / 2, 0, 0], [0.084, 0.102, 0.19]),
    part(tube([[0.008, -0.062, -0.062], [0.05, -0.066, -0.05], [0.083, -0.04, -0.012], [0.094, 0.04, 0.02], [0.09, 0.16, 0.06], [0.07, 0.26, 0.11]], 0.0115, 30), OWN, 0.45),
  ),
  /** In metres from the ankle, as modelled: forwards along -z. */
  fin: () => {
    const blade = new BoxGeometry(1, 1, 1, 6, 1, 10)
    const p = blade.getAttribute('position')
    for (let i = 0; i < p.count; i++) {
      const z = 0.5 - p.getZ(i)
      p.setXYZ(i, p.getX(i) * (0.098 + 0.1 * z ** 0.8), p.getY(i) * (0.014 - 0.009 * z) - 0.055 - 0.035 * z, -0.09 - 0.43 * z)
    }
    blade.computeVertexNormals()
    return join(
      part(blade, OWN, 0.4),
      part(new SphereGeometry(1, 14, 10), BLACK, 0.5, [0, -0.045, -0.065], [0.06, 0, 0], [0.05, 0.036, 0.115]),
      ...[-1, 1].map((s) => rod([s * 0.05, -0.05, -0.1], [s * 0.088, -0.083, -0.46], 0.007, BLACK, 0.5)),
    )
  },
  bag: () => {
    const body = new BoxGeometry(0.4, 0.3, 0.16, 6, 5, 3)
    const p = body.getAttribute('position')
    for (let i = 0; i < p.count; i++) {
      const up = p.getY(i) / 0.3 + 0.5
      const slump = sin(p.getX(i) * 17) * 0.012 * up
      p.setXYZ(i, p.getX(i) * (0.86 + 0.16 * up), p.getY(i) + 0.15 + slump, p.getZ(i) * (1.15 - 0.45 * up) + slump)
    }
    body.computeVertexNormals()
    const handle = (z: number) => part(tube([[-0.11, 0.27, z], [-0.1, 0.42, z * 0.5], [0, 0.49, 0], [0.1, 0.42, z * 0.5], [0.11, 0.27, z]], 0.009, 16), [0.3, 0.2, 0.11], 0.8)
    return join(part(body, OWN, 0.9), handle(0.05), handle(-0.05))
  },
  umbrella: () => {
    const ribs = 8
    const canopy: BufferGeometry[] = []
    for (let k = 0; k < ribs; k++) {
      // Cloth pulled tight between ribs sags towards the middle of each panel.
      const panel = new BoxGeometry(1, 1, 1, 6, 1, 6).deleteAttribute('uv') as BufferGeometry
      panel.setAttribute('uv', new BufferAttribute(new Float32Array(panel.getAttribute('position').count * 2), 2))
      const p = panel.getAttribute('position')
      for (let i = 0; i < p.count; i++) {
        const side = p.getX(i) * 2
        const out = p.getZ(i) + 0.5
        const a = ((k + 0.5 + side / 2) / ribs) * 2 * PI
        const r = out * 1.12 * (1 - 0.05 * (1 - side * side) * out)
        const y = 2.12 - 0.42 * out ** 1.75 - 0.03 * (1 - side * side) * out + p.getY(i) * 0.006
        p.setXYZ(i, r * sin(a), y, r * cos(a))
      }
      panel.computeVertexNormals()
      canopy.push(part(panel, k % 2 ? [0.72, 0.69, 0.62] : OWN, 0.85))
    }
    return join(...canopy, rod([0, -0.4, 0], [0, 2.16, 0], 0.017, [0.62, 0.6, 0.56], 0.5), part(new SphereGeometry(0.03, 8, 6), WOOD, 0.6, [0, 2.17, 0]))
  },
  chair: () => {
    const seat = tube([[0, 0.43, -0.28], [0, 0.385, -0.05], [0, 0.36, 0.17], [0, 0.55, 0.28], [0, 0.95, 0.44]], 0.5, 24)
    const p = seat.getAttribute('position')
    const middle = new CatmullRomCurve3([[0, 0.43, -0.28], [0, 0.385, -0.05], [0, 0.36, 0.17], [0, 0.55, 0.28], [0, 0.95, 0.44]].map((v) => new Vector3(...v)))
    // A flat sling along the same curve.
    const at = new Vector3()
    const along = new Vector3()
    for (let i = 0; i < p.count; i++) {
      const ring = Math.floor(i / 8)
      const a = ((i % 8) / 7) * 2 * PI
      middle.getPointAt(ring / 24, at)
      middle.getTangentAt(ring / 24, along)
      const x = cos(a) * 0.25
      const t = sin(a) * 0.006
      const sag = -0.02 * (1 - (x / 0.25) ** 2)
      p.setXYZ(i, x, at.y + along.z * (t + sag), at.z - along.y * (t + sag))
    }
    seat.computeVertexNormals()
    const side = (s: number) => [
      part(tube([[s * 0.27, 0.43, -0.28], [s * 0.27, 0.385, -0.05], [s * 0.27, 0.36, 0.17], [s * 0.27, 0.55, 0.28], [s * 0.27, 0.97, 0.45]], 0.011), METAL, 0.3),
      rod([s * 0.27, 0.42, -0.25], [s * 0.27, 0, 0.24], 0.011, METAL, 0.3),
      rod([s * 0.27, 0.4, 0.2], [s * 0.27, 0, -0.26], 0.011, METAL, 0.3),
      rod([s * 0.29, 0.6, -0.2], [s * 0.29, 0.62, 0.3], 0.018, WOOD, 0.6),
      rod([s * 0.29, 0.6, -0.17], [s * 0.27, 0.42, -0.24], 0.011, METAL, 0.3),
    ]
    return join(part(seat, OWN, 0.85), ...side(-1), ...side(1), rod([-0.27, 0.01, 0.24], [0.27, 0.01, 0.24], 0.011, METAL, 0.3), rod([-0.27, 0.01, -0.26], [0.27, 0.01, -0.26], 0.011, METAL, 0.3))
  },
  /** Held upright by its middle, with the lens facing forwards. */
  phone: () => join(
    part(new BoxGeometry(0.15, 0.073, 0.008), OWN, 0.35),
    part(new BoxGeometry(0.142, 0.066, 0.001), [0.03, 0.04, 0.05], 0.08, [0, 0, 0.0046]),
    part(new CylinderGeometry(0.0065, 0.0065, 0.003, 12), BLACK, 0.1, [0.056, 0.022, -0.005], [PI / 2, 0, 0]),
  ),
  /** An open paperback facing the reader, who is behind it. */
  book: () => join(...[-1, 1].flatMap((s) => {
    const leaf = new BoxGeometry(0.118, 0.182, 0.011, 8, 1, 1)
    const cover = new BoxGeometry(0.124, 0.19, 0.002, 8, 1, 1)
    for (const [g, off] of [[leaf, 0.006], [cover, -0.001]] as const) {
      const p = g.getAttribute('position')
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i) + 0.061
        p.setXYZ(i, s * x, p.getY(i), p.getZ(i) + off + 0.35 * x - 0.9 * x * x)
      }
      g.computeVertexNormals()
    }
    return [part(leaf, [0.66, 0.62, 0.53], 0.9), part(cover, OWN, 0.6)]
  })),
  /** A beach ball's smaller, heavier cousin. */
  ball: () => {
    const sphere = new SphereGeometry(0.105, 24, 16)
    const g = part(sphere, [0.8, 0.77, 0.7], 0.6)
    const p = g.getAttribute('position')
    const look = g.getAttribute('look') as BufferAttribute
    // Panels of two colours, whole triangles at a time.
    for (let i = 0; i < p.count; i += 3) {
      const a = Math.atan2(p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2), p.getX(i) + p.getX(i + 1) + p.getX(i + 2))
      if (Math.floor(((a + PI) / (2 * PI)) * 6) % 2) for (let k = 0; k < 3; k++) look.setXYZW(i + k, -1, 0, 0, 0.6)
    }
    return g
  },
  tower: () => {
    const box = (w: number, h: number, d: number, at: Three, colour: Three, turn: Three = [0, 0, 0]) => part(new BoxGeometry(w, h, d), colour, 0.8, at, turn)
    const parts: BufferGeometry[] = []
    for (const x of [-1, 1]) {
      for (const z of [-1, 1]) {
        parts.push(rod([x * 1.15, -0.9, z * 1.15], [x * 0.9, 2.05, z * 0.9], 0.055, WOOD, 0.85))
        parts.push(rod([x * 0.92, 2.05, z * 0.92], [x * 0.92, 4.15, z * 0.92], 0.035, PAINT, 0.6))
      }
      parts.push(rod([x * 1.08, 0.3, -1.08], [x * 0.95, 1.9, 0.95], 0.03, WOOD, 0.85), rod([x * 0.92, 3.0, -0.92], [x * 0.92, 3.0, 0.92], 0.028, PAINT), rod([x * 0.92, 2.55, -0.92], [x * 0.92, 2.55, 0.92], 0.022, PAINT))
    }
    for (let k = 0; k < 10; k++) parts.push(box(0.19, 0.045, 2.05, [-0.92 + k * 0.204, 2.075, 0], [WOOD[0] * (0.9 + 0.2 * ((k * 7) % 3) / 2), WOOD[1], WOOD[2]]))
    parts.push(rod([-1.05, 0.5, 1.05], [1.05, 0.5, 1.05], 0.03, WOOD, 0.85), rod([-0.92, 2.5, -0.92], [0.92, 2.5, -0.92], 0.022, PAINT))
    parts.push(box(2.6, 0.05, 1.45, [0, 4.33, -0.66], PAINT, [-0.27, 0, 0]), box(2.6, 0.05, 1.45, [0, 4.33, 0.66], PAINT, [0.27, 0, 0]))
    for (const x of [-0.3, 0.3]) parts.push(rod([x, -0.3, 1.95], [x, 2.15, 1.02], 0.03, WOOD, 0.85))
    for (let k = 0; k < 7; k++) parts.push(rod([-0.3, 0.05 + k * 0.3, 1.82 - k * 0.114], [0.3, 0.05 + k * 0.3, 1.82 - k * 0.114], 0.02, WOOD, 0.85))
    parts.push(part(new TorusGeometry(0.27, 0.06, 10, 28), [0.66, 0.12, 0.04], 0.5, [0.98, 2.75, 0], [0, PI / 2, 0]))
    return join(...parts)
  },
}
export type Kind = keyof typeof THINGS

/** All copies of one kind of thing. */
export class Things {
  readonly mesh: InstancedMesh
  private readonly paint: InstancedBufferAttribute
  private count = 0

  constructor(kind: Kind, room: number, noise: Texture) {
    const shape = THINGS[kind]()
    this.paint = new InstancedBufferAttribute(new Float32Array(room * 3), 3)
    shape.setAttribute('paint', this.paint)
    const look = attribute<'vec4'>('look', 'vec4')
    const grain = texture(noise, uv().mul(vec2(5, 5))).b
    const material = new MeshStandardNodeMaterial()
    material.colorNode = mix(look.rgb, attribute<'vec3'>('paint', 'vec3'), look.r.lessThan(-0.5).select(float(1), float(0))).mul(grain.mul(0.3).add(0.85))
    material.roughnessNode = look.a
    material.side = DoubleSide
    this.mesh = new InstancedMesh(shape, material, room)
    this.mesh.castShadow = this.mesh.receiveShadow = true
    this.mesh.frustumCulled = false
    this.mesh.visible = false
  }

  clear(): void {
    this.count = 0
  }

  add(at: Matrix4, paint: readonly number[]): void {
    if (this.count >= this.mesh.instanceMatrix.count) return
    this.mesh.setMatrixAt(this.count, at)
    this.paint.setXYZ(this.count++, paint[0]!, paint[1]!, paint[2]!)
  }

  commit(): void {
    const { mesh } = this
    mesh.visible = this.count > 0
    mesh.count = Math.max(1, this.count)
    mesh.instanceMatrix.needsUpdate = this.paint.needsUpdate = mesh.visible
  }
}
