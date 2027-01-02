import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, CustomBlending, CylinderGeometry, OneFactor, SphereGeometry, ZeroFactor, DoubleSide, Float32BufferAttribute, Group, Mesh,
  MeshBasicNodeMaterial, MeshPhysicalNodeMaterial, MeshStandardNodeMaterial, TubeGeometry, Vector3, type Node, type Texture,
} from 'three/webgpu'
import { abs, attribute, cameraPosition, clamp, float, Fn, max, mix, normalize, normalWorldGeometry, positionLocal, positionWorld, sin, smoothstep, texture, transformNormalToView, uv, varying, vec2, vec3, vec4, dot } from 'three/tsl'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Ice } from '../../sim/ice'
import type { Medium } from '../medium'
import type { Frame, Layer } from '../stage'
import type { Daylight } from '../water/sun'
import type { SwellNodes } from '../water/swell'
import { crust, ICE } from './snow'

const CELL = 0.8

/** Top, side and underside of the sheet, cut to the same edge that bodies meet. */
function slab(ice: Ice): BufferGeometry {
  const { edge, top, under } = ice.sheet
  const xs = edge.map((p) => p[0]), zs = edge.map((p) => p[1])
  const x0 = Math.min(...xs) - 3, z0 = Math.min(...zs) - 3
  const w = Math.ceil((Math.max(...xs) + 3 - x0) / CELL), h = Math.ceil((Math.max(...zs) + 3 - z0) / CELL)
  const cover = new Float32Array((w + 1) * (h + 1))
  for (let j = 0; j <= h; j++) for (let i = 0; i <= w; i++) cover[j * (w + 1) + i] = ice.cover(x0 + i * CELL, z0 + j * CELL)
  const position: number[] = [], face: number[] = [], index: number[] = []
  const tops = new Map<number, number>()
  // Melt and growth have left the underside hanging in low swells.
  const hang = (x: number, z: number, d: number) => {
    const swell = 0.5 * Math.sin(x * 0.52 + Math.sin(z * 0.41)) * Math.sin(z * 0.63) + 0.3 * Math.sin(x * 1.7 + z * 0.9) * Math.sin(z * 2.1 - x * 0.6)
    const t = Math.max(0, 1 - d / 0.7)
    return under + t * t * 0.6 - Math.min(1, d) * (0.1 + 0.16 * swell)
  }
  /** One point of the plan, as a pair: on top, and straight below it. */
  const pair = (key: number, x: number, z: number, d: number) => {
    const known = tops.get(key)
    if (known !== undefined) return known
    const at = position.length / 3
    const round = Math.max(0, 1 - d / 0.5)
    position.push(x, top - 0.1 * round * round, z, x, hang(x, z, d), z)
    face.push(1, d, -1, d)
    tops.set(key, at)
    return at
  }
  const row = w + 1
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const ids = [j * row + i, (j + 1) * row + i, (j + 1) * row + i + 1, j * row + i + 1]
    const d = ids.map((a) => cover[a]!)
    if (d.every((v) => v <= 0)) continue
    const at = (a: number) => ({ x: x0 + (a % row) * CELL, z: z0 + Math.floor(a / row) * CELL })
    const ring: number[] = []
    const cut: number[] = []
    for (let k = 0; k < 4; k++) {
      const a = ids[k]!, b = ids[(k + 1) % 4]!
      const u = d[k]!, v = d[(k + 1) % 4]!
      const p = at(a), q = at(b)
      if (u > 0) ring.push(pair(a, p.x, p.z, u))
      if (u > 0 === v > 0) continue
      const t = u / (u - v)
      const low = Math.min(a, b), side = Math.abs(a - b) === 1 ? 1 : 2
      const made = pair(-(low * 3 + side), p.x + (q.x - p.x) * t, p.z + (q.z - p.z) * t, 0)
      ring.push(made)
      cut.push(u > 0 ? made : -made - 1)
    }
    for (let k = 1; k < ring.length - 1; k++) {
      index.push(ring[0]!, ring[k]!, ring[k + 1]!)
      index.push(ring[0]! + 1, ring[k + 1]! + 1, ring[k]! + 1)
    }
    // The side hangs between where the edge leaves the cell and where it comes back.
    if (cut.length === 2) {
      const from = cut.find((c) => c >= 0)!, to = -cut.find((c) => c < 0)! - 1
      const n = position.length / 3
      const levels = [0, 0.3, 0.52, 1]
      for (const a of [from, to]) for (const t of levels) {
        const y = position[a * 3 + 1]! + (position[a * 3 + 4]! - position[a * 3 + 1]!) * t
        position.push(position[a * 3]!, y, position[a * 3 + 2]!)
        face.push(0, 0)
      }
      const many = levels.length
      for (let t = 0; t < many - 1; t++) index.push(n + t, n + t + 1, n + many + t, n + many + t, n + t + 1, n + many + t + 1)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  g.setAttribute('face', new BufferAttribute(new Float32Array(face), 2))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

/** Lifts whatever is fast to the ice as the sea lifts that. */
const afloat = (swell: SwellNodes) => positionLocal.add(vec3(0, swell.lift(positionLocal.xz), 0)) as Node<'vec3'>

function slabMaterial(noise: Texture, light: Daylight, swell: SwellNodes): MeshPhysicalNodeMaterial {
  const m = new MeshPhysicalNodeMaterial({ side: DoubleSide })
  m.positionNode = afloat(swell)
  const p = positionWorld
  const face = varying(attribute<'vec2'>('face', 'vec2')) as unknown as Node<'vec2'>
  const look = (at: Node<'vec2'>) => texture(noise, at) as unknown as Node<'vec4'>
  const fine = look(p.xz.div(2.3)).toVar()
  const broad = look(p.xz.div(23)).toVar()
  const wind = look(vec2(p.x.mul(0.5).add(p.z.mul(0.17)), p.z.mul(1.5).sub(p.x.mul(0.5))).div(17)).toVar()
  const up = smoothstep(0.3, 0.9, face.x)
  const skin = crust(noise, p.xz as never, p.sub(cameraPosition).length() as never)
  const down = smoothstep(-0.3, -0.9, face.x)
  // Plates of new ice hang from below, each at its own angle.
  const plates = look(p.xz.div(0.62)).toVar()
  const thin = smoothstep(0.42, 0.66, broad.b.mul(0.7).add(fine.a.mul(0.3))).toVar()
  m.colorNode = Fn(() => {
    const white = mix(vec3(0.8, 0.87, 0.95), vec3(0.93, 0.945, 0.96), smoothstep(0.3, 0.7, broad.a)).mul(wind.b.sub(0.5).mul(0.1).add(1))
    const wet = smoothstep(1.3, 0.2, face.y.add(fine.b.sub(0.5))).mul(0.55)
    const snow = mix(white.mul(skin.shade).add(skin.spark.mul(0.6)), vec3(0.5, 0.72, 0.8), wet)
    const side = mix(vec3(...ICE.pale), vec3(...ICE.blue), smoothstep(0.2, -0.5, p.y.sub(swell.level).add(fine.b.mul(0.3)))).mul(0.85)
    // Algae live in the lowest finger's breadth and stain it amber.
    const algae = smoothstep(0.45, 0.72, broad.g.mul(0.5).add(broad.a.mul(0.5)))
    const below = mix(vec3(0.3, 0.5, 0.52), vec3(0.34, 0.3, 0.14), algae.mul(0.5)).mul(plates.b.mul(0.9).add(0.5))
    return mix(mix(side, snow, up), below, down)
  })()
  m.normalNode = Fn(() => {
    const n = normalWorldGeometry
    const snow = vec3(wind.b.sub(0.5).mul(0.35).add(fine.r.sub(0.5).mul(0.2)).add(skin.bump.x), 0, wind.b.sub(0.5).mul(-0.6).add(fine.g.sub(0.5).mul(0.2)).add(skin.bump.y))
    const under = vec3(plates.r.sub(0.5).mul(1.1), 0, plates.g.sub(0.5).mul(1.1))
    return transformNormalToView(normalize(n.add(snow.mul(up)).add(under.mul(down))))
  })() as never
  m.roughnessNode = mix(float(0.35), float(0.8), up)
  m.specularIntensityNode = mix(float(0.15), float(0.5), up)
  // What light gets through a metre of ice and snow is dim, and blue-green.
  const day = light.water.mul(0.5).add(light.direct.mul(light.direction.y).mul(0.1))
  const near = smoothstep(3.2, 0.1, face.y)
  const through = vec3(0.045, 0.34, 0.4).mul(thin.mul(0.75).add(0.16)).add(vec3(0.16, 0.5, 0.52).mul(near)).mul(plates.a.mul(0.9).add(0.5))
  m.emissiveNode = through.mul(day).mul(max(down, abs(face.x).oneMinus().mul(0.5))) as never
  return m
}

function painted(parts: [BufferGeometry, number][], swell: SwellNodes): Mesh {
  const all = parts.map(([g, colour]) => {
    const made = g.index ? g.toNonIndexed() : g
    for (const name of Object.keys(made.attributes)) if (name !== 'position' && name !== 'normal') made.deleteAttribute(name)
    const c = new Color(colour), n = made.getAttribute('position').count
    const rgb = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) c.toArray(rgb, i * 3)
    made.setAttribute('color', new Float32BufferAttribute(rgb, 3))
    return made
  })
  const material = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.75 })
  material.positionNode = afloat(swell)
  const mesh = new Mesh(mergeGeometries(all), material)
  mesh.frustumCulled = false
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

