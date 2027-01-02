import {
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Mesh,
  MeshLambertNodeMaterial,
  Object3D,
  SphereGeometry,
  Vector3,
  type Node,
  type Texture,
} from 'three/webgpu'
import {
  abs,
  attribute,
  cameraPosition,
  dot,
  float,
  floor,
  Fn,
  fract,
  fwidth,
  If,
  length,
  max,
  min,
  mix,
  normalize,
  normalWorld,
  positionGeometry,
  positionLocal,
  positionWorld,
  pow,
  property,
  reflect,
  round,
  sin,
  smoothstep,
  step,
  texture,
  uniform,
  vec2,
  vec3,
} from 'three/tsl'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { STOREY, type Town, type TownInfo } from '../../site/town'
import { randomAt } from '../reef/reef'
import { Scatter } from '../scatter'
import type { SkyLight } from '../sky'
import type { Frame, Layer } from '../stage'
import type { Daylight } from '../water/sun'
import { Block, GLASS, GRAVEL, PLAIN, raise, SHINGLES, TILES, WALL, watch } from './houses'

/** Metres across the squares that buildings are drawn in. */
const SQUARE = 500
/** The same for street lamps and palms. */
const GROVE = 200
const LAMPLIGHT = [1, 0.58, 0.25] as const

/** How far the lights of a town are switched on, which they are from dusk. */
export const lamplight = (light: Daylight): Node<'vec3'> => vec3(...LAMPLIGHT).mul(smoothstep(0.07, -0.05, light.sun.y))

const attr = <T extends 'float' | 'vec3' | 'vec4'>(name: string, type: T) => attribute(name, type) as unknown as Node<T>
const chance = (a: Node<'float'>, b: Node<'float'>, c: Node<'float'>) => fract(sin(a.mul(12.99).add(b.mul(78.23)).add(c.mul(37.72))).mul(43758.55))

