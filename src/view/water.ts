import {
  Vector4,
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  CustomBlending,
  DataTexture,
  DataUtils,
  DoubleSide,
  FramebufferTexture,
  HalfFloatType,
  LinearFilter,
  Mesh,
  MeshBasicNodeMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  RedFormat,
  Vector2,
  Vector3,
  type Camera,
  type Node,
} from 'three/webgpu'
import {
  uniform,
  abs,
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  dFdx,
  dFdy,
  dot,
  exp,
  float,
  Fn,
  frontFacing,
  If,
  Break,
  Loop,
  length,
  log2,
  max,
  min,
  mix,
  normalize,
  positionLocal,
  positionWorld,
  pow,
  reflect,
  refract,
  screenSize,
  screenUV,
  smoothstep,
  sqrt,
  step,
  texture,
  varying,
  vec2,
  vec3,
  vec4,
  viewportTexture,
} from 'three/tsl'
import { HULLS, onHull, type Craft } from '../sim/craft'
import type { Boat } from '../sim/boat'
import { APART, type Pool } from '../sim/pools'
import type { Ground } from './ground'
import type { Medium } from './medium'
import { rings } from './rain'
import { foamTexture } from './water/foam'
import type { Ripples } from './water/ripples'
import type { Shore } from './water/shore'
import type { Wakes } from './water/wakes'

const INNER = 0.1
const OUTER = 6800
/** Least metres between samples of the small height map used for reflections of the shore, and most samples across. */
const COARSE = 5
const ACROSS = 600

const WEDGES = 32
/** Waves may carry the surface this far round the eye from where it lies at rest, in radians. */
const MARGIN = 0.7

/**
 * Rings around the eye, fine near it and coarse at the horizon. They are cut into wedges, and each
 * is listed from the inside out, so nearer waves are drawn first and hide the ones behind. All
 * wedges are listed twice, which puts any that lie side by side in one run.
 */
function disc(spokes: number, rings: number): BufferGeometry {
  const position = new Float32Array((1 + rings * spokes) * 3)
  const each = spokes / WEDGES
  const wedges: number[][] = Array.from({ length: WEDGES }, () => [])
  for (let r = 0; r < rings; r++) {
    // Most rings lie within the first few hundred metres, where single waves can be made out.
    const t = r / (rings - 1)
    const radius = t < 0.9 ? INNER * (350 / INNER) ** (t / 0.9) : 350 * (OUTER / 350) ** ((t - 0.9) / 0.1)
    for (let s = 0; s < spokes; s++) {
      const angle = (s / spokes) * 2 * Math.PI
      const a = 1 + r * spokes + s
      const b = 1 + r * spokes + ((s + 1) % spokes)
      position.set([Math.cos(angle) * radius, 0, Math.sin(angle) * radius], a * 3)
      const index = wedges[Math.floor(s / each)]!
      if (r === 0) index.push(0, b, a)
      else index.push(a - spokes, b, a, a - spokes, b - spokes, b)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(position, 3))
  const once = wedges.flat()
  const twice = new Uint32Array(once.length * 2)
  twice.set(once)
  twice.set(once, once.length)
  geometry.setIndex(new BufferAttribute(twice, 1))
  return geometry
}

const corner = new Vector3()

/**
 * The wedges of the sea that may be in view: the first, and how many follow on from it. Angles run
 * from x towards z. A view that holds the point right above or below the eye has the sea all round it.
 */
export function wedgesIn(camera: Camera): { first: number; count: number } {
  const { matrixWorld, projectionMatrixInverse } = camera
  const { x: ex, z: ez } = corner.setFromMatrixPosition(matrixWorld)
  const angles: number[] = []
  for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    corner.set(u, v, 0.5).applyMatrix4(projectionMatrixInverse).applyMatrix4(matrixWorld)
    angles.push(Math.atan2(corner.z - ez, corner.x - ex))
  }
  // Steps from corner to corner. Only when they go right round is the point above or below within them.
  let turned = 0, low = 0, high = 0
  for (let i = 0; i < 4; i++) {
    const d = angles[(i + 1) % 4]! - angles[i]!
    turned += Math.atan2(Math.sin(d), Math.cos(d))
    low = Math.min(low, turned)
    high = Math.max(high, turned)
  }
  const wide = high - low + 2 * MARGIN
  if (Math.abs(turned) > 1 || wide >= 2 * Math.PI) return { first: 0, count: WEDGES }
  const wedge = (2 * Math.PI) / WEDGES
  const from = Math.floor((angles[0]! + low - MARGIN) / wedge)
  const to = Math.floor((angles[0]! + high + MARGIN) / wedge)
  return { first: ((from % WEDGES) + WEDGES) % WEDGES, count: Math.min(WEDGES, to - from + 1) }
}

