import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshStandardNodeMaterial, SphereGeometry, type Node } from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { mix, mx_noise_float, normalLocal, positionGeometry, positionLocal, sin, smoothstep, uniform, vec3, vertexColor } from 'three/tsl'
import type { Animal } from '../../../life/minds/animal'
import type { Body, Kin, LoadKin } from './kin'

const { cos, sin: s, sign, abs, PI, pow } = Math

/** Rings from the lips to the end of the paddle: place along the body, half width, half height, height of the middle, and how square. */
const RINGS: readonly [number, number, number, number, number][] = [
  [0.497, 0.012, 0.012, -0.038, 2], [0.494, 0.036, 0.03, -0.036, 2.3], [0.48, 0.052, 0.046, -0.032, 2.5], [0.46, 0.06, 0.056, -0.026, 2.5],
  [0.437, 0.06, 0.06, -0.018, 2.3], [0.41, 0.062, 0.064, -0.006, 2.1], [0.375, 0.07, 0.07, 0.001, 2], [0.34, 0.08, 0.077, 0.003, 2],
  [0.3, 0.096, 0.09, 0.002, 2], [0.25, 0.116, 0.104, 0, 2.05], [0.19, 0.135, 0.117, -0.001, 2.1], [0.11, 0.15, 0.127, -0.002, 2.15],
  [0.02, 0.155, 0.13, -0.002, 2.15], [-0.07, 0.149, 0.123, 0, 2.1], [-0.15, 0.131, 0.106, 0.002, 2.05], [-0.22, 0.106, 0.083, 0.004, 2],
  [-0.275, 0.082, 0.06, 0.005, 2], [-0.315, 0.07, 0.043, 0.005, 2], [-0.345, 0.076, 0.03, 0.004, 2], [-0.375, 0.095, 0.021, 0.003, 2],
  [-0.41, 0.113, 0.015, 0.002, 2], [-0.445, 0.117, 0.011, 0.001, 2], [-0.472, 0.104, 0.008, 0, 2], [-0.49, 0.072, 0.005, 0, 2], [-0.499, 0.02, 0.002, 0, 2],
]
const ROUND = 36

function between(z: number, k: 1 | 2 | 3 | 4): number {
  let i = 0
  while (i < RINGS.length - 2 && z < RINGS[i + 1]![0]) i++
  const a = RINGS[i]!, b = RINGS[i + 1]!
  const t = Math.min(1, Math.max(0, (a[0] - z) / (a[0] - b[0])))
  const before = RINGS[i - 1] ?? a, after = RINGS[i + 2] ?? b
  const m = ((b[k] - before[k]) / (before[0] - b[0])) * (a[0] - b[0]), n = ((after[k] - a[k]) / (a[0] - after[0])) * (a[0] - b[0])
  const u = t * t, v = u * t
  return (2 * v - 3 * u + 1) * a[k] + (v - 2 * u + t) * m + (3 * u - 2 * v) * b[k] + (v - u) * n
}

function tint(g: BufferGeometry, hex: number): BufferGeometry {
  const c = new Color(hex)
  const n = g.getAttribute('position').count
  g.setAttribute('color', new BufferAttribute(new Float32Array(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat()), 3))
  g.deleteAttribute('uv')
  return g
}

