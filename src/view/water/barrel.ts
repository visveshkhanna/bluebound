import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Group, Mesh, MeshBasicNodeMaterial, type Node, type Texture } from 'three/webgpu'
import { attribute, cameraPosition, dot, float, Fn, frontFacing, max, mix, normalize, positionWorld, pow, reflect, select, smoothstep, texture, varying, vec2, vec3, vec4 } from 'three/tsl'
import { bearings, createFace, createLip, dropped, LIP, lipOf, type Sea } from '../../sim/waves'
import type { Ground } from '../ground'
import type { Medium } from '../medium'
import type { Frame, Layer } from '../stage'
import { Spray } from './spray'

/** Metres between the strips of a lip, and points along each. */
const STEP = 0.5
const ROWS = 13
/** Further away than this the foam alone shows where a wave breaks. */
const FAR = 420
const MISTY = 190

/** The lip that a hollow wave throws over its own face, and the spray where it lands. The sea itself is only a height for each place. */
export class Barrel implements Layer {
  readonly object = new Group()
  private readonly spray: Spray
  private readonly mesh: Mesh
  private readonly strips: number
  private readonly position: BufferAttribute
  private readonly normal: BufferAttribute
  /** Share of the way from crest to tip, metres along the line, age of the lip and how far the tube has closed. */
  private readonly along: BufferAttribute
  private readonly face = createFace()
  private readonly lip = createLip()
  private state = 9

  constructor(private readonly sea: Sea, private readonly ground: Ground, medium: Medium, foam: Texture) {
    const spot = sea.field.peel!.spot
    // Room for the longest line of any day.
    this.strips = Math.ceil((bearings(spot).length + 90) / STEP)
    const count = this.strips * ROWS
    const geometry = new BufferGeometry()
    const add = (name: string, size: number) => {
      const a = new BufferAttribute(new Float32Array(count * size), size)
      a.setUsage(DynamicDrawUsage)
      geometry.setAttribute(name, a)
      return a
    }
    this.position = add('position', 3)
    this.normal = add('normal', 3)
    this.along = add('along', 4)
    const index: number[] = []
    for (let i = 0; i < this.strips - 1; i++)
      for (let j = 0; j < ROWS - 1; j++) {
        const a = i * ROWS + j
        index.push(a, a + 1, a + ROWS, a + 1, a + ROWS + 1, a + ROWS)
      }
    geometry.setIndex(index)
    this.mesh = new Mesh(geometry, this.material(medium, foam))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 3
    this.spray = new Spray(medium.sky.light.ambient, 6000)
    this.object.add(this.mesh, this.spray.mesh)
  }

  private random(): number {
    this.state = (Math.imul(this.state, 1664525) + 1013904223) >>> 0
    return this.state / 2 ** 32
  }

