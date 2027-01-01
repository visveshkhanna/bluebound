import {
  BoxGeometry, BufferAttribute, CanvasTexture, CatmullRomCurve3, CircleGeometry, Color, CylinderGeometry, DoubleSide, ExtrudeGeometry, Group,
  Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, OneFactor, Shape, ShapeGeometry, SphereGeometry, SRGBColorSpace, TorusGeometry, TubeGeometry,
  Vector3, ZeroFactor, CustomBlending, SrcAlphaFactor, OneMinusSrcAlphaFactor, type BufferGeometry,
} from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { CLOSE } from '../shadows'

type Point = [number, number, number]
const BLACK = 0x171c23
const RUBBER = 0x2a323e
const YELLOW = 0xfbb52d
const BLUE = 0x14aab4
const METAL = 0xabb7bf
const { PI, sin, cos } = Math

function paint(g: BufferGeometry, hex: number, x = 0, y = 0, z = 0): BufferGeometry {
  const shape = g.index ? g.toNonIndexed() : g
  const colour = new Color(hex)
  const n = shape.getAttribute('position').count
  const data = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) colour.toArray(data, 3 * i)
  shape.setAttribute('color', new BufferAttribute(data, 3))
  return shape.translate(x, y, z)
}

const box = (c: number, w: number, h: number, d: number, x: number, y: number, z: number) => paint(new BoxGeometry(w, h, d), c, x, y, z)
const oval = (c: number, w: number, h: number, d: number, x: number, y: number, z: number) => paint(new SphereGeometry(1, 16, 10).scale(w, h, d), c, x, y, z)
const can = (c: number, r: number, h: number, y: number, z: number) => paint(new CylinderGeometry(r, r, h, 24), c, 0, y, z)
const tube = (c: number, r: number, pts: Point[], closed = false) =>
  paint(new TubeGeometry(new CatmullRomCurve3(pts.map(p => new Vector3(...p)), closed), 24, r, 7, closed), c)
const material = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.44, side: DoubleSide })

function join(...pieces: BufferGeometry[]) {
  const mesh = new Mesh(mergeGeometries(pieces), material)
  mesh.castShadow = mesh.receiveShadow = true
  mesh.layers.set(CLOSE)
  return mesh
}

// Sweep a flattened, rounded section along the webbing or the edge of the wing.
type Section = [...Point, halfWidth: number, halfDepth: number]
function panel(colour: number, sections: Section[], vertical = false) {
  const path = new CatmullRomCurve3(sections.map(([x, y, z]) => new Vector3(x, y, z)))
  const size = new CatmullRomCurve3(sections.map(([, , , w, d]) => new Vector3(w, d, 0)))
  const up = vertical ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0)
  const geometry = new BoxGeometry(2, 2, 1, 6, 2, sections.length * 3)
  const p = geometry.getAttribute('position')
  const spot = new Vector3(), axis = new Vector3(), radius = new Vector3()
  for (let i = 0; i < p.count; i++) {
    const t = p.getZ(i) + 0.5, x = p.getX(i), y = p.getY(i)
    path.getPoint(t, spot)
    size.getPoint(t, radius)
    path.getTangent(t, axis).cross(up).normalize()
    spot.addScaledVector(up, x * radius.x * (1 - 0.06 * y * y))
    spot.addScaledVector(axis, y * radius.y * (1 - 0.46 * x ** 4))
    p.setXYZ(i, spot.x, spot.y, spot.z)
  }
  geometry.computeVertexNormals()
  return paint(geometry, colour)
}

