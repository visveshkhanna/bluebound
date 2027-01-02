import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CircleGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh,
  MeshStandardNodeMaterial, Object3D, Path, PlaneGeometry, Shape, ShapeGeometry, SRGBColorSpace, TubeGeometry, CatmullRomCurve3, Vector3, type Material, type Texture,
} from 'three/webgpu'
import { attribute, float, positionGeometry, positionLocal, sin, texture, uniform, vec3, vertexColor } from 'three/tsl'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { depthAt, laneAt, type PoolPlan } from '../../site/pool'
import type { Area } from '../../site/site'
import type { Frame, Layer } from '../stage'
import type { Daylight } from '../water/sun'
import { paving, ropesOf, tiles } from './tiles'

const WHITE = 0xdcdedb, CONCRETE = 0xa7a49b, BLUE = 0x0f4c86, DEEP = 0x0b2c55, RED = 0xb3261e, YELLOW = 0xd9a514, GREEN = 0x1f7a3d, RUBBER = 0x26292b, WOOD = 0x8f6a45

type Corner = [number, number, number]

/** A flat four-sided face, corners counter-clockwise from the front, cut into `n` along its first side. */
function quad(a: Corner, b: Corner, c: Corner, d: Corner, n = 1): BufferGeometry {
  const at: number[] = []
  const index: number[] = []
  const mix = (p: Corner, q: Corner, t: number) => p.map((v, i) => v + (q[i]! - v) * t)
  for (let i = 0; i <= n; i++) at.push(...mix(a, b, i / n), ...mix(d, c, i / n))
  for (let i = 0; i < n; i++) index.push(2 * i, 2 * i + 2, 2 * i + 3, 2 * i, 2 * i + 3, 2 * i + 1)
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(at, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

/** Collects plain parts that share a material. */
class Parts {
  private readonly list: BufferGeometry[] = []

  add(g: BufferGeometry, hex: number): this {
    const plain = g.index ? g.toNonIndexed() : g
    const n = plain.getAttribute('position').count
    const c = new Color(hex)
    const colours = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) c.toArray(colours, i * 3)
    plain.setAttribute('color', new BufferAttribute(colours, 3))
    plain.deleteAttribute('uv')
    this.list.push(plain)
    return this
  }

  box(hex: number, { west, east, north, south }: Area, low: number, high: number): this {
    return this.add(new BoxGeometry(east - west, high - low, south - north).translate((east + west) / 2, (high + low) / 2, (north + south) / 2), hex)
  }

  rod(hex: number, r: number, ...points: Corner[]): this {
    const way = new CatmullRomCurve3(points.map((p) => new Vector3(...p)), false, 'catmullrom', 0.18)
    return this.add(new TubeGeometry(way, Math.max(2, points.length * 5), r, 8), hex)
  }

  mesh(material: Material): Mesh {
    const mesh = new Mesh(mergeGeometries(this.list), material)
    mesh.castShadow = mesh.receiveShadow = true
    return mesh
  }
}

/** Words and numbers, cut from one picture. */
function signs(words: readonly string[]) {
  const wide = 512, high = 96
  const canvas = document.createElement('canvas')
  canvas.width = wide
  canvas.height = high * words.length
  const ink = canvas.getContext('2d')!
  ink.textAlign = 'center'
  ink.textBaseline = 'middle'
  words.forEach((word, i) => {
    ink.fillStyle = '#eef0ee'
    ink.fillRect(0, i * high, wide, high)
    ink.fillStyle = '#10386b'
    ink.font = '600 68px "Helvetica Neue", Arial, sans-serif'
    ink.fillText(word, wide / 2, (i + 0.53) * high, wide - 24)
  })
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 8
  const list: BufferGeometry[] = []
  return {
    /** Puts a word up, `tall` metres high. `share` is how much of the strip's width to keep. */
    put(word: string, tall: number, share: number, place: (o: Object3D) => void) {
      const g = new PlaneGeometry((tall * wide * share) / high, tall)
      const uv = g.getAttribute('uv')
      const row = words.indexOf(word)
      for (let i = 0; i < 4; i++) uv.setXY(i, 0.5 + (uv.getX(i) - 0.5) * share, 1 - (row + 1 - uv.getY(i)) / words.length)
      const at = new Object3D()
      place(at)
      at.updateMatrix()
      list.push(g.applyMatrix4(at.matrix))
    },
    mesh() {
      const mesh = new Mesh(mergeGeometries(list), new MeshStandardNodeMaterial({ map, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }))
      mesh.receiveShadow = true
      return mesh
    },
  }
}

/** A face with sixty marks, and a hand that goes round once a minute. */
function clockFace(): Texture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ink = canvas.getContext('2d')!
  ink.fillStyle = '#f2f2ee'
  ink.fillRect(0, 0, size, size)
  ink.translate(size / 2, size / 2)
  ink.fillStyle = '#14171a'
  ink.textAlign = 'center'
  ink.textBaseline = 'middle'
  ink.font = '700 27px "Helvetica Neue", Arial, sans-serif'
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * 2 * Math.PI
    ink.save()
    ink.rotate(a)
    ink.fillRect(i % 5 ? -1 : -2.5, -120, i % 5 ? 2 : 5, i % 5 ? 9 : 15)
    ink.restore()
    if (i % 5 === 0) ink.fillText(String(i || 60), Math.sin(a) * 86, -Math.cos(a) * 86)
  }
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 8
  return map
}

