import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshStandardNodeMaterial,
  SRGBColorSpace,
  Vector3,
  type Object3D,
} from 'three/webgpu'
import { BOARDS, LEASH, type Board } from '../sim/surf'
import type { Frame, Layer } from './stage'

interface Shape {
  /** Outline towards the nose and the tail: how soon it narrows, and how round it ends. */
  nose: [number, number]
  tail: [number, number]
  /** Width left at the very end, as a share of the widest part. */
  ends: [number, number]
  fins: 'three' | 'one' | 'none'
  deck: string
  stripe: string
  under: string
  design: 'band' | 'lines' | 'panels' | 'plain' | 'corner'
  /** Foam boards are matt, glassed ones shine. */
  rough: number
}

const SHAPES: Record<string, Shape> = {
  softtop: { nose: [2.6, 0.62], tail: [3, 0.7], ends: [0, 0.5], fins: 'three', deck: '#3f8fb5', stripe: '#f2efe6', under: '#e9e6dc', design: 'band', rough: 0.72 },
  longboard: { nose: [3, 0.56], tail: [2.7, 0.75], ends: [0, 0.5], fins: 'one', deck: '#efe3c4', stripe: '#a63f2c', under: '#e9dcbb', design: 'panels', rough: 0.2 },
  shortboard: { nose: [2.05, 0.86], tail: [2.6, 0.8], ends: [0, 0.56], fins: 'three', deck: '#f6f6f2', stripe: '#2d7f86', under: '#f4f4f1', design: 'lines', rough: 0.22 },
  gun: { nose: [1.9, 0.92], tail: [2.1, 0.9], ends: [0, 0], fins: 'three', deck: '#e6b23c', stripe: '#1e2f45', under: '#e0a92f', design: 'lines', rough: 0.2 },
  bodyboard: { nose: [2.4, 0.5], tail: [3.2, 0.8], ends: [0.6, 0.78], fins: 'none', deck: '#23324a', stripe: '#f0a43a', under: '#f0a43a', design: 'corner', rough: 0.6 },
}
const ROWS = 48
/** Points across the deck from rail to rail, and as many back along the bottom. */
const ACROSS = 13
const { abs, max, min, sin, cos, sqrt, PI, hypot } = Math

/** Half the width `z` metres behind the middle. */
export function halfWidth(b: Board, z: number): number {
  const shape = SHAPES[b.id]!
  const s = min(1, abs(z) / (b.length / 2))
  const [when, round] = z < 0 ? shape.nose : shape.tail
  const left = z < 0 ? shape.ends[0] : shape.ends[1]
  const narrow = left + (1 - left) * (1 - s ** when) ** round
  return (b.width / 2) * narrow * sqrt(1 - s ** 46)
}

/** How high the deck lies over its middle, `z` metres behind it. The nose turns up, and the tail a little. */
export function deckAt(b: Board, z: number): number {
  const s = z / (b.length / 2)
  const up = s < 0 ? b.rocker * max(0, -s - 0.08) ** 2.4 : b.rocker * 0.32 * s ** 2.4
  return up - 0.3 * (b.thick - thickness(b, z))
}

const thickness = (b: Board, z: number) => b.thick * (1 - 0.72 * min(1, abs(z) / (b.length / 2)) ** 3)

function hull(b: Board): BufferGeometry {
  const at: number[] = []
  const uv: number[] = []
  const index: number[] = []
  const round = ACROSS * 2
  for (let i = 0; i <= ROWS; i++) {
    // Closer together at the ends, where the outline bends.
    const z = (-cos((PI * i) / ROWS) * b.length) / 2
    const wide = max(0.0015, halfWidth(b, z))
    const deep = thickness(b, z)
    const top = deckAt(b, z)
    for (let j = 0; j < round; j++) {
      const below = j >= ACROSS
      const k = (below ? round - 1 - j : j) / (ACROSS - 1)
      const x = -cos(PI * k)
      const edge = sqrt(max(0, 1 - abs(x) ** 3.2))
      // The rail lies nearer to the bottom than to the deck.
      const y = below ? top - deep * (0.62 + 0.38 * edge) : top - deep * 0.62 * (1 - edge) + 0.006 * (1 - x * x)
      at.push(x * wide, y, z)
      uv.push((below ? 0.75 : 0.25) + (x * wide) / b.width / 2.04, 0.5 - z / b.length)
    }
  }
  for (let i = 0; i < ROWS; i++)
    for (let j = 0; j < round; j++) {
      const a = i * round + j, c = i * round + ((j + 1) % round)
      index.push(a, a + round, c, c, a + round, c + round)
    }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3))
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

