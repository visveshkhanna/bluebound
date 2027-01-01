import {
  BufferGeometry, CanvasTexture, Color, DoubleSide, Float32BufferAttribute, LatheGeometry,
  MeshLambertNodeMaterial, PlaneGeometry, SphereGeometry, SRGBColorSpace, Vector2, type Node,
} from 'three/webgpu'
import { positionGeometry, positionLocal, smoothstep, vec3 } from 'three/tsl'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { SwellNodes } from '../water/swell'
import type { Head } from './reef'

export const BRAIN = 12, ELKHORN = 13, BARREL = 14, TUBES = 15, FAN = 16, PLUME = 17, GRASS = 18
type Random = () => number

const variants = {
  [BRAIN]: [0.52, 0.48, 0xddbd79, 0xabba61],
  [ELKHORN]: [0.92, 0.68, 0xce934b, 0xe7b574],
  [BARREL]: [0.38, 0.73, 0x9c4b41, 0xaa6863],
  [TUBES]: [0.4, 0.62, 0xfca32c, 0xa16599],
  [FAN]: [0.69, 1.15, 0xb882bd, 0x8669a6],
  [PLUME]: [0.56, 0.91, 0xb69164, 0xb39797],
} as const satisfies Record<number, readonly number[]>

export function growth(shelf: Head, rand: Random, clearance: number): Head {
  const { x, y, z, r, h } = shelf
  const k = rand()
  const kind = k < 0.23 ? BRAIN : k < 0.41 && y > -5 ? ELKHORN : k < 0.54 ? BARREL : k < 0.67 ? TUBES : k < 0.83 ? FAN : PLUME
  const scale = 0.7 + rand() * 0.64
  const [radius, height, tint, shade] = variants[kind]
  return {
    shelf, x, y: y + h * 0.73, z, kind, angle: rand() * Math.PI * 2, aspect: 0.8 + rand() * 0.44,
    r: radius * r * scale, h: Math.min(clearance, height * r * scale), colour: rand() < 0.5 ? tint : shade,
  }
}

function paint(g: BufferGeometry, at: (x: number, y: number, z: number) => number) {
  const p = g.getAttribute('position')
  const rgb = []
  for (let i = 0; i < p.count; i++) {
    const light = at(p.getX(i), p.getY(i), p.getZ(i))
    rgb.push(light, light, light)
  }
  g.setAttribute('color', new Float32BufferAttribute(rgb, 3))
  return g
}

function sponge(tubes: boolean, rand: Random) {
  const parts: BufferGeometry[] = []
  for (let i = 0; i < (tubes ? 7 : 1); i++) {
    const room = tubes ? 0.26 : 0.99
    const shape = [[0.78, -0.43], [1, 0.17], [1, 0.46], [0.95, 0.77], [0.85, 0.98], [0.73, 1], [0.64, 0.97], [0.54, 0.61], [0.35, 0.3], [0, 0.23]]
    const g = new LatheGeometry(shape.map(([x, y]) => new Vector2(x, y)), tubes ? 12 : 32)
    const p = g.getAttribute('position')
    for (let n = 0; n < p.count; n++) {
      const x = p.getX(n), y = p.getY(n), z = p.getZ(n)
      const groove = 0.077 * Math.cos(Math.atan2(x, z) * 13 + y)
      const r = 1 + groove + 0.055 * Math.sin(17 * x + z * 5 + 13 * y)
      p.setXYZ(n, x * r, y + y * 0.04 * Math.sin(x * 7 + z * 5), z * r)
    }
    g.computeVertexNormals()
    paint(g, (x, y, z) => {
      const inside = Math.hypot(x, z) < 0.69
      return inside ? 0.035 + Math.max(0, y) ** 7 * 0.74 : 0.46 + y * 0.62 + rand() * 0.18
    })
    g.scale(room, i ? 0.5 + rand() * 0.51 : 1, room)
    if (i) g.rotateZ(-0.26 - rand() * 0.34).translate(0.4, 0, 0).rotateY(i * 1.047)
    parts.push(g)
  }
  return mergeGeometries(parts)
}

function elkhorn(rand: Random) {
  const parts: BufferGeometry[] = []
  for (let i = 0; i < 5; i++) {
    const yaw = i * 2.4 + rand() * 0.32
    const length = 0.52 + rand() * 0.46
    const branch = (reach: number, width: number, turn: number, x: number, y: number, z: number) => {
      const g = new SphereGeometry(1, 9, 8)
      const p = g.getAttribute('position')
      for (let j = 0; j < p.count; j++) {
        const t = (p.getY(j) + 1) / 2
        const rise = t * t * 0.52 + t * 0.28
        const lateral = p.getZ(j) * width * (0.82 + t * 0.52) + 0.046 * Math.sin(t * 8 + i)
        p.setXYZ(j, t * reach, rise * reach + p.getX(j) * width * 0.45 + 0.045 * Math.sin(lateral * 11 + t * 4), lateral)
      }
      g.rotateY(turn).translate(x, y, z).rotateY(yaw)
      g.computeVertexNormals()
      paint(g, (x, y, z) => 0.55 + 0.58 * y + rand() * 0.2 + Math.hypot(x, z) ** 6 * 0.45)
      parts.push(g)
    }
    branch(length, 0.26, 0, 0, -0.09, 0)
    for (let j = -1; j <= 1; j++) {
      branch(0.32 + rand() * 0.29, 0.085 + 0.046 * rand(), -j * 0.67, length * 0.66, length * 0.34 - 0.086, j * 0.13)
    }
  }
  return mergeGeometries(parts)
}