export function mask(woman: boolean) {
  const group = new Group()
  const panes = []
  const parts = [
    oval(BLACK, 0.023, 0.028, 0.025, 0, -0.026, -0.053),
    box(RUBBER, 0.038, 0.012, 0.02, 0, 0.019, -0.053),
  ]
  for (const s of [-1, 1]) {
    // Worn over the hair, which is thick when it is long.
    const strap = woman
      ? [[0.103, 0.01, 0.045], [0.115, 0.021, 0.105], [0.1, 0.026, 0.168], [0.058, 0.028, 0.214], [0, 0.029, 0.231]]
      : [[0.085, 0.012, 0.034], [0.089, 0.021, 0.094], [0.073, 0.026, 0.15], [0.045, 0.028, 0.177], [0, 0.029, 0.187]]
    parts.push(panel(0x0e1216, [[s * 0.076, 0, -0.011, 0.006, 0.002], ...strap.map(([x, y, z]): Section => [s * x!, y!, z!, 0.006, 0.002])], true))
    const rim: Point[] = [
      [0.008, 0.022, -0.064], [0.063, 0.023, -0.055], [0.076, 0.012, -0.051],
      [0.076, -0.016, -0.051], [0.061, -0.031, -0.055], [0.029, -0.031, -0.061], [0.009, -0.01, -0.064],
    ]
    const shape = new Shape()
    rim.forEach(([x, y], i) => i ? shape.lineTo(x, y) : shape.moveTo(x, y))
    shape.closePath()
    const lens = new ShapeGeometry(shape).rotateY(-0.18).translate(0, 0, -0.065).scale(s, 1, 1)
    panes.push(lens)
    const skirt = new ExtrudeGeometry(shape, { depth: 0.046, bevelEnabled: false })
    const sides = skirt.groups[1]!
    for (const name of ['normal', 'position', 'uv']) {
      const a = skirt.getAttribute(name)
      skirt.setAttribute(name, new BufferAttribute(a.array.slice(sides.start * a.itemSize), a.itemSize))
    }
    parts.push(
      paint(skirt.rotateY(-0.18).translate(0, 0, -0.065).scale(s, 1, 1), BLACK),
      tube(RUBBER, 0.006, rim.map(([x, y, z]) => [s * x, y, z]), true),
      tube(BLUE, 0.0018, rim.map(([x, y, z]) => [s * x, y, z - 0.005]), true),
      box(BLACK, 0.015, 0.023, 0.054, 0.076 * s, 0, -0.017),
      box(BLUE, 0.004, 0.015, 0.018, 0.084 * s, 0, -0.012),
    )
  }
  const glass = new Mesh(mergeGeometries(panes), new MeshStandardNodeMaterial({
    color: 0x70bace, roughness: 0.09, transparent: true, opacity: 0.2, depthWrite: false, side: DoubleSide,
    blending: CustomBlending, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
  }))
  glass.renderOrder = 1.4
  group.add(join(...parts), glass)
  return group
}

export const snorkel = () => join(
  tube(BLACK, 0.012, [[0, -0.064, -0.026], [-0.018, -0.074, -0.064], [-0.089, -0.061, -0.038], [-0.103, 0.016, 0.022]]),
  tube(BLUE, 0.0125, [[-0.103, 0.016, 0.022], [-0.097, 0.093, 0.097], [-0.097, 0.14, 0.232], [-0.103, 0.16, 0.33]]),
  tube(YELLOW, 0.013, [[-0.1, 0.151, 0.284], [-0.103, 0.16, 0.33]]),
  box(BLACK, 0.026, 0.015, 0.033, -0.092, 0.014, 0.02),
)

export const regulator = () => join(
  box(BLACK, 0.035, 0.017, 0.05, 0, -0.063, -0.055),
  oval(BLACK, 0.048, 0.021, 0.017, 0, -0.079, -0.068),
  ...[BLACK, METAL, RUBBER, YELLOW].map((colour, i) => paint(
    new CylinderGeometry([0.035, 0.031, 0.028, 0.013][i], [0.035, 0.031, 0.028, 0.013][i], i ? 0.005 : 0.031, 20).rotateX(PI / 2),
    colour, 0, -0.066, i ? -0.096 - i * 0.004 : -0.082,
  )),
)

export function tankCentre(woman: boolean) {
  return woman ? 0.219 : 0.208
}