/** One swept fin: base, height, and how far its tip lies behind, in metres. */
function fin(base: number, tall: number, rake: number): BufferGeometry {
  const at: number[] = []
  const index: number[] = []
  const rows = 9
  for (let i = 0; i <= rows; i++) {
    const t = i / rows
    const lead = -base / 2 + rake * t ** 1.5 + base * 0.25 * t ** 5
    const trail = base / 2 + rake * t ** 2.6 * 0.9 - base * 0.06 * sin(PI * t)
    const middle = (lead + trail) / 2
    const thick = 0.0045 * (1 - 0.7 * t)
    for (const [x, z] of [[0, lead], [thick, middle], [0, max(trail, lead + 0.002)], [-thick, middle]] as const) at.push(x, -tall * t, z)
  }
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < 4; j++) {
      const a = i * 4 + j, c = i * 4 + ((j + 1) % 4)
      index.push(a, c, a + 4, c, c + 4, a + 4)
    }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

function paint(b: Board): CanvasTexture {
  const shape = SHAPES[b.id]!
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 1024
  const g = c.getContext('2d')!
  g.fillStyle = shape.deck
  g.fillRect(0, 0, 256, 1024)
  g.fillStyle = shape.under
  g.fillRect(256, 0, 256, 1024)
  g.fillStyle = g.strokeStyle = shape.stripe
  for (const x of [0, 256]) {
    g.save()
    g.beginPath()
    g.rect(x, 0, 256, 1024)
    g.clip()
    if (shape.design === 'band') {
      g.fillRect(x, 205, 256, 46)
      g.fillRect(x, 266, 256, 14)
    } else if (shape.design === 'panels') {
      g.globalAlpha = 0.92
      g.fillRect(x, 0, 62, 1024)
      g.fillRect(x + 194, 0, 62, 1024)
      g.globalAlpha = 1
      g.fillStyle = shape.deck
      g.fillRect(x + 66, 0, 5, 1024)
      g.fillRect(x + 185, 0, 5, 1024)
      g.fillStyle = shape.stripe
    } else if (shape.design === 'lines') {
      g.lineWidth = 11
      for (const [y, wide] of [[330, 11], [356, 5]] as const) {
        g.lineWidth = wide
        g.beginPath()
        g.moveTo(x, y + 90)
        g.quadraticCurveTo(x + 128, y - 70, x + 256, y + 90)
        g.stroke()
      }
    } else if (shape.design === 'corner' && x === 0) {
      g.beginPath()
      g.moveTo(0, 0)
      g.lineTo(256, 0)
      g.lineTo(256, 90)
      g.lineTo(0, 250)
      g.fill()
    }
    g.restore()
  }
  if (b.id !== 'bodyboard') {
    g.fillStyle = b.id === 'softtop' ? 'rgba(20,50,70,.25)' : 'rgba(120,84,44,.75)'
    for (const x of [127, 383]) g.fillRect(x, 0, 2.5, 1024)
  }
  // Wax where the feet and chest go, rubbed on in small bumps.
  if (b.id !== 'bodyboard' && b.id !== 'softtop') {
    let seed = 7
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let i = 0; i < 5200; i++) {
      const u = (random() + random()) / 2
      const v = 0.33 + 0.55 * random()
      g.fillStyle = `rgba(${random() > 0.45 ? '255,255,250' : '150,146,132'},${0.05 + 0.13 * random()})`
      g.beginPath()
      g.arc(28 + 200 * u, 1024 * v, 1 + 2.6 * random(), 0, 7)
      g.fill()
    }
  }
  // A grip pad at the tail, where the back foot pushes.
  if (b.id === 'shortboard') {
    g.fillStyle = '#23282c'
    for (let i = 0; i < 3; i++) g.fillRect(66 + i * 42, 838, 39, 118)
    g.fillStyle = 'rgba(255,255,255,.06)'
    for (let y = 840; y < 954; y += 7) g.fillRect(66, y, 123, 2)
  }
  const map = new CanvasTexture(c)
  map.colorSpace = SRGBColorSpace
  map.flipY = true
  map.anisotropy = 8
  return map
}