  update({ time, dt, camera }: Frame): void {
    const { sea, face, lip, position, along, spray, strips, mesh } = this
    spray.update(time)
    const { peel } = sea.field
    mesh.visible = false
    if (!peel) return
    const { spot } = peel
    const { nx, nz, lx, lz, length } = bearings(spot)
    const [x0, z0] = spot.from
    const eye = camera.position
    const mid = length / 2
    if (Math.hypot(x0 + lx * mid - eye.x, z0 + lz * mid - eye.z) > FAR) return
    const at = position.array as Float32Array
    const more = along.array as Float32Array
    let any = false
    for (let i = 0; i < strips; i++) {
      const e = i * STEP - 30
      let x = x0 + lx * e
      let z = z0 + lz * e
      let shown = e < length + 40 && sea.faceAt(x, z, time, face) && face.ahead < 0 && face.ahead > -5 * spot.height * LIP.closes[1]
      // Steps from the line to the crest, which is where the wave now is.
      for (let n = 0; shown && n < 3; n++) {
        x -= nx * face.ahead
        z -= nz * face.ahead
        shown = sea.faceAt(x, z, time, face)
      }
      shown = shown && face.weight > 0.6 && lipOf(face, face.since, spot.hollow, lip)
      const o = i * ROWS
      if (!shown) {
        // Folded up where no one sees it.
        for (let j = 0; j < ROWS; j++) {
          at[(o + j) * 3 + 1] = -500
          more[(o + j) * 4 + 2] = -1
        }
        continue
      }
      any = true
      const { tall } = face
      const top = sea.height(x, z, time, this.ground.heightAt(x, z))
      // No lip is thrown equally far all along.
      const uneven = 1 + 0.07 * Math.sin(e * 0.83 + z) + 0.05 * Math.sin(e * 2.1)
      const closing = Math.max(0, (face.since - LIP.closes[0]) / (LIP.closes[1] - LIP.closes[0]))
      const reach = lip.throw * uneven * (1 - 0.45 * closing)
      for (let j = 0; j < ROWS; j++) {
        const t = j / (ROWS - 1)
        const fell = lip.falling * t
        const out = reach * fell - 0.12 * tall * Math.max(0, 0.15 - t)
        const a = (o + j) * 3
        at[a] = x + face.nx * out
        at[a + 1] = top + 0.02 - dropped(fell) * 0.97
        at[a + 2] = z + face.nz * out
        const b = (o + j) * 4
        more[b] = t
        more[b + 1] = e
        more[b + 2] = lip.falling / Math.sqrt(tall / 4.9)
        more[b + 3] = closing
      }
      if (dt > 0) this.throwSpray(x, top, z, reach, tall, eye.x, eye.z, dt)
    }
    mesh.visible = any
    if (!any) return
    this.shade()
    position.needsUpdate = along.needsUpdate = this.normal.needsUpdate = true
  }

  /** Mist where the lip lands, and a little blown back off the crest. */
  private throwSpray(x: number, y: number, z: number, reach: number, tall: number, ex: number, ez: number, dt: number): void {
    const { face, lip, spray } = this
    if (Math.hypot(x - ex, z - ez) > MISTY) return
    const often = dt * STEP * Math.min(2, tall / 1.6)
    const { nx, nz, speed } = face
    for (let k = this.random() * 0.5 + 15 * often; lip.landed && k > 0.5; k -= 1) {
      const out = reach * lip.falling
      const up = Math.sqrt(tall) * (0.7 + 1.5 * this.random())
      const px = x + nx * out, pz = z + nz * out
      const level = this.sea.height(px, pz, spray.now, this.ground.heightAt(px, pz))
      spray.drop(px, level + 0.1, pz, nx * speed * 1.5 + this.random() - 0.5, up * 1.6, nz * speed * 1.5 + this.random() - 0.5, 0.13 * tall * (0.6 + this.random()))
      for (let n = 0; n < 2; n++)
        spray.drop(px, level + 0.1, pz, nx * speed * 1.2 + 3 * (this.random() - 0.5), up * (0.8 + this.random()), nz * speed * 1.2 + 3 * (this.random() - 0.5), 0.008 + 0.016 * this.random())
    }
    if (!lip.landed && this.random() < 3 * often)
      spray.drop(x, y, z, nx * speed * 0.8, 1 + this.random(), nz * speed * 0.8, 0.05 + 0.035 * tall * this.random())
  }

  /** Normals from the neighbours of each point. */
  private shade(): void {
    const at = this.position.array as Float32Array
    const out = this.normal.array as Float32Array
    const { strips } = this
    for (let i = 0; i < strips; i++) {
      const o = i * ROWS * 3
      if (at[o + 1]! < -400) continue
      const left = i > 0 && at[o - ROWS * 3 + 1]! > -400 ? -ROWS * 3 : 0
      const right = i < strips - 1 && at[o + ROWS * 3 + 1]! > -400 ? ROWS * 3 : 0
      for (let j = 0; j < ROWS; j++) {
        const a = o + j * 3
        const up = j > 0 ? -3 : 0
        const down = j < ROWS - 1 ? 3 : 0
        const ux = at[a + right]! - at[a + left]!, uy = at[a + right + 1]! - at[a + left + 1]!, uz = at[a + right + 2]! - at[a + left + 2]!
        const vx = at[a + down]! - at[a + up]!, vy = at[a + down + 1]! - at[a + up + 1]!, vz = at[a + down + 2]! - at[a + up + 2]!
        let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx
        const l = Math.hypot(x, y, z) || 1
        // The crest looks at the sky, whichever way the strips run.
        const sign = at[a + 1]! < -400 || y >= 0 ? 1 / l : -1 / l
        x *= sign
        y *= sign
        z *= sign
        out[a] = x
        out[a + 1] = y
        out[a + 2] = z
      }
    }
  }

