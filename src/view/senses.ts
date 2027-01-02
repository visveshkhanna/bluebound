import {
  CatmullRomCurve3, CanvasTexture, CustomBlending, DoubleSide, Group, InstancedMesh, Matrix4, MeshBasicMaterial,
  OneFactor, OneMinusSrcAlphaFactor, SphereGeometry, Sprite, SpriteMaterial, SrcAlphaFactor, TubeGeometry,
  Vector3, ZeroFactor,
} from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { offshore } from '../sim/currents'
import type { Swimmer, Vec3 } from '../sim/types'
import { pressure, strain } from '../sim/vitals'
import type { Sea } from '../sim/waves'
import type { Stage } from './stage'

// The water reads the height of the opaque background from alpha.
const translucent = {
  transparent: true, depthWrite: false, blending: CustomBlending,
  blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
} as const

function jellyfish(count: number) {
  const bell = new SphereGeometry(0.066, 12, 8, 0, Math.PI * 2, 0, 1.85)
  bell.scale(1, 1.4, 1)
  const arms = Array.from({ length: 4 }, (_, i) => {
    const curve = new CatmullRomCurve3(Array.from({ length: 8 }, (_, n) => {
      const a = i * Math.PI / 2 + n * 0.22
      return new Vector3(0.054 * Math.cos(a) + Math.sin(n * 1.3) * 0.012, -0.017 - n * 0.06, 0.054 * Math.sin(a))
    }))
    return new TubeGeometry(curve, 16, 0.0025, 4)
  })
  const material = new MeshBasicMaterial({ ...translucent, color: 0xc0eced, opacity: 0.27, side: DoubleSide })
  return new InstancedMesh(mergeGeometries([bell, ...arms]), material, count)
}

/** Which way each puff of blood spreads from the wound, and its size. */
const PUFFS = [[0, 0, 0, 1], [0.9, 0.2, 0.3, 0.8], [-0.8, 0.35, -0.4, 0.9], [0.25, -0.5, -0.9, 0.7], [-0.35, 0.1, 0.95, 0.85], [0.1, 0.75, -0.1, 0.65]] as const
/** Seconds until it has thinned away. */
const FADES = 9

function cloud() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')!
  for (let i = 0; i < 13; i++) {
    const x = 64 + 28 * Math.cos(i * 7.2)
    const y = 64 + 15 * Math.sin(i * 5.6)
    const r = 20 + 11 * Math.sin(i * 3.4)
    const tint = ctx.createRadialGradient(x, y, 0, x, y, r)
    tint.addColorStop(0, 'rgba(133,36,35,0.3)')
    tint.addColorStop(1, 'rgba(133,36,35,0)')
    ctx.fillStyle = tint
    ctx.fillRect(0, 0, 128, 128)
  }
  const material = new SpriteMaterial({ ...translucent, map: new CanvasTexture(canvas) })
  return { puffs: new Group().add(...PUFFS.map(() => new Sprite(material))), material }
}

const unit = (x: number) => Math.max(0, Math.min(1, x))

export class Senses {
  private readonly veil = document.createElement('div')
  private readonly canvas: HTMLCanvasElement
  private readonly school?: InstancedMesh
  private readonly matrix = new Matrix4()
  private readonly flow = { x: 0, z: 0 }
  private stain?: ReturnType<typeof cloud>
  private struck = -Infinity
  private dim = 0

  constructor(private stage: Stage, private sea: Sea, private visitors: Vec3[]) {
    this.canvas = stage.renderer.domElement
    this.veil.style.cssText = 'position:fixed;inset:0;pointer-events:none'
    this.canvas.after(this.veil)
    if (visitors.length) {
      this.school = jellyfish(visitors.length)
      stage.scene.add(this.school)
    }
  }

  calm(on: boolean) {
    if (this.school) this.school.visible = !on
  }

  reset() {
    this.struck = -Infinity
    if (this.stain) this.stain.puffs.visible = false
    this.dim = 0
  }

  hit(at: Vec3, time: number) {
    this.struck = time
    if (!this.stain) {
      this.stain = cloud()
      this.stage.scene.add(this.stain.puffs)
    }
    this.stain.puffs.position.copy(at)
    this.stain.puffs.visible = at.y < this.stage.waterAt(at.x, at.z) + 0.2
  }