function brain(fallback: boolean) {
  const g = new SphereGeometry(1, fallback ? 46 : 64, fallback ? 30 : 42, 0, 2 * Math.PI, 0, 2.06)
  const p = g.getAttribute('position')
  const rgb = []
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const turn = 4 * Math.sin(4 * x + 3 * z) + 3.4 * Math.sin(7 * y - 3 * x) + 1.8 * Math.sin(8 * z - 5 * y)
    const fold = Math.sin(24 * x + turn + 4 * Math.sin(3 * z - y * 6))
    const r = 1 + 0.033 * fold + 0.043 * Math.sin(5 * z + 4 * y)
    const light = (0.67 + 0.32 * fold) * (0.69 + 0.36 * y)
    p.setXYZ(i, x * r, y * r, z * r)
    rgb.push(light, light, light)
  }
  g.setAttribute('color', new Float32BufferAttribute(rgb, 3))
  g.computeVertexNormals()
  return g
}

function gorgonian(plume: boolean, rand: Random) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 512
  const ctx = canvas.getContext('2d')!
  ctx.lineCap = 'round'
  const stroke = (x: number, y: number, a: number, b: number, w: number) => {
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(a, b)
    ctx.lineWidth = w
    const c = Math.floor(160 + 78 * rand())
    ctx.strokeStyle = 'rgb(' + [c, c, c].join(',') + ')'
    ctx.stroke()
  }
  const count = plume ? 12 : 83
  let previous: [number, number][] = []
  for (let i = 0; i < count; i++) {
    const spread = (i / (count - 1) - 0.5) * 2
    const h = (plume ? 310 + rand() * 126 : 453 - Math.abs(spread) ** 2.7 * 201) - 32 * rand()
    let x = 255, y = 474
    const row: [number, number][] = []
    for (let j = 1; j <= 56; j++) {
      const t = j / 56
      const u = 255 + spread * (plume ? 194 : 246) * Math.sin(t * 1.43) + 9 * Math.sin(t * 9 + spread * 7) + rand() * 5
      const v = 474 - t * h + 3 * rand()
      stroke(x, y, u, v, (plume || i % 9 === 0 ? 7 - 5 * t : 2.3))
      const other = previous[j - 1]
      if (plume) {
        const w = (12 + rand() * 16) * Math.sin(Math.PI * t) ** 0.52
        for (const sign of [-1, 1]) stroke(x, y, x + sign * w + spread * 9, y - 19 - 13 * rand(), 3.2)
      } else if (other && rand() < 0.69) stroke(x, y, other[0], other[1], 1.7)
      row.push([u, v])
      x = u
      y = v
    }
    previous = row
  }
  stroke(252, 513, 256, 470, 16)
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  const g = new PlaneGeometry(2, 1.1, 10, 9).translate(0, 0.45, 0)
  const p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) p.setZ(i, 0.23 * p.getY(i) * Math.sin(5 * p.getX(i) + 3 * p.getY(i)))
  g.computeVertexNormals()
  return { g: plume ? mergeGeometries([g, g.clone().rotateY(1.7).scale(0.7, 0.83, 0.7)]) : g, map }
}

function blades(rand: Random) {
  const positions = [], colours = [], indices = []
  const tip = new Color()
  for (let i = 0; i < 54; i++) {
    const angle = i * 2.4
    const reach = Math.sqrt(rand()), height = 0.46 + rand() * 0.54
    const x = reach * Math.cos(angle), z = reach * Math.sin(angle)
    const bend = rand() * 0.62 - 0.31
    for (let j = 0; j <= 3; j++) {
      const t = j / 3
      tip.setHex(0xd2dc6b).multiplyScalar(0.11 + t * 0.86)
      for (const side of [-1, 1]) {
        const w = side * (j === 3 ? 0.008 : 0.027)
        positions.push(x + bend * t * t + w * Math.cos(i), t * height - 0.16, z + w * Math.sin(i) + 0.12 * t)
        colours.push(tip.r, tip.g, tip.b)
      }
      const a = positions.length / 3 - 4
      if (j) indices.push(a, a + 1, a + 2, a + 2, a + 1, a + 3)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(positions, 3))
  g.setAttribute('color', new Float32BufferAttribute(colours, 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}

export function garden(
  add: (kind: number, g: BufferGeometry, m: MeshLambertNodeMaterial, limit: number, shadow: boolean) => void,
  swell: SwellNodes, rand: Random, fallback: boolean, normal: Node<'vec3'>, stone: Node<'vec3'>,
) {
  const stony = new MeshLambertNodeMaterial({ vertexColors: true, side: DoubleSide })
  stony.normalNode = normal
  stony.colorNode = stone.mul(1.45).add(0.6)
  add(BRAIN, brain(fallback), stony, 96, false)
  add(ELKHORN, elkhorn(rand), stony, 96, !fallback)
  add(TUBES, sponge(true, rand), stony, 96, !fallback)
  add(BARREL, sponge(false, rand), stony, 96, !fallback)
  const at = positionLocal.xz
  const sway = swell.sway(at, swell.sample(at).toVar(), positionLocal.y).mul(smoothstep(0, 1, positionGeometry.y))
  for (const k of [FAN, PLUME, GRASS]) {
    const { g, map } = k === GRASS ? { g: blades(rand), map: null } : gorgonian(k === PLUME, rand)
    const m = new MeshLambertNodeMaterial({ map, side: DoubleSide, alphaTest: map ? 0.34 : 0, vertexColors: !map })
    m.positionNode = positionLocal.add(vec3(sway.x, 0, sway.y).mul(map ? 0.85 : 0.36))
    add(k, g, m, k === GRASS ? 2048 : 192, !!map && !fallback)
  }
}
