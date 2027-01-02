import { DoubleSide, Group, MeshBasicNodeMaterial, Vector2, type Node, type Texture } from 'three/webgpu'
import { attribute, cameraPosition, cross, dot, float, Fn, length, max, mix, normalize, positionWorld, pow, reflect, select, smoothstep, texture, uniform, varying, vec2, vec3, vec4 } from 'three/tsl'
import { bearings, createFace, createLip, dropped, faceDrop, LIP, lipOf, RETREAT, type Break, type Sea } from '../../sim/waves'
import type { Ground } from '../ground'
import type { Medium } from '../medium'
import type { Frame, Layer } from '../stage'
import { createMounds } from './mounds'
import { Ribbon } from './ribbon'
import { Spray } from './spray'

const { sin, cos, sqrt, min, max: most, hypot, PI, abs } = Math
/** Points from the crest to the tip of the lip, and over the white water from back to front. */
const LIP_ROWS = 14
const FOAM_ROWS = 26
/** Metres of the line before the lip first falls, and after its end, that are looked at too. */
const BEFORE = 30
const AFTER = 40
/** Further away than this the foam alone shows where a wave breaks. */
const FAR = 420
const MISTY = 190
/** Metres from someone riding at which white water begins to stand up, and stands up in full. */
const CLEAR = [0.9, 3] as const
/** Heights that a wave travels before its white water is flat, and has gone. */
const TIRES = [13, 25] as const
/** Seconds before anything in the foam repeats itself. */
const LONG = 4096
const G = 9.81

const ramp = (from: number, to: number, v: number) => {
  const t = min(1, most(0, (v - from) / (to - from)))
  return t * t * (3 - 2 * t)
}
const between = (a: number, b: number, t: number) => a + (b - a) * t
/** Metres along the line from one strip to the next. Small waves have small lumps, and a line at a slant to the crest needs fewer. */
const spacing = (spot: Break) => {
  const { nx, nz, lx, lz } = bearings(spot)
  return min(0.5, 0.24 + 0.06 * spot.height) / most(0.4, abs(lx * nz - lz * nx))
}
/** From -1 to 1, without any rhythm to it, and different for each wave. */
const uneven = (at: number, wave: number) => 0.45 * sin(at * 0.61 + wave * 2.1) + 0.33 * sin(at * 1.47 + wave * 4.7) + 0.22 * sin(at * 3.35 + wave * 1.3)

/** What a breaking wave throws up, where the sea itself is only one height for each place: the lip that falls over the face, the white water that rolls in front, and the spray. */
export class Breaker implements Layer {
  readonly object = new Group()
  /** Boards being ridden. White water parts round them. */
  readonly riders: { x: number; z: number }[] = []
  private readonly spray: Spray
  private readonly lips: Ribbon
  private readonly foam: Ribbon
  private readonly mounds = createMounds()
  private readonly face = createFace()
  private readonly lip = createLip()
  /** Unit vector along the crests. */
  private readonly line = uniform(new Vector2(1, 0))
  /** Where the lip first falls. */
  private readonly origin = uniform(new Vector2())
  /** Metres after which the lumps of foam repeat themselves. */
  private readonly tile = uniform(1)
  private state = 9

  constructor(private readonly sea: Sea, private readonly ground: Ground, medium: Medium, foam: Texture) {
    const spot = sea.field.peel!.spot
    // Room for the longest line of any day, and for two waves on it.
    const strips = Math.ceil((1.6 * (bearings(spot).length + 50 + BEFORE + AFTER)) / spacing({ ...spot, height: 1 }))
    this.lips = new Ribbon(strips, LIP_ROWS, this.sheet(medium, foam))
    this.foam = new Ribbon(strips, FOAM_ROWS, this.froth(medium, foam))
    this.foam.mesh.renderOrder = 3
    this.lips.mesh.renderOrder = 3.1
    this.spray = new Spray(medium.sky.light.ambient, 9000)
    this.object.add(this.foam.mesh, this.lips.mesh, this.spray.mesh)
  }