/** The sheet of sea ice, its hole, and the line that leads to it. */
export class Sheet implements Layer {
  readonly object = new Group()
  private readonly beams: Mesh[]

  constructor(private readonly ice: Ice, private readonly medium: Medium, noise: Texture, private readonly light: Daylight) {
    const { sheet: { hole, halfway, line, top } } = ice
    const body = new Mesh(slab(ice), slabMaterial(noise, light, medium.swell))
    body.castShadow = body.receiveShadow = true
    body.frustumCulled = false

    const [x0, z0] = line[0]!, [x1, z1] = line.at(-1)!
    const long = Math.hypot(x1 - x0, z1 - z0)
    const parts: [BufferGeometry, number][] = []
    const at = (t: number) => new Vector3(x0 + (x1 - x0) * t, -1.75 - 0.35 * Math.sin(Math.PI * ((t * 4) % 1)), z0 + (z1 - z0) * t)
    const rope = new CatmullRomCurve3([new Vector3(x0 - (x1 - x0) * 0.1, 0.02, z0 - (z1 - z0) * 0.1), ...Array.from({ length: 25 }, (_, i) => at(i / 24)), new Vector3(x1 + 0.7, -1.1, z1 + 0.4), new Vector3(x1 + 0.9, top + 0.05, z1 + 0.75), new Vector3(x1 + 1.9, top + 0.08, z1 + 1.5)])
    parts.push([new TubeGeometry(rope, 240, 0.011, 6), 0xff7a1a])
    for (let i = 1; i < 4; i++) {
      // Ice screws hold it up against the underside.
      const p = at(i / 4)
      parts.push([new CylinderGeometry(0.009, 0.009, 1.0, 6).translate(p.x, p.y + 0.5, p.z), 0xb8c0c4])
    }
    for (let d = 3; d < long; d += 3) {
      // Arrows of tape point to the way out.
      const p = at(d / long)
      const arrow = new CylinderGeometry(0, 0.055, 0.17, 4).rotateZ(-Math.PI / 2).rotateY(Math.atan2(-(z1 - z0), x1 - x0)).translate(p.x, p.y, p.z)
      parts.push([arrow, 0xf4f1d8])
    }
    // A float marks where it starts, flagged poles stand about the hole, and a short ladder hangs in it.
    const bx = x0 - (x1 - x0) * 0.1, bz = z0 - (z1 - z0) * 0.1
    parts.push([new SphereGeometry(0.21, 20, 14).translate(bx, 0.07, bz), 0xe4572e])
    parts.push([new CylinderGeometry(0.212, 0.212, 0.05, 20).translate(bx, 0.07, bz), 0xf3efe2])
    parts.push([new CylinderGeometry(0.03, 0.04, 0.1, 10).translate(bx, 0.3, bz), 0x23282b])
    for (const [h, a] of [[hole, 0.7], [hole, 2.6], [hole, 4.9], [halfway, 1.2], [halfway, 4.4]] as const) {
      const r = h.r + 0.75
      const x = h.x + Math.cos(a) * r, z = h.z + Math.sin(a) * r
      parts.push([new CylinderGeometry(0.014, 0.018, 1.7, 7).translate(x, top + 0.8, z), 0xc9a468])
      const flag = new BufferGeometry()
      flag.setAttribute('position', new Float32BufferAttribute([x, top + 1.62, z, x, top + 1.3, z, x + 0.42, top + 1.47, z + 0.06, x, top + 1.3, z - 0.002, x, top + 1.62, z - 0.002, x + 0.42, top + 1.47, z + 0.058], 3))
      flag.computeVertexNormals()
      parts.push([flag, 0xe2332c])
    }
    const X = hole.x + 0.15, Z = hole.z + hole.r - 0.1
    for (const s of [-0.22, 0.22]) parts.push([new CylinderGeometry(0.018, 0.018, 2.6, 8).translate(X + s, -0.45, Z), 0xb8c0c4])
    for (let y = -1.6; y < 0.7; y += 0.3) parts.push([new CylinderGeometry(0.014, 0.014, 0.44, 8).rotateZ(Math.PI / 2).translate(X, y, Z), 0xb8c0c4])

    const shaft = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, fog: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor })
    const v = uv().y
    const streak = sin(uv().x.mul(75.4).add(medium.time.mul(0.35))).mul(sin(uv().x.mul(31.4).sub(medium.time.mul(0.23)))).mul(0.5).add(0.5)
    const towards = normalize(positionWorld.sub(medium.eye))
    // Thinnest where it is seen edge on.
    const thick = smoothstep(0.02, 0.75, abs(dot(normalWorldGeometry, towards as never)))
    const glow = thick.mul(0.3).mul(clamp(v, 0, 1).pow(1.6).mul(streak.mul(0.6).add(0.4)))
    shaft.outputNode = vec4(vec3(0.2, 0.75, 0.85).mul(light.water).mul(glow).mul(medium.lensHeight(towards as never).lessThan(0).select(float(1), float(0))), 0)
    this.beams = [hole, halfway].map(({ x, z, r }) => {
      const beam = new Mesh(new CylinderGeometry(r * 0.95, r * 1.9, 1, 48, 1, true).translate(0, -0.5, 0), shaft)
      beam.position.set(x, -0.7, z)
      beam.renderOrder = 3
      beam.frustumCulled = false
      return beam
    })
    this.object.add(body, painted(parts, medium.swell), ...this.beams)
  }

  update({ camera: { position: eye } }: Frame): void {
    const { beams, ice, light, medium } = this
    const sea = medium.swell.level.value
    const inside = ice.cover(eye.x, eye.z)
    const below = eye.y < sea - 0.3
    // Dim under the sheet, and brighter towards its edge and the hole.
    medium.iced.value = below ? Math.min(1, Math.max(0, (inside + 3) / 9)) : 0
    const { x, y, z } = light.below.value
    for (const beam of beams) {
      beam.visible = below
      beam.position.y = ice.lift(beam.position.x, beam.position.z) - 0.7
      beam.scale.set(1, 11, 1)
      beam.rotation.set(Math.atan2(-z, -y) * 0.8, 0, Math.atan2(x, -y) * 0.8)
    }
  }
}