/** Walls with windows, and roofs, for a whole town at once. */
function buildingMaterial(noise: Texture, sky: SkyLight): MeshLambertNodeMaterial {
  const material = new MeshLambertNodeMaterial({ side: DoubleSide })
  /** Shares of a pixel that are glass, and lit from inside. Filled in with the colour, which comes first. */
  const panes = property('vec2', 'panes') as unknown as Node<'vec2'> & { assign(v: Node<'vec2'>): void }
  material.colorNode = Fn(() => {
    const face = attr('face', 'vec4')
    const look = attr('look', 'vec4')
    const tint = attr('tint', 'vec3')
    const [u, v, long, seed] = [face.x, face.y, face.z, face.w]
    const kind = round(look.x).toVar()
    const mottle = texture(noise, positionWorld.xz.add(positionWorld.y).div(7)).toVar()
    const colour = tint.mul(mottle.b.mul(0.2).add(0.9)).toVar()
    const glass = float(0).toVar()
    const glow = float(0).toVar()
    /** Metres across a pixel. */
    const pixel = length(fwidth(vec2(u, v))).max(0.004).toVar()
    const soft = (d: Node<'float'>) => smoothstep(pixel.mul(-0.6), pixel.mul(0.6), d)
    If(kind.equal(WALL), () => {
      const shop = step(0.5, look.w).mul(step(look.w, 1.5)).mul(step(v, STOREY)).mul(step(0, v)).toVar()
      const bays = max(1, round(long.div(seed.mul(1.4).add(2.6)))).toVar()
      const bay = long.div(bays).toVar()
      const column = floor(u.div(bay)).toVar()
      const storey = floor(v.div(STOREY)).toVar()
      const which = chance(column, storey, seed.mul(91)).toVar()
      const size = chance(storey.mul(3), seed.mul(57), floor(column.mul(0.5))).toVar()
      const half = min(mix(mix(float(0.42), float(1.15), size.mul(size)), bay.mul(0.42), shop), bay.mul(0.4)).toVar()
      const open = step(0.72, size).toVar()
      const sill = mix(mix(float(0.95), float(0.12), open), float(0.45), shop).toVar()
      const across = abs(u.sub(column.add(0.5).mul(bay))).toVar()
      const up = v.sub(storey.mul(STOREY)).toVar()
      // No window in the ground, over the eaves, or on a wall with no room for one.
      const fits = step(look.z.add(0.35), storey.mul(STOREY).add(sill)).mul(step(storey.add(0.9).mul(STOREY), look.y.add(0.3))).mul(step(1.7, bay)).mul(step(which, 0.84)).toVar()
      const inside = min(half.sub(across), min(up.sub(sill), float(2.3).sub(up))).toVar()
      const frame = soft(inside.add(0.09)).mul(fits)
      const pane = soft(inside).mul(fits).toVar()
      // Wide windows have a bar in the middle.
      const bar = soft(float(0.03).sub(across)).mul(step(0.7, half))
      glass.assign(pane.mul(bar.oneMinus()))
      const boards = smoothstep(0.16, 0.02, fract(v.div(0.2)).mul(0.2)).mul(0.35).mul(step(0.78, seed)).mul(smoothstep(0.06, 0.02, pixel))
      const under = smoothstep(0.9, 0, look.y.sub(v)).mul(0.35)
      const foot = smoothstep(1.1, 0, v.sub(look.z)).mul(mottle.a.mul(0.35).add(0.1))
      colour.mulAssign(float(1).sub(boards).mul(float(1).sub(under)).mul(float(1).sub(foot)))
      const trim = mix(vec3(0.7, 0.7, 0.68), vec3(0.09, 0.08, 0.075), step(0.55, fract(seed.mul(7.3))))
      colour.assign(mix(colour, trim, frame))
      // Panes are set back, so their top and one side lie in shadow.
      const set = smoothstep(0.02, 0.16, float(2.3).sub(up)).mul(0.6).add(0.4)
      const curtain = chance(which.mul(9), column, seed).toVar()
      const room = mix(vec3(0.035, 0.04, 0.045), vec3(0.3, 0.28, 0.25), step(0.66, curtain).mul(step(half.mul(0.3), across)))
      colour.assign(mix(colour, room.mul(set), glass))
      const lit = step(chance(column.add(3), storey.add(5), seed.mul(33)), mix(float(0.13), float(0.24), step(0.5, look.w)))
      glow.assign(glass.mul(lit).mul(mix(float(0.35), float(1), curtain)).mul(up.div(STOREY).mul(0.7).add(0.5)))
    }).ElseIf(kind.equal(TILES), () => {
      const near = smoothstep(0.12, 0.03, pixel).toVar()
      const roll = sin(u.mul(2 * Math.PI / 0.24))
      const course = fract(v.div(0.36))
      const each = chance(floor(u.div(0.24)), floor(v.div(0.36)), seed)
      colour.mulAssign(mix(float(1), roll.mul(0.26).add(1).mul(smoothstep(0, 0.22, course).mul(0.35).add(0.68)).mul(each.mul(0.5).add(0.78)), near))
      colour.mulAssign(mottle.a.mul(0.5).add(0.75))
    }).ElseIf(kind.equal(SHINGLES), () => {
      const row = floor(v.div(0.22))
      const each = chance(floor(u.div(0.32).add(row.mul(0.5))), row, seed)
      colour.mulAssign(mix(float(1), each.mul(0.45).add(0.72).mul(smoothstep(0, 0.2, fract(v.div(0.22))).mul(0.3).add(0.74)), smoothstep(0.12, 0.03, pixel)))
      colour.mulAssign(mottle.a.mul(0.5).add(0.75))
    }).ElseIf(kind.equal(GRAVEL), () => {
      colour.mulAssign(mix(float(0.75), float(1.3), fract(seed.mul(13.7))).mul(mottle.a.mul(0.4).add(0.8)))
    }).ElseIf(kind.equal(GLASS), () => {
      const bars = min(fract(u.div(1.2)), fract(u.div(1.2)).oneMinus()).mul(1.2)
      glass.assign(soft(bars.sub(0.04)))
      colour.assign(mix(vec3(0.6), vec3(0.04, 0.05, 0.055), glass))
      glow.assign(glass.mul(0.14))
    })
    panes.assign(vec2(glass, glow))
    return colour
  })()
  material.emissiveNode = Fn(() => {
    const light = vec3(0).toVar()
    If(panes.x.greaterThan(0.01), () => {
      const view = normalize(cameraPosition.sub(positionWorld)).toVar()
      const facing = abs(dot(view, normalWorld)).toVar()
      const mirrored = reflect(view.negate(), normalWorld).toVar()
      const shine = sky.radiance(vec3(mirrored.x, abs(mirrored.y).add(0.02), mirrored.z), float(4.5))
      light.assign(shine.mul(pow(facing.oneMinus(), 5).mul(0.8).add(0.1)).mul(panes.x))
      light.addAssign(lamplight(sky.light).mul(panes.y).mul(0.75))
    })
    return light
  })()
  return material
}