  private material(medium: Medium, foam: Texture): MeshBasicNodeMaterial {
    const { sky } = medium
    const { direct, ambient, direction, water: tint } = sky.light
    const material = new MeshBasicNodeMaterial({ transparent: true, side: DoubleSide, depthWrite: true, fog: false })
    material.forceSinglePass = true
    const along = varying(attribute('along', 'vec4') as unknown as Node<'vec4'>)
    const facing = varying(attribute('normal', 'vec3') as unknown as Node<'vec3'>)
    material.outputNode = Fn(() => {
      const t = along.x.toVar()
      const age = along.z.toVar()
      const view = normalize(cameraPosition.sub(positionWorld)).toVar()
      const outer = normalize(facing).toVar()
      // Threads of foam are drawn out down the fall.
      const down = t.mul(age).toVar()
      const ropes = texture(foam, vec2(along.y.div(2.3), down.mul(0.35).add(along.y.mul(0.05)))).toVar()
      const fine = texture(foam, vec2(along.y.div(0.9), down.mul(0.8))).toVar()
      const side = select(dot(outer, view).greaterThan(0), float(1), float(-1)).toVar()
      const ripple = vec3(ropes.r.sub(0.45), 0, ropes.g.sub(0.4)).mul(0.35)
      const normal = normalize(outer.mul(side).add(ripple)).toVar()
      const facingEye = max(dot(normal, view), 0.03)
      const fresnel = pow(facingEye.oneMinus(), 5).mul(0.92).add(0.03).toVar()
      const mirrored = reflect(view.negate(), normal).toVar()
      const mirror = sky.radiance(normalize(vec3(mirrored.x, mirrored.y.abs().add(0.05), mirrored.z)), float(2.5))
      // The sheet is thin: light from behind comes through it green, most of all near the tip.
      const through = pow(max(dot(view.negate(), direction), 0), 2).mul(0.9).add(0.55)
      const thin = mix(vec3(0.02, 0.21, 0.2), vec3(0.1, 0.5, 0.42), smoothstep(0, 0.9, t)).mul(tint).mul(through)
      const clear = mix(thin, mirror, fresnel)
      const white = vec3(0.66, 0.72, 0.76).mul(direct.div(Math.PI).mul(max(dot(normal, direction), 0).mul(0.8).add(0.2)).add(ambient))
      const torn = ropes.g.mul(0.55).add(fine.g.mul(0.3)).add(ropes.r.mul(0.3)).toVar()
      const reach = smoothstep(0.3, 1, t).mul(0.4).add(smoothstep(0.35, 1.3, age).mul(0.14)).add(along.w.mul(0.5)).toVar()
      const froth = smoothstep(float(0.92).sub(reach), float(1.2).sub(reach), torn.add(0.14)).toVar()
      const colour = mix(clear, white, froth)
      // The tip frays into drops.
      const edge = smoothstep(1, 0.86, t.add(torn.sub(0.5).mul(0.22)))
      const cover = edge.mul(smoothstep(0, 0.05, t)).mul(mix(float(0.9), float(1), froth)).mul(along.w.oneMinus().clamp(0, 1)).mul(smoothstep(-0.5, 0, age))
      const seen = medium.seen(colour, positionWorld, positionWorld.y.sub(1), float(-10).toVar())
      return vec4(select(frontFacing, seen, seen), cover)
    })() as unknown as Node<'vec4'>
    return material
  }
}