  private random(): number {
    this.state = (Math.imul(this.state, 1664525) + 1013904223) >>> 0
    return this.state / 2 ** 32
  }

  update({ time, dt, camera }: Frame): void {
    const { sea, face, lips, foam, spray } = this
    spray.update(time)
    lips.mesh.visible = foam.mesh.visible = false
    const { peel, swells } = sea.field
    if (!peel) return
    const { spot } = peel
    const { nx, nz, lx, lz, length } = bearings(spot)
    // The bar stays where it is, so at low tide the waves break further out on it.
    const x0 = spot.from[0] + nx * sea.level * RETREAT, z0 = spot.from[1] + nz * sea.level * RETREAT
    const eye = camera.position
    const mid = length / 2
    if (hypot(x0 + lx * mid - eye.x, z0 + lz * mid - eye.z) > FAR) return
    this.line.value.set(-nz, nx)
    this.origin.value.set(x0, z0)
    lips.begin()
    foam.begin()
    const step = spacing(spot)
    const count = Math.ceil((length + BEFORE + AFTER) / step)
    const far = TIRES[1] * spot.height
    // The wave at the line, and the one before it, which is still rolling in.
    for (let back = 0; back < 2; back++) {
      lips.rest()
      foam.rest()
      let ahead = 0
      let bank: number | undefined
      for (let i = 0; i < count; i++) {
        const e = i * step - BEFORE
        let x = x0 + lx * e + nx * ahead
        let z = z0 + lz * e + nz * ahead
        let shown = sea.faceAt(x, z, time, face)
        if (back && shown && !ahead) {
          ahead = face.speed * swells[0].period * 0.9
          x += nx * ahead
          z += nz * ahead
          shown = sea.faceAt(x, z, time, face)
        }
        if (!back && face.ahead > 0) shown = false
        // Steps to the crest, which is where the wave now is.
        for (let n = 0; shown && n < 3; n++) {
          x -= nx * face.ahead
          z -= nz * face.ahead
          shown = sea.faceAt(x, z, time, face)
        }
        if (!shown || face.weight < 0.5 || face.since < 0 || face.past > far || face.tall < 0.3) {
          lips.rest()
          foam.rest()
          bank = undefined
          continue
        }
        const q = (x - x0) * -nz + (z - z0) * nx
        const top = sea.height(x, z, time, this.ground.heightAt(x, z))
        const hollow = lipOf(face, face.since, sea.hollow, this.lip)
        if (hollow && face.weight > 0.6) this.throwLip(x, top, z, q, time, spot.height)
        else lips.rest()
        // The bank of foam follows the crest as a whole, not each lump on it.
        bank = bank === undefined ? top : bank + (top - bank) * 0.15
        this.roll(x, bank, z, q, time, spot, hollow)
        if (dt > 0) this.throwSpray(x, top, z, q, hollow, eye.x, eye.z, dt, step)
      }
    }
    lips.end()
    foam.end()
  }

  private throwLip(x: number, top: number, z: number, q: number, time: number, height: number): void {
    const { lips: { at, more }, face, lip } = this
    const o = this.lips.next()
    if (o < 0) return
    const { tall, wave, nx, nz } = face
    const ragged = uneven(q, wave)
    const closing = most(0, (face.since - LIP.closes[0]) / (LIP.closes[1] - LIP.closes[0]))
    // No lip is thrown equally far, or falls at once, all along.
    const falling = lip.falling * (lip.landed ? 1 : 0.86 + 0.14 * ragged)
    const reach = lip.throw * (1 + 0.13 * uneven(q * 0.7 + 9, wave)) * (1 - 0.4 * closing)
    // The same everywhere, or the pattern would shear as time goes by.
    const flows = 1.7 * sqrt(height) * (time % LONG)
    let arc = 0
    for (let j = 0; j < LIP_ROWS; j++) {
      const t = j / (LIP_ROWS - 1)
      const fell = falling * t
      const waver = 0.03 * tall * t * sin(q * 2.3 + wave + 5 * t) + 0.02 * tall * t * sin(q * 5.9 - 7 * t)
      const out = reach * fell - 0.12 * tall * most(0, 0.15 - t) + waver
      const a = (o + j) * 3
      at[a] = x + nx * out
      at[a + 1] = top + 0.02 - dropped(fell) * 0.97
      at[a + 2] = z + nz * out
      if (j) arc += hypot(at[a]! - at[a - 3]!, at[a + 1]! - at[a - 2]!, at[a + 2]! - at[a - 1]!)
      const b = (o + j) * 4
      more[b] = t
      more[b + 1] = arc - flows
      more[b + 2] = lip.falling / sqrt(tall / 4.9)
      more[b + 3] = closing
    }
  }