export function jacket(woman: boolean) {
  const z = tankCentre(woman)
  const waist = woman ? -0.17 : -0.198
  const front = woman ? -0.106 : -0.177
  const side = woman ? 0.129 : 0.154
  const parts = [
    panel(BLACK, [[0, 0.14, z - 0.091, 0.052, 0.004], [0, 0.083, z - 0.092, 0.123, 0.014],
      [0, -0.21, z - 0.11, 0.133, 0.022], [0, -0.24, z - 0.11, 0.084, 0.01]]),
    can(METAL, 0.08, 0.422, -0.092, z), oval(METAL, 0.08, 0.061, 0.08, 0, 0.119, z),
    can(BLACK, 0.083, 0.046, -0.289, z), can(YELLOW, 0.081, 0.028, 0.094, z),
    can(RUBBER, 0.03, 0.012, 0.18, z), can(METAL, 0.019, 0.039, 0.198, z),
    box(METAL, 0.078, 0.027, 0.028, 0, 0.21, z),
    paint(new CylinderGeometry(0.019, 0.019, 0.036, 12).rotateZ(PI / 2), BLACK, -0.05, 0.21, z),
    can(BLACK, 0.024, 0.028, 0.228, z), can(METAL, 0.019, 0.009, 0.244, z),
    box(RUBBER, 0.073, 0.051, 0.019, 0, waist, front - 0.009),
    box(BLACK, 0.042, 0.035, 0.012, 0, waist, front - 0.021),
    box(METAL, 0.009, 0.032, 0.012, 0.012, waist, front - 0.026),
  ]
  for (const y of [0.026, -0.183]) {
    parts.push(can(BLACK, 0.083, 0.043, y, z), can(RUBBER, 0.084, 0.025, y, z),
      box(BLACK, 0.022, 0.05, 0.055, 0.081, y, z), box(METAL, 0.009, 0.034, 0.041, 0.093, y, z))
  }
  for (const s of [-1, 1]) {
    const w = (woman ? 0.094 : 0.115) * s
    const shoulder = woman ? 0.16 : 0.18
    const chest = woman ? -0.127 : -0.163
    const wing = (woman ? 0.113 : 0.125) * s
    const harness: Section[] = [
      [w, 0.053, z - 0.083, 0.029, 0.009], [w, shoulder - 0.026, 0.082, 0.036, 0.012],
      [w, shoulder, 0.012, 0.036, 0.013], [w, shoulder - 0.029, woman ? -0.018 : -0.073, 0.035, 0.013],
      [w * 0.87, 0.054, chest + (woman ? 0.025 : 0.018), 0.031, 0.012], [w * 0.82, -0.01, chest, 0.029, 0.011],
      [w * 0.82, -0.074, chest + (woman ? 0.016 : 0), 0.022, 0.007], [w * 0.9, waist, front + 0.013, 0.02, 0.006],
    ]
    parts.push(
      panel(RUBBER, [[wing * 0.68, 0.136, z - 0.064, 0.016, 0.008], [wing, 0.092, z - 0.058, 0.044, 0.034],
        [wing, -0.022, z - 0.058, 0.048, 0.047], [wing * 1.06, -0.174, z - 0.074, 0.058, 0.054],
        [wing, -0.238, z - 0.084, 0.052, 0.036], [wing * 0.8, -0.255, z - 0.085, 0.029, 0.008]]),
      tube(BLACK, 0.005, [[wing * 0.66, 0.13, z - 0.053], [wing + s * 0.043, 0.096, z - 0.055],
        [wing + s * 0.048, -0.023, z - 0.058], [wing * 1.06 + s * 0.058, -0.174, z - 0.074],
        [wing + s * 0.05, -0.239, z - 0.084], [wing * 0.8, -0.255, z - 0.085]]),
      panel(BLACK, harness),
      tube(RUBBER, 0.003, harness.map(([x, y, z, half]) => [x + s * half, y, z])),
      box(RUBBER, 0.062, 0.054, 0.025, w * 0.82, -0.035, chest - 0.009),
      box(BLACK, 0.039, 0.047, 0.013, w * 0.82, -0.035, chest - 0.02),
      box(METAL, 0.047, 0.008, 0.012, w * 0.82, -0.025, chest - 0.026),
      box(BLUE, 0.044, 0.012, 0.012, w * 0.82, 0.01, chest - 0.01),
      panel(BLACK, [[0, waist, front, 0.023, 0.006], [s * side * 0.64, waist, front + 0.02, 0.03, 0.009],
        [s * side, waist, -0.065, 0.045, 0.013], [s * side, waist, 0.028, 0.049, 0.013],
        [s * side * 0.7, waist, 0.112, 0.036, 0.011]], true),
      box(RUBBER, 0.02, 0.075, 0.048, s * (side + 0.014), waist, -0.029),
    )
  }
  const h = woman ? 0.164 : 0.193
  const valve = woman ? -0.152 : -0.185
  parts.push(tube(BLACK, 0.012, [[0, 0.227, z], [-0.11, h, 0.108], [-0.122, h + 0.01, woman ? -0.004 : -0.041],
    [-0.118, 0.092, woman ? -0.081 : -0.14], [-0.113, -0.024, valve]]),
    box(RUBBER, 0.032, 0.069, 0.037, -0.113, -0.047, valve),
    box(BLUE, 0.02, 0.013, 0.009, -0.113, -0.048, valve - 0.021))
  return join(...parts)
}