interface Kind {
  board: Board
  root: Group
}

function make(b: Board): Kind {
  const shape = SHAPES[b.id]!
  const root = new Group()
  const body = new Mesh(hull(b), new MeshStandardNodeMaterial({ map: paint(b), roughness: shape.rough, metalness: 0, side: DoubleSide }))
  root.add(body)
  const half = b.length / 2
  const plastic = new MeshStandardNodeMaterial({ color: 0x20262b, roughness: 0.35, side: DoubleSide })
  const sets: [number, number, number, number, number][] =
    shape.fins === 'one' ? [[0, half - 0.3, 0.19, 0.235, 0.13]]
      : shape.fins === 'three' ? [[0, half - 0.11, 0.105, 0.115, 0.07], [-0.13, half - 0.3, 0.11, 0.115, 0.075], [0.13, half - 0.3, 0.11, 0.115, 0.075]]
        : []
  for (const [x, z, base, tall, rake] of sets) {
    const f = new Mesh(fin(base, tall, rake), plastic)
    const out = min(abs(x), halfWidth(b, z) - 0.035) * Math.sign(x)
    f.position.set(out, deckAt(b, z) - thickness(b, z) + 0.004, z)
    f.rotation.set(0, Math.sign(x) * 0.05, Math.sign(x) * 0.1)
    root.add(f)
  }
  if (b.id !== 'bodyboard') {
    const plug = new Mesh(new CylinderGeometry(0.014, 0.014, 0.008, 12), plastic)
    plug.position.set(0, deckAt(b, half - 0.12) + 0.005, half - 0.12)
    root.add(plug)
  }
  root.traverse((o) => (o.castShadow = o.receiveShadow = true))
  return { board: b, root }
}

/** What the picture of a surfer tells about the board that goes with them. */
export interface Carried {
  board: string
  /** The middle of the deck in the world, x to the right rail and -z to the nose. */
  place: Matrix4
  /** World position of the ankle the cord is tied to. Left out while it is rolled up. */
  ankle?: Vector3
}

const CORD = 18
const AROUND = 6

/** Every board in the picture: under arms, under feet, adrift on a cord, and waiting in a rack. */
export class Boards implements Layer {
  readonly object = new Group()
  private readonly kinds = new Map<string, Kind>()
  private readonly shown = new Map<string, { id: string; root: Object3D; cord: Mesh }>()
  private readonly cordLook = new MeshStandardNodeMaterial({ color: 0x1c2126, roughness: 0.5 })
  private readonly from = new Vector3()
  private readonly point = new Vector3()

  /** `riders` gives whoever has a board, by id, each time it is asked. */
  constructor(private readonly riders: () => Iterable<readonly [string, Carried]>, private readonly waterAt: (x: number, z: number) => number) {}

  private kind(id: string): Kind {
    let k = this.kinds.get(id)
    if (!k) this.kinds.set(id, (k = make(BOARDS[id]!)))
    return k
  }

  /** Something to compile the shaders with before the first board is drawn. */
  get sample(): Object3D {
    const g = new Group()
    for (const id in BOARDS) g.add(this.kind(id).root.clone())
    const cord = this.cord()
    cord.addEventListener('dispose', () => cord.geometry.dispose())
    g.add(cord)
    return g
  }

  /** A wooden rack with a board of each kind, standing at a point of the sand. */
  rack(x: number, z: number, yaw: number, groundAt: (x: number, z: number) => number): Object3D {
    const root = new Group()
    root.name = 'rack'
    const wood = new MeshStandardNodeMaterial({ color: 0x8a6b48, roughness: 0.85 })
    const beam = (length: number, px: number, py: number, pz: number, rx: number, rz: number, thick = 0.035) => {
      const m = new Mesh(new CylinderGeometry(thick, thick * 1.08, length, 10), wood)
      m.position.set(px, py, pz)
      m.rotation.set(rx, 0, rz)
      root.add(m)
    }
    for (const side of [-1, 1]) {
      beam(1.75, side * 1.75, 0.7, 0.2, 0.28, 0)
      beam(1.75, side * 1.75, 0.7, -0.28, -0.28, 0)
    }
    beam(3.8, 0, 1.28, 0.06, 0, PI / 2, 0.032)
    beam(3.8, 0, 0.32, 0.36, 0, PI / 2, 0.028)
    let place = -1.45
    for (const id of ['softtop', 'longboard', 'shortboard', 'gun', 'bodyboard']) {
      const b = BOARDS[id]!
      const m = this.kind(id).root.clone()
      const tip = 0.24
      // Nose up, leaning back on the upper beam with the deck towards whoever comes for it.
      m.rotation.set(PI / 2 - tip, 0, 0)
      m.position.set(place, (b.length / 2) * cos(tip) - 0.06, 0.42 - sin(tip) * (b.length / 2) + 0.02)
      root.add(m)
      place += 0.72
    }
    root.traverse((o) => (o.castShadow = o.receiveShadow = true))
    root.position.set(x, groundAt(x, z), z)
    root.rotation.y = yaw
    return root
  }

