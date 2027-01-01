import { CustomBlending, Group, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, SkinnedMesh, SrcAlphaFactor, type Object3D, Vector3, ZeroFactor } from 'three/webgpu'
import { length, materialColor, mix, normalGeometry, normalView, normalize, positionGeometry, smoothstep, texture, uv, vec2, vec3, vec4, vertexColor } from 'three/tsl'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { leopardShark, seaLion, type Gathering, type SeaLion } from '../../../life/large/cove'
import type { Site } from '../../../site/site'
import type { Sight } from '../../../ui/atlas'
import { CLOSE } from '../../shadows'
import type { Frame, Layer, Stage } from '../../stage'

const { sin, cos, min, PI } = Math

export function coveSights(site: Site, time: () => number): Sight[] {
  const sights: Sight[] = []
  for (const home of site.info.seaLions ?? []) {
    sights.push({
      name: 'California sea lion',
      where: () => seaLion(home, site, time()),
      ...(home.pose !== 'swim' && {
        about: 'Resting on the ledge. Watch from a distance.',
        land: () => ({ ...site.info.entries[0]!, y: 0 }),
      }),
    })
  }
  for (const home of site.info.leopardSharks ?? []) {
    for (let i = 0; i < home.count; i++) {
      sights.push({ name: 'Leopard shark', where: () => leopardShark(home, i, site.terrain, time()) })
    }
  }
  return sights
}

async function model(file: string, stage: Stage) {
  const { scene } = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + 'life/' + file + '.glb')
  const parts = scene.children.filter((o): o is SkinnedMesh => o instanceof SkinnedMesh)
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

function shark(model: Model, home: Gathering, i: number, site: Site) {
  const { object, bones, mesh, near, far } = model(0.94 + 0.17 * sin(i))
  return {
    object,
    update({ time, camera }: Frame) {
      const p = leopardShark(home, i, site.terrain, time)
      object.position.set(p.x, p.y, p.z)
      const distance = camera.position.distanceToSquared(object.position)
      object.visible = distance < 32 ** 2
      mesh.geometry = far && distance > 7 ** 2 ? far : near
      if (!object.visible) return
      object.scale.setScalar(p.length)
      object.rotation.set(-p.pitch, p.yaw + 0.046 * sin(p.beat), p.bank, 'YXZ')
      for (let k = 1; k <= 8; k++) {
        bones['tail' + k]!.rotation.y = (0.049 + 0.014 * k) * sin(p.beat - 0.66 * k) + 0.006
      }
    },
  }
}