export function belt(woman: boolean) {
  const parts = [paint(new TorusGeometry(1, 0.067, 8, 32).rotateX(PI / 2).scale(0.163, 0.44, 0.131), BLACK)]
  for (let i = 0; i < 8; i++) {
    const a = i * PI / 4
    parts.push(paint(new BoxGeometry(0.077, 0.06, 0.032).rotateY(a), i === 4 ? METAL : RUBBER, sin(a) * 0.168, 0, cos(a) * 0.132))
  }
  const mesh = join(...parts)
  mesh.position.set(0, woman ? 0.097 : 0.124, woman ? 0.015 : -0.019)
  if (woman) mesh.scale.set(0.87, 1, 0.8)
  return mesh
}

export function computer() {
  const watch = join(
    paint(new TorusGeometry(0.035, 0.007, 8, 24).rotateX(PI / 2).scale(1, 2.6, 1), BLACK),
    paint(new CylinderGeometry(0.03, 0.029, 0.018, 20).rotateX(PI / 2), RUBBER, 0, 0, 0.039),
    paint(new CylinderGeometry(0.023, 0.023, 0.004, 20).rotateX(PI / 2), 0x163b46, 0, 0, 0.05),
  )
  const face = document.createElement('canvas')
  face.width = face.height = 128
  const ctx = face.getContext('2d')!
  const map = new CanvasTexture(face)
  map.colorSpace = SRGBColorSpace
  const screen = new Mesh(new CircleGeometry(0.022, 24), new MeshBasicNodeMaterial({ map }))
  screen.position.z = 0.0525
  watch.add(screen)
  let lastDepth = -1, lastSecond = -1, lastSpeed = -1
  return {
    watch,
    display(depth: number, seconds: number, rate: number) {
      const metres = Math.round(depth), clock = Math.floor(seconds), speed = Math.round(rate)
      if (metres === lastDepth && clock === lastSecond && speed === lastSpeed) return
      lastDepth = metres
      lastSecond = clock
      lastSpeed = speed
      ctx.fillStyle = '#08252d'
      ctx.fillRect(0, 0, 128, 128)
      ctx.textAlign = 'center'
      ctx.fillStyle = '#c2ffff'
      ctx.font = 'bold 38px monospace'
      ctx.fillText(metres + 'm', 64, 68)
      ctx.font = 'bold 19px monospace'
      ctx.fillText(Math.floor(clock / 60) + ':' + String(clock % 60).padStart(2, '0'), 64, 95)
      ctx.fillStyle = speed > 10 ? '#ff9d45' : '#4edcd0'
      ctx.font = 'bold 14px monospace'
      ctx.fillText(speed + ' m/min', 64, 29)
      map.needsUpdate = true
    },
  }
}