/** The floats of one rope, lying north to south about its middle. Red for the last five metres at each end. */
function rope(long: number, hex: number): BufferGeometry {
  const sides = 8, gap = 0.125
  const profile = [[0.006, 0.016], [0.016, 0.052], [0.1, 0.052], [0.11, 0.016]] as const
  const count = Math.floor(long / gap)
  const at: number[] = [], normal: number[] = [], colours: number[] = [], index: number[] = []
  const c = new Color()
  for (let f = 0; f < count; f++) {
    const z = (f - count / 2) * gap
    const end = long / 2 - Math.abs(z) < 5
    c.setHex(end ? RED : f % 8 < 4 ? hex : WHITE)
    profile.forEach(([d, r], k) => {
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * 2 * Math.PI
        at.push(Math.cos(a) * r, Math.sin(a) * r, z + d)
        const lie = k === 0 ? -0.5 : k === 3 ? 0.5 : 0
        normal.push(Math.cos(a), Math.sin(a), lie)
        colours.push(c.r, c.g, c.b)
      }
    })
    const first = f * profile.length * (sides + 1)
    for (let k = 0; k < (f + 1 < count ? 4 : 3); k++) {
      for (let i = 0; i < sides; i++) {
        const a = first + k * (sides + 1) + i, b = a + sides + 1
        index.push(a, a + 1, b, b, a + 1, b + 1)
      }
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(at, 3))
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3))
  g.setAttribute('color', new Float32BufferAttribute(colours, 3))
  g.setIndex(index)
  return g
}

/** An outdoor swimming pool: the basin and everything people have put round it. */
export class Pool implements Layer {
  readonly object = new Group()
  private readonly wind = uniform(0)
  private readonly hands: Mesh[] = []