export class WaterView {
  readonly mesh: Mesh
  private readonly fine = disc(384, 320)
  private readonly plain = disc(192, 190)

  private readonly footprints
  /** The small craft nearest to the eye: its place and heading, then half its length and width. */
  private readonly craft = { at: uniform(new Vector4(1e5, 1e5, 1, 0)), size: uniform(new Vector2(1, 1)) }

  /** Where the nearest people are, whom the water around them mirrors. */
  private readonly near = Array.from({ length: 4 }, () => uniform(new Vector2(1e5, 1e5)))

  mirror(people: Iterable<{ position: { x: number; z: number } }>, eye: { x: number; z: number }): void {
    const away = (p: { x: number; z: number }) => Math.hypot(p.x - eye.x, p.z - eye.z)
    const found = [...people].map((b) => b.position).filter((p) => away(p) < 16).sort((a, b) => away(a) - away(b))
    this.near.forEach((n, i) => n.value.set(found[i]?.x ?? 1e5, found[i]?.z ?? 1e5))
  }

  /** Leaves out the sea behind the eye. */
  face(camera: Camera): void {
    const { geometry } = this.mesh
    const each = geometry.index!.count / (2 * WEDGES)
    const { first, count } = wedgesIn(camera)
    geometry.setDrawRange(first * each, count * each)
  }

  hulls(boats: readonly Boat[]) {
    boats.forEach((b, i) => this.footprints[i]?.value.set(b.x, b.z, Math.cos(b.yaw), Math.sin(b.yaw)))
  }

  /** Keeps the water out of one small hull. Those further off are seen too low for it to matter. */
  hollow(crafts: readonly Craft[], eye: { x: number; z: number }): void {
    const { at, size } = this.craft
    let least = 40
    at.value.x = 1e5
    for (const c of crafts) {
      const away = Math.hypot(c.x - eye.x, c.z - eye.z) - (c.rider ? 4 : 0)
      if (away >= least || c.over || c.ashore) continue
      least = away
      const { length, beam } = HULLS[c.kind]
      at.value.set(c.x, c.z, Math.cos(c.yaw), Math.sin(c.yaw))
      // Only what lies below the water: the ends of a kayak and a board and the stem of a dinghy rise clear of it.
      const sail = c.kind === 'sail'
      const { x, z } = onHull(c, 0, sail ? 0.55 : 0)
      at.value.x = x
      at.value.y = z
      size.value.set(sail ? 1.48 : length * 0.34, (beam / 2) * (sail ? 0.78 : 0.84))
    }
  }