/** One unit from lips to tail, facing south, belly down. */
function trunk(): BufferGeometry {
  const steps = 76
  const position: number[] = []
  const index: number[] = []
  for (let i = 0; i <= steps; i++) {
    // Rings close up where the face and the edge of the paddle are.
    const z = 0.497 - 0.996 * (0.5 - 0.5 * cos((PI * i) / steps))
    const wide = Math.max(0.002, between(z, 1)), high = Math.max(0.0015, between(z, 2)), up = between(z, 3), square = between(z, 4)
    for (let j = 0; j <= ROUND; j++) {
      const a = (j / ROUND) * 2 * PI
      const ca = cos(a), sa = s(a)
      let x = sign(ca) * pow(abs(ca), 2 / square) * wide
      let y = sign(sa) * pow(abs(sa), 2 / square) * high
      // Folds at the neck, and a belly that hangs a little.
      const fold = Math.exp(-(((z - 0.315) / 0.05) ** 2)) * 0.0022 * s(z * 420)
      x += fold * ca
      y += fold * sa - (y < 0 ? 0.01 * Math.exp(-(((z - 0.05) / 0.16) ** 2)) * -sa : 0)
      position.push(x, y + up, z)
      if (i < steps && j < ROUND) {
        const p = i * (ROUND + 1) + j, q = p + ROUND + 1
        index.push(p, p + 1, q, q, p + 1, q + 1)
      }
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  g.setIndex(index)
  g.computeVertexNormals()
  // The seam is smoothed by hand.
  const n = g.getAttribute('normal')
  for (let i = 0; i <= steps; i++) {
    const p = i * (ROUND + 1), q = p + ROUND
    const x = n.getX(p) + n.getX(q), y = n.getY(p) + n.getY(q), z = n.getZ(p) + n.getZ(q)
    const l = Math.hypot(x, y, z) || 1
    n.setXYZ(p, x / l, y / l, z / l)
    n.setXYZ(q, x / l, y / l, z / l)
  }
  g.setAttribute('uv', new BufferAttribute(new Float32Array((position.length / 3) * 2), 2))
  const parts = [tint(g, 0xffffff).toNonIndexed()]
  const dot = (x: number, y: number, z: number, r: number, hex: number, flat = 1) => parts.push(tint(new SphereGeometry(r, 10, 8).scale(1, 1, flat).translate(x, y, z), hex).toNonIndexed())
  for (const side of [-1, 1]) {
    dot(side * 0.0613, 0.018, 0.412, 0.0038, 0x1a130f)
    dot(side * 0.015, 0.017, 0.4815, 0.0044, 0x453c36, 0.4)
  }
  return mergeGeometries(parts)
}

/** A side flipper that reaches out to +x from its shoulder. */
function flipper(): BufferGeometry {
  const g = new SphereGeometry(1, 16, 10).scale(0.078, 0.011, 0.033).translate(0.066, 0, 0)
  const p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const t = p.getX(i) / 0.144
    p.setXYZ(i, p.getX(i), p.getY(i) - 0.02 * t * t, p.getZ(i) * (0.72 + 0.5 * t) - 0.03 * t * t)
  }
  g.computeVertexNormals()
  return tint(g, 0xffffff)
}

export const manatees: LoadKin = (): Kin => {
  const shape = trunk()
  const right = flipper()
  const left = right.clone().scale(-1, 1, 1)
  const turned = left.getIndex()!
  for (let i = 0; i < turned.count; i += 3) {
    const a = turned.getX(i)
    turned.setX(i, turned.getX(i + 1))
    turned.setX(i + 1, a)
  }
  left.computeVertexNormals()

  const body = (a: Animal): Body => {
    const beat = uniform(0), effort = uniform(0), neck = uniform(0), look = uniform(0)
    const p = positionGeometry
    const skin = new MeshStandardNodeMaterial({ roughness: 0.72 })
    const coarse = mx_noise_float(p.mul(vec3(26, 26, 14)).add(a.rank * 7)), fine = mx_noise_float(p.mul(vec3(150, 150, 70)))
    const moss = smoothstep(0.02, 0.5, mx_noise_float(p.mul(vec3(13, 9, 7)).add(a.rank * 3 + 4)).add(normalLocal.y.mul(0.5))).mul(0.55)
    const grey = mix(vec3(0.175, 0.165, 0.15), vec3(0.27, 0.25, 0.225), coarse.mul(0.5).add(0.5)).mul(fine.mul(0.16).add(1))
    const colour = mix(grey, vec3(0.15, 0.165, 0.085), moss).mul(a.tone)
    skin.colorNode = colour.mul(vertexColor().rgb) as Node<'vec3'>
    // The paddle goes up and down, and the back follows it a little.
    const back = smoothstep(0.1, -0.5, p.z)
    const lift = sin(beat.add(p.z.mul(3.2))).mul(back.mul(back)).mul(effort.mul(0.075).add(0.006))
    const front = smoothstep(0.16, 0.5, p.z)
    skin.positionNode = positionLocal.add(vec3(front.mul(front).mul(look).mul(0.22), lift.add(front.mul(front).mul(neck).mul(0.24)), 0))

    const object = new Group()
    const mesh = new Mesh(shape, skin)
    object.add(mesh)
    const limb = new MeshStandardNodeMaterial({ roughness: 0.72 })
    limb.colorNode = grey.mul(a.tone * 0.92) as Node<'vec3'>
    const arms = [right, left].map((g, i) => {
      const arm = new Mesh(g, limb)
      arm.position.set(i ? -0.098 : 0.098, -0.066, 0.235)
      object.add(arm)
      return arm
    })
    object.traverse((o) => (o.castShadow = o.receiveShadow = true))
    object.scale.setScalar(a.length)
    return {
      object,
      update(q, { camera }) {
        object.position.set(q.position.x, q.position.y, q.position.z)
        object.visible = camera.position.distanceTo(object.position) < 120
        if (!object.visible) return
        object.rotation.set(-q.pitch, q.yaw, q.roll, 'YXZ')
        beat.value = q.beat
        effort.value = q.pose.effort * q.pose.moving
        neck.value = q.pose.neck
        look.value = q.pose.look
        // At rest it stands on its flippers, and it walks on them when it feeds.
        arms.forEach((arm, i) => {
          const side = i ? -1 : 1
          const step = 0.25 * s(q.beat * 1.3 + i * PI)
          const still = 1 - q.pose.moving
          arm.rotation.set(0.2 * step, side * (0.9 * q.pose.moving + 0.25 + step * (0.3 + still * 0.5)), -side * (0.55 + 0.35 * still))
        })
      },
    }
  }
  return { body }
}
