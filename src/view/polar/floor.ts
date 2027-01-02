import {
  BufferAttribute, BufferGeometry, Color, ConeGeometry, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, LatheGeometry, Mesh, MeshStandardNodeMaterial,
  Object3D, SphereGeometry, Vector2, Vector3, type Node, type Texture,
} from 'three/webgpu'
import { attribute, cross, float, mix, normalize, positionGeometry, positionLocal, positionWorld, sin, smoothstep, texture, transformNormalToView, uniform, varying, vec3 } from 'three/tsl'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { KRILL, patch, swarmAt } from '../../life/krill'
import type { PolarPlan } from '../../site/polar'
import type { Ground } from '../ground'
import type { Medium } from '../medium'
import type { Frame, Layer, Quality } from '../stage'

const { sin: s, cos: c, PI, floor, hypot, abs, min } = Math

function painted(g: BufferGeometry, colour: (x: number, y: number, z: number) => Color): BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g
  flat.deleteAttribute('uv')
  if (!flat.getAttribute('normal')) flat.computeVertexNormals()
  const p = flat.getAttribute('position'), paint = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) colour(p.getX(i), p.getY(i), p.getZ(i)).toArray(paint, i * 3)
  flat.setAttribute('color', new BufferAttribute(paint, 3))
  return flat
}

/** A cushion with so many arms, one unit from the middle to a tip. */
function star(arms: number, slim: number, skin: number, tip: number): BufferGeometry {
  const around = arms * 12, rings = 6
  const position: number[] = [], index: number[] = []
  for (let j = 0; j <= rings; j++) for (let i = 0; i < around; i++) {
    const a = (i / around) * 2 * PI
    const arm = abs(c((a * arms) / 2)) ** slim
    const reach = 0.3 + 0.7 * arm, t = j / rings
    position.push(s(a) * reach * t, 0.17 * (1 - t ** 2.2) * (0.55 + 0.45 * arm) + 0.01, c(a) * reach * t)
    if (j) {
      const k = (i + 1) % around, p = (j - 1) * around, q = j * around
      index.push(p + i, q + i, q + k, p + i, q + k, p + k)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  g.setIndex(index)
  g.computeVertexNormals()
  const a = new Color(skin), b = new Color(tip)
  return painted(g, (x, _, z) => a.clone().lerp(b, min(1, hypot(x, z)) ** 3))
}

function urchin(): BufferGeometry {
  const test = new Color(0x5a2436), spine = new Color(0x9c6b70)
  const list = [painted(new SphereGeometry(0.55, 14, 9).scale(1, 0.74, 1).translate(0, 0.38, 0), () => test)]
  for (let i = 0; i < 70; i++) {
    const y = 1 - (i / 70) * 1.5, r = Math.sqrt(1 - y * y), a = i * 2.39996
    const g = new ConeGeometry(0.022, 0.62, 4, 1, true).translate(0, 0.31, 0)
    const at = new Object3D()
    at.up.set(0, 0, 1)
    at.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(s(a) * r, y, c(a) * r).normalize())
    at.position.set(s(a) * r * 0.5, 0.38 + y * 0.37, c(a) * r * 0.5)
    at.updateMatrix()
    list.push(painted(g.applyMatrix4(at.matrix), () => spine))
  }
  return mergeGeometries(list)
}

/** Glass and barrel sponges. */
function sponge(): BufferGeometry {
  const body = new LatheGeometry([[0.02, 0], [0.2, 0.02], [0.3, 0.3], [0.36, 0.62], [0.33, 0.88], [0.27, 1], [0.21, 0.97], [0.19, 0.7], [0.12, 0.4], [0, 0.35]].map(([x, y]) => new Vector2(x, y)), 18)
  const p = body.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + 0.09 * s(a * 5 + p.getY(i) * 4) + 0.06 * s(a * 9)
    p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k)
  }
  body.computeVertexNormals()
  const pale = new Color(0xb9a878), dark = new Color(0x7a6a45)
  return painted(body, (x, y, z) => pale.clone().lerp(dark, 0.5 + 0.5 * s(x * 40) * s(z * 40) * s(y * 30)))
}

