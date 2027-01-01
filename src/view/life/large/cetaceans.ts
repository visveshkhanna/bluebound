import {
  Bone, Float32BufferAttribute, Group, MathUtils, Mesh, MeshStandardNodeMaterial, Skeleton,
  SkinnedMesh, Uint16BufferAttribute, type BufferGeometry, type MeshStandardMaterial,
} from 'three/webgpu'
import { length, mix, positionGeometry, positionWorld, smoothstep, texture, uniform, uv, vec2 } from 'three/tsl'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { humpback, podSize, spinner, whales, type CetaceanPose, type Offshore } from '../../../life/large/cetaceans'
import type { Site } from '../../../site/site'
import type { Sight } from '../../../ui/atlas'
import type { Frame, Layer, Stage } from '../../stage'
import { WhaleWater } from './whaleWater'

const { sin, cos, abs, max, min } = Math
const smooth = MathUtils.smoothstep

export function offshoreSights(range: Offshore, site: Site, time: () => number): Sight[] {
  function sight(name: string, size: number, where: () => CetaceanPose): Sight {
    return {
      name, size, where,
      species: name === 'Spinner dolphins' ? 'Spinner dolphin' : 'Humpback whale',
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
const chest = right + 3
const jaw = chest + 1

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
      indices.push(chest, side, side + 1, jaw)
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

async function model(dolphin: boolean, stage: Stage, spray: WhaleWater) {
  const file = dolphin ? 'spinner' : 'humpback'
  const { scene } = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + 'life/' + file + '.glb')
  const part = (name: string) => scene.getObjectByName(name) as Mesh<BufferGeometry, MeshStandardMaterial>
  const source = part('near').material
  const material = new MeshStandardNodeMaterial()
  material.map = source.map
  material.normalMap = source.normalMap
  material.normalScale.setScalar(0.62)
  material.roughness = 0.32
  const clock = uniform(0)
  if (!dolphin) {
    const eye = length(vec2(uv().x.sub(0.91), uv().y.sub(0.486).abs().sub(0.061)))
    const flow = vec2(positionGeometry.z.mul(1.6), positionGeometry.y.mul(0.31).add(clock.mul(0.46)))
    const trails = texture(stage.noise, flow).b
    const wet = smoothstep(-1.8, -0.15, positionWorld.y)
    const gloss = mix(0.14, 0.33, smoothstep(0.31, 0.72, trails))
    material.roughnessNode = mix(0.1, mix(0.54, gloss, wet), smoothstep(0.018, 0.05, eye))
    material.envMapIntensity = 1.5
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
    const shoulders = joint(root, 0, 0, 0)
    for (const { arm } of fins) shoulders.add(arm)
    const chin = joint(shoulders, 0, -0.2, 4)
    object.updateMatrixWorld()
    const mesh = new SkinnedMesh(near, material.clone())
    mesh.material.color.multiplyScalar(tone)
    mesh.bind(new Skeleton(bones))
    mesh.castShadow = mesh.receiveShadow = true
    object.add(mesh)
    let last = -1
    return {
      object,
      update({ time, camera }: Frame) {
        const p = at(time)
        const dt = time - last
        last = time
        object.position.set(p.x, p.y, p.z)
        const distance = camera.position.distanceTo(object.position)
        const surfacing = p.y > -4 || (p.impact >= 0 && p.impact < 3.4)
        object.visible = distance < (dolphin ? 85 : surfacing ? 440 : 105)
        if (!object.visible) return
        mesh.geometry = distance < (dolphin ? 13 : 34) ? near : far
        object.scale.setScalar(p.length / (dolphin ? 14 : 14.27))
        object.rotation.set(-p.pitch, p.yaw, p.bank, 'YXZ')
        clock.value = time
        const { stroke, effort, dive, arch } = p
        shoulders.rotation.x = arch
        const beat = (delay: number) => effort * sin(stroke - delay)
        chin.rotation.x = 0.008 * (1 + sin(stroke * 0.28))
        for (let i = 1; i < spine.length - 1; i++) {
          bones[i]!.rotation.x = (0.085 + i * 0.025) * beat(i * 0.49) - 0.042 * dive - arch * (i < 3 ? 0.8 : 0.2)
        }
        bones[spine.length - 1]!.rotation.x = -0.51 * beat(1.32) + 0.21 * dive
        for (const { arm, wrist, tip, side } of fins) {
          const trim = 0.12 * sin(time * 0.46 - side * 0.3) - 0.35 * sin(p.bank) * side
          arm.rotation.set(0.08 * cos(time * 0.46), side * (0.21 + 0.2 * effort), side * (trim - 0.16))
          wrist.rotation.z = side * (0.13 * sin(time * 0.46 - 1) - 0.1)
          tip.rotation.z = -side * 0.22 * beat(2.5)
        }
        const elapsed = dt > 0 && dt < 0.5 ? dt : 0
        if (elapsed) disturb(stage, p, elapsed)
        if (!dolphin && p.age >= 0 && p.age < 4.8) {
          const start = at(time - p.age)
          if ('blowhole' in start) spray.blow(start, p.age)
        }
        if (p.length > 10 && p.impact >= 0 && p.impact < 3.4) {
          const hit = at(time - p.impact)
          if ('blowhole' in hit) spray.breach(stage, hit, p.impact, elapsed)
        }
      },
    }
  }
}

function disturb(stage: Stage, p: CetaceanPose, dt: number) {
  const { x, z, impact, age, length, yaw } = p
  if ('blowhole' in p && age > -2 && age < 5.5) {
    const scale = length / 14.2
    const sx = sin(yaw), sz = cos(yaw)
    for (let i = -3; i <= 4; i++) {
      const along = i * 1.36
      const u = x + sx * along * scale, v = z + sz * along * scale
      const water = stage.waterAt(u, v)
      const centre = p.y + along * scale * sin(p.pitch - (i > 0 ? p.arch : -p.arch))
      const radius = 1.49 - along * along * 0.019
      const height = (water - centre) / (radius * scale)
      if (abs(height) > 1) continue
      const width = radius * scale * 0.8 * Math.sqrt(1 - height * height)
      for (const side of [-1, 1]) {
        const dx = sz * side, dz = -sx * side
        const a = u + width * dx, b = v + width * dz
        stage.wakes.touch(a, b, 0.36 * scale, 0.62 * dt, 0.81 * dt)
        stage.spray.burst(a, water, b, Math.round(95 * dt), 0.96 * scale, dx * 0.6, dz * 0.6, 0.008)
      }
    }
  } else if (length < 3 && abs(age) < 2 && p.y > p.surface - length * 0.1) {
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
    stage.plunge(x, z, large ? 8 : 4.8, large ? 1.4 : 0.55)
  }
}

export async function cetaceans(range: Offshore, site: Site, stage: Stage): Promise<Layer> {
  const object = new Group()
  const spray = new WhaleWater(stage.noise, stage.light.ambient)
  object.add(spray.object)
  const [whale, dolphin] = await Promise.all([model(false, stage, spray), model(true, stage, spray)])
  const tone = { mother: 1, calf: 1.4, traveller: 0.9, singer: 0.81 }
  const animals = [
    ...whales.map((role) => whale((t) => humpback(range, role, site, t), tone[role])),
    ...Array.from({ length: podSize }, (_, i) => dolphin((t) => spinner(range.spinners, i, site, t), 1 + 0.1 * sin(i))),
  ]
  for (const animal of animals) object.add(animal.object)
  return {
    object,
    update(frame) {
      spray.begin()
      for (const animal of animals) animal.update(frame)
      spray.end()
    },
  }
}
