import { CustomBlending, Group, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, SkinnedMesh, SrcAlphaFactor, ZeroFactor } from 'three/webgpu'
import { length, materialColor, mix, positionGeometry, smoothstep, texture, uv, vec2, vec4, vertexColor } from 'three/tsl'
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
  const shark = file === 'leopard-shark'
  const material = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.48 })
  if (!shark) {
    const p = positionGeometry
    const uv = vec2(p.z.add(p.x.mul(0.7)), p.y.add(p.x.mul(0.38)))
    const fur = texture(stage.noise, uv.mul(vec2(6, 26))).b
    const patches = texture(stage.noise, uv.mul(1.17)).b
    material.colorNode = materialColor.mul(fur.mul(0.71).add(patches.mul(0.92)).add(0.18))
    const gloss = mix(0.24, file === 'lion-swim' ? 0.45 : 0.75, patches.mul(0.72).add(fur.mul(0.28)))
    material.roughnessNode = mix(0.12, gloss, vertexColor().r.mul(100).clamp())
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

function shade(home: SeaLion) {
  const material = new MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, blending: CustomBlending,
    blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
  })
  const d = length(uv().sub(0.5).mul(2))
  material.colorNode = vec4(0.025, 0.02, 0.018, smoothstep(1, 0.25, d).mul(0.57))
  const flat = home.pose === 'lie'
  const plane = new Mesh(new PlaneGeometry(0.99, flat ? 2.2 : 1.69).rotateX(-PI / 2), material)
  plane.position.set(0, 0.035, flat ? 0 : -0.13)
  return plane
}

function lion(model: Model, home: SeaLion, site: Site, stage: Stage) {
  const { object, bones } = model((home.pose === 'swim' ? 0.68 : 0.89) + 0.35 * sin(home.offset))
  const { neck, head, jaw, hips } = bones
  const flippers = [-1, 1].map((side) => ({ side, arm: bones['arm' + side]!, wrist: bones['wrist' + side]!, foot: bones['foot' + side]! }))
  if (home.pose !== 'swim') object.add(shade(home))
  object.scale.setScalar(home.length / 1.98)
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
        const awake = p.pose === 'sit' ? 1 : 0.24
        const rub = p.scratch * sin(t * 14)
        neck!.rotation.set(-0.014 * sin(t * 1.9) + awake * 0.075 * p.shift, awake * 0.23 * sin(t * 0.52), -0.12 * p.scratch)
        head!.rotation.set(awake * (0.13 * sin(t * 0.85) - 0.14) - 0.29 * p.jaw, awake * (0.22 * sin(t * 0.82) + 0.4 * p.shift), rub * 0.06)
        jaw!.rotation.x = p.jaw * 0.56
        hips!.rotation.y = 0.066 * p.shift
        for (const { arm, wrist, foot, side } of flippers) {
          if (side === 1) {
            arm.rotation.set(-p.scratch * 2.49 + rub * 0.08, 0, -0.096 * p.scratch)
            wrist.rotation.set(0.26 * p.scratch, -0.74 * p.scratch, 0)
          }
          foot.rotation.y = side * 0.11 * p.shift
        }
        return
      }
      const { stroke, effort, breath, surface, age } = p
      neck!.rotation.set(-breath * 0.22 - 0.07 * sin(t * 2), -0.13, 0)
      head!.rotation.set(-breath * 0.15, 0.09 * sin(t * 1.4), -0.14 * sin(bank))
      hips!.rotation.set(0.16 * sin(t * 1.7) - 0.19 * breath, -0.14 * cos(bank), 0.16 * sin(t * 2.4))
      for (const { side, arm, wrist, foot } of flippers) {
        const phase = stroke + 0.09 * side
        const sweep = effort * (0.5 + 0.5 * cos(phase))
        const press = effort * sin(phase)
        arm.rotation.set(0.5 * press, side * (1.09 - 1.46 * sweep), side * (-0.54 * press + 0.14 * sweep) - 0.19 * sin(bank), 'YZX')
        wrist.rotation.set(0.25 * press, side * (0.25 - press * 0.36), side * (0.1 + 0.39 * press))
        foot.rotation.set(-0.2 * sin(t * 1.7 - 0.8), side * 0.12, 0.36 * sin(bank) + side * 0.16 * sin(t * 2))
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