export function flipper(sign: number, long: boolean) {
  const blade = new BoxGeometry(1, 1, 1, 8, 1, 16)
  const p = blade.getAttribute('position')
  const length = long ? 0.72 : 0.398
  for (let i = 0; i < p.count; i++) {
    const t = 0.5 - p.getZ(i)
    const side = p.getX(i) * 2
    const edge = Math.abs(side)
    p.setXYZ(i, 0.032 * sign + side * (0.053 + 0.048 * Math.sqrt(t)),
      -0.077 - 0.034 * t + p.getY(i) * (0.009 + 0.01 * edge ** 10) + edge ** 4 * 0.016,
      -0.102 - length * t + 0.026 * t ** 8 * (1 - edge))
  }
  blade.computeVertexNormals()
  const bladeShape = paint(blade, long ? RUBBER : BLUE)
  const colours = bladeShape.getAttribute('color')
  const coords = bladeShape.getAttribute('position')
  const stripe = new Color(long ? BLUE : BLACK)
  for (let i = 0; i < colours.count; i++) {
    if (Math.abs(coords.getX(i) - sign * 0.032) > 0.047 + 0.041 * Math.sqrt(Math.max(0, (-coords.getZ(i) - 0.102) / length)))
      colours.setXYZ(i, stripe.r, stripe.g, stripe.b)
  }
  const sole = join(
    panel(BLACK, [[0, -0.048, 0.045, 0.032, 0.031], [0, -0.052, -0.007, 0.044, 0.048],
      [sign * 0.018, -0.061, -0.087, 0.048, 0.04], [sign * 0.032, -0.079, -0.144, 0.057, 0.03],
      [sign * 0.032, -0.085, -0.199, 0.05, 0.019], [sign * 0.032, -0.084, -0.221, 0.036, 0.009]]),
    tube(RUBBER, 0.005, [[-0.04, -0.05, -0.048], [-0.038, -0.036, 0.021], [0, -0.034, 0.05],
      [0.038, -0.036, 0.021], [0.04, -0.05, -0.048]]),
  )
  const fin = join(bladeShape)
  const vertices = fin.geometry.getAttribute('position')
  const base = vertices.array.slice()
  sole.add(fin)
  return {
    sole,
    flex(force: number) {
      for (let i = 0; i < vertices.count; i++) {
        const z = base[3 * i + 2]!
        const span = Math.max(0, -z - 0.2)
        const bend = force * span / (length - 0.098) * 0.53
        vertices.setY(i, base[3 * i + 1]! + span * bend)
        vertices.setZ(i, z + span * bend * bend * 0.66)
      }
      vertices.needsUpdate = true
      fin.geometry.computeVertexNormals()
    },
  }
}

/** Twin shrouded propellers. Local +Y points along the swimmer's arms. */
export function scooter() {
  const pieces = [
    oval(YELLOW, 0.112, 0.192, 0.082, 0, 0.066, 0),
    oval(RUBBER, 0.101, 0.117, 0.075, 0, -0.019, 0),
    box(BLACK, 0.11, 0.02, 0.066, 0, -0.114, 0.013),
    box(BLUE, 0.07, 0.021, 0.031, 0, -0.115, 0.013),
    box(RUBBER, 0.57, 0.049, 0.085, 0, 0.128, 0),
  ]
  const ring = (x: number, y: number, radius: number, width: number, color: number) =>
    paint(new TorusGeometry(radius, width, 6, 28).rotateX(PI / 2), color, x, y)
  for (const side of [-1, 1]) {
    const x = side * 0.307, grip = side * 0.174
    pieces.push(
      tube(BLACK, 0.017, [[grip, 0.125, -0.025], [grip, 0.086, -0.065], [grip, 0, -0.06],
        [grip, 0, 0.06], [grip, 0.086, 0.065], [grip, 0.125, 0.025]]),
      box(YELLOW, 0.039, 0.034, 0.031, grip, 0.009, 0.054),
      paint(new CylinderGeometry(0.111, 0.101, 0.156, 28, 1, true), RUBBER, x, 0.113),
      ring(x, 0.19, 0.109, 0.009, YELLOW), ring(x, 0.036, 0.1, 0.009, BLACK),
      ring(x, 0.031, 0.062, 0.004, BLACK), oval(METAL, 0.032, 0.08, 0.032, x, 0.1, 0),
    )
    for (let i = 0; i < 6; i++) {
      const angle = PI * i / 6
      pieces.push(paint(new BoxGeometry(0.2, 0.009, 0.005).rotateY(angle), BLACK, x, 0.035))
      pieces.push(paint(new BoxGeometry(0.083, 0.007, 0.036).rotateX(0.55).translate(0.055, 0, 0)
        .rotateY(angle * 2), METAL, x, 0.105))
    }
  }
  return join(...pieces)
}
