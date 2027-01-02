import {
  Bone, Float32BufferAttribute, Group, MathUtils, Mesh, MeshStandardNodeMaterial, Skeleton,
  SkinnedMesh, Uint16BufferAttribute, type BufferGeometry, type MeshStandardMaterial,
} from 'three/webgpu'
import { length, mix, positionGeometry, positionWorld, sin as wave, smoothstep, texture, uniform, uv, vec2, vec3 } from 'three/tsl'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { Animal } from '../../../life/minds/animal'
import type { Site } from '../../../site/site'
import type { Stage } from '../../stage'
import type { Body, Kin } from './kin'
import { WhaleWater } from './whaleWater'

const { sin, cos, abs, max, min } = Math
const smooth = MathUtils.smoothstep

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

/** Pairs of large barnacles on the flippers of the model look like eyes. */
function scrape(g: BufferGeometry) {
  const p = g.getAttribute('position'), t = g.getAttribute('uv'), index = g.getIndex()!
  const kept = []
  for (let i = 0; i < index.count; i += 3) {
    const k = index.getX(i)
    if (abs(p.getX(k)) > 1.5 && t.getY(k) > 0.895 && t.getX(k) > 0.48 && t.getX(k) < 0.8) continue
    kept.push(k, index.getX(i + 1), index.getX(i + 2))
  }
  g.setIndex(kept)
}

function grayShape(g: BufferGeometry) {
  const p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const arm = smooth(z, -1, 0.5) * smooth(abs(x), 1.12, 1.84)
    const tail = smooth(-z, 1, 2) * (1 - smooth(-z, 4.7, 5.6)) * smooth(y, 0.05, 0.56)
    const snout = smooth(z, 3.8, 6.7)
    p.setXYZ(i, x * (1 - snout * 0.19) - Math.sign(x) * max(0, abs(x) - 1.1) * arm * 0.58,
      y + snout * 0.23 + tail * (0.065 * cos(17 * z) - max(0, y - 0.66) * 0.76), z)
  }
  g.computeVertexNormals()
  g.computeBoundingBox()
}

/** Slender and pointed, with short plain flippers and a hooked fin far down the back. */
function minkeShape(g: BufferGeometry) {
  const p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const arm = smooth(z, -1, 0.5) * smooth(abs(x), 1.12, 1.84)
    x -= Math.sign(x) * max(0, abs(x) - 1.1) * arm * 0.64
    z -= arm * (z - 1.5) * 0.3
    // The low hump of the model goes, and a fin rises behind it.
    if (z > -1.6 && z < 1.4) y = min(y, 1.27 + (z + 1.6) * 0.07)
    const snout = smooth(z, 2.6, 6.8)
    const back = -(z + 2.5)
    const ridge = smooth(y, 0.45, 0.8) * (1 - smooth(abs(x), 0.02, 0.3))
    const fin = smooth(back, -0.85, 0.25) * (1 - smooth(back, 0.3, 0.72)) * ridge
    p.setXYZ(i, x * (1 - snout * 0.42) * (arm > 0 ? 1 : 0.9), y * (1 - snout * 0.24) * 0.94 + fin * 0.8, z - fin * 0.46)
  }
  g.computeVertexNormals()
  g.computeBoundingBox()
}

