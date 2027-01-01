import { Bone, CustomBlending, MathUtils, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, Skeleton, SkinnedMesh, SrcAlphaFactor, type BufferGeometry, type Color, type Object3D, Vector3, ZeroFactor } from 'three/webgpu'
import { length, materialColor, mix, normalGeometry, normalView, normalize, positionGeometry, smoothstep, texture, uv, vec2, vec3, vec4, vertexColor } from 'three/tsl'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import type { Animal } from '../../../life/minds/animal'
import type { Site } from '../../../site/site'
import { CLOSE } from '../../shadows'
import type { Stage } from '../../stage'
import type { Body, Kin } from './kin'
import { cutMouth } from './mouth'

const { sin, cos, min, max, PI } = Math

/** Where the leopard shark's mouth begins in front, and where its jaw hangs from, in body lengths. */
const LIP = 0.372, HINGE = 0.296

/** Gives the closed skin of a shark a lower jaw. */
function openMouth(parts: SkinnedMesh[]) {
  const { skeleton, bindMatrix } = parts[0]!
  const jaw = new Bone()
  jaw.name = 'jaw'
  jaw.position.set(0, -0.006, HINGE)
  skeleton.bones[0]!.add(jaw)
  jaw.updateWorldMatrix(true, false)
  skeleton.bones.push(jaw)
  skeleton.boneInverses.push(jaw.matrixWorld.clone().invert())
  const grown = new Skeleton(skeleton.bones, skeleton.boneInverses)
  for (const part of parts) {
    part.bind(grown, bindMatrix)
    cutMouth(part.geometry as BufferGeometry, {
      lower: (x, y, z) => Math.min(-0.004 - 0.05 * (z - HINGE) - y, z - HINGE, LIP - 9 * x * x - z),
      held: (z) => MathUtils.smoothstep(z, HINGE, HINGE + 0.022),
      palate: [0, 0.008, HINGE - 0.02], tongue: [0, -0.014, HINGE - 0.012],
      head: 0, jaw: grown.bones.length - 1, lining: [0.11, 0.028, 0.03],
    })
  }
}

async function model(file: string, stage: Stage) {
  const { scene } = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + 'life/' + file + '.glb')
  const parts = scene.children.filter((o): o is SkinnedMesh => o instanceof SkinnedMesh)
  if (file === 'leopard-shark') openMouth(parts)
  const near = parts[0]!.geometry
  const far = parts[1]?.geometry
  parts[1]?.removeFromParent()
  const material = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.48 })
  if (file !== 'leopard-shark') {
    const p = positionGeometry
    const weight = normalize(normalGeometry).pow2()
    const side = file === 'lion-sit' ? vec2(p.z.mul(0.68).add(p.y), p.z.sub(p.y.mul(0.59))) : p.zy
    const sample = (x: number, y: number) => {
      const rate = vec2(x, y)
      const shift = materialColor.r
      return texture(stage.noise, side.mul(rate).add(shift)).mul(weight.x)
        .add(texture(stage.noise, p.zx.mul(rate).add(shift)).mul(weight.y))
        .add(texture(stage.noise, p.yx.mul(rate).add(shift)).mul(weight.z))
    }
    const mottling = sample(1.6, 1.6)
    const clumps = sample(7, 19)
    const hair = sample(18, 58)
    const pigment = vertexColor().r
    const fur = smoothstep(0.012, 0.075, pigment)
    const patches = mottling.a.mul(0.52).add(mottling.b.mul(0.33)).add(clumps.b.mul(0.15))
    const dry = fur.mul(smoothstep(0.35, 0.79, patches.add(materialColor.g.sub(1).mul(0.15))))
      .mul(file === 'lion-swim' ? 0.44 : 1)
    const colour = mix(vec3(0.48, 0.48, 0.51), vec3(1.6, 1.51, 1.43), dry)
    const fibre = hair.b.sub(0.5).mul(1.42).add(clumps.b.sub(0.5).mul(0.82))
    const flank = p.z.add(materialColor.r.mul(0.29)).add(0.13)
    const line = p.y.sub(file === 'lion-swim' ? 0.072 : 0.275).sub(flank.mul(0.65)).add(clumps.a.mul(0.013))
    const scar = smoothstep(0.001, 0.005, line.abs()).oneMinus().mul(smoothstep(0.018, 0.069, flank.abs()).oneMinus())
    const pigmentVariation = fibre.mul(fur).add(1).add(scar.mul(0.88)).max(0.08)
    material.colorNode = materialColor.mul(colour).mul(pigmentVariation)
    const roughness = dry.mul(file === 'lion-swim' ? 0.09 : 0.4).add(0.31).add(fibre.mul(0.19))
    const gloss = mix(0.11, roughness, smoothstep(0.003, 0.012, pigment))
    material.roughnessNode = file === 'lion-swim' ? gloss : mix(0.83, gloss, smoothstep(0, 0.095, p.y))
    material.normalNode = normalize(normalView.add(vec3(hair.rg.sub(0.5), clumps.r.sub(0.5)).mul(fur.mul(0.16))))
  }
  return (tone: number) => {
    const object = clone(scene)
    const mesh = object.children.find((o): o is SkinnedMesh => o instanceof SkinnedMesh)!
    const coat = material.clone()
    coat.color.multiplyScalar(tone)
    mesh.material = coat
    mesh.castShadow = mesh.receiveShadow = true
    const bones = Object.fromEntries(mesh.skeleton.bones.map((b) => [b.name, b]))
    mesh.layers.set(CLOSE)
    return { object, bones, mesh, near, far }
  }
}