  private drift(s: Swimmer, dt: number, time: number) {
    if (this.school) {
      for (let i = 0; i < this.visitors.length; i++) {
        const j = this.visitors[i]!
        const pulse = 1 + 0.14 * Math.sin(time * 3.4 + i)
        this.school.setMatrixAt(i, this.matrix.makeScale(pulse, 1, pulse).setPosition(j.x, j.y, j.z))
      }
      this.school.instanceMatrix.needsUpdate = true
      if (!this.school.boundingSphere) this.school.computeBoundingSphere()
    }
    if (!this.stain?.puffs.visible) return
    const { puffs, material } = this.stain
    const age = time - this.struck
    const p = puffs.position
    puffs.visible = age < FADES
    this.sea.flow(p.x, p.y, p.z, time, this.stage.groundAt(p.x, p.z), this.flow)
    p.x += this.flow.x * dt
    p.z += this.flow.z * dt
    // The wound bleeds on for a while, so the cloud trails after its swimmer.
    if (age < 4) p.lerp(s.position as Vector3, 1 - Math.exp(-1.3 * dt))
    p.y = Math.min(this.stage.waterAt(p.x, p.z) - 0.2, p.y + dt * 0.035)
    const spread = 0.1 + 0.85 * (1 - Math.exp(-age * 0.55))
    PUFFS.forEach(([x, y, z, size], i) => {
      const puff = puffs.children[i]!
      puff.position.set(x * spread, y * spread * 0.6, z * spread)
      puff.scale.setScalar(size * (0.45 + 1.5 * (1 - Math.exp(-age * 0.4))))
    })
    material.opacity = 0.72 * unit(age / 0.25) * unit(1 - age / FADES) ** 1.5
  }

  private streaks(s: Swimmer, time: number, dt: number) {
    const r = this.sea.rip
    if (!r || s.position.y < this.sea.level - 3) return
    const along = (s.position.x - r.x) * r.dx + (s.position.z - r.z) * r.dz
    const across = (s.position.x - r.x) * r.dz - (s.position.z - r.z) * r.dx
    if (Math.abs(across) > r.width + 16 || along < -15 || along > r.length + 15) return
    for (let i = 0; i < 6; i++) {
      const side = Math.round(across / 4) * 4 + (i % 3 - 1) * 4 + Math.sin(i * 42 + time * 0.32)
      const a = time * r.speed * 0.76 + i * 7.7
      const d = a + Math.round((along - a) / 15) * 15
      const x = r.x + d * r.dx + side * r.dz
      const z = r.z + d * r.dz - side * r.dx
      const speed = offshore(r, x, this.sea.level, z, time, this.stage.groundAt(x, z), this.sea.level)
      if (speed > 0.1) this.stage.wakes.touch(x, z, 0.18 + 0.06 * Math.sin(i * 5), 0, 3 * dt * speed)
    }
  }

  frame(s: Swimmer, dt: number, time: number, waking: number, still: boolean, play: boolean) {
    this.drift(s, dt, time)
    if (dt) this.streaks(s, time, dt)
    const v = s.vitals!
    const squeeze = s.mode === 'underwater' ? pressure(this.sea.level - s.position.y, s.abilities.maxDepth) : 0
    const stress = Math.max(strain(v), squeeze * 0.54, (v.ears ?? 0) * 0.21, (v.narcosis ?? 0) * 0.48, v.resting ? 0.55 : 0)
    this.dim += (stress - this.dim) * (1 - Math.exp(-dt * 5))
    const dim = play && this.dim > 0.005 ? this.dim : 0
    const pulse = still ? 0 : dim * 0.05 * Math.max(0, Math.sin(time * 10)) ** 4
    const flash = play && !still ? unit(1 - (time - this.struck) / 0.36) ** 2 : 0
    const fade = play ? v.out ? unit((time - v.out.at) / 1.2) : unit(1 - (time - waking) / 1.3) : 0
    const style = this.canvas.style
    style.transform = flash ? `scale(1.018) translate(${Math.sin(time * 59) * flash * 5}px,${Math.cos(time * 39) * flash * 4}px)` : ''
    style.filter = dim
      ? `var(--dive-filter, blur(0px)) saturate(${1 - dim * 0.94}) brightness(${1 - dim * 0.44 - pulse})`
      : 'var(--dive-filter)'
    this.veil.style.background = dim || flash || fade
      ? `linear-gradient(rgba(0,0,0,${fade}) 0 100%),
         radial-gradient(ellipse, transparent ${55 - 52 * dim}%, rgba(0,4,8,${unit(dim * 1.7 + pulse)}) ${105 - 58 * dim}%),
         rgba(180,50,35,${flash * 0.28})`
      : ''
  }
}