  /** The tumbling bank of foam. It begins where the lip lands, and where the tube closes it reaches back to the crest. */
  private roll(x: number, top: number, z: number, q: number, time: number, spot: Break, hollow: boolean): void {
    const { foam: { at, more }, face, lip, mounds } = this
    const { tall, since, speed, wave, nx, nz } = face
    const throws = hollow || this.sea.hollow >= LIP.least
    const lands = throws ? (sqrt((2 * tall) / G) * speed) / tall : 0.2
    const grown = ramp(lands - 0.2, lands + 2.6, since + 0.7 * uneven(q * 0.6, wave + 5))
    const left = 1 - ramp(TIRES[0], TIRES[1], since)
    const size = grown * left * ramp(0.3, 0.6, tall) * ramp(0.5, 0.9, face.weight)
    const o = size > 0.01 ? this.foam.next() : -1
    if (o < 0) return this.foam.rest()
    const tip = throws ? (lip.throw * sqrt((2 * tall) / G)) / tall : 0.1
    const filled = throws ? ramp(LIP.closes[0] - 0.8, LIP.closes[1] + 0.5, since) : 1
    const ragged = uneven(q * 0.35, wave + 3)
    const front = between(tip + 0.3, 2.1, ramp(lands, lands + 4, since)) + 0.28 * ragged
    const behind = between(tip - 0.35, -0.35, filled)
    // Where the lip lands, water leaps up nearly as high as the wave.
    const leap = throws ? ramp(lands, lands + 1.5, since) * (1 - ramp(lands + 1.6, lands + 4.5, since)) * (0.7 + 0.5 * uneven(q * 0.5, wave + 8)) : 0
    const high = tall * (0.17 + 0.05 * ragged + 0.2 * leap) * grown * (0.25 + 0.75 * left)
    const half = ((front - behind) / 2) * tall, mid = ((front + behind) / 2) * tall
    const tile = this.tile.value = 2.3 * spot.height + 1.4
    const rolled = (time % LONG) * 1.9 * sqrt(spot.height)
    const deep = 0.36 * tall * (0.4 + 0.6 * left) * grown
    let met = false
    for (const r of this.riders) met ||= abs((r.x - x) * nz - (r.z - z) * nx) < CLEAR[1]
    for (let j = 0; j < FOAM_ROWS; j++) {
      const t = j / (FOAM_ROWS - 1)
      const turn = PI * 1.06 * (1 - t) - 0.06 * PI
      const c = cos(turn), s = sin(turn)
      const along = mid + half * c
      const drop = faceDrop(face, along)
      // Across and down, so that the lumps keep their shape on the steep front and do not shift from one strip to the next.
      const arc = along + drop * 0.8 - high * s * c
      const lumps = mounds.height(q / tile, (arc - rolled) / tile) * 0.8 + 0.3 * mounds.height(q / (tile * 0.43) + 0.37, (arc - rolled) / (tile * 0.43))
      const out = deep * (lumps - 0.34) * min(1, 0.25 + 2.2 * abs(s))
      const ahead = along + out * c * 0.8
      let clear = 1
      if (met) for (const r of this.riders) clear = min(clear, ramp(CLEAR[0], CLEAR[1], hypot(x + nx * ahead - r.x, z + nz * ahead - r.z)))
      const a = (o + j) * 3
      at[a] = x + nx * ahead
      at[a + 1] = top - faceDrop(face, ahead) + most(-0.06, clear * (high * most(0, s) ** 0.75 + out * most(0.2, s)) - 0.14 * (1 - clear))
      at[a + 2] = z + nz * ahead
      const b = (o + j) * 4
      more[b] = t
      more[b + 1] = arc - rolled
      more[b + 2] = lumps
      more[b + 3] = size * clear
    }
  }