type Model = Awaited<ReturnType<typeof model>>

/** Shape of a shark drawn with the leopard shark's skin, as shares of its own. */
export interface Cut {
  stout: number
  tall: number
  tint?: readonly [number, number, number]
  /** Metres out to which it is drawn. */
  far: number
}

export function shark(model: Model, a: Animal, { stout, tall, tint, far: reach }: Cut): Body {
  const { object, bones, mesh, near, far } = model(a.tone)
  if (tint) (mesh.material as MeshStandardNodeMaterial).color.multiply({ r: tint[0], g: tint[1], b: tint[2] } as Color)
  object.scale.set(a.length * stout, a.length * tall, a.length)
  return {
    object,
    update(p, { camera }) {
      object.position.set(p.position.x, p.position.y, p.position.z)
      const distance = camera.position.distanceTo(object.position)
      object.visible = distance < reach
      mesh.geometry = far && distance > 7 * max(1, a.length / 1.4) ? far : near
      if (!object.visible) return
      const { effort, hunch } = p.pose
      const reachOfTail = 0.62 + 0.62 * effort
      const bend = -0.075 * max(-1.4, min(1.4, p.turning))
      object.rotation.set(-p.pitch, p.yaw + 0.046 * reachOfTail * sin(p.beat), p.roll, 'YXZ')
      for (let k = 1; k <= 8; k++) {
        bones['tail' + k]!.rotation.y = (0.049 + 0.014 * k) * reachOfTail * sin(p.beat - 0.66 * k) + bend
      }
      bones.tail1!.rotation.x = 0.13 * hunch
      bones.jaw!.rotation.x = p.jaw * 0.72
    },
  }
}

function rest(a: Animal, site: Site, object: Object3D, mesh: SkinnedMesh) {
  const material = new MeshBasicNodeMaterial({
    transparent: true, fog: false, depthWrite: false, blending: CustomBlending,
    blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
  })
  const flat = a.stance === 'lie'
  const d = length(uv().sub(0.5).mul(2).pow2()).sqrt()
  material.outputNode = vec4(0, 0, 0, smoothstep(0.38, 0.86, d).oneMinus().mul(0.89))
  const geometry = new PlaneGeometry(1.21, flat ? 2.56 : 2.14, 10, 18).rotateX(-PI / 2)
  geometry.translate(0, 0, flat ? 0 : -0.18)
  // Settle the belly, toes and shadow against this individual ledge once.
  object.position.set(a.position.x, a.position.y, a.position.z)
  object.rotation.set(-a.pitch, a.yaw, a.roll, 'YXZ')
  object.updateMatrix()
  const inverse = object.matrix.clone().invert()
  const v = new Vector3()
  mesh.geometry = mesh.geometry.clone()
  for (const surface of [mesh.geometry, geometry]) {
    const positions = surface.getAttribute('position')
    for (let i = 0; i < positions.count; i++) {
      const y = positions.getY(i)
      if (y > 0.23) continue
      v.set(positions.getX(i), 0, positions.getZ(i)).applyMatrix4(object.matrix)
      v.y = site.terrain.heightAt(v.x, v.z)
      const bed = v.applyMatrix4(inverse).y
      const settle = Math.min(1, (0.23 - y) / 0.18)
      positions.setY(i, surface === geometry ? bed + 0.012 : y + settle * bed)
    }
  }
  object.add(new Mesh(geometry, material))
}