  update({ camera }: Frame): void {
    const { shown } = this
    for (const s of shown.values()) s.root.visible = s.cord.visible = false
    for (const [who, c] of this.riders()) {
      let s = shown.get(who)
      if (s && s.id !== c.board) {
        this.object.remove(s.root, s.cord)
        s.root.traverse(o => o.dispose())
        s.cord.dispose()
        s.cord.geometry.dispose()
        s = undefined
      }
      if (!s) {
        const root = this.kind(c.board).root.clone()
        root.matrixAutoUpdate = false
        s = { id: c.board, root, cord: this.cord() }
        shown.set(who, s)
        this.object.add(root, s.cord)
      }
      s.root.visible = true
      s.root.matrix.copy(c.place)
      s.root.matrixWorldNeedsUpdate = true
      const near = this.from.setFromMatrixPosition(c.place).distanceToSquared(camera.position) < 45 ** 2
      if (c.ankle && near) {
        s.cord.visible = true
        this.hang(s.cord.geometry, c)
      }
    }
  }

  private cord(): Mesh {
    const g = new BufferGeometry()
    const index: number[] = []
    for (let i = 0; i < CORD; i++)
      for (let j = 0; j < AROUND; j++) {
        const a = i * AROUND + j, b = i * AROUND + ((j + 1) % AROUND)
        index.push(a, b, a + AROUND, b, b + AROUND, a + AROUND)
      }
    g.setIndex(index)
    for (const name of ['position', 'normal']) {
      const a = new BufferAttribute(new Float32Array((CORD + 1) * AROUND * 3), 3)
      g.setAttribute(name, a)
    }
    const m = new Mesh(g, this.cordLook)
    m.frustumCulled = false
    return m
  }

  /** From the plug at the tail to the ankle, in as wide a bow as its length leaves over. */
  private hang(g: BufferGeometry, c: Carried): void {
    const b = BOARDS[c.board]!
    const { from, point } = this
    const end = c.ankle!
    const z = b.length / 2 - 0.12
    from.set(0, deckAt(b, z) + 0.012, z).applyMatrix4(c.place)
    const dx = end.x - from.x, dy = end.y - from.y, dz = end.z - from.z
    const far = hypot(dx, dy, dz)
    const flat = max(0.01, hypot(dx, dz))
    const spare = sqrt(max(0, LEASH ** 2 - far ** 2))
    const bow = 0.3 * min(0.9, spare)
    const at = g.getAttribute('position') as BufferAttribute
    const normal = g.getAttribute('normal') as BufferAttribute
    for (let i = 0; i <= CORD; i++) {
      const t = i / CORD
      const k = sin(PI * t)
      point.set(from.x + dx * t + ((-dz / flat) * k * bow), from.y + dy * t, from.z + dz * t + (dx / flat) * k * bow)
      const level = this.waterAt(point.x, point.z) - 0.015
      // It sinks a little way, or lies on the deck.
      point.y = max(min(point.y, max(point.y - 0.25 * k, level)), point.y - 0.25 * k) + 0.008
      for (let j = 0; j < AROUND; j++) {
        const a = (2 * PI * j) / AROUND
        const nx = (-dz / flat) * cos(a), ny = sin(a), nz = (dx / flat) * cos(a)
        at.setXYZ(i * AROUND + j, point.x + nx * 0.0042, point.y + ny * 0.0042, point.z + nz * 0.0042)
        normal.setXYZ(i * AROUND + j, nx, ny, nz)
      }
    }
    at.needsUpdate = normal.needsUpdate = true
  }
}

export function rescueBoard() {
  return make(BOARDS.longboard!).root
}
