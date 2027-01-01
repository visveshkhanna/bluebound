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

export function mask() {
  const group = new Group()
  const panes = []
  const parts = [
    oval(BLACK, 0.023, 0.028, 0.025, 0, -0.026, -0.053),
    box(RUBBER, 0.038, 0.012, 0.02, 0, 0.019, -0.053),
    paint(new TorusGeometry(1, 0.046, 6, 40).rotateX(PI / 2).scale(0.088, 0.23, 0.113), BLACK, 0, 0.006, 0.078),
  ]
  for (const s of [-1, 1]) {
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

export function jacket(woman: boolean) {
  const z = woman ? 0.251 : 0.226
  const parts = [
    oval(BLACK, 0.18, 0.235, 0.078, 0, -0.07, z - 0.104),
    can(METAL, 0.085, 0.45, -0.08, z), oval(METAL, 0.085, 0.069, 0.085, 0, 0.145, z),
    can(BLACK, 0.09, 0.06, -0.29, z), can(YELLOW, 0.086, 0.037, 0.119, z),
    can(RUBBER, 0.088, 0.052, -0.006, z), can(RUBBER, 0.088, 0.052, -0.21, z),
    can(METAL, 0.025, 0.047, 0.216, z), box(BLACK, 0.092, 0.029, 0.036, 0, 0.242, z),
    box(RUBBER, 0.24, 0.032, 0.02, 0, -0.095, -0.155),
    box(METAL, 0.054, 0.04, 0.023, 0, -0.095, -0.163),
  ]
  for (const s of [-1, 1]) {
    const strap = tube(BLACK, 0.032, [[s * 0.11, 0.04, 0.118], [s * 0.122, 0.174, 0.045], [s * 0.115, 0.141, -0.072], [s * 0.1, 0, -0.145], [s * 0.126, -0.192, -0.118]])
    parts.push(
      strap, oval(RUBBER, 0.083, 0.15, 0.148, s * 0.128, -0.19, 0.012),
      oval(BLACK, 0.055, 0.172, 0.079, s * 0.119, -0.062, z - 0.07),
      box(BLUE, 0.061, 0.016, 0.015, s * 0.102, -0.017, -0.174),
      box(RUBBER, 0.068, 0.056, 0.026, s * 0.108, -0.069, -0.164),
      box(METAL, 0.057, 0.01, 0.018, s * 0.11, -0.057, -0.174),
    )
  }
  parts.push(tube(BLACK, 0.015, [[0, 0.24, z], [-0.153, 0.19, 0.129], [-0.163, 0.19, -0.045], [-0.143, 0.077, -0.166], [-0.123, -0.055, -0.192]]))
  const mesh = join(...parts)
  if (woman) mesh.scale.set(0.9, 0.91, 0.89)
  return mesh
}

export function belt(woman: boolean) {
  const parts = [paint(new TorusGeometry(1, 0.067, 8, 32).rotateX(PI / 2).scale(0.163, 0.44, 0.131), BLACK)]
  for (let i = 0; i < 8; i++) {
    const a = i * PI / 4
    parts.push(paint(new BoxGeometry(0.077, 0.06, 0.032).rotateY(a), i === 4 ? METAL : RUBBER, sin(a) * 0.168, 0, cos(a) * 0.132))
  }
  const mesh = join(...parts)
  mesh.position.set(0, woman ? 0.097 : 0.124, woman ? 0.015 : -0.019)
  if (woman) mesh.scale.set(0.95, 1, 0.86)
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
    oval(BLACK, 0.066, 0.059, 0.15, sign * 0.019, -0.056, -0.071),
    oval(RUBBER, 0.071, 0.046, 0.109, sign * 0.032, -0.074, -0.134),
    paint(new TorusGeometry(1, 0.105, 6, 18).rotateX(PI / 2).scale(0.049, 0.12, 0.067), BLACK, 0, -0.022, 0),
  )
  const fin = join(bladeShape)
  const vertices = fin.geometry.getAttribute('position')
  const base = vertices.array.slice()
  sole.add(fin)
  return {
    sole,
    flex(force: number) {
      for (let i = 0; i < vertices.count; i++) {
        const t = Math.max(0, -base[3 * i + 2]! - 0.19) / length
        vertices.setY(i, base[3 * i + 1]! + force * length * t * t * 0.37)
      }
      vertices.needsUpdate = true
      fin.geometry.computeVertexNormals()
    },
  }
}
