import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshStandardNodeMaterial, SphereGeometry } from 'three/webgpu'
import { abs, positionGeometry as p, sin, smoothstep, uniform, vec3 } from 'three/tsl'
import type { Stage } from '../../stage'
import type { Kin } from './kin'

function disc() {
  const positions: number[] = [], colours: number[] = [], indices: number[] = []
  const colour = new Color()
  const rows = 52, sides = 64
  for (let j = 0; j <= rows; j++) {
    const d = j / rows
    const z = 0.43 - 0.88 * d
    const span = 0.5 * (1 - Math.abs(2 * d - 1) ** 1.14) ** 0.77
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * 2 * Math.PI
      const x = span * Math.cos(a)
      const dorsal = Math.sin(a)
      const back = 0.104 * Math.exp(-42 * x * x - 9 * (z - 0.044) ** 2)
      const y = 0.006 + dorsal * (0.011 + (dorsal > 0 ? back : 0.009)) * Math.sin(d * Math.PI) ** 0.4
      positions.push(x, y, z + x * x * 0.23)
      colour.setHex(dorsal < -0.1 ? 0xe3dcc5 : 0x85745e)
      colour.multiplyScalar(0.85 + 0.3 * Math.abs(x) + 0.09 * Math.sin(i * 13 + j * 7))
      colours.push(colour.r, colour.g, colour.b)
      if (i && j) {
        const at = j * (sides + 1) + i
        indices.push(at - sides - 2, at - 1, at, at - sides - 2, at, at - sides - 1)
      }
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(positions, 3))
  g.setAttribute('color', new Float32BufferAttribute(colours, 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}

function whip() {
  const g = new SphereGeometry(1, 9, 42)
  const pos = g.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const t = (1 - pos.getY(i)) / 2
    const r = 0.038 * (1 - t) ** 3 + 0.004
    pos.setXYZ(i, pos.getX(i) * r, 0.025 + pos.getZ(i) * r, -0.27 - 1.43 * t)
  }
  g.computeVertexNormals()
  return g
}

export function stingrays(_: unknown, stage: Stage): Kin {
  const skin = disc(), tail = whip(), eye = new SphereGeometry(1, 12, 8)
  return { body(a) {
    const ray = new Group()
    const phase = uniform(0), lift = uniform(0)
    const body = new MeshStandardNodeMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.83 })
    const beat = sin(phase.sub(p.z.mul(8)).sub(abs(p.x).mul(4))).mul(lift).mul(0.096)
    body.positionNode = p.add(vec3(0, smoothstep(0.1, 0.49, abs(p.x)).mul(beat), 0))
    const dark = new MeshStandardNodeMaterial({ color: 0x453931 })
    const trailing = smoothstep(0.31, 1.68, p.z.negate())
    dark.positionNode = p.add(vec3(sin(phase.mul(0.35).add(p.z.mul(3))).mul(0.125).mul(trailing), trailing.mul(0.055), 0))
    ray.add(new Mesh(skin, body), new Mesh(tail, dark))
    for (const side of [-1, 1]) {
      const brow = new Mesh(eye, new MeshStandardNodeMaterial({ color: 0x71624e }))
      brow.position.set(side * 0.059, 0.084, 0.176)
      brow.scale.set(0.032, 0.03, 0.054)
      const pupil = new Mesh(eye, new MeshStandardNodeMaterial({ color: 0x231f17, roughness: 0.26 }))
      pupil.position.set(side * 0.076, 0.101, 0.192)
      pupil.scale.set(0.018, 0.012, 0.016)
      ray.add(brow, pupil)
    }
    ray.traverse((o) => { o.castShadow = o.receiveShadow = true })
    ray.scale.setScalar(a.length)
    let puffs = 0
    let last = 0
    return {
      object: ray,
      update(p, { camera, time }) {
        const { x, y, z } = p.position
        ray.position.set(x, y, z)
        ray.visible = ray.position.distanceToSquared(camera.position) < 55 ** 2
        ray.rotation.set(-p.pitch, p.yaw, p.roll, 'YXZ')
        phase.value = p.beat
        lift.value = p.pose.lift * (0.75 + 0.45 * p.pose.effort)
        const dt = time - last
        last = time
        // Bursts out of the sand, or stirs it up as it digs.
        const burst = p.mood === 'flee' && time - p.since < 0.8
        const rate = burst ? 190 : p.plan === 'dig' ? 16 : 0
        if (!rate || !ray.visible || dt <= 0 || dt > 0.3) return
        puffs += rate * dt
        for (; puffs > 1; puffs--) {
          const turn = Math.random() * 2 * Math.PI
          const out = a.length * (0.2 + 0.3 * Math.random())
          const u = x + Math.sin(turn) * out, v = z + Math.cos(turn) * out
          stage.bubbles.sand(u, stage.groundAt(u, v) + 0.03, v, Math.sin(turn) * 0.5, (burst ? 0.3 : 0.15) + (burst ? 0.6 : 0.35) * Math.random(), Math.cos(turn) * 0.5, (burst ? 0.1 : 0.05) + (burst ? 0.13 : 0.07) * Math.random(), stage.waterAt(u, v))
        }
      },
    }
  } }
}
