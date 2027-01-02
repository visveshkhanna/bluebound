import {
  BufferAttribute, BufferGeometry, CustomBlending, DoubleSide, Group, MeshStandardNodeMaterial, Object3D, OneFactor, OneMinusSrcAlphaFactor,
  SrcAlphaFactor, ZeroFactor, type Node,
} from 'three/webgpu'
import { abs, attribute, cos, dot, float, max, mix, normalize, normalView, positionGeometry, positionView, sin, smoothstep, varying, vec3, vec4 } from 'three/tsl'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { squeeze, type Drifters, type Jelly } from '../../../life/drifters'
import type { Medium } from '../../medium'
import type { Frame, Layer } from '../../stage'
import { sheet, Flock } from './parts'

const { PI, sin: S, cos: C, hypot } = Math

/** Marks what a corner belongs to, and how far along it hangs: 0 the bell, 1 the arms, 2 the threads, 3 the rings inside. */
function marked(g: BufferGeometry, part: number, along: (x: number, y: number, z: number) => number): BufferGeometry {
  const p = g.getAttribute('position'), data = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i++) data.set([part, along(p.getX(i), p.getY(i), p.getZ(i))], i * 2)
  g.setAttribute('part', new BufferAttribute(data, 2))
  return g
}

/** A bell of half width 1, its rim at height 0. */
function moon(): BufferGeometry {
  const list = [marked(sheet(36, 12, (u, v) => {
    const a = u * 2 * PI, r = S(v * PI * 0.53)
    return [S(a) * r, 0.52 * C(v * PI * 0.53) ** 0.9 * (v < 0.94 ? 1 : 0.9) - (v > 0.97 ? 0.04 : 0) || 0, C(a) * r]
  }), 0, (x, _, z) => hypot(x, z))]
  for (let k = 0; k < 4; k++) {
    const way = (k * PI) / 2 + PI / 4
    // The horseshoe of each ring is open towards the middle's outside.
    list.push(marked(sheet(4, 14, (u, v) => {
      const a = way + PI + (v - 0.5) * 5, r = 0.145 + 0.05 * (u - 0.5)
      return [S(way) * 0.27 + S(a) * r, 0.3 + 0.02 * S(u * PI), C(way) * 0.27 + C(a) * r]
    }), 3, () => 0.5))
    list.push(marked(sheet(4, 12, (u, v) => {
      const out = 0.1 + 0.22 * v, side = (u - 0.5) * (0.16 * (1 - v * 0.7))
      return [S(way + PI / 4) * out + C(way) * side, 0.2 - v * 0.95 + 0.03 * S(v * 22 + u * 6), C(way + PI / 4) * out - S(way) * side]
    }), 1, (_, y) => -y))
  }
  for (let k = 0; k < 64; k++) {
    const a = (k / 64) * 2 * PI
    list.push(marked(sheet(1, 3, (u, v) => [S(a) * 0.985 + C(a) * (u - 0.5) * 0.012, -0.02 - v * 0.24, C(a) * 0.985 - S(a) * (u - 0.5) * 0.012]), 2, (_, y) => -y * 2))
  }
  return mergeGeometries(list)
}

/** A flat bell with eight deep lobes, frills under its middle and a mane of fine threads. */
function mane(): BufferGeometry {
  const list = [marked(sheet(64, 12, (u, v) => {
    const a = u * 2 * PI, edge = 1 - 0.13 * Math.abs(S(a * 4)) ** 6 - 0.05 * Math.abs(S(a * 8)) ** 8, r = S(v * PI * 0.53) * (1 + (edge - 1) * v ** 3)
    return [S(a) * r, 0.36 * C(v * PI * 0.53), C(a) * r]
  }), 0, (x, _, z) => hypot(x, z))]
  for (let k = 0; k < 8; k++) {
    const way = (k * PI) / 4
    list.push(marked(sheet(6, 14, (u, v) => {
      const wide = (0.34 * (1 - v * 0.6)) * (u - 0.5), fold = 0.07 * S(u * 9 + v * 17 + k)
      const r = 0.2 + 0.1 * v + fold
      return [S(way) * r + C(way) * wide, 0.06 - v * 1.5, C(way) * r - S(way) * wide]
    }), 1, (_, y) => -y * 0.7))
  }
  for (let k = 0; k < 112; k++) {
    const a = (Math.floor(k / 14) + ((k % 14) + 0.5) / 20 + 0.15) * (PI / 4), r = 0.55 + 0.3 * ((k * 0.618) % 1), long = 3.2 + 3.3 * ((k * 0.382) % 1)
    list.push(marked(sheet(1, 14, (u, v) => [S(a) * r + C(a) * (u - 0.5) * 0.017, 0.02 - v * long, C(a) * r - S(a) * (u - 0.5) * 0.017]), 2, (_, y) => -y))
  }
  return mergeGeometries(list)
}

