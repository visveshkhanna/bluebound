import {
  BufferAttribute, Color, CylinderGeometry, Group, Mesh, MeshStandardNodeMaterial, Object3D, SphereGeometry, type BufferGeometry, type Node,
} from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { abs, atan, fract, length, max, mix, mx_noise_float, positionGeometry, smoothstep, vec2, vec3, vertexColor } from 'three/tsl'
import type { Animal } from '../../../life/minds/animal'
import type { Body, Kin, LoadKin } from './kin'

const { sin, cos, PI, hypot } = Math
const SKIN = new Color(0x1d2118), STRIPE = new Color(0xb9b04a)

/** Skin with yellow stripes that run along a limb or a neck, `around` its own line. */
function striped(g: BufferGeometry, count: number): BufferGeometry {
  const p = g.getAttribute('position')
  const colours = new Float32Array(p.count * 3)
  const c = new Color()
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getY(i), p.getX(i))
    c.copy(SKIN).lerp(STRIPE, Math.max(0, cos(a * count)) ** 5 * 0.85).toArray(colours, i * 3)
  }
  g.setAttribute('color', new BufferAttribute(colours, 3))
  g.deleteAttribute('uv')
  return g.index ? g.toNonIndexed() : g
}

/** The shell, one unit long, facing south: a low dome that flares at the back, and a pale flat floor. */
function shell(): BufferGeometry {
  const g = new SphereGeometry(1, 40, 24)
  const p = g.getAttribute('position')
  const colours = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const r = hypot(x, z)
    const wide = 0.375 * (1 + 0.1 * -z)
    const top = y > 0
    const rim = 1 + 0.045 * Math.max(0, 1 - Math.abs(y) * 5)
    p.setXYZ(i, x * wide * rim, top ? 0.235 * y ** 0.92 * (1 + 0.1 * z) : -0.075 * (1 - Math.max(0, r - 0.72) / 0.28), z * 0.5 * rim)
    colours.set(top ? [1, 1, 1] : [3.2, 2.5, 1.1], i * 3)
  }
  g.setAttribute('color', new BufferAttribute(colours, 3))
  g.computeVertexNormals()
  g.deleteAttribute('uv')
  return g
}

/** Neck and head, from the collar of the shell. */
function head(): BufferGeometry {
  const neck = striped(new CylinderGeometry(0.062, 0.082, 0.24, 20, 3, true).rotateX(PI / 2), 7).translate(0, 0, 0.08)
  const skull = striped(new SphereGeometry(1, 24, 14).rotateX(PI / 2).scale(0.073, 0.062, 0.115), 7).translate(0, 0.006, 0.255)
  const eye = (side: number) => {
    const e = new SphereGeometry(0.0145, 10, 8).translate(side * 0.057, 0.027, 0.305)
    e.deleteAttribute('uv')
    e.setAttribute('color', new BufferAttribute(new Float32Array(e.getAttribute('position').count * 3).fill(0.012), 3))
    return e.toNonIndexed()
  }
  return mergeGeometries([neck, skull, eye(-1), eye(1)])
}

/** A leg that reaches to +x, with a broad webbed foot. */
function leg(long: number, foot: number): BufferGeometry {
  const g = new SphereGeometry(1, 16, 12).rotateZ(PI / 2).rotateY(PI / 2)
  g.scale(0.055, 0.042, long / 2).translate(0, 0, long / 2 - 0.03)
  const p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const t = Math.max(0, p.getZ(i) / long - 0.45) / 0.55
    p.setXYZ(i, p.getX(i) * (1 + foot * t), p.getY(i) * (1 - 0.72 * t), p.getZ(i))
  }
  const out = striped(g, 5).rotateY(PI / 2)
  out.computeVertexNormals()
  return out
}

