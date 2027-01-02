import { BufferAttribute, BufferGeometry, DoubleSide, Group, MeshLambertNodeMaterial, Object3D, SphereGeometry, type Node } from 'three/webgpu'
import { attribute, float, mix, positionGeometry, sin, smoothstep, vec3, vertexColor } from 'three/tsl'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Rafts, Seabird } from '../../../life/rafts'
import type { Frame, Layer } from '../../stage'
import { ball, limb, paint, sheet, Flock } from './parts'

const { PI, sin: S, hypot } = Math

const BLACK = 0x131417, WHITE = 0xe9e7df

/** Facing north and afloat, in lengths of its body. `wing` is how far out along a wing a corner lies, or 0. */
function swimmer(kind: Seabird['kind'], drake: boolean): BufferGeometry {
  const list: BufferGeometry[] = []
  const add = (g: BufferGeometry, colour: Parameters<typeof paint>[2], wing = false) => {
    const done = paint(list, g, colour)
    const p = done.getAttribute('position'), data = new Float32Array(p.count)
    if (wing) for (let i = 0; i < p.count; i++) data[i] = p.getX(i)
    done.setAttribute('wing', new BufferAttribute(data, 1))
  }
  const puffin = kind === 'puffin'
  const brown = 0x5e4836, dark = 0x3a2a1d
  add(new SphereGeometry(1, 18, 12).scale(0.21, 0.18, 0.47).translate(0, 0.06, 0.02), puffin
    ? (_, y, z) => (z < -0.3 && y > 0.02 ? BLACK : y < 0.09 ? WHITE : BLACK)
    : drake ? (_, y, z) => (y < 0.06 || z > 0.3 ? BLACK : z < -0.28 ? 0xe2c9ad : WHITE) : brown)
  add(ball(0.12, 0.03, 0.17, 10, 6).rotateX(0.15).translate(0, 0.09, 0.5), puffin || drake ? BLACK : dark)
  // A puffin carries its head close, an eider lower and further out.
  const neck = puffin ? [0, 0.26, -0.34] as const : [0, 0.25, -0.42] as const
  add(limb([0, 0.08, -0.3], neck, puffin ? 0.13 : 0.14, puffin ? 0.11 : 0.1, 12), puffin ? BLACK : drake ? WHITE : brown)
  add(ball(0.1, 0.105, puffin ? 0.115 : 0.14, 14, 10).translate(neck[0], neck[1] + 0.05, neck[2] - 0.03), puffin
    ? (x, y, z) => (Math.abs(x) > 0.045 && z < neck[2] + 0.055 && y < neck[1] + 0.12 ? 0xdcdad2 : BLACK)
    : drake ? (x, y) => (y > neck[1] + 0.08 ? BLACK : Math.abs(x) > 0.05 && y > neck[1] + 0.02 ? 0xb9d2a4 : WHITE) : brown)
  if (puffin) {
    // A tall bill, flat from side to side: slate, then a yellow line, then red.
    add(ball(0.022, 0.075, 0.1, 10, 8).translate(0, neck[1] + 0.035, neck[2] - 0.17), (_, __, z) => (z > neck[2] - 0.15 ? 0x4d5868 : z > neck[2] - 0.172 ? 0xe5c25a : 0xd9512a))
  } else add(ball(0.038, 0.045, 0.13, 10, 6).rotateX(0.32).translate(0, neck[1] + 0.035, neck[2] - 0.2), drake ? 0xa8a878 : 0x5d6154)
  for (const s of [-1, 1]) {
    add(ball(0.012, 0.016, 0.016, 6, 5).translate(s * 0.086, neck[1] + 0.075, neck[2] - 0.075), 0x0c0b0a)
    add(sheet(3, 10, (u, v) => [s * (0.13 + v * 0.62), 0.15 - 0.03 * v, -0.18 + 0.2 * v ** 1.6 + u * 0.24 * (1 - 0.75 * v ** 2.4)]), (x) => (puffin ? BLACK : drake && Math.abs(x) < 0.4 ? WHITE : drake ? BLACK : dark), true)
    add(ball(0.03, 0.01, 0.055, 6, 4).translate(s * 0.08, -0.13, 0.2), puffin ? 0xd8632c : 0x6b6a45)
  }
  return mergeGeometries(list)
}

const at = new Object3D()

/** Draws sea birds on the water and under it. */
export class RaftView implements Layer {
  readonly object = new Group()
  private readonly flocks: { flock: Flock; of: Seabird[] }[] = []

  /** Whether the puffins, which come ashore only to breed, are here now. */
  visitors = true

  constructor(rafts: Rafts, private readonly waterAt: (x: number, z: number) => number) {
    const sorts = [['puffin', true], ['eider', true], ['eider', false]] as const
    for (const [kind, drake] of sorts) {
      const of = rafts.all.filter((b, n) => b.kind === kind && (kind === 'puffin' || n % 2 === Number(drake)))
      if (!of.length) continue
      const geometry = swimmer(kind, drake)
      const material = new MeshLambertNodeMaterial({ side: DoubleSide })
      const wing = attribute('wing', 'float') as unknown as Node<'float'>, own = Flock.pose()
      const p = positionGeometry
      const out = wing.abs(), is = smoothstep(0.01, 0.05, out)
      // Folded, the whole wing lies along the flank with its tip at the tail.
      const folded = vec3(wing.sign().mul(p.z.mul(0.1).add(0.185)), p.y.add(p.z.add(0.18).mul(0.22)).sub(0.03), out.sub(0.13).mul(0.75).sub(0.14))
      const beaten = vec3(p.x, p.y.add(sin(own.x.sub(out.mul(1.6))).mul(out).mul(0.55)), p.z.add(out.mul(own.y.oneMinus()).mul(0.5)))
      const bent = mix(p, mix(folded, beaten, smoothstep(0.1, 0.5, own.y)), is)
      // Dark bars on the brown of the female.
      const bars = kind === 'eider' && !drake ? smoothstep(-0.3, 0.9, sin(p.z.mul(70).add(sin(p.x.mul(23).add(p.y.mul(17))).mul(1.9))).mul(sin(p.y.mul(44).add(p.x.mul(37)).add(p.z.mul(11))).mul(0.5).add(0.6))).mul(0.5).add(0.62) : float(1)
      material.colorNode = vertexColor().mul(bars)
      const flock = new Flock(geometry, of.length, material, bent)
      flock.object.castShadow = true
      this.object.add(flock.object)
      this.flocks.push({ flock, of })
    }
  }

  update({ camera: { position: eye }, time }: Frame): void {
    for (const { flock, of } of this.flocks) {
      flock.begin()
      if (of[0]!.kind !== 'puffin' || this.visitors) for (const b of of) {
        if (hypot(b.x - eye.x, b.z - eye.z) > 260) continue
        const afloat = b.doing !== 'dive' && b.doing !== 'rise'
        const preen = b.doing === 'preen' ? 0.14 * S(time * 5 + b.u) : 0
        at.position.set(b.x, afloat ? this.waterAt(b.x, b.z) : b.y, b.z)
        at.rotation.set((afloat ? 0.05 * S(time * 2.1 + b.u) : 0) + b.pitch, b.yaw + PI, (afloat ? 0.06 * S(time * 1.7 + b.v) : 0) + preen, 'YXZ')
        at.scale.setScalar(b.kind === 'puffin' ? 0.3 : 0.62)
        flock.add(at, b.beat, b.wings)
      }
      flock.end()
    }
  }
}