  constructor(
    private readonly ground: Ground,
    private readonly medium: Medium,
    ripples: Ripples,
    shore: Shore,
    wakes: Wakes,
    count: number,
    pools: readonly Pool[] = [],
  ) {
    this.footprints = Array.from({ length: count }, () => uniform(new Vector4(1e5, 1e5, 1, 0)))
    const material = new MeshBasicNodeMaterial({
      side: DoubleSide,
      transparent: true,
      depthWrite: true,
      fog: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
    })
    material.forceSinglePass = true
    const { swell, sky } = medium

    const lace = foamTexture()
    const xz = positionLocal.xz.add(cameraPosition.xz).toVar()
    const bed = ground.height(xz).toVar()
    const fade = float(1).sub(smoothstep(600, 1400, length(positionLocal.xz)))
    const train = swell.sample(xz).toVar()
    const broken = swell.peel(xz)
    const face = broken && swell.surf(train, xz, broken)
    const curl = swell.curl(xz, train, bed, broken)
    // Heaped foam is for distant breakers. Close by, the surface is the one people swim in.
    const clump = texture(lace, xz.div(13)).level(float(0)).a
    const heap = curl.heap.mul(clump.mul(1.5).add(0.25)).mul(smoothstep(12, 40, length(positionLocal.xz)))
    const still = swell.level
    // Waves of the sea do not reach into a pool that it has left.
    const sunk = pools.reduce<Node<'float'>>(
      (sum, p) => sum.add(step(length(xz.sub(vec2(p.x, p.z))), p.radius * 1.25).mul(step(still, p.level - APART)).mul(2)),
      float(0),
    )
    const level = swell.height(xz, bed, train, broken, face).sub(still).add(heap).mul(fade).add(still).sub(sunk).toVar()
    const thrown = xz.add(curl.push.mul(smoothstep(160, 60, length(positionLocal.xz)))).toVar()
    material.positionNode = vec3(thrown.x, level, thrown.y)
    const surface = varying(level)
    const rest = varying(xz)
    // One more texture would be one too many for the surface itself.
    const peel = broken && varying(broken)
    const hollow = face && varying(swell.hollow(face))

    const behind = new FramebufferTexture(1, 1)
    behind.type = HalfFloatType
    behind.minFilter = behind.magFilter = LinearFilter
    const scene = viewportTexture(screenUV, null, behind)
    const look = (uv: Node<'vec2'>) => scene.sample(uv) as unknown as Node<'vec4'>
    /** Where a point in the world appears in the picture, and whether it does. */
    const onScreen = (at: Node<'vec3'>) => {
      const clip = cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(at, 1))).toVar()
      const uv = clip.xy.div(max(clip.w, 1e-3)).mul(vec2(0.5, -0.5)).add(0.5).toVar()
      const edge = abs(uv.sub(0.5)).toVar()
      const shown = smoothstep(0.5, 0.4, max(edge.x, edge.y)).mul(step(1e-3, clip.w))
      return { uv: uv.clamp(0.002, 0.998), free: uv, shown }
    }
    const relief = this.relief()
    const { direct, ambient, direction, water: tint } = sky.light
    const white = direct.div(Math.PI)
    // A low sun may be behind the headland even when the waves reflect open sky.
    const shelter = varying(Fn(() => {
      const blocked = float(0).toVar()
      If(direction.y.lessThan(0.48), () => {
        for (let d = 10; d < 960; d *= 1.31) {
          const hill = relief(xz.add(direction.xz.mul(d)))
          blocked.assign(max(blocked, smoothstep(0, 1 + d * 0.025, hill.sub(still).sub(direction.y.mul(d)))))
        }
      })
      return blocked.mul(smoothstep(0.48, 0.33, direction.y))
    })() as unknown as Node<'float'>)

    // Only water on this side of somebody mirrors what is seen of them.
    const before = varying(Fn(() => {
      const onward = normalize(xz.sub(cameraPosition.xz))
      return this.near.reduce<Node<'float'>>((most, n) => {
        const to = n.sub(xz)
        return max(most, smoothstep(2.6, 1.9, length(to)).mul(smoothstep(-0.05, 0.1, dot(to, onward))))
      }, float(0))
    })() as unknown as Node<'float'>)

    material.outputNode = Fn(() => {
      const at = rest.toVar()
      const seabed = ground.height(at).toVar()
      const brown = ground.river && ground.brown(at).toVar()
      const s = swell.sample(at).toVar()
      const toEye = cameraPosition.sub(positionWorld).toVar()
      const distance = length(toEye).toVar()
      const view = toEye.div(distance).toVar()
      const depth = surface.sub(seabed).toVar()
      const roofed = !!ground.site.caves
      const daylit = float(1).toVar()
      if (roofed) daylit.assign(ground.daylight(vec3(at.x, still, at.y)))
      const dim = medium.dim(daylit).toVar()

      // Wind reaches the sheltered flats less than the open bay, and in moving patches.
      const gust = texture(lace, at.div(340)).a.mul(0.7).add(texture(lace, at.div(97)).a.mul(0.5))
      const calm = mix(float(0.55), float(1.05), smoothstep(0.5, 8, still.sub(seabed))).mul(gust.add(0.45)).mul(medium.water.ripple).toVar()
      const sway = swell.sway(at, s, seabed).toVar()
      const fine = ripples.slope(at.sub(sway.mul(0.6)), calm).toVar()
      const marks = shore.at(at).toVar()
      // Foam damps the small ripples under it.
      const slope = swell.slope(at, seabed, distance, s, peel).add(fine.xy.mul(float(1).sub(marks.b.mul(0.5)))).add(wakes.slope(at)).toVar()
      const impact = float(0).toVar()
      If(sky.light.rain.greaterThan(0).and(distance.lessThan(13)), () => {
        const ring = rings(positionWorld.xz, medium.time).add(rings(positionWorld.xz.mul(1.7).add(31), medium.time.mul(1.13)).mul(0.7)).mul(sky.light.rain).mul(smoothstep(13, 5, distance)).mul(smoothstep(0.86, 0.99, daylit)).toVar()
        slope.addAssign(ring.xy)
        impact.assign(ring.z)
      })
      const rough = fine.z.add(0.0006).toVar()
      const up = normalize(vec3(slope.x.negate(), 1, slope.y.negate())).toVar()
      // A mirrored ray turns twice as far as the surface does. In texels of sky, across one pixel.
      const swing = max(length(dFdx(up)), length(dFdy(up))).mul(2 * sky.texels).toVar()

      const drift = at.sub(sway).sub(shore.drift).toVar()
      const cells = texture(lace, drift.div(3.4)).toVar()
      const wide = texture(lace, vec2(drift.x.mul(0.8).add(drift.y.mul(0.6)), drift.y.mul(0.8).sub(drift.x.mul(0.6))).div(11.3)).toVar()
      const bubbles = texture(lace, drift.div(0.83)).toVar()
      // The wash on the sand is a finer froth than the foam at sea.
      const froth = texture(lace, drift.div(1.15)).toVar()
      const shallow = smoothstep(0.45, 0.06, depth).toVar()
      const coarse = cells.r.mul(0.42).add(wide.g.mul(0.26)).add(bubbles.g.mul(0.2)).add(bubbles.b.mul(0.16))
      const pattern = mix(coarse, froth.g.mul(0.62).add(bubbles.g.mul(0.3)).add(cells.r.mul(0.22)), shallow.mul(0.8)).toVar()
      // However much there is, foam keeps gaps: it tears as it spreads.
      const open = mix(float(1.02), float(0.36), marks.r.clamp(0, 1)).toVar()
      const thick = smoothstep(open, open.add(0.34), pattern.add(0.08)).mul(smoothstep(0, 0.25, marks.r)).toVar()
      const web = smoothstep(float(1.02).sub(marks.b.mul(0.62)), float(1.16).sub(marks.b.mul(0.4)), cells.g.mul(0.75).add(wide.r.mul(0.35))).mul(0.8)
      const foam = max(thick.mul(0.94), web).mul(smoothstep(0.003, 0.02, depth)).toVar()

      const out = vec4(0).toVar()
      If(frontFacing, () => {
        // Waves facing away cannot be seen, so what is seen leans towards the eye.
        const facing = max(dot(view, up), 0.03).toVar()
        const spread = sqrt(rough).toVar()
        const fresnel = float(0.02)
          .add(pow(float(1).sub(facing), float(5).mul(exp(spread.mul(-2.69)))).div(float(1).add(pow(spread, 1.5).mul(22.7))).mul(0.98))
          .toVar()

        // What lies below, where the bent ray would meet it.
        const straight = look(screenUV).toVar()
        const under = straight.a.negate().toVar()
        const reach = mix(depth, min(under, depth), step(0.001, under)).clamp(0, 14).toVar()
        const bent = refract(view.negate(), normalize(mix(vec3(0, 1, 0), up, 0.75)), 1 / 1.333).toVar()
        const hit = onScreen(positionWorld.add(bent.mul(reach.div(max(bent.y.negate(), 0.2)))))
        // Near the rim of the picture there is less and less to bend in from, so the bend eases off.
        const aside = hit.free.sub(screenUV).clamp(-1, 1).toVar()
        const room = mix(screenUV, screenUV.oneMinus(), step(0, aside)).toVar()
        const bend = aside.mul(room).div(room.add(abs(aside)).max(1e-4)).toVar()
        // Seen close and at a slant, an arm is narrower than the bend, which would look right past it.
        // Something afloat well above the bottom therefore bends only a little, and hides what is deeper.
        // Under a mere film it hardly bends at all, or its waterline would show as a cut.
        const afloat = step(-0.05, under).mul(smoothstep(0.55, 0.4, under.div(max(depth, 0.01)))).toVar()
        // Where a body comes through, the water climbs it a little and holds a broken line of froth.
        const rim = afloat.mul(smoothstep(0.032, 0.01, under)).mul(smoothstep(-0.012, 0.004, under)).mul(smoothstep(14, 5, distance)).toVar()
        // A cliff comes through as steeply as a leg does, but goes on behind.
        If(rim.greaterThan(0.01), () => {
          rim.mulAssign(step(ground.height(at.sub(normalize(view.xz).mul(0.8))), surface.sub(0.25)))
        })
        foam.assign(max(foam, rim.mul(smoothstep(0.42, 0.7, froth.g.mul(0.5).add(bubbles.g.mul(0.5)))).mul(0.32)))
        bend.mulAssign(mix(float(1), min(smoothstep(0, 0.25, under).mul(0.012).div(length(bend).max(1e-4)), 1), afloat))
        const found = look(screenUV.add(bend)).toVar()
        const past = afloat.mul(step(found.a, under.max(0).mul(-1.6).sub(0.2)))
        // The rim of something afloat is part its own height and part the bottom's, so the pixels around tell.
        const highest = found.a.toVar()
        If(distance.lessThan(ground.site.ice ? 600 : 5), () => {
          for (const [x, y] of [[-1.5, -1.5], [1.5, -1.5], [-1.5, 1.5], [1.5, 1.5]] as const) {
            highest.assign(max(highest, look(screenUV.add(bend).add(vec2(x, y).div(screenSize))).a))
          }
        })
        const body = medium.seen(medium.glow(float(1), seabed, brown).mul(0.35), positionWorld, positionWorld.y, seabed, daylit, brown)
        // What just breaks the surface may still lie behind the flat cells it is drawn with.
        const lowest = min(reach.mul(-0.6), 0.02).toVar()
        const clear = step(highest, lowest).mul(float(1).sub(past)).toVar()
        const plain = straight.rgb.toVar()
        // Something in front is in the way of the bent ray. It passes beside that if it is narrow, and else bends as far as it can, or the thing would trail a box as wide as itself.
        If(clear.lessThan(0.5).and(under.greaterThan(0.05)).and(afloat.lessThan(0.5)), () => {
          const free = float(0).toVar()
          for (const part of [0.5, 0.25, 0.125, 0.0625]) {
            const next = free.add(part)
            free.addAssign(step(look(screenUV.add(bend.mul(next))).a, lowest).mul(part))
          }
          plain.assign(look(screenUV.add(bend.mul(free.mul(0.94)))).rgb)
          for (const aside of [0.034, -0.034, 0.014, -0.014]) {
            const beside = look(screenUV.add(bend).add(vec2(aside, 0))).toVar()
            plain.assign(mix(plain, beside.rgb, step(beside.a, lowest)))
          }
        })
        const floor = mix(mix(body, plain, step(-0.05, under)), found.rgb, clear).toVar()
        floor.assign(mix(floor, body, afloat.mul(smoothstep(2.4, 1.2, distance)).mul(smoothstep(0, 0.4, under).mul(0.42))))

        // Light that comes through the back of a wave as it stands up.
        const low = normalize(vec3(view.x, 0, view.z))
        const against = max(dot(low.negate(), normalize(vec3(direction.x, 0, direction.z))), 0).mul(0.75).add(0.25)
        const standing = smoothstep(0.05, 0.5, surface.sub(still)).mul(smoothstep(0.02, 0.28, length(slope)))
        const glow = vec3(0.03, 0.3, 0.27).mul(tint).mul(standing).mul(against).mul(float(1).sub(fresnel))
        // Bubbles just below fresh foam make the water milky.
        const milk = smoothstep(0.1, 1.1, marks.r.add(marks.b.mul(0.12))).mul(0.55).mul(smoothstep(0.04, 0.7, depth))
        const water = mix(floor.add(glow.mul(dim)), vec3(0.34, 0.62, 0.66).mul(tint).mul(dim).mul(pattern.mul(0.5).add(0.75)), milk)

        // Sky and shore, mirrored.
        const mirrored = reflect(view.negate(), up).toVar()
        // A ray that dips would meet another wave. Easing it up instead leaves no crease at the horizon.
        const rise = sqrt(mirrored.y.mul(mirrored.y).add(0.016))
        const lifted = normalize(vec3(mirrored.x, rise.add(spread.mul(0.45).mul(float(1).sub(facing))), mirrored.z)).toVar()
        const blur = max(log2(spread.mul(300).add(1)).mul(0.8), log2(swing.add(1))).toVar()
        const mirror = sky.radiance(lifted, blur).toVar()
        const shoreHit = this.reflected(relief, lifted, onScreen, look).toVar()
        mirror.assign(mix(mirror, shoreHit.rgb, shoreHit.a))
        If(before.greaterThan(0.01), () => {
          // What is seen where the mirrored ray passes, at the height it passes, is what it meets.
          const met = float(0).toVar()
          const body = vec3(0).toVar()
          const t = float(0.06).toVar()
          Loop(8, () => {
            const p = positionWorld.add(lifted.mul(t)).toVar()
            const spot = onScreen(p)
            const there = look(spot.uv).toVar()
            const off = abs(there.a.sub(p.y.sub(medium.eyeLevel)))
            const hit = spot.shown.mul(smoothstep(t.mul(0.16).add(0.1), t.mul(0.1).add(0.05), off)).mul(smoothstep(0, 0.03, there.a)).toVar()
            If(hit.greaterThan(0.01), () => {
              body.assign(there.rgb)
              met.assign(hit)
              Break()
            })
            t.mulAssign(1.62)
          })
          mirror.assign(mix(mirror, body, met.mul(before)))
        })
        if (roofed) {
          If(daylit.lessThan(0.98), () => {
            // In a cave the mirror holds its walls and its bright mouth, both of which are in the picture or dark.
            const rock = onScreen(positionWorld.add(lifted.mul(16)))
            const walls = mix(vec3(0.1, 0.1, 0.09).mul(ambient).mul(dim), look(rock.uv).rgb, rock.shown)
            mirror.assign(mix(walls, mirror, smoothstep(0.75, 0.98, daylit)))
          })
        }

        // The sun, broken up by ripples too small to draw.
        const half = normalize(view.add(direction)).toVar()
        const nh = max(dot(half, up), 0).toVar()
        const a2 = rough.mul(2).add(0.0009).toVar()
        const lobe = nh.mul(nh).mul(a2.sub(1)).add(1)
        const peak = a2.div(lobe.mul(lobe).mul(Math.PI))
        const sunFresnel = float(0.02).add(pow(float(1).sub(max(dot(half, view), 0)), 5).mul(0.98))
        const glint = min(peak.mul(sunFresnel).div(max(facing, 0.12).mul(4)), 30).mul(direction.y.max(0.25)).mul(shelter.oneMinus())

        // Froth is lumpy: compare it with itself a step towards the sun to light the lumps.
        const step1 = direction.xz.mul(0.16)
        const lumps = cells.r.sub(texture(lace, drift.add(step1).div(3.4)).r).mul(1.5).add(froth.g.sub(texture(lace, drift.add(step1.mul(0.35)).div(1.15)).g).mul(0.9))
        const relit = lumps.mul(smoothstep(60, 12, distance)).add(1).clamp(0.45, 1.5)
        const lit = vec3(0.64, 0.7, 0.75).mul(white.mul(max(dot(up, direction), 0).mul(0.92).add(0.08)).mul(relit).add(ambient)).mul(smoothstep(0.15, 0.85, pattern).mul(0.5).add(0.5)).mul(thick.mul(0.25).add(0.75)).mul(dim).mul(daylit)
        const shine = mirror.mul(fresnel).add(white.mul(Math.PI).mul(glint).mul(float(1).sub(shoreHit.a.mul(0.6))).mul(daylit))
        const reflected = medium.seen(mix(shine, lit, foam), positionWorld, positionWorld.y, seabed, daylit, brown)
        // Under a falling lip there is little sky to see, and little light.
        const shade = hollow ? hollow.mul(-0.62).add(1) : float(1)
        const above = water.mul(fresnel.oneMinus()).mul(foam.oneMinus()).add(reflected).mul(shade)
        // The last film of water thins out to nothing, on the sand and over a body.
        const film = mix(float(1), smoothstep(0, 0.035, under), afloat)
        const cover = max(smoothstep(0.0, 0.012, depth).mul(film), foam)
        out.assign(vec4(above.mul(cover), cover))
      }).Else(() => {
        // From below: a window to the sky, and a mirror of the water outside it.
        const down = up.negate().toVar()
        const inward = max(dot(view, down), 0.001).toVar()
        const k = float(1).sub(float(1.777).mul(float(1).sub(inward.mul(inward)))).toVar()
        const through = sqrt(max(k, 0)).toVar()
        const rs = inward.mul(1.333).sub(through).div(inward.mul(1.333).add(through))
        const rp = inward.sub(through.mul(1.333)).div(inward.add(through.mul(1.333)))
        const fresnel = mix(float(1), rs.mul(rs).add(rp.mul(rp)).mul(0.5), step(1e-4, k)).toVar()
        const ray = view.negate().toVar()
        const leaving = ray.mul(1.333).add(down.mul(inward.mul(1.333).sub(through))).toVar()
        const outward = normalize(vec3(leaving.x, max(leaving.y, 0.01), leaving.z)).toVar()
        const towards = max(dot(outward, direction), 0)
        const burst = pow(towards, 220).mul(7).add(pow(towards, 24).mul(0.7))
        const window = sky.radiance(outward, log2(fine.z.mul(6000).add(2))).add(direct.mul(vec3(1, 0.94 / 0.93, 1)).mul(burst.div(4.1))).toVar()

        if (roofed) window.assign(mix(look(screenUV).rgb, window, smoothstep(0.75, 0.98, daylit)))

        const bounced = reflect(ray, down).toVar()
        const fall = depth.clamp(0, 12).div(max(bounced.y.negate(), 0.12)).toVar()
        const seen = onScreen(positionWorld.add(bounced.mul(min(fall, 16))))
        const bottom = look(seen.uv).toVar()
        const deep = medium.glow(float(1.2), seabed, brown).mul(1.05).mul(dim)
        const passed = exp(vec3(0.3, 0.06, 0.045).mul(fall).negate())
        const mirror = mix(deep, mix(deep, bottom.rgb, passed), seen.shown.mul(step(bottom.a, 0.02)).mul(step(bounced.y, -0.02)))
        const veil = vec3(0.75, 0.88, 0.9).mul(white.add(ambient)).mul(0.55).mul(dim)
        const below = mix(mix(window, mirror, fresnel), veil, foam.mul(0.75).add(marks.r.mul(0.12).min(0.12)))
        const seenBelow = medium.seen(below, positionWorld, positionWorld.y, seabed, daylit, brown)
        // With the eye at the water line, whoever stands up through the surface stays in one piece.
        const whole = look(screenUV).toVar()
        const standing = step(-0.5, whole.a).mul(smoothstep(2.6, 2.2, whole.a)).mul(smoothstep(0.55, 0.2, medium.eyeLevel.sub(cameraPosition.y)))
          // Height over angle is distance: the far beach is not someone standing here.
          .mul(step(whole.a.add(medium.eyeLevel).sub(cameraPosition.y), ray.y.mul(14).add(0.04)))
        // Under the land the surface runs on, folded any way, and must not show through a gap in the rock.
        const wet = smoothstep(0, 0.012, depth)
        out.assign(vec4(mix(seenBelow, whole.rgb, standing).mul(wet), wet))
      })
      If(sky.light.rain.greaterThan(0), () => {
        const light = mix(tint, ambient, step(0, view.y))
        out.rgb.assign(out.rgb.mul(impact.mul(0.32).add(1)).add(light.mul(max(impact, 0)).mul(out.a).mul(0.085)))
      })
      // Premultiplied blending leaves the solid hull untouched and preserves early depth testing.
      for (const hull of this.footprints) {
        const delta = positionWorld.xz.sub(hull.xy)
        const aft = dot(delta, hull.wz)
        const side = abs(delta.x.mul(hull.z).sub(delta.y.mul(hull.w)))
        const width = float(0.87).sub(max(aft.negate().sub(1.46), 0).mul(0.63))
        out.mulAssign(max(step(2.39, aft), step(width, side)))
      }
      const { at: hull, size } = this.craft
      const delta = positionWorld.xz.sub(hull.xy)
      const aft = dot(delta, hull.wz).div(size.x)
      const side = abs(delta.x.mul(hull.z).sub(delta.y.mul(hull.w)))
      // Widest a little aft of the middle, and drawn in towards the bow.
      const width = size.y.mul(float(1).sub(aft.sub(0.15).mul(0.87).pow2()).max(0).sqrt())
      out.mulAssign(max(step(1, abs(aft)), step(width, side)))
      return out
    })() as unknown as Node<'vec4'>

    this.mesh = new Mesh(this.fine, material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 2
  }

  setDetail(fine: boolean): void {
    this.mesh.geometry = fine ? this.fine : this.plain
  }

  /** The land, coarse enough to filter and to march across quickly. */
  private relief(): (xz: Node<'vec2'>) => Node<'float'> {
    const { width, height, cell, x, z } = this.ground.extent
    const coarse = Math.max(COARSE, (width * cell) / ACROSS)
    const w = Math.floor((width * cell) / coarse)
    const h = Math.floor((height * cell) / coarse)
    const data = new Uint16Array(w * h)
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) data[j * w + i] = DataUtils.toHalfFloat(this.ground.skylineAt(x + (i + 0.5) * coarse, z + (j + 0.5) * coarse))
    const map = new DataTexture(data, w, h, RedFormat, HalfFloatType)
    map.minFilter = map.magFilter = LinearFilter
    map.wrapS = map.wrapT = ClampToEdgeWrapping
    map.unpackAlignment = 2
    map.needsUpdate = true
    return (xz) => texture(map, xz.sub(vec2(x, z)).div(vec2(w * coarse, h * coarse))).level(float(0)).r
  }

  /** Follows a mirrored ray until it meets the hills. Alpha says whether it did. */
  private reflected(
    relief: (xz: Node<'vec2'>) => Node<'float'>,
    direction: Node<'vec3'>,
    onScreen: (at: Node<'vec3'>) => { uv: Node<'vec2'>; shown: Node<'float'> },
    look: (uv: Node<'vec2'>) => Node<'vec4'>,
  ): Node<'vec4'> {
    return Fn(() => {
      const met = float(0).toVar()
      const reach = float(0).toVar()
      let t = 5
      for (let i = 0; i < 9; i++) {
        const p = positionWorld.add(direction.mul(t))
        const over = relief(p.xz).sub(p.y)
        const hit = smoothstep(0, 1 + t * 0.03, over).toVar()
        reach.assign(mix(reach, float(t), step(met, 0.02).mul(step(0.02, hit))))
        met.assign(max(met, hit))
        t *= 1.62
      }
      const land = onScreen(positionWorld.add(direction.mul(reach)))
      const seen = look(land.uv).toVar()
      // Firefox refuses to mix plain numbers in a shader, so this one is held in a variable.
      const bed = float(-10).toVar()
      const plain = this.medium.seen(vec3(...(this.ground.site.ice ? [0.55, 0.66, 0.75] : this.ground.wooded ? [0.07, 0.085, 0.035] : [0.2, 0.17, 0.11]) as [number, number, number]).mul(this.medium.sky.light.ambient), positionWorld.add(direction.mul(reach)), this.medium.swell.level, bed)
      // Whoever stands in front of the hill is not part of it.
      const expected = positionWorld.y.sub(this.medium.swell.level).add(direction.y.mul(reach))
      const known = land.shown.mul(smoothstep(expected.mul(0.35).add(0.3), expected.mul(0.5).add(1), seen.a)).mul(step(seen.a, 90))
      return vec4(mix(plain, seen.rgb, known), met)
    })() as unknown as Node<'vec4'>
  }
}