  constructor(private readonly plan: PoolPlan, noise: Texture, light: Daylight) {
    const { basin, deck, steps, paved } = plan
    const solid = (g: BufferGeometry[], m: Material) => {
      const mesh = new Mesh(mergeGeometries(g.map((o) => (o.index ? o.toNonIndexed() : o))), m)
      mesh.receiveShadow = true
      this.object.add(mesh)
      return mesh
    }
    const painted = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.55 })
    const chrome = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.18, metalness: 0.95 })
    const paint = new Parts(), metal = new Parts()

    // ---- the basin
    const { west: W, east: E, north: N, south: S } = basin
    const zs = plan.floor.map(([z]) => z)
    const floors: BufferGeometry[] = [], walls: BufferGeometry[] = []
    const wall = (x: number, from: number, to: number, side: 1 | -1) => {
      // Cut where the floor bends, so that the wall ends on it.
      const cuts = [from, ...zs.filter((z) => z > from && z < to).reverse(), to]
      cuts.slice(1).forEach((z, i) => {
        const a = cuts[i]!
        const [p, q] = side > 0 ? [z, a] : [a, z]
        walls.push(quad([x, -depthAt(plan, p), p], [x, -depthAt(plan, q), q], [x, deck, q], [x, deck, p]))
      })
    }
    zs.slice(1).forEach((z, i) => {
      const a = zs[i]!
      floors.push(quad([W, -depthAt(plan, a), a], [E, -depthAt(plan, a), a], [E, -depthAt(plan, z), z], [W, -depthAt(plan, z), z]))
    })
    wall(W, N, S, 1)
    wall(E, N, steps.north, -1)
    wall(E, steps.south, S, -1)
    walls.push(quad([W, -depthAt(plan, N), N], [E, -depthAt(plan, N), N], [E, deck, N], [W, deck, N]))
    walls.push(quad([E, -depthAt(plan, S), S], [W, -depthAt(plan, S), S], [W, deck, S], [E, deck, S]))
    solid(floors, tiles(plan, noise, light, 'floor'))

    // ---- steps down into the shallow end
    const low = -depthAt(plan, steps.north)
    const count = 9
    const going = (steps.east - E) / count, rise = (deck - low) / count
    const treads: BufferGeometry[] = []
    for (let k = 0; k < count; k++) {
      const x = E + k * going, y = low + (k + 0.5) * rise
      treads.push(quad([x, y, steps.south], [x + going, y, steps.south], [x + going, y, steps.north], [x, y, steps.north]))
      treads.push(quad([x, y - rise, steps.north], [x, y - rise, steps.south], [x, y, steps.south], [x, y, steps.north]))
      paint.box(DEEP, { west: x - 0.006, east: x + 0.05, north: steps.north, south: steps.south }, y - 0.045, y + 0.004)
    }
    walls.push(quad([E, low, steps.north], [steps.east, low, steps.north], [steps.east, deck, steps.north], [E, deck, steps.north]))
    walls.push(quad([steps.east, low, steps.south], [E, low, steps.south], [E, deck, steps.south], [steps.east, deck, steps.south]))
    solid(treads, tiles(plan, noise, light, 'step'))
    solid(walls, tiles(plan, noise, light, 'wall'))
    for (const z of [steps.north + 0.18, (steps.north + steps.south) / 2, steps.south - 0.18]) {
      metal.rod(0xd3d8da, 0.021, [E + 0.25, low, z], [E + 0.25, low + 0.9, z], [E + 0.5, low + 1.06, z], [steps.east - 0.15, deck + 0.94, z], [steps.east + 0.3, deck + 0.9, z], [steps.east + 0.34, deck, z])
    }

    // ---- the deck
    const outline = new Shape().moveTo(paved.west, -paved.south).lineTo(paved.east, -paved.south).lineTo(paved.east, -paved.north).lineTo(paved.west, -paved.north).closePath()
    outline.holes.push(new Path()
      .moveTo(W, -S).lineTo(W, -N).lineTo(E, -N).lineTo(E, -steps.north).lineTo(steps.east, -steps.north).lineTo(steps.east, -steps.south).lineTo(E, -steps.south).lineTo(E, -S).closePath())
    const slabs = new ShapeGeometry(outline).rotateX(-Math.PI / 2).translate(0, deck + 0.004, 0)
    slabs.deleteAttribute('uv')
    solid([slabs], paving(plan, noise, light))

    this.platform(paint, metal)
    this.blocks(paint)
    this.seats(paint)
    this.house(paint, noise, light)
    this.rails(metal)
    this.object.add(paint.mesh(painted), metal.mesh(chrome))
    this.ropes()
    this.flags(metal)
    this.clocks()
    this.words()
    this.bulbs(light)
  }

  private platform(paint: Parts, metal: Parts) {
    const { platform: p, deck } = this.plan
    paint.box(WHITE, { ...p, south: p.south - 0.25 }, deck, p.height - 0.16)
    paint.box(BLUE, { ...p, south: p.south + 0.32 }, p.height - 0.16, p.height + 0.004)
    const count = 17
    const going = p.stairs / count, rise = (p.height - deck) / count
    for (let k = 0; k < count; k++) {
      const north = p.north - p.stairs + k * going
      paint.box(k % 2 ? 0xb9bab5 : 0xc3c4bf, { west: p.west + 0.2, east: p.east - 0.2, north, south: north + going }, deck, deck + (k + 0.6) * rise)
    }
    for (const x of [p.west + 0.08, p.east - 0.08]) {
      const foot = p.north - p.stairs
      for (const high of [0.55, 1.02]) metal.rod(0xd3d8da, 0.021, [x, deck + high, foot], [x, p.height + high, p.north], [x, p.height + high, p.south - 0.5])
      for (const [z, y] of [[foot, deck], [foot + p.stairs / 2, (deck + p.height) / 2], [p.north, p.height], [(p.north + p.south) / 2, p.height], [p.south - 0.5, p.height]] as const) {
        metal.rod(0xd3d8da, 0.021, [x, y, z], [x, y + 1.02, z])
      }
    }
  }

  /** Something to dive from at the head of every lane. */
  private blocks(paint: Parts) {
    const { plan } = this
    const { deck, basin } = plan
    for (let n = 0; n < plan.lanes; n++) {
      const x = laneAt(plan, n), z = basin.south + 0.42
      paint.add(new BoxGeometry(0.34, 0.5, 0.42).translate(x, deck + 0.25, z + 0.04), WHITE)
      paint.add(new BoxGeometry(0.54, 0.05, 0.66).rotateX(0.13).translate(x, deck + 0.54, z), RUBBER)
      paint.add(new BoxGeometry(0.56, 0.035, 0.68).rotateX(0.13).translate(x, deck + 0.505, z), BLUE)
    }
  }

  private seats(paint: Parts) {
    const { stand, deck } = this.plan
    stand.tiers.forEach((west, k) => {
      const top = deck + 0.45 * (k + 1)
      paint.box(CONCRETE, { ...stand, west }, deck - 0.1, top - 0.05)
      for (let i = 0; i < 3; i++) paint.box(i === 1 ? 0x9b744d : WOOD, { west: west + 0.06 + i * 0.13, east: west + 0.17 + i * 0.13, north: stand.north + 0.1, south: stand.south - 0.1 }, top - 0.05, top + 0.0)
    })
  }

  private house(paint: Parts, noise: Texture, light: Daylight) {
    const { clubhouse: c, deck } = this.plan
    const top = deck + 3.3
    paint.box(0xd9d5ca, c, deck - 0.2, top)
    paint.box(0x54585a, { west: c.west - 0.5, east: c.east + 1.5, north: c.north - 0.5, south: c.south + 0.5 }, top, top + 0.24)
    paint.box(0x8b8d8a, { west: c.west, east: c.east, north: c.north, south: c.south }, deck - 0.2, deck + 0.24)
    const glass = new Parts()
    const face = c.east
    for (let z = c.north + 1.2; z < c.south - 1.6; z += 2.4) {
      const k = Math.round((z - c.north) / 2.4)
      const door = k % 4 === 2
      const a = { west: face - 0.1, east: face + 0.03, north: z, south: z + (door ? 1.1 : 1.9) }
      if (door) paint.box(BLUE, a, deck, deck + 2.15)
      else {
        glass.box(0x10181c, a, deck + 0.95, deck + 2.45)
        for (const s of [a.north, (a.north + a.south) / 2, a.south]) paint.box(0xf0f0ec, { west: face, east: face + 0.06, north: s - 0.03, south: s + 0.03 }, deck + 0.9, deck + 2.5)
        for (const y of [0.9, 2.45]) paint.box(0xf0f0ec, { west: face, east: face + 0.07, north: a.north - 0.03, south: a.south + 0.03 }, deck + y, deck + y + 0.06)
      }
    }
    // A slatted porch that shades the doors.
    for (let z = c.north; z <= c.south; z += 5) paint.box(0xe7e7e2, { west: c.east + 1.3, east: c.east + 1.42, north: z - 0.06, south: z + 0.06 }, deck, top)
    const pane = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.4 })
    pane.emissiveNode = vec3(1, 0.72, 0.42).mul(light.night).mul(texture(noise, positionLocal.zy.div(3)).b.mul(0.5).add(0.35))
    this.object.add(glass.mesh(pane))
  }

  private rails(metal: Parts) {
    const { basin, deck } = this.plan
    // Ladders near each corner.
    for (const side of [-1, 1]) {
      const x = side < 0 ? basin.west : basin.east
      for (const z of [-21.6, side < 0 ? 21.6 : 12.4]) {
        for (const d of [-0.26, 0.26]) {
          metal.rod(0xd3d8da, 0.02, [x - side * 0.09, -1.15, z + d], [x - side * 0.09, deck + 0.4, z + d], [x + side * 0.05, deck + 0.8, z + d], [x + side * 0.42, deck + 0.82, z + d], [x + side * 0.56, deck + 0.5, z + d], [x + side * 0.57, deck, z + d])
        }
        for (const y of [-1.0, -0.7, -0.4, -0.1, 0.2]) metal.add(new BoxGeometry(0.075, 0.02, 0.5).translate(x - side * 0.09, y, z), 0xc4cacc)
      }
    }
  }

  private ropes() {
    const { basin } = this.plan
    const long = basin.south - basin.north - 0.2
    const x = ropesOf(this.plan)
    const middle = (x.length - 1) / 2
    const g = mergeGeometries(x.map((at, n) => {
      const out = Math.abs(n - middle)
      return rope(long, out < 1.5 ? YELLOW : out < 3.5 ? BLUE : GREEN).translate(at, 0, 0)
    }))
    const m = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.35 })
    const p = positionGeometry
    const sway = sin(p.z.mul(0.9).add(this.wind.mul(0.8)).add(p.x)).mul(0.006)
    m.positionNode = positionLocal.add(vec3(sin(p.z.mul(0.21).add(this.wind.mul(0.23)).add(p.x.mul(2))).mul(0.02), sway, 0))
    const mesh = new Mesh(g, m)
    mesh.castShadow = mesh.receiveShadow = true
    this.object.add(mesh)
  }

  /** Bunting over the water five metres from each end, so that someone on their back knows the wall is near. */
  private flags(metal: Parts) {
    const { basin } = this.plan
    const list: BufferGeometry[] = []
    const colours = [RED, WHITE, BLUE, YELLOW]
    const c = new Color()
    for (const z of [basin.north + 5, basin.south - 5]) {
      const from = basin.west - 0.9, to = basin.east + (z > 0 ? 5.2 : 0.9)
      const sag = (x: number) => 2.45 - 0.34 * (1 - ((2 * (x - from)) / (to - from) - 1) ** 2)
      for (const x of [from, to]) metal.rod(0xd3d8da, 0.03, [x, this.plan.deck, z], [x, 2.5, z])
      const line: Corner[] = Array.from({ length: 15 }, (_, i) => { const x = from + ((to - from) * i) / 14; return [x, sag(x), z] })
      metal.rod(0xe8eaea, 0.005, ...line)
      for (let x = from + 0.5, i = 0; x < to - 0.4; x += 0.42, i++) {
        const y = sag(x)
        const g = new BufferGeometry()
        g.setAttribute('position', new Float32BufferAttribute([x - 0.11, y, z, x, y - 0.36, z, x + 0.11, y, z], 3))
        g.setAttribute('normal', new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
        g.setAttribute('hang', new Float32BufferAttribute([0, 1, 0], 1))
        c.setHex(colours[i % 4]!)
        g.setAttribute('color', new Float32BufferAttribute([...c.toArray(), ...c.toArray(), ...c.toArray()], 3))
        list.push(g)
      }
    }
    const m = new MeshStandardNodeMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.7 })
    const p = positionGeometry
    const blow = sin(this.wind.mul(3.1).add(p.x.mul(1.9))).mul(0.06).add(0.05).mul(attribute('hang', 'float'))
    m.positionNode = positionLocal.add(vec3(blow.mul(0.4), blow.mul(0.3), blow))
    m.emissiveNode = vertexColor().rgb.mul(0.05)
    const mesh = new Mesh(mergeGeometries(list), m)
    mesh.castShadow = true
    this.object.add(mesh)
  }

  private clocks() {
    const { basin, deck } = this.plan
    const face = clockFace()
    const shown = new MeshStandardNodeMaterial({ map: face, roughness: 0.4 })
    const case_ = new MeshStandardNodeMaterial({ color: RUBBER, roughness: 0.5 })
    const red = new MeshStandardNodeMaterial({ color: 0xc81e14, roughness: 0.5 })
    for (const [x, z, yaw] of [[basin.west - 1.5, basin.north + 1, 0.95], [basin.west - 1.5, basin.south - 1, 2.2]] as const) {
      const clock = new Group()
      const rim = new Mesh(new CylinderGeometry(0.6, 0.6, 0.09, 48).rotateX(Math.PI / 2), case_)
      const dial = new Mesh(new CircleGeometry(0.56, 48).translate(0, 0, 0.048), shown)
      const hand = new Mesh(mergeGeometries([new PlaneGeometry(0.028, 0.6).translate(0, 0.18, 0.054), new CircleGeometry(0.035, 20).translate(0, 0, 0.055)]), red)
      const post = new Mesh(new CylinderGeometry(0.03, 0.03, 1.1, 10).translate(0, -1.05, -0.02), case_)
      const foot = new Mesh(new CylinderGeometry(0.3, 0.32, 0.05, 24).translate(0, -1.58, -0.02), case_)
      for (const o of [rim, dial, hand, post, foot]) o.castShadow = o.receiveShadow = true
      clock.add(rim, dial, hand, post, foot)
      clock.position.set(x, deck + 1.6, z)
      clock.rotation.y = yaw
      this.hands.push(hand)
      this.object.add(clock)
    }
  }

  private words() {
    const { plan } = this
    const { basin, deck, lanes, clubhouse, steps, platform } = plan
    const depths = [20, 9, 0, -9, -16, -22].map((z) => ({ z, word: `${depthAt(plan, z).toFixed(1)} m` }))
    const numbers = Array.from({ length: lanes }, (_, n) => String(n + 1))
    const list = signs([...new Set([...numbers, ...depths.map((d) => d.word), 'NO DIVING', 'FIFTY METRE POOL', '3 m'])])
    for (const { z, word } of depths) {
      for (const side of [-1, 1]) {
        if (side > 0 && z > steps.north - 1) continue
        list.put(word, 0.2, 0.4, (o) => {
          o.position.set(side < 0 ? basin.west - 0.2 : basin.east + 0.2, deck + 0.009, z)
          o.rotation.set(-Math.PI / 2, 0, side < 0 ? -Math.PI / 2 : Math.PI / 2)
        })
      }
    }
    for (const x of [-9, 0, 9]) list.put('NO DIVING', 0.2, 0.75, (o) => {
      o.position.set(x + 1.25, deck + 0.009, basin.south + 1.05)
      o.rotation.set(-Math.PI / 2, 0, 0)
    })
    numbers.forEach((word, n) => {
      const x = laneAt(plan, n)
      for (const back of [false, true]) list.put(word, 0.26, 0.2, (o) => {
        o.position.set(x, deck + 0.29, basin.south + (back ? 0.675 : 0.245))
        o.rotation.y = back ? 0 : Math.PI
      })
    })
    list.put('FIFTY METRE POOL', 0.55, 1, (o) => {
      o.position.set(clubhouse.east + 1.52, deck + 3.02, (clubhouse.north + clubhouse.south) / 2)
      o.rotation.y = Math.PI / 2
    })
    list.put('3 m', 0.5, 0.35, (o) => o.position.set((platform.west + platform.east) / 2, platform.height - 0.7, platform.south - 0.24))
    this.object.add(list.mesh())
  }

  /** Round lamps set into the long walls. */
  private bulbs(light: Daylight) {
    const { basin } = this.plan
    const list: BufferGeometry[] = []
    for (let z = basin.north + 5; z < basin.south; z += 10) {
      for (const side of [-1, 1]) {
        if (side > 0 && z > this.plan.steps.north - 1 && z < this.plan.steps.south + 1) continue
        list.push(new CircleGeometry(0.16, 24).rotateY(side < 0 ? Math.PI / 2 : -Math.PI / 2).translate((side < 0 ? basin.west : basin.east) - side * 0.012, -0.9, z))
      }
    }
    const m = new MeshStandardNodeMaterial({ color: 0xcfd9dc, roughness: 0.2 })
    m.emissiveNode = vec3(0.8, 0.97, 1).mul(light.night).mul(float(5))
    this.object.add(new Mesh(mergeGeometries(list), m))
  }

  update({ time }: Frame): void {
    this.wind.value = time % 1000
    for (const hand of this.hands) hand.rotation.z = -(Math.floor(time * 5) / 5 / 60) * 2 * Math.PI
  }
}