/** A street lamp: a pole, an arm over the street and a lantern. */
function lamp(): BufferGeometry {
  const parts = [
    new CylinderGeometry(0.05, 0.09, 5.4, 7).translate(0, 2.7, 0),
    new CylinderGeometry(0.035, 0.035, 1.3, 5).rotateZ(Math.PI / 2).translate(0.6, 5.4, 0),
    new SphereGeometry(0.2, 9, 6).scale(1, 0.6, 1).translate(1.2, 5.34, 0),
  ]
  parts.forEach((g, i) => g.setAttribute('glow', new BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(Number(i === 2)), 1)))
  return mergeGeometries(parts)
}

/** The crown of a fan palm, one metre being the length of a leaf stalk. */
function crown(): BufferGeometry {
  const position: number[] = []
  const tone: number[] = []
  const p = new Vector3()
  const up = new Vector3(0, 1, 0)
  const LEAVES = 30
  for (let n = 0; n < LEAVES; n++) {
    const turn = n * 2.4
    // From upright in the middle to dry ones that hang down along the trunk.
    const droop = 1.25 - (n / LEAVES) ** 1.2 * 2.7
    const dry = n > LEAVES * 0.8
    const put = (along: number, side: number, lift: number, t: number) => {
      p.set(along, lift - 0.1 * along * along, side).applyAxisAngle(new Vector3(0, 0, 1), droop).applyAxisAngle(up, turn)
      position.push(p.x, p.y, p.z)
      tone.push(t)
    }
    const shade = dry ? -1 : 0.55 + 0.45 * ((n * 0.618) % 1)
    put(0, -0.03, 0, shade * 0.8), put(0, 0.03, 0, shade * 0.8), put(1, 0, 0, shade)
    const BLADES = 11
    for (let k = 0; k < BLADES; k++) {
      const a = ((k + 0.5) / BLADES - 0.5) * 3.9
      const w = 0.17
      const long = 0.95 - 0.16 * Math.abs(a) ** 1.5 * 0.4
      put(1, 0, 0, shade * 0.7)
      put(1 + Math.cos(a - w) * long * 0.62, Math.sin(a - w) * long * 0.62, 0.05, shade)
      put(1 + Math.cos(a) * long, Math.sin(a) * long, -0.1, shade * 1.1)
      put(1, 0, 0, shade * 0.7)
      put(1 + Math.cos(a) * long, Math.sin(a) * long, -0.1, shade * 1.1)
      put(1 + Math.cos(a + w) * long * 0.62, Math.sin(a + w) * long * 0.62, 0.05, shade)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  g.setAttribute('tone', new BufferAttribute(new Float32Array(tone), 1))
  g.computeVertexNormals()
  return g
}

/** Posts and three rails along lines on the ground. */
function railing(block: Block, line: Town['rails'][number], groundAt: (x: number, z: number) => number): void {
  const steel = [0.5, 0.5, 0.48] as const
  const at: [number, number, number][] = []
  for (let i = 1; i < line.length; i++) {
    const [[ax, az], [bx, bz]] = [line[i - 1]!, line[i]!]
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 2))
    for (let k = i === 1 ? 0 : 1; k <= n; k++) {
      const x = ax + ((bx - ax) * k) / n
      const z = az + ((bz - az) * k) / n
      at.push([x, groundAt(x, z), z])
    }
  }
  at.forEach(([x, y, z], i) => {
    block.box(x, y - 0.5, z, 0.07, 1.6, 0.07, 0, steel)
    const next = at[i + 1]
    if (!next) return
    const [X, Y, Z] = next
    for (const h of [0.4, 0.74, 1.08]) {
      for (const [dy, dz] of [[0.025, 0], [0, 0.025]] as const) {
        block.polygon([[x - dz, y + h - dy, z - dz], [X - dz, Y + h - dy, Z - dz], [X + dz, Y + h + dy, Z + dz], [x + dz, y + h + dy, z + dz]], [[0, 0], [1, 0], [1, 1], [0, 1]], steel, PLAIN)
      }
    }
  })
}

/** Buildings, street lamps, railings and planted palms. The streets themselves are part of the ground. */
export class TownView implements Layer {
  readonly object = new Group()
  private readonly wind = uniform(0)
  private readonly palms = new Scatter(GROVE)

