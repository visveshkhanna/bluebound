import {
  Bone, Float32BufferAttribute, Group, MathUtils, Mesh, MeshStandardNodeMaterial, Skeleton,
  SkinnedMesh, Uint16BufferAttribute, type BufferGeometry, type MeshStandardMaterial,
} from 'three/webgpu'
import { length, smoothstep, uv, vec2 } from 'three/tsl'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { humpback, podSize, spinner, whales, type CetaceanPose, type Offshore } from '../../../life/large/cetaceans'
import type { Site } from '../../../site/site'
import type { Sight } from '../../../ui/atlas'
import type { Frame, Layer, Stage } from '../../stage'

const { sin, cos, abs, max, min } = Math
const smooth = MathUtils.smoothstep

export function offshoreSights(range: Offshore, site: Site, time: () => number): Sight[] {
  function sight(name: string, size: number, where: () => CetaceanPose): Sight {
    return {
      name, size, where,
      land() {
        const { x, y, z } = where()
        return { x: x + 6.4, y: min(-1.5, y), z: z - 1.8 }
      },
    }
  }
  return [
    sight('Humpback mother and calf', 13, () => humpback(range, 'mother', site, time())),
    sight('Travelling humpback', 12, () => humpback(range, 'traveller', site, time())),
    sight('Singing humpback', 12, () => humpback(range, 'singer', site, time())),
    sight('Spinner dolphins', 9, () => spinner(range.spinners, 4, site, time())),
  ]
}

// Both rest meshes face +z and are about 14 units long.
const spine = [0, -0.9, -2.1, -3.35, -4.55, -5.55]
const left = spine.length
const right = left + 3
const jaw = right + 3

function skin(geometry: BufferGeometry, dolphin: boolean) {
  const p = geometry.getAttribute('position')
  const indices = [], weights = []
  for (let i = 0; i < p.count; i++) {
    const x = abs(p.getX(i)), y = p.getY(i), z = p.getZ(i)
    const side = p.getX(i) < 0 ? left : right
    if (z > 0) {
      const arm = dolphin ? smooth(x, 0.8, 1.13) : smooth(x, 1.21, 1.84)
      const wrist = dolphin ? smooth(x, 1.24, 1.9) : smooth(x, 2.45, 4)
      const mouth = smooth(z, 3.9, 5.9) * (1 - smooth(y, -0.45, 0.16))
      indices.push(0, side, side + 1, jaw)
      weights.push((1 - arm) * (1 - mouth), arm * (1 - wrist), arm * wrist, mouth * (1 - arm))
    } else {
      let k = 0
      while (k < spine.length - 2 && z < spine[k + 1]!) k++
      const bend = smooth(-z, -spine[k]!, -spine[k + 1]!)
      const tip = smooth(-z, 5.2, 5.85) * smooth(x, 0.42, dolphin ? 1.9 : 2.36)
      indices.push(k, k + 1, side + 2, 0)
      weights.push((1 - bend) * (1 - tip), bend * (1 - tip), tip, 0)
    }
  }
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(indices, 4))
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4))
  return geometry
}

async function model(dolphin: boolean) {
  const file = dolphin ? 'spinner' : 'humpback'
  const { scene } = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + 'life/' + file + '.glb')
  const part = (name: string) => scene.getObjectByName(name) as Mesh<BufferGeometry, MeshStandardMaterial>
  const source = part('near').material
  const material = new MeshStandardNodeMaterial()
  material.map = source.map
  material.normalMap = source.normalMap
  material.normalScale.setScalar(0.62)
  material.roughness = 0.38
  if (!dolphin) {
    const eye = length(vec2(uv().x.sub(0.91), uv().y.sub(0.495).abs().sub(0.055)))
    material.roughnessNode = smoothstep(0.018, 0.05, eye).mul(0.42).add(0.12)
  }
  material.vertexColors = dolphin
  const near = skin(part('near').geometry, dolphin)
  const far = skin(part('far').geometry, dolphin)
  return (at: (time: number) => CetaceanPose, tone: number) => {
    const object = new Group()
    const bones: Bone[] = []
    function joint(parent: Group | Bone, x: number, y: number, z: number) {
      const bone = new Bone()
      bone.position.set(x, y, z)
      bones.push(bone)
      parent.add(bone)
      return bone
    }
    const root = joint(object, 0, 0, 0)
    for (let i = 1; i < spine.length; i++) joint(bones[i - 1]!, 0, 0, spine[i]! - spine[i - 1]!)
    const fins = [-1, 1].map((side) => {
      const arm = joint(root, side * (dolphin ? 0.77 : 1.18), -0.53, 2.44)
      const wrist = joint(arm, side * (dolphin ? 0.6 : 1.65), -0.36, -0.71)
      const tip = joint(bones[spine.length - 1]!, side * 0.6, 0, -0.39)
      return { arm, wrist, tip, side }
    })
    const chin = joint(root, 0, -0.2, 4)
    object.updateMatrixWorld()
    const mesh = new SkinnedMesh(near, material.clone())
    mesh.material.color.multiplyScalar(tone)
    mesh.bind(new Skeleton(bones))
    mesh.castShadow = mesh.receiveShadow = true
    object.add(mesh)
    let last = -1
    return {
      object,
      update({ time, camera }: Frame, stage: Stage) {
        const p = at(time)
        const dt = time - last
        last = time
        object.position.set(p.x, p.y, p.z)
        const distance = camera.position.distanceTo(object.position)
        object.visible = distance < (dolphin ? 85 : p.y > -4 ? 440 : 105)
        if (!object.visible) return
        mesh.geometry = distance < (dolphin ? 13 : 34) ? near : far
        object.scale.setScalar(p.length / (dolphin ? 14 : 14.27))
        object.rotation.set(-p.pitch, p.yaw, p.bank, 'YXZ')
        const { stroke, effort, dive } = p
        const beat = (delay: number) => effort * sin(stroke - delay)
        chin.rotation.x = 0.008 * (1 + sin(stroke * 0.28))
        for (let i = 1; i < spine.length - 1; i++) {
          bones[i]!.rotation.x = (0.085 + i * 0.025) * beat(i * 0.49) - 0.042 * dive
        }
        bones[spine.length - 1]!.rotation.x = -0.51 * beat(1.32) + 0.21 * dive
        for (const { arm, wrist, tip, side } of fins) {
          const trim = 0.12 * sin(time * 0.46 - side * 0.3) - 0.35 * sin(p.bank) * side
          arm.rotation.set(0.08 * cos(time * 0.46), side * (0.21 + 0.2 * effort), side * (trim - 0.16))
          wrist.rotation.z = side * (0.13 * sin(time * 0.46 - 1) - 0.1)
          tip.rotation.z = -side * 0.22 * beat(2.5)
        }
        if (dt > 0 && dt < 0.5) disturb(stage, p, dt)
      },
    }
  }
}