export interface CooterParts {
  shell: BufferGeometry
  head: BufferGeometry
  /** Front legs, then back legs, each for the turtle's left and right. */
  legs: BufferGeometry[]
  hard: MeshStandardNodeMaterial
  soft: MeshStandardNodeMaterial
}
/** Where the legs are set in, as shares of the shell. */
export const HIPS = [[0.25, -0.02, 0.28], [-0.25, -0.02, 0.28], [0.24, -0.02, -0.3], [-0.24, -0.02, -0.3]] as const

let made: CooterParts | undefined
export function cooterParts(): CooterParts {
  if (made) return made
  const hard = new MeshStandardNodeMaterial({ roughness: 0.5 })
  const p = positionGeometry
  // Plates down the middle and along each side, with seams between them and pale lines that curl inside each.
  const side = smoothstep(0.1, 0.108, abs(p.x))
  const row = p.z.mul(5.1).add(side.mul(0.5)).add(0.5)
  const seam = max(smoothstep(0.055, 0.02, abs(fract(row).sub(0.5)).oneMinus().sub(0.5)), smoothstep(0.011, 0.004, abs(abs(p.x).sub(0.104))))
  const cell = vec2(abs(p.x).sub(side.mul(0.22)), fract(row).sub(0.5).mul(0.2))
  const noise = mx_noise_float(p.mul(9))
  const curl = smoothstep(0.55, 0.95, fract(length(cell).mul(24).add(atan(cell.y, cell.x).mul(0.3)).add(noise.mul(1.1))))
  const up = smoothstep(-0.01, 0.01, p.y)
  const plate = mix(vec3(0.042, 0.038, 0.022), vec3(0.16, 0.13, 0.045), curl.mul(0.55)).mul(noise.mul(0.35).add(1)).mul(seam.mul(0.55).oneMinus())
  hard.colorNode = mix(vec3(0.21, 0.17, 0.08), plate, up).mul(vertexColor().rgb.min(1.2)) as Node<'vec3'>
  const right = leg(0.3, 0.75), back = leg(0.27, 1.1)
  const mirror = (g: BufferGeometry) => g.clone().rotateZ(PI)
  return (made = { shell: shell(), head: head(), legs: [right, mirror(right), back, mirror(back)], hard, soft: new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.45 }) })
}

/** River turtles that swim and feed. */
export const cooters: LoadKin = (): Kin => {
  const parts = cooterParts()
  return {
    body(a: Animal): Body {
      const object = new Group()
      const own = parts.hard.clone()
      own.colorNode = (parts.hard.colorNode as Node<'vec3'>).mul(a.tone)
      object.add(new Mesh(parts.shell, own))
      const face = new Mesh(parts.head, parts.soft)
      face.position.set(0, 0.02, 0.36)
      const legs = parts.legs.map((g, i) => {
        const limb = new Mesh(g, parts.soft)
        limb.position.fromArray(HIPS[i]!)
        return limb
      })
      object.add(face, ...legs)
      object.traverse((o: Object3D) => (o.castShadow = o.receiveShadow = true))
      object.scale.setScalar(a.length)
      return {
        object,
        sharedMaterials: true,
        update(q, { camera }) {
          object.position.set(q.position.x, q.position.y, q.position.z)
          object.visible = camera.position.distanceTo(object.position) < 45
          if (!object.visible) return
          object.rotation.set(-q.pitch, q.yaw, q.roll, 'YXZ')
          face.rotation.set(-q.pose.neck * 0.8, q.pose.look, 0)
          const work = 0.25 + 0.75 * q.pose.effort
          legs.forEach((limb, i) => {
            const side = i % 2 ? -1 : 1
            const rear = i > 1
            // Left front goes with right back.
            const turn = q.beat + (rear === side > 0 ? PI : 0)
            limb.rotation.set(0.5 * work * cos(turn), side * ((rear ? 0.75 : -0.55) + (rear ? 0.55 : 0.5) * work * sin(turn)), -side * 0.25)
          })
        },
      }
    },
  }
}
