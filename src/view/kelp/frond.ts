import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  MeshLambertNodeMaterial,
  Vector2,
  Vector3,
  Vector4,
  type Node,
} from 'three/webgpu'
import {
  attribute,
  cameraPosition,
  clamp,
  cos,
  cross,
  dot,

  float,
  Fn,
  length,
  max,
  min,
  mix,
  normalize,
  positionGeometry,
  positionWorld,
  pow,
  sin,
  smoothstep,
  sqrt,
  step,
  transformNormalToView,
  uniform,
  uniformArray,
  varying,
  vec2,
  vec3,
} from 'three/tsl'
import type { SwellNodes } from '../water/swell'
import type { Daylight } from '../water/sun'

/** How much of a frond is modelled. */
export interface Detail {
  blades: number
  /** Cells along and across each blade. */
  rows: number
  columns: number
  /** Pieces of the stem, and its sides. */
  joints: number
  sides: number
  bladders: boolean
  /** Makes up for blades that are left out. */
  wide: number
}

const STEM = 0
const BLADE = 1
const BLADDER = 2
/** Blades on a whole frond. Coarser ones keep every second or fourth, so nothing moves when they change. */
const BLADES = 96

const noise = (n: number) => Math.abs((Math.sin(n * 127.1 + 3.7) * 43758.5453) % 1)

/**
 * A frond without a shape yet. `position` is the place across and along a part, and `part` says
 * where on the stem it sits (0 to 1), which way it points, what it is, and how large.
 */