function disturb(stage: Stage, p: CetaceanPose, dt: number) {
  const { x, z, impact, age, length, yaw } = p
  if ('blowhole' in p && age >= 0 && age < 0.84) {
    const scale = length / 14.2
    const count = Math.floor(age * 400) - Math.floor(max(0, age - dt) * 400)
    for (let i = 0; i < count; i++) {
      const a = (i + Math.floor(age * 400)) * 2.4
      const spread = scale * (1.8 + 1.3 * sin(a * 3))
      stage.spray.drop(p.blowhole.x, p.blowhole.y, p.blowhole.z,
        cos(a) * spread, scale * (15 + 4 * sin(5 * a)) * (1 - age), sin(a) * spread, 0.075 + scale * 0.086)
    }
  }
  if (abs(age) < 2 && p.y > p.surface - length * 0.1) {
    stage.wakes.touch(x, z, length * 0.1, 0.7 * dt, 0.24 * dt)
  }
  if (impact > -2 && impact < -0.16 && length > 10) {
    const along = min(6, max(-6, (stage.waterAt(x, z) - p.y) / max(0.2, sin(p.pitch)))) * cos(p.pitch)
    const u = x + sin(yaw) * along, v = z + cos(yaw) * along
    stage.wakes.touch(u, v, 1.8, 2 * dt, 0.9 * dt)
    for (let side = -1; side <= 1; side += 2) {
      const dx = cos(yaw) * side, dz = -sin(yaw) * side
      stage.spray.burst(u + dx, stage.waterAt(u, v), v + dz, Math.round(170 * dt), 5, dx, dz, 0.13)
    }
  }
  if (impact >= 0 && impact < dt) {
    const large = length > 10
    stage.plunge(x, z, large ? 10 : 4.8, large ? 3.2 : 0.55)
    if (large) {
      for (let i = 0; i < 13; i++) {
        const a = i * 2.4
        const u = x + sin(yaw) * 4.8 * cos(a) + cos(yaw) * 1.6 * sin(a)
        const v = z + cos(yaw) * 4.8 * cos(a) - sin(yaw) * 1.6 * sin(a)
        const y = stage.waterAt(u, v)
        stage.spray.burst(u, y, v, 43, 9 + 5 * sin(3 * a), u - x, v - z, 0.22)
        stage.spray.burst(u, y, v, 32, 7 + 2 * cos(2 * a), u - x, v - z, 0.019)
        stage.wakes.touch(u, v, 1.65 + 0.6 * sin(4 * a), 0.16, 0.48)
      }
    }
  }
}

export async function cetaceans(range: Offshore, site: Site, stage: Stage): Promise<Layer> {
  const object = new Group()
  const [whale, dolphin] = await Promise.all([model(false), model(true)])
  const tone = { mother: 1, calf: 1.4, traveller: 0.9, singer: 0.81 }
  const animals = [
    ...whales.map((role) => whale((t) => humpback(range, role, site, t), tone[role])),
    ...Array.from({ length: podSize }, (_, i) => dolphin((t) => spinner(range.spinners, i, site, t), 1 + 0.1 * sin(i))),
  ]
  for (const animal of animals) object.add(animal.object)
  return {
    object,
    update(frame) {
      for (const animal of animals) animal.update(frame, stage)
    },
  }
}
