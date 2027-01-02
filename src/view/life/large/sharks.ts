import { markSkin } from './marks'
import { Group, MathUtils, MeshStandardNodeMaterial, Sphere, Vector3, type MeshStandardMaterial, type SkinnedMesh } from 'three/webgpu'
import { mix, normalGeometry, normalView, normalize, positionGeometry, positionWorld, reflectVector, smoothstep, texture, uniform, uv, vec2, vec3 } from 'three/tsl'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { TICK, type Creature } from '../../../sim/types'
import { looms } from './kin'
import { mixAngle } from '../../loop'
import { CLOSE } from '../../shadows'
import type { Frame, Layer, Stage } from '../../stage'

const { cos, exp, hypot, sin } = Math
const { lerp, smoothstep: smooth } = MathUtils
const species = new Map([
  ['White shark', 'white'], ['Great white shark', 'white'], ['Tiger shark', 'tiger'],
  ['Caribbean reef shark', 'reef'], ['Leopard shark', 'leopard'],
])

async function model(stage: Stage, file: string) {
  const { scene } = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + 'life/sharks/' + file + '.glb')
  const source = scene.getObjectByName('near') as SkinnedMesh
  const other = scene.getObjectByName('far') as SkinnedMesh
  other.removeFromParent()
  const map = (source.material as MeshStandardMaterial).map!
  const p = positionGeometry
  const flank = normalGeometry.x.pow2()
  const grain = mix(texture(stage.noise, p.zx.mul(vec2(47, 88))), texture(stage.noise, p.zy.mul(vec2(47, 88))), flank)
  const mottling = texture(stage.noise, vec2(p.z, p.y.add(p.x.mul(0.71))).mul(vec2(8, 13)))
  // The unpainted margin of the flank map encodes the cornea and mouth depth.
  const eye = smoothstep(0.977, 0.989, uv().x)
  const skin = texture(map)
  const leopard = file === 'leopard'
  const crown = file === 'white' ? 0.010 : leopard ? 0.002 : 0.005
  return (c: Creature) => {
    const object = clone(scene)
    const mesh = object.getObjectByName('near') as SkinnedMesh
    const material = new MeshStandardNodeMaterial({ vertexColors: true })
    // The tiger's bars fade as the animal grows. The alpha channel holds their pigment.
    const bars = uniform(1)
    const variation = grain.b.sub(0.5).mul(0.34).add(mottling.b.sub(0.5).mul(0.23))
    material.colorNode = skin.rgb.mul(mix(1, skin.a, bars)).mul(variation.mul(eye.oneMinus()).add(1))
    material.normalNode = normalize(normalView.add(vec3(grain.rg.sub(0.5), grain.b.sub(0.5)).mul(eye.oneMinus().mul(0.21))))
    const margin = smoothstep(0.952, 0.965, uv().x)
    const cavity = margin.mul(smoothstep(0.04, 0.5, uv().y).oneMinus())
    material.aoNode = cavity.oneMinus()
    // Water bends light about as much as skin does, so a back shines only where it is out in the air.
    const level = uniform(0)
    const under = smoothstep(0.02, -0.06, positionWorld.y.sub(level))
    const gloss = mix(grain.b.mul(0.27).add(mottling.a.mul(0.13)).add(0.245), 0.95, under)
    material.roughnessNode = mix(gloss, 0.14, eye).add(cavity.mul(0.42))
    const gleam = smoothstep(0.64, 0.99, reflectVector.y).pow(3)
    material.emissiveNode = stage.light.ambient.mul(eye.mul(gleam).mul(mix(0.23, 0.07, under)))
    mesh.material = material
    markSkin(mesh, c.id)
    looms(mesh, c.length)
    mesh.boundingSphere = new Sphere(new Vector3(), 0.62)
    mesh.layers.set(CLOSE)
    mesh.castShadow = mesh.receiveShadow = true
    const bones = Object.fromEntries(mesh.skeleton.bones.map((bone) => [bone.name, bone]))
    const head = bones.head!, jaw = bones.jaw!, snout = bones.snout!
    const hinge = jaw.position.clone()
    const tail = Array.from({ length: 10 }, (_, i) => bones['tail' + (i + 1)]!)
    const fins = [-1, 1].map((side) => ({ side, bone: bones['fin' + side]! }))
    const before = structuredClone(c), now = structuredClone(c)
    let tick = -1, span = 1, bank = 0
    let threat = Number(c.mood === 'warn')
    let drive = Number(c.mood === 'charge' || c.mood === 'bite')
    return {
      object, file, seen: false,
      remove() {
        object.removeFromParent()
        mesh.skeleton.dispose()
        material.dispose()
      },
      update(c: Creature, { time, camera, dt }: Frame) {
        // The frame clock trails the latest fixed step by up to one tick.
        const at = time / TICK
        const step = Math.floor(at + 1e-7)
        if (step !== tick) {
          span = tick < 0 || step < tick ? 1 : step - tick
          copy(now, before)
          copy(c, now)
          if (tick < 0 || step < tick || span > 6) copy(c, before)
          tick = step
        }
        const f = 1 - (step + 1 - at) / span
        const a = before.position, b = now.position
        object.position.set(lerp(a.x, b.x, f), lerp(a.y, b.y, f), lerp(a.z, b.z, f))
        level.value = stage.waterAt(object.position.x, object.position.z)
        const distance = camera.position.distanceToSquared(object.position)
        object.visible = distance < (object.position.y > -1.4 ? 78 : 40) ** 2
        if (!object.visible) return
        mesh.geometry = distance < (c.length * 2.6 + 2) ** 2 ? source.geometry : other.geometry
        object.scale.setScalar(c.length)
        bars.value = 1 - 0.48 * smooth(c.length, 3.1, 4.6)
        const speed = hypot(c.velocity.x, c.velocity.y, c.velocity.z) / c.length
        const beat = mixAngle(before.beat, now.beat, f)
        const opening = lerp(before.jaw, now.jaw, f)
        const gape = file === 'tiger' ? opening * (0.21 + 0.79 * smooth(opening, 0, 0.48)) : opening
        const turn = (mixAngle(before.yaw, now.yaw, 1) - before.yaw) / (span * TICK)
        bank = lerp(bank, -0.19 * Math.tanh(turn * 0.85), 1 - exp(-6 * dt))
        threat = lerp(threat, Number(c.mood === 'warn'), 1 - exp(-4 * dt))
        drive = lerp(drive, Number(c.mood === 'charge' || c.mood === 'bite'), 1 - exp(-10 * dt))
        const power = 0.53 + smooth(speed, 0.06, 1.55) * 0.57 + 0.38 * drive
        const yaw = mixAngle(before.yaw, now.yaw, f)
        const roll = mixAngle(before.roll, now.roll, f) + bank
        object.rotation.set(-mixAngle(before.pitch, now.pitch, f), yaw + power * 0.046 * sin(beat), roll, 'YXZ')
        const display = threat * (0.78 + 0.22 * sin(time * 2.9))
        head.rotation.set(0.17 * display - 0.21 * gape, 0.22 * display - 0.26 * bank, 0)
        jaw.rotation.x = gape * (leopard ? 0.68 : 1.02)
        jaw.position.copy(hinge)
        jaw.position.z += (leopard ? 0.009 : 0.026) * gape
        jaw.position.y -= (leopard ? 0.008 : 0.014) * gape
        snout.position.copy(hinge)
        snout.position.z += (leopard ? 0.004 : 0.014) * gape
        snout.position.y -= (leopard ? 0.003 : 0.009) * gape
        const tucked = crown * (1 - smooth(gape, 0, 0.39))
        bones.lower!.position.set(0, -tucked, -tucked * 0.7)
        bones.upper!.position.set(0, tucked, -tucked * 0.7)
        bones.gills!.scale.x = 1.01 + 0.017 * sin(beat * 0.42 + time * 2.5) + 0.03 * gape
        for (const { side, bone } of fins) {
          const trim = 0.052 * sin(time * 1.8 - side * 0.4) - 0.24 * sin(roll)
          bone.rotation.set(0.05 * cos(time + side), side * (0.18 * drive + 0.07 * display), trim - side * 0.82 * display)
        }
        for (let i = 0; i < tail.length; i++) {
          const sweep = power * (0.031 + 0.018 * i) * sin(beat - i * 0.62)
          const bend = display * 0.17 * cos(i * 0.69) + bank * (1 - i / 10)
          tail[i]!.rotation.set(display * (i < 3 ? -0.074 : 0.028), sweep + bend, 0)
        }
      },
    }
  }
}