  /** Jets and mist where the lip lands, a little thrown forward by the white water, and some blown back off the crest. */
  private throwSpray(x: number, y: number, z: number, q: number, hollow: boolean, ex: number, ez: number, dt: number, step: number): void {
    const { face, lip, spray, sea, ground } = this
    if (hypot(x - ex, z - ez) > MISTY) return
    const { nx, nz, speed, tall, since, wave } = face
    const often = dt * step * min(2, tall / 1.6)
    const r = () => this.random() - 0.5
    const level = (px: number, pz: number) => sea.height(px, pz, spray.now, ground.heightAt(px, pz))
    if (hollow && lip.landed) {
      const lands = (lip.falling * speed) / tall
      // Comes in bursts, here and there along the line.
      const burst = ramp(-0.15, 0.75, uneven(q * 0.9, wave + 8 + Math.floor(spray.now * 1.6) * 0.37)) * (1 - 0.7 * ramp(lands + 0.8, lands + 2.5, since))
      for (let k = this.random() * 0.5 + 44 * often * burst; k > 0.5; k -= 1) {
        const out = lip.throw * lip.falling + r() * 0.3 * tall
        const px = x + nx * out, pz = z + nz * out, at = level(px, pz) + 0.1
        const up = sqrt(2 * G * tall) * (0.35 + 0.85 * burst * this.random())
        const vx = nx * speed * 1.25, vz = nz * speed * 1.25
        spray.drop(px, at, pz, vx + 2 * r(), up * 1.25, vz + 2 * r(), 0.17 * tall * (0.5 + this.random()))
        if (this.random() < 0.6) spray.drop(px, at, pz, vx + 3 * r(), up * 0.8, vz + 3 * r(), 0.21 * tall * (0.5 + this.random()))
        for (let n = 0; n < 3; n++) spray.drop(px, at, pz, vx + 4 * r(), up * (0.5 + 0.7 * this.random()), vz + 4 * r(), 0.006 + 0.03 * this.random() ** 2)
      }
    } else if (!hollow && since > 0.4 && since < TIRES[0] && this.random() < 7 * often) {
      const out = tall * (1.1 + 0.7 * r())
      const px = x + nx * out, pz = z + nz * out, at = level(px, pz) + 0.25 * tall
      const up = sqrt(G * tall) * (0.3 + 0.7 * this.random())
      for (let n = 0; n < 4; n++) spray.drop(px + r(), at, pz + r(), nx * speed * 1.15 + 2 * r(), up * (0.6 + 0.6 * this.random()), nz * speed * 1.15 + 2 * r(), 0.005 + 0.02 * this.random() ** 2)
      spray.drop(px - nx * 0.5 * tall, at + 0.2 * tall, pz - nz * 0.5 * tall, nx * speed, up, nz * speed, 0.06 + 0.16 * tall * this.random())
    }
    if (hollow && !lip.landed && this.random() < 2.5 * often)
      spray.drop(x, y, z, nx * speed * 0.8, 1 + this.random(), nz * speed * 0.8, 0.05 + 0.03 * tall * this.random())
  }

  private material(): MeshBasicNodeMaterial {
    const material = new MeshBasicNodeMaterial({ transparent: true, side: DoubleSide, depthWrite: true, fog: false })
    material.forceSinglePass = true
    return material
  }