/** Broad brown straps that lie along the bottom from one foot, as the giant weeds of the far south do. */
function strap(): BufferGeometry {
  const list: BufferGeometry[] = []
  const root = new Color(0x3d2a12), blade = new Color(0x8a6a2c), rim = new Color(0xb0904a)
  for (let k = 0; k < 7; k++) {
    const way = k * 0.9 + 0.4 * s(k * 3), long = 0.6 + 0.4 * abs(s(k * 2.1)), wide = 0.045 + 0.03 * abs(s(k * 1.3))
    const position: number[] = [], index: number[] = [], paint: number[] = []
    for (let i = 0; i <= 60; i++) {
      const t = i / 60, turn = way + 0.45 * s(t * 3.4 + k), r = long * t
      const y = 0.1 * s(min(1, t * 2.2) * PI * 0.5) * (1 - t * 0.5) + 0.018 * s(t * 13 + k)
      for (let j = -3; j <= 3; j++) {
        const e = j / 3
        // Frilled along both edges, and worn to a ragged end.
        const w = wide * min(1, 0.12 + t * 5) * Math.sqrt(1.0001 - t ** 7) * (1 + 0.1 * s(t * 19 + e * 2 + k) + 0.04 * s(t * 41 + k * 2))
        const frill = 0.013 * e * e * s(t * 27 + (e > 0 ? 1.7 : 0) + k) + 0.006 * (1 - e * e)
        position.push(s(turn) * r + c(turn) * w * e, y + frill, c(turn) * r - s(turn) * w * e)
        root.clone().lerp(blade, min(1, t * 2.2)).lerp(rim, 0.55 * e ** 4).toArray(paint, paint.length)
        if (i && j < 3) {
          const q = i * 7 + j + 3, u = q - 7
          index.push(u, q, q + 1, u, q + 1, u + 1)
        }
      }
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
    g.setAttribute('color', new BufferAttribute(new Float32Array(paint), 3))
    g.setIndex(index)
    g.computeVertexNormals()
    list.push(g.toNonIndexed())
  }
  return mergeGeometries(list)
}

/** A bush of fine brown weed. */
function bush(): BufferGeometry {
  const position: number[] = []
  const grow = (x: number, y: number, z: number, way: number, lean: number, long: number, depth: number) => {
    const dx = s(way) * s(lean), dy = c(lean), dz = c(way) * s(lean)
    const X = x + dx * long, Y = y + dy * long, Z = z + dz * long, w = 0.006 + depth * 0.004
    position.push(x - c(way) * w, y, z + s(way) * w, x + c(way) * w, y, z - s(way) * w, X, Y, Z)
    if (!depth) return
    for (let i = 0; i < 4; i++) {
      const t = 0.3 + 0.23 * i
      grow(x + dx * long * t, y + dy * long * t, z + dz * long * t, way + (i % 2 ? 1 : -1) * (0.7 + 0.2 * i), lean + 0.5 - 0.12 * i, long * 0.56, depth - 1)
    }
  }
  for (let k = 0; k < 7; k++) grow(0, 0, 0, k * 0.9, 0.25 + 0.3 * abs(s(k * 2)), 0.55, 2)
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  g.computeVertexNormals()
  return painted(g, (_, y) => new Color(0x35240f).lerp(new Color(0x86672c), min(1, y * 1.3)))
}

interface Kind {
  shape: BufferGeometry
  /** Size in metres, and how much it differs. */
  size: number
  vary: number
  from: number
  to: number
  /** How many in ten squares of ground, and how closely they keep together. */
  many: number
  flock: number
  sway: number
  room: number
}

const CELL = 1.6
const luck = (i: number, j: number, k: number) => {
  const v = s(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453
  return v - floor(v)
}

/** Sea stars, urchins, sponges and brown weeds on the bottom, and krill above it. */
export class Floor implements Layer {
  readonly object = new Group()
  private readonly kinds: { kind: Kind; mesh: InstancedMesh }[]
  private readonly seen = new Vector3(Infinity, 0, 0)
  private readonly at = new Object3D()
  private reach = 22
  private readonly krill: { mesh: Mesh; geometry: InstancedBufferGeometry; heart: { value: Vector3 } }
  private readonly heart = { x: 0, y: 0, z: 0 }
  /** The sea star and the urchin nearest to the eye. */
  readonly nearest: Record<'star' | 'urchin', { x: number; y: number; z: number; away: number }> = {
    star: { x: 0, y: 0, z: 0, away: Infinity }, urchin: { x: 0, y: 0, z: 0, away: Infinity },
  }

  constructor(private readonly plan: PolarPlan, private readonly ground: Ground, private readonly medium: Medium, noise: Texture) {
    const kinds: Kind[] = [
      { shape: star(5, 1.5, 0xb0301c, 0xd8603a), size: 0.06, vary: 0.05, from: 1.8, to: 45, many: 2.6, flock: 0.9, sway: 0, room: 260 },
      { shape: star(5, 2.4, 0xc79a5c, 0xe6cfa0), size: 0.13, vary: 0.07, from: 5, to: 60, many: 0.5, flock: 0.3, sway: 0, room: 120 },
      { shape: urchin(), size: 0.034, vary: 0.012, from: 2, to: 50, many: 3.4, flock: 1, sway: 0, room: 320 },
      { shape: sponge(), size: 0.42, vary: 0.35, from: 9, to: 60, many: 0.8, flock: 0.8, sway: 0, room: 140 },
      { shape: strap(), size: 1.5, vary: 0.9, from: 4.5, to: 26, many: 1.5, flock: 0.8, sway: 0.035, room: 240 },
      { shape: bush(), size: 0.75, vary: 0.45, from: 2.6, to: 22, many: 2.2, flock: 0.9, sway: 0.1, room: 300 },
    ]
    this.kinds = kinds.map((kind) => {
      const material = new MeshStandardNodeMaterial({ vertexColors: true, side: kind.sway ? DoubleSide : 0, roughness: 0.75 })
      const grain = texture(noise, positionWorld.xz.mul(3.1).add(positionWorld.y)) as unknown as Node<'vec4'>
      const paint = attribute('color', 'vec3') as unknown as Node<'vec3'>
      material.colorNode = paint.mul(grain.b.mul(0.7).add(0.62))
      if (kind.sway) {
        const swing = sin(medium.time.mul(0.9).add(positionWorld.x.mul(0.6)).add(positionGeometry.y.mul(2))).mul(kind.sway).mul(positionGeometry.y.add(0.1))
        material.positionNode = positionLocal.add(vec3(swing, 0, swing.mul(0.6)))
        // Light from above shines through the blades.
        material.emissiveNode = paint.mul(medium.sky.light.direct).mul(grain.b.mul(0.035).add(0.02)) as never
      }
      const mesh = new InstancedMesh(kind.shape, material, kind.room)
      mesh.frustumCulled = false
      mesh.receiveShadow = true
      this.object.add(mesh)
      return { kind, mesh }
    })
    this.krill = this.shrimps(medium)
    this.object.add(this.krill.mesh)
  }

  /** Each swims its own small round in the swarm, head up into it. The bend of the tail is in the shape. */
  private shrimps(medium: Medium) {
    const position: number[] = [], paint: number[] = []
    const red = new Color(0xc96a4a), clear = new Color(0xe9c9b0), black = new Color(0x0b0807)
    const add = (colour: Color, ...p: number[]) => {
      position.push(...p)
      for (let i = 0; i < p.length / 3; i++) paint.push(colour.r, colour.g, colour.b)
    }
    const spine = [[0.5, 0.02, 0.03], [0.32, 0.05, 0.085], [0.08, 0.06, 0.095], [-0.15, 0.04, 0.07], [-0.36, -0.03, 0.045], [-0.52, -0.12, 0.05]] as const
    for (let i = 1; i < spine.length; i++) {
      const [z, y, r] = spine[i - 1]!, [w, v, q] = spine[i]!
      for (let k = 0; k < 4; k++) {
        const a = (k * PI) / 2 + PI / 4, b = a + PI / 2
        const shade = k === 0 ? red : clear
        add(shade, s(a) * r * 0.7, y + c(a) * r, z, s(a) * q * 0.7, v + c(a) * q, w, s(b) * q * 0.7, v + c(b) * q, w, s(a) * r * 0.7, y + c(a) * r, z, s(b) * q * 0.7, v + c(b) * q, w, s(b) * r * 0.7, y + c(b) * r, z)
      }
    }
    for (const e of [-1, 1]) add(black, e * 0.05, 0.09, 0.44, e * 0.09, 0.05, 0.4, e * 0.05, 0.01, 0.44, e * 0.05, 0.09, 0.44, e * 0.09, 0.05, 0.48, e * 0.05, 0.01, 0.44)
    for (let k = 0; k < 6; k++) add(red, 0.02, -0.02, 0.28 - k * 0.09, -0.02, -0.02, 0.26 - k * 0.09, 0, -0.2, 0.3 - k * 0.09)
    for (const e of [-1, 1]) add(red, e * 0.02, 0.05, 0.5, e * 0.03, 0.04, 0.5, e * 0.14, 0.16, 0.95)
    const geometry = new InstancedBufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(paint), 3))
    geometry.computeVertexNormals()
    const seeds = new Float32Array(KRILL * 4)
    for (let i = 0; i < KRILL * 4; i++) seeds[i] = luck(i, 3, 9)
    geometry.setAttribute('drop', new InstancedBufferAttribute(seeds, 4))
    geometry.instanceCount = KRILL
    const heart = uniform(new Vector3())
    const seed = attribute('drop', 'vec4') as unknown as Node<'vec4'>
    const t = medium.time
    const material = new MeshStandardNodeMaterial({ side: DoubleSide, roughness: 0.35, vertexColors: true })
    const turn = seed.w.mul(6.28).add(t.mul(0.22)).toVar()
    const wide = seed.x.sqrt().mul(4.2).add(0.3)
    const centre = vec3(sin(turn).mul(wide), seed.y.sub(0.5).mul(3.2).add(sin(t.mul(0.7).add(seed.z.mul(30))).mul(0.18)), sin(turn.add(PI / 2)).mul(wide).mul(0.7)).add(sin(t.mul(vec3(0.5, 0.4, 0.6)).add(seed.zxy.mul(40))).mul(0.3))
    const ahead = normalize(vec3(sin(turn.add(PI / 2)), seed.z.mul(0.5).add(0.05), sin(turn).mul(-0.7))).toVar()
    const right = normalize(cross(vec3(0, 1, 0), ahead)).toVar()
    const up = cross(ahead, right).toVar()
    const size = seed.z.mul(0.02).add(0.038)
    const beat = sin(t.mul(16).add(seed.w.mul(50))).mul(smoothstep(-0.05, -0.2, positionGeometry.y)).mul(0.06)
    const local = positionGeometry.add(vec3(0, 0, beat))
    material.positionNode = heart.add(centre).add(right.mul(local.x).add(up.mul(local.y)).add(ahead.mul(local.z)).mul(size))
    material.normalNode = transformNormalToView(varying(normalize(right.mul(positionGeometry.x).add(up.mul(positionGeometry.y.add(0.05))).add(vec3(0, 0.02, 0)))))
    material.emissiveNode = vec3(0.1, 0.035, 0.02).mul(mix(float(0.3), float(1), medium.sky.light.direct.x.mul(0.2).clamp(0, 1))) as never
    const mesh = new Mesh(geometry, material)
    mesh.frustumCulled = false
    return { mesh, geometry, heart }
  }

  setQuality(density: Quality): void {
    this.reach = { low: 13, medium: 18, high: 22 }[density]
    this.seen.x = Infinity
  }

  update({ camera, time }: Frame): void {
    const eye = camera.position
    const swarm = swarmAt(this.plan, eye.x, eye.z, time, this.medium.swell.level.value, this.heart)
    const near = hypot(swarm.x - eye.x, swarm.y - eye.y, swarm.z - eye.z)
    this.krill.mesh.visible = near < 34 && eye.y < 1
    this.krill.heart.value.copy(swarm as Vector3)
    this.krill.geometry.instanceCount = near < 16 ? KRILL : KRILL / 2
    const under = eye.y < 1.2
    for (const { mesh } of this.kinds) mesh.visible = under && mesh.count > 0
    if (!under || eye.distanceToSquared(this.seen) < 4) return
    this.seen.copy(eye)
    this.lay(eye.x, eye.z)
  }

  private lay(x: number, z: number): void {
    const { at, ground, reach } = this
    for (const n of Object.values(this.nearest)) n.away = Infinity
    this.kinds.forEach(({ kind, mesh }, k) => {
      let n = 0
      for (let i = floor((x - reach) / CELL); i <= (x + reach) / CELL; i++) for (let j = floor((z - reach) / CELL); j <= (z + reach) / CELL; j++) {
        if (n >= kind.room) break
        const thick = (kind.many / 10) * (1 - kind.flock + kind.flock * 2.2 * patch(i * CELL, j * CELL, k))
        if (luck(i, j, k) > thick) continue
        const px = (i + luck(i, j, k + 20)) * CELL, pz = (j + luck(i, j, k + 40)) * CELL
        const away = hypot(px - x, pz - z)
        if (away > reach) continue
        const y = ground.heightAt(px, pz)
        if (-y < kind.from || -y > kind.to) continue
        const size = (kind.size + kind.vary * (luck(i, j, k + 60) - 0.3)) * Math.min(1, (reach - away) / 2)
        const e = 0.3
        at.position.set(px, y - size * (kind.size > 0.3 ? 0.06 : 0), pz)
        at.rotation.set((ground.heightAt(px, pz + e) - y) / -e * 0.9, luck(i, j, k + 80) * 6.28, (ground.heightAt(px + e, pz) - y) / e * 0.9, 'XZY')
        at.scale.setScalar(size)
        at.updateMatrix()
        mesh.setMatrixAt(n++, at.matrix)
        const name = k < 2 ? 'star' : k === 2 ? 'urchin' : undefined
        if (name && away < this.nearest[name].away) Object.assign(this.nearest[name], { x: px, y: y + size * 0.3, z: pz, away })
      }
      mesh.count = n
      mesh.visible = n > 0
      mesh.instanceMatrix.needsUpdate = true
    })
  }
}