function copy(from: Creature, to: Creature) {
  Object.assign(to.position, from.position)
  to.yaw = from.yaw
  to.pitch = from.pitch
  to.roll = from.roll
  to.jaw = from.jaw
  to.beat = from.beat
}

type Model = Awaited<ReturnType<typeof model>>

export async function sharks(stage: Stage, creatures: () => readonly Creature[]): Promise<Layer> {
  const object = new Group()
  const models = new Map<string, Model>()
  const loading = new Map<string, Promise<void>>()
  const cast = new Map<string, ReturnType<Model>>()
  function load(file: string) {
    if (!loading.has(file)) loading.set(file, model(stage, file).then((make) => { models.set(file, make) }))
    return loading.get(file)!
  }
  function resolve(c: Creature) {
    const file = species.get(c.species)
    if (!file) return
    let shark = cast.get(c.id)
    if (shark?.file === file) return shark
    const make = models.get(file)
    if (!make) {
      if (!loading.has(file)) void load(file).catch((error: unknown) => console.error('Could not load', file, error))
      return
    }
    shark?.remove()
    shark = make(c)
    object.add(shark.object)
    cast.set(c.id, shark)
    return shark
  }

  for (const c of creatures()) {
    const file = species.get(c.species)
    if (file) load(file)
  }
  await Promise.all(loading.values())
  for (const c of creatures()) resolve(c)
  return {
    object,
    update(frame) {
      for (const c of creatures()) {
        const shark = resolve(c)
        if (!shark) continue
        shark.seen = true
        shark.update(c, frame)
      }
      for (const [id, shark] of cast) {
        if (!shark.seen) {
          shark.remove()
          cast.delete(id)
        }
        shark.seen = false
      }
    },
  }
}