async function model(dolphin: boolean, stage: Stage, spray?: WhaleWater, like?: 'gray' | 'minke') {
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
  if (!dolphin) {
    scrape(near)
    scrape(far)
  }
  if (like === 'minke') {
    minkeShape(near)
    minkeShape(far)
    material.normalScale.setScalar(0.25)
    const { x, y, z } = positionGeometry
    const mottle = texture(stage.noise, vec2(z.mul(0.11), y.mul(0.17))).r.sub(0.5)
    const belly = smoothstep(-0.15, -0.62, y.add(x.abs().sub(1.15).max(0).mul(-0.1)).add(mottle.mul(0.5)).add(wave(z.mul(0.9)).mul(0.12))).mul(smoothstep(1.5, 1.2, x.abs().add(z.sub(4).abs().mul(0.02))))
    const flank = smoothstep(0.35, -0.3, y.add(mottle).add(wave(z.mul(1.1).add(0.8)).mul(0.22)))
    const skin = mix(mix(vec3(0.045, 0.052, 0.06), vec3(0.13, 0.145, 0.155), flank), vec3(0.62, 0.64, 0.64), belly)
    material.colorNode = mix(skin, vec3(0.4, 0.42, 0.43), smoothstep(1.32, 1.42, x.abs()).mul(smoothstep(1.72, 1.6, x.abs())).mul(smoothstep(-1.5, -0.5, z)))
  }
  if (like === 'gray') {
    grayShape(near)
    grayShape(far)
    const patch = texture(stage.noise, positionGeometry.zy.add(positionGeometry.xz.mul(0.36)).mul(0.21)).r
    const colour = texture(source.map!).rgb
    material.colorNode = colour.mul(0.56).add(0.065).add(smoothstep(0.55, 0.81, patch).mul(0.16))
  }
  return ({ tone }: Animal): Body => {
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
      update(p, { time, camera }) {
        const { x, y, z } = p.position
        const impact = dolphin ? (p.landed === undefined ? 1e6 : time - p.landed) : p.pose.shift
        const dt = time - last
        last = time
        object.position.set(x, y, z)
        const distance = camera.position.distanceTo(object.position)
        const surfacing = y > -4 || (impact >= 0 && impact < 3.4)
        object.visible = distance < (dolphin ? 85 : surfacing ? 440 : 105)
        if (!object.visible) return
        mesh.geometry = distance < (dolphin ? 13 : 34) ? near : far
        object.scale.setScalar(p.length / (dolphin ? 14 : 14.27))
        object.rotation.set(-p.pitch, p.yaw, p.roll, 'YXZ')
        clock.value = time
        const { effort, arch } = p.pose
        const stroke = p.beat
        const dive = dolphin ? 0 : p.pose.dive
        shoulders.rotation.x = arch
        const beat = (delay: number) => effort * sin(stroke - delay)
        chin.rotation.x = (dolphin ? 0.16 : 0.13) * p.jaw
        for (let i = 1; i < spine.length - 1; i++) {
          bones[i]!.rotation.x = (0.085 + i * 0.025) * beat(i * 0.49) - 0.042 * dive - arch * (i < 3 ? 0.8 : 0.2)
          // The tail trails round on the inside of a turn.
          bones[i]!.rotation.y = -0.1 * max(-1, min(1, p.turning * (dolphin ? 1 : 5)))
        }
        bones[spine.length - 1]!.rotation.x = -0.51 * beat(1.32) + 0.21 * dive
        for (const { arm, wrist, tip, side } of fins) {
          const trim = 0.12 * sin(time * 0.46 - side * 0.3) - 0.35 * sin(p.roll) * side
          arm.rotation.set(0.08 * cos(time * 0.46), side * (0.21 + 0.2 * effort), side * (trim - 0.16))
          wrist.rotation.z = side * (0.13 * sin(time * 0.46 - 1) - 0.1)
          tip.rotation.z = -side * 0.22 * beat(2.5)
        }
        const elapsed = dt > 0 && dt < 0.5 ? dt : 0
        if (elapsed) disturb(stage, p, impact, elapsed)
        if (!spray) return
        const { spout, fall } = p
        if (spout && time >= spout.time && time - spout.time < 4.8) spray.blow({ blowhole: spout, yaw: spout.yaw, length: p.length }, time - spout.time)
        if (fall && time >= fall.time && time - fall.time < 3.4) spray.breach(stage, fall, time - fall.time, elapsed)
      },
    }
  }
}

function disturb(stage: Stage, p: Animal, impact: number, dt: number) {
  const { length, yaw } = p
  const { x, y, z } = p.position
  const { neck: age, arch } = p.pose
  const large = p.kind === 'whale'
  if (large && age > -2 && age < 5.5) {
    const scale = length / 14.2
    const sx = sin(yaw), sz = cos(yaw)
    for (let i = -3; i <= 4; i++) {
      const along = i * 1.36
      const u = x + sx * along * scale, v = z + sz * along * scale
      const water = stage.waterAt(u, v)
      const centre = y + along * scale * sin(p.pitch - (i > 0 ? arch : -arch))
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
  } else if (!large && abs(y - stage.waterAt(x, z)) < length * 0.1) {
    stage.wakes.touch(x, z, length * 0.1, 0.7 * dt, 0.24 * dt)
  }
  if (large && impact > -2 && impact < -0.16) {
    const along = min(6, max(-6, (stage.waterAt(x, z) - y) / max(0.2, sin(p.pitch)))) * cos(p.pitch)
    const u = x + sin(yaw) * along, v = z + cos(yaw) * along
    stage.wakes.touch(u, v, 1.8, 2 * dt, 0.9 * dt)
    for (let side = -1; side <= 1; side += 2) {
      const dx = cos(yaw) * side, dz = -sin(yaw) * side
      stage.spray.burst(u + dx, stage.waterAt(u, v), v + dz, Math.round(170 * dt), 5, dx, dz, 0.13)
    }
  }
  if (impact >= 0 && impact < dt) {
    stage.plunge(x, z, large ? 8 : 4.8, large ? 1.4 : 0.55)
  }
}

export const grayWhales = (site: Site, stage: Stage) => humpbacks(site, stage, 'gray')
export const minkeWhales = (site: Site, stage: Stage) => humpbacks(site, stage, 'minke')

export async function humpbacks(_: Site, stage: Stage, like?: 'gray' | 'minke'): Promise<Kin> {
  const spray = new WhaleWater(stage.noise, stage.light.ambient)
  const body = await model(false, stage, spray, like)
  return { body, object: spray.object, begin: () => spray.begin(), end: () => spray.end() }
}

export async function dolphins(_: Site, stage: Stage): Promise<Kin> {
  return { body: await model(true, stage) }
}