function rest(home: SeaLion, site: Site, object: Object3D, mesh: SkinnedMesh) {
  const material = new MeshBasicNodeMaterial({
    transparent: true, fog: false, depthWrite: false, blending: CustomBlending,
    blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
  })
  const flat = home.pose === 'lie'
  const d = length(uv().sub(0.5).mul(2).pow2()).sqrt()
  material.outputNode = vec4(0, 0, 0, smoothstep(0.38, 0.86, d).oneMinus().mul(0.89))
  const geometry = new PlaneGeometry(1.21, flat ? 2.56 : 2.14, 10, 18).rotateX(-PI / 2)
  geometry.translate(0, 0, flat ? 0 : -0.18)
  // Settle the belly, toes and shadow against this individual ledge once.
  const p = seaLion(home, site, 0)
  object.position.set(p.x, p.y, p.z)
  object.rotation.set(-p.pitch, p.yaw, p.bank, 'YXZ')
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

function lion(model: Model, home: SeaLion, site: Site, stage: Stage) {
  const { object, bones, mesh } = model((home.pose === 'swim' ? 0.82 : 0.89) + 0.35 * sin(home.offset))
  const { neck, head, jaw, spine, hips } = bones
  const flippers = [-1, 1].map((side) => ({ side, arm: bones['arm' + side]!, wrist: bones['wrist' + side]!, foot: bones['foot' + side]! }))
  object.scale.setScalar(home.length / 1.98)
  if (home.pose !== 'swim') rest(home, site, object, mesh)
  let last = -1
  return {
    object,
    update({ time, camera }: Frame) {
      const p = seaLion(home, site, time)
      const { t, x, y, z, yaw, pitch, bank } = p
      const dt = time - last
      last = time
      object.position.set(x, y, z)
      const radius = home.pose === 'swim' && y < -0.55 ? 35 : 100
      object.visible = camera.position.distanceToSquared(object.position) < radius * radius
      if (!object.visible) return
      object.rotation.set(-pitch, yaw, bank, 'YXZ')
      if (p.pose !== 'swim') {
        const awake = p.pose === 'sit' ? 1 : 0.12
        neck!.rotation.set(-0.022 * sin(t * 1.9) + awake * 0.067 * p.shift - 0.16 * p.stretch,
          awake * 0.22 * sin(t * 0.52) + p.stretch * 0.43, -0.085 * p.stretch)
        head!.rotation.set(awake * (0.14 * sin(t * 0.85) - 0.15) - 0.27 * p.jaw - 0.37 * p.stretch,
          awake * (0.22 * sin(t * 0.82) + 0.4 * p.shift) + 0.39 * p.stretch, 0.14 * p.stretch)
        jaw!.rotation.x = p.jaw * 0.58
        hips!.rotation.y = 0.05 * p.shift
        for (const { foot, side } of flippers) foot.rotation.y = side * 0.08 * p.shift
        return
      }
      const { stroke, effort, breath, surface, age } = p
      const turn = 0.07 + 0.18 * sin(bank) ** 2
      neck!.rotation.set(-breath * 0.22 - 0.11 * sin(t * 1.8), -turn, 0)
      head!.rotation.set(-breath * 0.15, 0.09 * sin(t * 1.4), -0.14 * sin(bank))
      spine!.rotation.set(0.12 * sin(t * 1.8 - 0.68) + 0.12 * breath, turn, -0.09 * sin(t * 2))
      hips!.rotation.set(0.15 * sin(t * 1.8 - 1.25), turn * 0.82, 0.09 * sin(t * 2.4))
      for (const { side, arm, wrist, foot } of flippers) {
        const phase = stroke + 0.09 * side
        const sweep = effort * (0.5 + 0.5 * cos(phase))
        const press = effort * sin(phase)
        arm.rotation.set(0.5 * press, side * (1.09 - 1.46 * sweep), side * (-0.54 * press + 0.14 * sweep) - 0.19 * sin(bank), 'YZX')
        wrist.rotation.set(0.25 * press, side * (0.25 - press * 0.36), side * (0.1 + 0.39 * press))
        foot.rotation.set(0.11 * sin(t * 1.8 - 1.94), -side * 0.014, 0.23 * sin(bank) + side * 0.08 * sin(t * 2))
      }
      if (dt <= 0 || dt > 0.3) return
      if (breath > 0.78) stage.wakes.touch(x, z, 0.21, dt * 0.55, dt * 0.28)
      if (age < -1.5 && age > -3.4) {
        const count = Math.floor(time * 36) - Math.floor((time - dt) * 36)
        const d = 0.43 * p.length
        for (let i = 0; i < count; i++) {
          const s = t * 153 + i
          stage.bubbles.bubble(x + d * sin(yaw), min(surface, y + d * sin(pitch)), z + d * cos(yaw),
            0.25 * cos(s), 0.27, 0.25 * sin(s), 0.005 + 0.003 * cos(5 * s), surface)
        }
      }
    },
  }
}

export async function cove(site: Site, stage: Stage): Promise<Layer> {
  const object = new Group()
  const homes = site.info.seaLions ?? []
  const groups = site.info.leopardSharks ?? []
  const loads = new Map<string, Promise<Model>>()
  function load(file: string) {
    if (!loads.has(file)) loads.set(file, model(file, stage))
    return loads.get(file)!
  }
  const animals = await Promise.all([
    ...homes.map(async (h) => lion(await load('lion-' + h.pose), h, site, stage)),
    ...groups.flatMap((h) => Array.from({ length: h.count }, async (_, i) => shark(await load('leopard-shark'), h, i, site))),
  ])
  for (const animal of animals) object.add(animal.object)
  return { object, update(frame) { for (const animal of animals) animal.update(frame) } }
}