const at = new Object3D()

/** Draws jellyfish. Light passes through them, most at the edge-on rim. */
export class Jellies implements Layer {
  readonly object = new Group()
  private readonly schools: { flock: Flock; of: Jelly[] }[] = []
  /** Whether the kind that stings is shown. */
  stings = true

  constructor(drifters: Drifters, medium: Medium) {
    for (const kind of ['moon', 'mane'] as const) {
      const of = drifters.all.filter((j) => j.kind === kind)
      if (!of.length) continue
      const geometry = kind === 'moon' ? moon() : mane()
      // The water reads the height of what lies behind from alpha, so that is left as it was.
      const material = new MeshStandardNodeMaterial({
        transparent: true, depthWrite: false, side: DoubleSide, roughness: 0.25,
        blending: CustomBlending, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
      })
      const part = attribute('part', 'vec2') as unknown as Node<'vec2'>
      const own = Flock.pose()
      const p = positionGeometry
      const tight = own.x
      const hangs = smoothstep(0.5, 1, part.x)
      const ring = part.x.greaterThan(2.5).select(float(1), float(0))
      const bell = hangs.oneMinus().add(ring).min(1)
      // The bell narrows and grows taller as it closes. What hangs from it follows late.
      const out = smoothstep(0.15, 1, part.y.mul(bell).add(bell.oneMinus()))
      const wide = tight.mul(out).mul(0.3).oneMinus()
      const t = medium.time
      const sway = p.y.mul(0.9).add(t.mul(0.8)).add(own.y)
      const loose = hangs.mul(ring.oneMinus()).mul(max(p.y.negate(), 0))
      const bent = vec3(
        p.x.mul(wide).add(sin(sway.add(p.x.mul(5))).mul(loose).mul(0.09)),
        p.y.mul(mix(float(1), tight.mul(0.4).add(1), bell)).sub(tight.mul(out).mul(bell).mul(0.16)).add(loose.mul(tight).mul(0.07)),
        p.z.mul(wide).add(cos(sway.mul(1.1).add(p.z.mul(5))).mul(loose).mul(0.09)),
      )
      const which = varying(part) as unknown as Node<'vec2'>
      const edge = abs(dot(normalize(positionView), normalView)).oneMinus()
      const inBell = which.x.lessThan(0.5), inRing = which.x.greaterThan(2.5), thread = which.x.greaterThan(1.5)
      if (kind === 'moon') {
        material.colorNode = inRing.select(vec3(0.72, 0.5, 0.72), vec3(0.72, 0.8, 0.88))
        material.opacityNode = inBell.select(edge.pow(2).mul(0.5).add(smoothstep(0.9, 1, which.y).mul(0.2)).add(0.13), inRing.select(float(0.62), thread.select(float(0.16), float(0.3))))
      } else {
        const red = vec3(0.56, 0.17, 0.07), amber = vec3(0.83, 0.46, 0.18)
        material.colorNode = inBell.select(mix(red, amber, smoothstep(0.25, 0.95, which.y)), thread.select(vec3(0.72, 0.36, 0.2), vec3(0.64, 0.24, 0.14)))
        material.opacityNode = inBell.select(edge.pow(2).mul(0.35).add(0.52), thread.select(smoothstep(6.6, 1, which.y).mul(0.4).add(0.08), float(0.6)))
      }
      const { direct, ambient } = medium.sky.light
      // Lit from behind as well as from in front.
      material.emissiveNode = vec4(material.colorNode as unknown as Node<'vec3'>, 1).xyz.mul(direct.mul(0.05).add(ambient.mul(0.16))) as never
      const flock = new Flock(geometry, of.length, material, bent)
      this.object.add(flock.object)
      this.schools.push({ flock, of })
    }
  }

  update({ camera: { position: eye } }: Frame): void {
    for (const { flock, of } of this.schools) {
      flock.begin()
      if (this.stings || of[0]!.kind === 'moon') for (const j of of) {
        if (hypot(j.x - eye.x, j.y - eye.y, j.z - eye.z) > 34) continue
        at.position.set(j.x, j.y, j.z)
        at.rotation.set(j.leanZ, j.turn, -j.leanX)
        at.scale.setScalar(j.r)
        flock.add(at, squeeze(j.beat), j.deep * 9)
      }
      flock.end()
    }
  }
}
