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
import type { Animal } from '../../../life/minds/animal'
import type { Body, Kin, LoadKin } from './kin'
import { cutMouth } from './mouth'

const { sin, cos, abs } = Math
const { smoothstep } = MathUtils
const JAW = 8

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

function openBeak(geometry: BufferGeometry, hawksbill: boolean) {
  const white = new Float32Array(geometry.getAttribute('position').count * 4).fill(1)
  geometry.setAttribute('color', new Float32BufferAttribute(white, 4))
  const [lip, slope, tip, back] = hawksbill ? [4.47, 0.05, 6.4, 5.55] : [3.92, 0, 6, 5]
  cutMouth(geometry, {
    lower: (_, y, z) => Math.min(lip - slope * (tip - z) - y, z - back),
    held: (z) => smoothstep(z, back - 0.05, back + 0.2),
    palate: [0, lip + 0.13, back - 0.25],
    tongue: [0, lip - 0.17, back - 0.2],
    head: 1,
    jaw: JAW,
    lining: [0.3, 0.1, 0.09],
  })
}

function joint(parent: Group | Bone, x: number, y: number, z: number) {
  const bone = new Bone()
  bone.position.set(x, y, z)
  parent.add(bone)
  return bone
}

function rig(a: Animal, hawksbill: boolean, parts: Mesh<BufferGeometry, MeshStandardMaterial>[]): Body {
  const { tone } = a
  const object = new Group()
  const model = new Group()
  const root = joint(model, 0, 0, 0)
  const head = joint(root, 0, 4, 2.85)
  const jaw = joint(head, 0, hawksbill ? 0.4 : -0.1, hawksbill ? 2.65 : 1.75)
  const bones = [root, head]
  const limbs = [-1, 1].map((side) => {
    const arm = joint(root, side * 1.82, 3.19, 2.24)
    const wrist = joint(arm, side * 1.9, -1.38, -0.18)
    const foot = joint(root, side * 1.4, 3.5, -4.38)
    bones.push(arm, wrist, foot)
    return { arm, wrist, foot, side }
  })
  bones.push(jaw)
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
        hawksbill ? rgb.mul(tone).mul(vertexColor().rgb) : part.name === 'body'
          ? mix(rgb, vec3(rgb.r), 0.32)
              .mul(vec3(0.52, 0.81, 0.56))
              .mul(tone)
          : rgb.mul(smooth(2.86, 4.16, positionGeometry.z).mul(0.62).add(0.38)).mul(vertexColor().rgb)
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
  object.scale.setScalar(a.length / 12.85)
  return {
    object,
    update(p, { camera }) {
      object.position.set(p.position.x, p.position.y, p.position.z)
      object.visible = camera.position.distanceTo(object.position) < 110
      if (!object.visible) return
      object.rotation.set(-p.pitch, p.yaw, p.roll, 'YXZ')
      const { neck, look, effort, moving } = p.pose
      head.rotation.set(-neck - 0.03 * sin(p.beat * 0.9), look + 0.06 * sin(p.beat * 0.4), 0)
      jaw.rotation.x = p.jaw * 0.5
      for (const { arm, wrist, foot, side } of limbs) {
        const t = p.beat + side * 0.075
        const beat = effort * sin(t)
        const feather = effort * cos(t)
        arm.rotation.set(
          -0.19 * feather,
          side * (0.39 - 0.26 * moving + 0.15 * effort * sin(2 * t)),
          side * ((hawksbill ? 0.1 : 0.74) + 0.07 * moving + 0.61 * beat),
          'YZX',
        )
        wrist.rotation.set(-0.32 * feather, side * (0.14 + 0.13 * feather), -side * (0.09 + 0.28 * feather))
        foot.rotation.set(0.08 + moving * (0.11 * sin(t - side) + side * p.roll), side * 0.09 * cos(t * 0.5), 0)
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
    if (part.material.map && part.name !== 'body') openBeak(part.geometry, hawksbill)
    parts.push(part)
  })
  return parts
}

const kin = (path: string, hawksbill: boolean): LoadKin => async (): Promise<Kin> => {
  const parts = await loadTurtle(path, hawksbill)
  return { body: (a) => rig(a, hawksbill, parts) }
}

export const greenTurtles = kin('life/turtle_honu.glb', false)
export const hawksbills = kin('sites/trunk-bay/hawksbill.glb', true)