export function frond({ blades, rows, columns, joints, sides, bladders, wide }: Detail): BufferGeometry {
  const position: number[] = []
  const part: number[] = []
  const index: number[] = []
  const grid = (across: number, along: number, put: (u: number, v: number) => void) => {
    const first = position.length / 3
    for (let j = 0; j <= along; j++) for (let i = 0; i <= across; i++) put(i / across, j / along)
    for (let j = 0; j < along; j++) {
      for (let i = 0; i < across; i++) {
        const a = first + j * (across + 1) + i
        index.push(a, a + across + 1, a + 1, a + 1, a + across + 1, a + across + 2)
      }
    }
  }
  grid(sides, joints, (u, v) => {
    position.push(u * 2 * Math.PI, 0, 0)
    part.push(v, 0, STEM, 1)
  })
  const every = BLADES / blades
  for (let n = 0; n < BLADES; n += every) {
    // Closer together towards the tip, and none on the lowest stretch, where old ones have worn off.
    const t = 0.05 + 0.945 * ((n + 0.5 + (noise(n) - 0.5) * 0.7) / BLADES) ** 0.84
    const turn = n * Math.PI + (noise(n + 400) - 0.5) * 2.4 + n * 0.31
    const size = (0.72 + noise(n + 90) * 0.56) * Math.min(1, (1.03 - t) * 9) * Math.min(1, 0.45 + t * 2)
    grid(columns, rows, (u, v) => {
      position.push((u * 2 - 1) * wide, v, 0)
      part.push(t, turn, BLADE, size)
    })
    if (bladders)
      grid(5, 4, (u, v) => {
        position.push(u * 2 * Math.PI, v, 1)
        part.push(t, turn, BLADDER, size)
      })
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  geometry.setAttribute('part', new BufferAttribute(new Float32Array(part), 4))
  geometry.setIndex(index)
  return geometry
}

/** Things that push the fronds aside: swimmers, boats and the eye itself. */
export const BODIES = 4

/** What moves the whole forest. */
export class Current {
  readonly time = uniform(0)
  /** Metres that the slow current carries the top of a plant in 12 metres of water. */
  readonly lean = uniform(new Vector2())
  /** A line that is kept clear of blades: from the eye most of the way to whoever it follows. */
  readonly eye = uniform(new Vector3())
  readonly sight = uniform(new Vector3())
  /** Places, and how far around them the fronds give way. */
  readonly bodies = Array.from({ length: BODIES }, () => new Vector4(0, -999, 0, 1))

  setTime(time: number): void {
    this.time.value = time % 10_000
    const turn = 2.5 + 0.5 * Math.sin(time * 0.011) + 0.25 * Math.sin(time * 0.031)
    const pull = 1.25 + 0.55 * Math.sin(time * 0.017 + 1)
    this.lean.value.set(Math.cos(turn) * pull, Math.sin(turn) * pull)
  }
}

/** Shape, movement and light of the fronds. `under` is 1 while the eye is below the surface. */
export function frondMaterial(swell: SwellNodes, current: Current, light: Daylight, under: Node<'float'>, fine: boolean): MeshLambertNodeMaterial {
  const material = new MeshLambertNodeMaterial({ side: DoubleSide })
  // Root, and how thickly this frond has faded in.
  const root = attribute('root', 'vec4') as unknown as Node<'vec4'>
  // Which way it lies on the surface, metres it lies along, how far it stands from its sisters, a random number.
  const grow = attribute('grow', 'vec4') as unknown as Node<'vec4'>
  const part = attribute('part', 'vec4') as unknown as Node<'vec4'>
  const { time, lean } = current
  const bodies = uniformArray(current.bodies, 'vec4')

  const hue = varying(float(0), 'kelpHue')
  const lit = varying(float(0), 'kelpLit')
  const leaf = varying(vec3(0), 'kelpLeaf')
  const facing = varying(vec3(0, 1, 0), 'kelpFacing')

  material.positionNode = Fn(() => {
    const bed = root.y.toVar()
    const seed = grow.w.toVar()
    const waves = swell.sample(root.xz).toVar()
    const level = swell.height(root.xz, bed, waves).toVar()
    const depth = level.sub(bed).sub(0.05).toVar()
    const lay = vec2(cos(grow.x), sin(grow.x)).toVar()
    const surge = swell.sway(root.xz, waves, bed).toVar()
    // The surface is not flat along the part that lies on it.
    const rise = swell.height(root.xz.add(lay.mul(3)), bed).sub(level).div(3).toVar()
    const whole = depth.add(grow.y).toVar()
    const tall = depth.div(12).clamp(0.5, 1.5).toVar()

    /** Where the stem is, so many metres along it. */
    const stem = (s: Node<'float'>) => {
      const h = clamp(depth.sub(s).div(1.3).mul(0.5).add(0.5), 0, 1).toVar()
      const y = mix(depth, s, h).sub(h.mul(h.oneMinus()).mul(0.65)).toVar()
      const along = max(s.sub(y), 0).toVar()
      const f = clamp(y.div(depth), 0, 1).toVar()
      const away = lay.mul(grow.z.mul(pow(f, 0.65).mul(0.85).add(0.15)).add(along))
      const bow = lean.mul(tall).mul(pow(f, 1.6).add(sin(f.mul(3.1)).mul(0.18)))
      const swing = surge.mul(sqrt(f))
      const ripple = sin(s.mul(0.85).sub(time.mul(0.75)).add(seed.mul(40))).mul(f).mul(0.16)
      const snake = sin(along.mul(1.35).add(seed.mul(70)).sub(time.mul(0.5))).mul(smoothstep(0, 1.5, along)).mul(0.3)
      const side = vec2(lay.y.negate(), lay.x).mul(ripple.add(snake))
      const xz = away.add(bow).add(swing).add(side).toVar()
      return vec3(xz.x, y.add(rise.mul(along)), xz.y)
    }

    const s = part.x.mul(whole).toVar()
    const here = stem(s).toVar()
    const tangent = normalize(stem(s.add(0.12)).sub(here)).toVar()
    const floating = smoothstep(0.9, 0.1, depth.sub(here.y)).toVar()
    const isBlade = step(0.5, part.z).mul(step(part.z, 1.5)).toVar()
    const isBladder = step(1.5, part.z).toVar()

    const u = normalize(cross(tangent, vec3(0.31, 0.11, 0.94))).toVar()
    const v = cross(tangent, u).toVar()
    const turn = part.y.add(seed.mul(6.28)).toVar()
    const flutter = sin(time.mul(1.1).add(part.y.mul(3)).add(s)).toVar()
    // Blades stream with the water and trail towards the tip of the frond.
    const stream = vec3(surge.x.add(lean.x.mul(0.25)), 0, surge.y.add(lean.y.mul(0.25))).mul(0.45)
    const out = u.mul(cos(turn)).add(v.mul(sin(turn))).add(tangent.mul(0.5)).add(stream).toVar()
    out.y.assign(mix(out.y.add(0.1), out.y.mul(0.16).sub(0.06), floating))
    const way = normalize(out).toVar()
    const across = normalize(cross(way, mix(tangent, vec3(0, 1, 0).add(u.mul(sin(turn.mul(1.7)).mul(0.5))), floating))).toVar()
    const face = cross(across, way).toVar()
    const joint = here.add(vec3(root.x, bed, root.z)).toVar()
    const off = joint.sub(current.eye).toVar()
    const share = clamp(dot(off, current.sight).div(max(dot(current.sight, current.sight), 1e-4)), 0, 1)
    const hidden = smoothstep(0.55, 1.35, length(off.sub(current.sight.mul(share)))).toVar()
    const size = part.w.mul(root.w).mul(hidden).toVar()
    const reach = size.mul(0.66).toVar()

    const a = positionGeometry.x.toVar()
    const b = positionGeometry.y.toVar()
    // Widest a third of the way out, tapering to a point.
    const width = pow(b, 0.55).mul(b.oneMinus().add(0.02)).mul(1.95).mul(size).mul(0.088)
    const ruffle = sin(b.mul(17).add(part.y.mul(5)).add(a.mul(1.3))).mul(a).mul(0.017).mul(size)
    const sag = b.mul(b).mul(reach).mul(mix(float(-0.26), float(-0.1), floating))
    const wave = sin(b.mul(4.2).sub(time.mul(1.5)).add(part.y.mul(7))).mul(b).mul(0.05).mul(size)
    const onBlade = way.mul(b.mul(reach).add(0.05))
      .add(across.mul(a.mul(width)))
      .add(face.mul(ruffle.add(wave).add(flutter.mul(b).mul(0.02)).add(a.mul(a).mul(width).mul(0.25))))
      .add(vec3(0, sag, 0))
    const ring = vec2(cos(a), sin(a)).toVar()
    const swollen = sin(b.mul(3.1)).mul(b.mul(0.5).add(0.55)).mul(0.0155).mul(part.w.mul(0.5).add(0.5)).mul(root.w)
    const onBladder = way.mul(b.mul(0.062)).add(across.mul(ring.x).add(face.mul(ring.y)).mul(swollen))
    const thick = mix(float(0.0085), float(0.0045), part.x).mul(root.w).mul(hidden.mul(0.8).add(0.2))
    const onStem = u.mul(ring.x).add(v.mul(ring.y)).mul(thick)

    const p = here.add(onStem.mul(isBlade.add(isBladder).oneMinus())).add(onBlade.mul(isBlade)).add(onBladder.mul(isBladder)).toVar()
    // A few tips break the surface.
    p.y.assign(min(p.y, depth.add(rise.mul(length(p.xz).sub(grow.z))).add(0.04).add(sin(turn.mul(3)).mul(0.035))))
    p.addAssign(vec3(root.x, bed, root.z))

    // Measured at the stem, so that each blade moves as one.
    for (let i = 0; i < BODIES; i++) {
      const body = bodies.element(i) as unknown as Node<'vec4'>
      const gap = joint.sub(body.xyz).toVar()
      const flat = length(gap.xz).toVar()
      const far = length(gap.mul(vec3(1, 0.8, 1)))
      const give = smoothstep(body.w, 0, far).mul(body.w).mul(0.8).mul(smoothstep(0, 0.12, here.y.div(depth))).mul(smoothstep(0, 0.2, flat))
      const side = gap.xz.div(max(flat, 0.05))
      p.addAssign(vec3(side.x.mul(give), 0, side.y.mul(give)))
    }

    const normal = mix(u.mul(ring.x).add(v.mul(ring.y)).mul(isBladder.oneMinus()).add(across.mul(ring.x).add(face.mul(ring.y)).mul(isBladder)),
      normalize(face.add(across.mul(cos(b.mul(17).add(part.y.mul(5))).mul(0.35).sub(a.mul(0.5)))).add(way.mul(0.2))), isBlade).toVar()
    facing.assign(normal)
    hue.assign(mix(isBladder.mul(0.9), sin(part.y.mul(11)).mul(0.5).add(0.5), isBlade))
    lit.assign(clamp(here.y.div(depth), 0, 1))
    leaf.assign(vec3(a, b, isBlade))
    return p
  })() as unknown as Node<'vec3'>

  const wrinkle = sin(leaf.y.mul(46).add(sin(leaf.x.mul(7)).mul(2)).add(hue.mul(30)))
    .mul(sin(leaf.x.mul(9).add(leaf.y.mul(13))))
    .mul(leaf.z)
  const n = normalize(facing)
  material.normalNode = transformNormalToView(fine ? normalize(n.add(vec3(0.3, 0.1, -0.25).mul(wrinkle))) : n)
  const young = smoothstep(0.55, 1, lit)
  const blade = mix(vec3(0.15, 0.07, 0.014), vec3(0.28, 0.135, 0.022), hue).mul(young.mul(0.35).add(0.8))
  const stalk = mix(vec3(0.16, 0.115, 0.03), vec3(0.42, 0.3, 0.08), hue)
  const colour = mix(stalk, blade.mul(wrinkle.mul(0.16).add(1)).mul(smoothstep(0, 0.1, leaf.x.abs()).mul(0.14).add(0.86)), leaf.z).toVar()
  // Under the open sky they look darker than against the dim water.
  material.colorNode = colour.mul(mix(vec3(0.42, 0.66, 0.9), vec3(1), under))
  // Light shines through a blade, most of all when it hangs between the eye and the sun.
  const view = normalize(positionWorld.sub(cameraPosition))
  const towards = max(dot(view, light.direction), 0)
  const through = pow(towards, 3).mul(0.5).add(0.05).mul(lit.mul(0.8).add(0.2)).mul(under.mul(0.85).add(0.15))
  material.emissiveNode = vec3(1.3, 0.55, 0.08)
    .mul(colour.r.mul(2.4))
    .mul(leaf.z.mul(0.75).add(0.25))
    .mul(light.direct)
    .mul(through)
    .mul(smoothstep(0, 0.25, light.direction.y))
  return material
}