  /** Glass where it leaves the crest, torn into lace and clumps on the way down. */
  private sheet(medium: Medium, foam: Texture): MeshBasicNodeMaterial {
    const { sky } = medium
    const { direct, ambient, direction, water: tint } = sky.light
    const material = this.material()
    const along = varying(attribute('along', 'vec4') as unknown as Node<'vec4'>)
    const facing = varying(attribute('normal', 'vec3') as unknown as Node<'vec3'>)
    material.outputNode = Fn(() => {
      const t = along.x.toVar()
      const age = along.z.toVar()
      // Falling water is drawn out a little, never into straight threads.
      const at = vec2(dot(positionWorld.xz.sub(this.origin), this.line), along.y.mul(0.62)).toVar()
      const patch = texture(foam, at.div(8.3)).toVar()
      const warped = at.add(patch.ga.sub(0.5).mul(0.12)).toVar()
      const lace = texture(foam, warped.div(3.3)).toVar()
      const fine = texture(foam, warped.div(1.25)).toVar()
      const view = normalize(cameraPosition.sub(positionWorld)).toVar()
      const outer = normalize(facing).toVar()
      const side = select(dot(outer, view).greaterThan(0), float(1), float(-1)).toVar()
      const ripple = vec3(lace.a.sub(0.5), patch.a.sub(0.5).mul(0.6), fine.a.sub(0.5)).mul(0.5)
      const normal = normalize(outer.mul(side).add(ripple)).toVar()
      const facingEye = max(dot(normal, view), 0.03)
      const fresnel = pow(facingEye.oneMinus(), 5).mul(0.92).add(0.03).toVar()
      const mirrored = reflect(view.negate(), normal).toVar()
      const mirror = sky.radiance(normalize(vec3(mirrored.x, mirrored.y.abs().add(0.05), mirrored.z)), float(2.5))
      // The sheet is thin: light from behind comes through it green, most of all near the tip.
      const through = pow(max(dot(view.negate(), direction), 0), 2).mul(0.9).add(0.5)
      const inside = mix(float(0.5), float(1), side.mul(0.5).add(0.5)).toVar()
      const thin = mix(vec3(0.015, 0.17, 0.18), vec3(0.07, 0.42, 0.38), smoothstep(0, 0.9, t)).mul(tint).mul(through)
      const clear = mix(thin, mirror, fresnel).mul(inside)
      const torn = patch.a.mul(0.5).add(lace.g.mul(0.34)).add(fine.r.mul(0.2)).add(lace.r.mul(0.12)).toVar()
      const reach = smoothstep(0.15, 1, t).mul(0.5).add(smoothstep(0.5, 1.2, age).mul(0.1)).add(along.w.max(0).mul(0.45)).add(smoothstep(0.1, 0, t).mul(0.22)).toVar()
      const froth = smoothstep(float(0.94).sub(reach), float(1.14).sub(reach), torn.add(0.06)).toVar()
      const step = direction.xz.dot(this.line).mul(0.16)
      const relit = fine.r.sub(texture(foam, warped.add(vec2(step, direction.y.mul(-0.16))).div(1.25)).r).mul(1.3).add(1).clamp(0.55, 1.4)
      const white = vec3(0.68, 0.74, 0.78).mul(direct.div(Math.PI).mul(max(dot(normal, direction), 0).mul(0.85).add(0.15)).mul(relit).add(ambient.mul(0.9))).mul(inside).mul(torn.mul(0.5).add(0.68))
      const colour = mix(clear, white, froth)
      // The tip hangs in rags, with holes above it.
      const edge = smoothstep(1, 0.9, t.add(max(float(0.56).sub(torn).mul(0.95), fine.r.mul(0.3))))
      const holes = mix(float(1), smoothstep(0.34, 0.46, torn), smoothstep(0.45, 0.95, t).mul(0.9))
      const cover = edge.mul(holes).mul(smoothstep(0, 0.05, t)).mul(mix(float(0.88), float(1), froth)).mul(along.w.oneMinus().clamp(0, 1)).mul(smoothstep(-0.02, 0, along.w)).mul(smoothstep(0, 0.12, age))
      const seen = medium.seen(colour, positionWorld, positionWorld.y.sub(1), float(-10).toVar())
      return vec4(seen, cover)
    })() as unknown as Node<'vec4'>
    return material
  }