  constructor(town: Town, { watch: stations = [] }: TownInfo, groundAt: (x: number, z: number) => number, noise: Texture, sky: SkyLight) {
    const blocks = new Map<string, Block>()
    const at = (x: number, z: number) => {
      const key = `${Math.floor(x / SQUARE)},${Math.floor(z / SQUARE)}`
      let block = blocks.get(key)
      if (!block) blocks.set(key, (block = new Block()))
      return block
    }
    for (const b of town.buildings) raise(at(...b.outline[0]!), b, groundAt)
    for (const line of town.rails) railing(at(...line[0]!), line, groundAt)
    for (const s of stations) watch(at(s.x, s.z), s, groundAt)
    const material = buildingMaterial(noise, sky)
    for (const block of blocks.values()) {
      if (block.empty) continue
      const mesh = new Mesh(block.geometry(), material)
      mesh.castShadow = mesh.receiveShadow = true
      this.object.add(mesh)
    }
    this.light(town.lamps, groundAt, sky.light)
    this.plant(town.palms, groundAt, sky.light)
  }

  private light(lamps: Town['lamps'], groundAt: (x: number, z: number) => number, light: Daylight): void {
    const glow = attr('glow', 'float')
    const material = new MeshLambertNodeMaterial()
    material.colorNode = mix(vec3(0.07, 0.075, 0.075), vec3(0.6, 0.58, 0.52), glow)
    material.emissiveNode = lamplight(light).mul(glow).mul(9)
    this.stand(lamp(), material, lamps.length, (o, i) => {
      const { x, z, turn } = lamps[i]!
      o.position.set(x, groundAt(x, z), z)
      o.rotation.set(0, -turn, 0)
    })
  }

  private plant(palms: Town['palms'], groundAt: (x: number, z: number) => number, light: Daylight): void {
    const shapes = palms.map(([x, z]) => {
      const rand = randomAt(Math.round(x * 10), Math.round(z * 10))
      rand()
      return { x, z, y: groundAt(x, z), tall: 8 + rand() * 9, lean: (rand() - 0.5) * 0.1, turn: rand() * 6.28, size: 0.95 + rand() * 0.35 }
    })
    const bark = new MeshLambertNodeMaterial()
    const ring = sin(positionWorld.y.mul(21)).mul(0.12).add(0.9)
    bark.colorNode = vec3(0.3, 0.255, 0.2).mul(ring)
    const trunk = new CylinderGeometry(0.72, 1, 1, 8, 1, true).translate(0, 0.5, 0)
    this.stand(trunk, bark, shapes.length, (o, i) => {
      const { x, y, z, tall, lean, turn } = shapes[i]!
      o.position.set(x, y - 0.3, z)
      o.rotation.set(0, turn, lean, 'YXZ')
      o.scale.set(0.2, tall + 0.3, 0.2)
    })
    const leaves = new MeshLambertNodeMaterial({ side: DoubleSide })
    const tone = attr('tone', 'float')
    const green = mix(vec3(0.3, 0.23, 0.13), vec3(0.13, 0.2, 0.06).mul(tone), step(0, tone))
    leaves.colorNode = green
    leaves.emissiveNode = green.mul(light.ambient).mul(0.16)
    const reach = length(positionGeometry)
    const sway = sin(this.wind.mul(1.5).add(positionLocal.x.mul(0.3)).add(positionLocal.z.mul(0.4)).add(positionGeometry.x.mul(1.7))).mul(reach.mul(reach)).mul(0.014)
    leaves.positionNode = positionLocal.add(vec3(sway, sway.mul(0.5), sway.mul(0.7)))
    this.stand(crown(), leaves, shapes.length, (o, i) => {
      const { x, y, z, tall, lean, turn, size } = shapes[i]!
      o.position.set(x - Math.cos(turn) * Math.sin(lean) * tall, y + Math.cos(lean) * tall, z + Math.sin(turn) * Math.sin(lean) * tall)
      o.rotation.set(0, turn * 3, 0)
      o.scale.setScalar(size)
    })
  }

  private stand(shape: BufferGeometry, material: MeshLambertNodeMaterial, count: number, place: (o: Object3D, i: number) => void): void {
    if (!count) return
    const mesh = new InstancedMesh(shape, material, count)
    const o = new Object3D()
    for (let i = 0; i < count; i++) {
      place(o, i)
      o.updateMatrix()
      mesh.setMatrixAt(i, o.matrix)
    }
    mesh.castShadow = mesh.receiveShadow = true
    this.palms.add(this.object, mesh)
  }

  update({ time, camera }: Frame): void {
    this.wind.value = time
    this.palms.face(camera.position)
  }
}
