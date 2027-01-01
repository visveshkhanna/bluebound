import {
  Bone,
  Float32BufferAttribute,
  Group,
  MathUtils,
  Mesh,
  MeshStandardNodeMaterial,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  type BufferGeometry,
  type MeshStandardMaterial,
} from 'three/webgpu'
import { mix, texture, vec3, positionGeometry, vertexColor, smoothstep as smooth } from 'three/tsl'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { honu, type HonuHome, type Pose } from '../../../life/large/honu'
import type { Site } from '../../../site/site'
import type { Frame, Layer } from '../../stage'

const { sin, cos, abs } = Math
const { smoothstep } = MathUtils

function skin(geometry: BufferGeometry, eyes: boolean, hawksbill: boolean) {
  const p = geometry.getAttribute('position')
  const indices = [],
    weights = []
  for (let i = 0; i < p.count; i++) {
    const x = abs(p.getX(i)),
      y = p.getY(i),
      z = p.getZ(i)
    const side = p.getX(i) < 0 ? 2 : 5
    const neck = eyes ? 1 : smoothstep(z, 2.55, 4.15) * (1 - smoothstep(x, 0.95, 1.45))
    const front = hawksbill
      ? smoothstep(x, 1.52, 3.5) * Math.max(
          smoothstep(x, 3.7, 4.38),
          smoothstep(z, 1.24, 2.28) * (1 - smoothstep(y, 3.28, 3.64)),
        )
      : smoothstep(x, 1.24, 2.72) * smoothstep(z, -0.75, -0.1) * (1 - smoothstep(y, 3.2, 3.65))
    const blade = smoothstep(x, 3, 4.45)
    const rear = smoothstep(-z, 3.85, 5.15) * smoothstep(x, 0.8, 1.95) * (1 - smoothstep(y, 3.32, 3.8))
    const limb = neck ? 0 : front + rear
    indices.push(0, 1, rear ? side + 2 : side, side + 1)
    weights.push(1 - limb - neck, neck, limb * (1 - blade), limb * blade)
  }
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(indices, 4))
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4))
}

function joint(parent: Group | Bone, x: number, y: number, z: number) {
  const bone = new Bone()
  bone.position.set(x, y, z)
  parent.add(bone)
  return bone
}

function rig(home: HonuHome, parts: Mesh<BufferGeometry, MeshStandardMaterial>[]) {
  const hawksbill = home.species === 'hawksbill'
  const object = new Group()
  const model = new Group()
  const root = joint(model, 0, 0, 0)
  const head = joint(root, 0, 4, 2.85)
  const bones = [root, head]
  const limbs = [-1, 1].map((side) => {
    const arm = joint(root, side * 1.82, 3.19, 2.24)
    const wrist = joint(arm, side * 1.9, -1.38, -0.18)
    const foot = joint(root, side * 1.4, 3.5, -4.38)
    bones.push(arm, wrist, foot)
    return { arm, wrist, foot, side }
  })
  model.updateMatrixWorld()
  const skeleton = new Skeleton(bones)
  for (const part of parts) {
    const material = new MeshStandardNodeMaterial()
    const source = part.material
    material.normalMap = source.normalMap
    if (source.map) {
      const rgb = texture(source.map).rgb
      material.roughness = 0.59
      material.colorNode =
        hawksbill ? rgb.mul(home.tone) : part.name === 'body'
          ? mix(rgb, vec3(rgb.r), 0.32)
              .mul(vec3(0.52, 0.81, 0.56))
              .mul(home.tone)
          : rgb.mul(smooth(2.86, 4.16, positionGeometry.z).mul(0.62).add(0.38))
    } else {
      material.vertexColors = true
      material.roughnessNode = smooth(0.025, 0.09, vertexColor().r).mul(0.58).add(0.13)
      material.envMapIntensity = 2
    }
    const mesh = new SkinnedMesh(part.geometry, material)
    mesh.bind(skeleton)
    mesh.castShadow = mesh.receiveShadow = true
    model.add(mesh)
  }
  model.position.y = -4.15
  object.add(model)
  object.scale.setScalar(home.length / 12.85)
  return {
    object,
    home,
    pose(p: Pose) {
      object.position.set(p.x, p.y, p.z)
      object.rotation.set(-p.pitch, p.yaw, p.bank, 'YXZ')
      head.rotation.set(-p.neck, p.look, 0)
      for (const { arm, wrist, foot, side } of limbs) {
        const t = p.stroke + side * 0.075
        const beat = p.effort * sin(t)
        const feather = p.effort * cos(t)
        arm.rotation.set(
          -0.19 * feather,
          side * (0.39 - 0.26 * p.moving + 0.15 * p.effort * sin(2 * t)),
          side * ((hawksbill ? 0.1 : 0.74) + 0.07 * p.moving + 0.61 * beat),
          'YZX',
        )
        wrist.rotation.set(-0.32 * feather, side * (0.14 + 0.13 * feather), -side * (0.09 + 0.28 * feather))
        foot.rotation.set(0.08 + p.moving * (0.11 * sin(t - side) + side * p.bank), side * 0.09 * cos(t * 0.5), 0)
      }
    },
  }
}

async function loadTurtle(path: string, hawksbill: boolean) {
  const { scene } = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + path)
  const parts: Mesh<BufferGeometry, MeshStandardMaterial>[] = []
  scene.traverse((part) => {
    if (!(part instanceof Mesh)) return
    // Bring both shells into the rig's coordinate system.
    if (hawksbill) part.geometry.scale(6.425, 6.425, 6.425).translate(0, 4.15, 0)
    skin(part.geometry, !part.material.map, hawksbill)
    parts.push(part)
  })
  return parts
}

export async function turtles(site: Site, seed: number): Promise<Layer> {
  const object = new Group()
  const homes = site.info.honu ?? []
  const [green, hawksbill] = await Promise.all([
    homes.some((h) => !h.species) ? loadTurtle('life/turtle_honu.glb', false) : [],
    homes.some((h) => h.species === 'hawksbill') ? loadTurtle(`sites/${site.info.id}/hawksbill.glb`, true) : [],
  ])
  const animals = homes.map((home) => rig(home, home.species === 'hawksbill' ? hawksbill : green))
  for (const animal of animals) object.add(animal.object)
  return {
    object,
    update({ time, camera }: Frame) {
      for (const animal of animals) {
        const { x, z } = animal.home
        animal.object.visible = Math.hypot(x - camera.position.x, z - camera.position.z) < 110
        if (animal.object.visible) animal.pose(honu(animal.home, seed, site.terrain, site.sea, time))
      }
    },
  }
}