function lion(model: Model, a: Animal, site: Site, stage: Stage): Body {
  const { object, bones, mesh } = model(a.tone)
  const { neck, head, jaw, spine, hips } = bones
  const flippers = [-1, 1].map((side) => ({ side, arm: bones['arm' + side]!, wrist: bones['wrist' + side]!, foot: bones['foot' + side]! }))
  object.scale.setScalar(a.length / 1.98)
  if (a.stance) rest(a, site, object, mesh)
  let last = -1
  return {
    object,
    update(p, { time, camera }) {
      const { yaw, pitch, roll, clock: t, pose } = p
      const { x, y, z } = p.position
      const dt = time - last
      last = time
      object.position.set(x, y, z)
      const radius = !p.stance && y < -0.55 ? 35 : 100
      object.visible = camera.position.distanceToSquared(object.position) < radius * radius
      if (!object.visible) return
      object.rotation.set(-pitch, yaw, roll, 'YXZ')
      jaw!.rotation.x = p.jaw * 0.58
      if (p.stance) {
        const { stretch, shift, look } = pose
        const awake = p.stance === 'sit' || p.mood === 'warn' ? 1 : 0.12
        // Turns to face whoever comes too close.
        const sway = Math.abs(look) > 0.05 ? 0.25 : 1
        neck!.rotation.set(-0.022 * sin(t * 1.9) + awake * 0.067 * shift - 0.16 * stretch,
          awake * (0.22 * sway * sin(t * 0.52) + 0.5 * look) + stretch * 0.43, -0.085 * stretch)
        head!.rotation.set(awake * (0.14 * sin(t * 0.85) - 0.15) - 0.27 * p.jaw - 0.37 * stretch,
          awake * (sway * (0.22 * sin(t * 0.82) + 0.4 * shift) + 0.4 * look) + 0.39 * stretch, 0.14 * stretch)
        hips!.rotation.y = 0.05 * shift
        for (const { foot, side } of flippers) foot.rotation.y = side * 0.08 * shift
        return
      }
      const { effort, breath } = pose
      const steer = max(-1.5, min(1.5, p.turning))
      const turn = 0.07 * steer + 0.16 * sin(-roll) * Math.abs(sin(roll))
      neck!.rotation.set(-breath * 0.22 - 0.11 * sin(t * 1.8), turn * 1.6, 0)
      head!.rotation.set(-breath * 0.15 - 0.1 * p.jaw, 0.09 * sin(t * 1.4) + 0.12 * steer, -0.14 * sin(roll))
      spine!.rotation.set(0.12 * sin(t * 1.8 - 0.68) + 0.12 * breath, -turn, -0.09 * sin(t * 2))
      hips!.rotation.set(0.15 * sin(t * 1.8 - 1.25), -turn * 0.82, 0.09 * sin(t * 2.4))
      for (const { side, arm, wrist, foot } of flippers) {
        const phase = p.beat + 0.09 * side
        const sweep = effort * (0.5 + 0.5 * cos(phase))
        const press = effort * sin(phase)
        arm.rotation.set(0.5 * press, side * (1.09 - 1.46 * sweep), side * (-0.54 * press + 0.14 * sweep) - 0.19 * sin(roll), 'YZX')
        wrist.rotation.set(0.25 * press, side * (0.25 - press * 0.36), side * (0.1 + 0.39 * press))
        foot.rotation.set(0.11 * sin(t * 1.8 - 1.94), -side * 0.014, 0.23 * sin(roll) + side * 0.08 * sin(t * 2))
      }
      if (dt <= 0 || dt > 0.3) return
      if (breath > 0.5) stage.wakes.touch(x, z, 0.21, dt * 0.55, dt * 0.28)
      const surface = stage.waterAt(x, z)
      // Breathes out on the way up, and with every bark.
      const out = p.plan === 'breathe' && breath < 0.1 && y > surface - 2.4 ? 36 : p.jaw > 0.4 && y < surface - 0.4 ? 48 : 0
      const count = Math.floor(time * out) - Math.floor((time - dt) * out)
      const d = 0.43 * p.length
      for (let i = 0; i < count; i++) {
        const s = t * 153 + i
        stage.bubbles.bubble(x + d * sin(yaw), min(surface, y + d * sin(pitch)), z + d * cos(yaw),
          0.25 * cos(s), 0.27, 0.25 * sin(s), 0.005 + 0.003 * cos(5 * s), surface)
      }
    },
  }
}

export async function seaLions(site: Site, stage: Stage): Promise<Kin> {
  const [swim, sit, lie] = await Promise.all(['swim', 'sit', 'lie'].map((pose) => model('lion-' + pose, stage)))
  return { body: (a) => lion(a.stance === 'sit' ? sit! : a.stance ? lie! : swim!, a, site, stage) }
}

export const sharkModel = (stage: Stage) => model('leopard-shark', stage)

export async function leopardSharks(_: Site, stage: Stage): Promise<Kin> {
  const skin = await sharkModel(stage)
  return { body: (a) => shark(skin, a, { stout: 1, tall: 1, far: 32 }) }
}