  /** Lumps of foam, bright on top, blue and dark in the gaps between, and torn at the rim. */
  private froth(medium: Medium, foam: Texture): MeshBasicNodeMaterial {
    const { direct, ambient, direction } = medium.sky.light
    const material = this.material()
    const along = varying(attribute('along', 'vec4') as unknown as Node<'vec4'>)
    const facing = varying(attribute('normal', 'vec3') as unknown as Node<'vec3'>)
    material.outputNode = Fn(() => {
      const at = vec2(dot(positionWorld.xz.sub(this.origin), this.line), along.y).toVar()
      const heaps = texture(this.mounds.map, at.div(this.tile)).toVar()
      const clods = texture(this.mounds.map, at.div(this.tile.mul(0.43)).add(vec2(0.37, 0))).toVar()
      const knots = texture(this.mounds.map, at.div(this.tile.mul(0.17)).add(vec2(0.11, 0.6))).toVar()
      const cells = texture(foam, at.div(1.3)).toVar()
      const fizz = texture(foam, at.div(0.47)).toVar()
      const outer = normalize(facing).toVar()
      const aside = vec3(this.line.x, 0, this.line.y)
      const onward = cross(outer, aside)
      const tilt = heaps.yz.sub(0.5).mul(3.4).add(clods.yz.sub(0.5).mul(2.8)).add(knots.yz.sub(0.5).mul(2)).add(cells.ar.sub(0.5).mul(0.7)).add(fizz.ar.sub(0.5).mul(0.6)).toVar()
      const normal = normalize(outer.sub(aside.mul(tilt.x)).sub(onward.mul(tilt.y))).toVar()
      // Little light gets into the gaps, and what does has gone through water.
      const open = smoothstep(0.05, 0.62, heaps.r).mul(0.5).add(0.5).mul(smoothstep(0.02, 0.6, clods.r).mul(0.45).add(0.55)).mul(smoothstep(0, 0.6, knots.r).mul(0.32).add(0.68)).mul(cells.r.mul(0.35).add(0.8)).mul(fizz.r.mul(0.3).add(0.84)).toVar()
      const sun = direct.div(Math.PI).mul(max(dot(normal, direction).mul(0.66).add(0.3), 0.08)).mul(open.mul(open).mul(0.75).add(0.25))
      const sky = ambient.mul(normal.y.mul(0.3).add(0.62)).mul(open)
      const white = mix(vec3(0.34, 0.52, 0.57), vec3(0.62, 0.67, 0.7), smoothstep(0.25, 0.75, open)).mul(sun.add(sky))
      const rim = smoothstep(0, 0.3, along.x).mul(smoothstep(1, 0.74, along.x))
      const cover = smoothstep(0.34, 0.56, rim.mul(along.w.clamp(0, 1)).mul(1.35).add(cells.r.sub(0.5).mul(0.55)).add(fizz.r.sub(0.5).mul(0.3)).add(knots.r.sub(0.5).mul(0.6)))
      const seen = medium.seen(white, positionWorld, positionWorld.y.sub(1), float(-10).toVar())
      // Seen along its surface, foam thins out into flying drops instead of ending in a line.
      const toEye = cameraPosition.sub(positionWorld).toVar()
      const view = normalize(toEye)
      const wisps = smoothstep(0.02, 0.2, dot(outer, view).abs().add(knots.r.sub(0.6).mul(0.3)).add(cells.r.sub(0.5).mul(0.2)))
      // It rolls over the eye too, which should still see who is in it.
      const near = smoothstep(1.2, 5, length(toEye).add(cells.r.mul(1.5)).add(knots.r.mul(1.5)).sub(1.5))
      return vec4(seen, cover.mul(wisps).mul(near).mul(smoothstep(0, 0.05, along.w)))
    })() as unknown as Node<'vec4'>
    return material
  }
}
