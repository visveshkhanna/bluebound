import { BufferAttribute, BufferGeometry, Mesh, MeshBasicNodeMaterial, type Node } from 'three/webgpu'
import { atan, attribute, cameraPosition, dot, exp, float, mix, normalize, positionGeometry, positionWorld, sin, smoothstep, step, vec3, vec4 } from 'three/tsl'
import type { Medium } from '../medium'
import type { Layer } from '../stage'

const BEARINGS = 720
/** Middle of each band of mountains, in metres, and where it is drawn: between the edge of the water and the sky. */
const BANDS = [
  { away: 6800, at: 6830 },
  { away: 12500, at: 6870 },
  { away: 21000, at: 6910 },
  { away: 33000, at: 6950 },
] as const
/** Pieces between one bearing and the next, so that ridges are not straight lines. */
const FINE = 3

/** Mountains past the edge of the survey, as the outline they have from the middle of the lake. Radians times 20000, band by band. */
export class Skyline implements Layer {
  readonly object: Mesh

  constructor(line: Int16Array, medium: Medium, snowy = false) {
    const position: number[] = []
    const ridge: number[] = []
    const index: number[] = []
    const around = BEARINGS * FINE
    let seed = 5
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
    // The furthest first, so that nearer ones cover it.
    for (let b = BANDS.length - 1; b >= 0; b--) {
      const { at, away } = BANDS[b]!
      const first = position.length / 3
      const angles = Array.from({ length: BEARINGS }, (_, i) => line[b * BEARINGS + i]! / 20000)
      for (let i = 0; i <= around; i++) {
        const t = (i % around) / FINE
        const k = Math.floor(t)
        const p = (n: number) => angles[(k + n + BEARINGS) % BEARINGS]!
        const f = t - k
        // A smooth curve through the four nearest, with trees on it where they can be made out.
        const up = p(0) + 0.5 * f * (p(1) - p(-1) + f * (2 * p(-1) - 5 * p(0) + 4 * p(1) - p(2) + f * (3 * (p(0) - p(1)) + p(2) - p(-1)))) + ((random() - 0.3) * (snowy ? 30 : 9)) / away
        const a = (t / BEARINGS) * 2 * Math.PI
        for (const [high, share] of [[Math.max(up, 0.0005), 1], [Math.max(up, 0.0005) * 0.5, 0.5], [-0.2, 0]] as const) {
          position.push(Math.sin(a) * at, Math.tan(high) * at, -Math.cos(a) * at)
          ridge.push(share, b, away, Math.max(up, 0))
        }
        if (i === around) break
        const n = first + i * 3
        for (const o of [0, 1]) index.push(n + o, n + o + 1, n + o + 3, n + o + 3, n + o + 1, n + o + 4)
      }
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
    geometry.setAttribute('ridge', new BufferAttribute(new Float32Array(ridge), 4))
    geometry.setIndex(index)
    const material = new MeshBasicNodeMaterial({ fog: false, side: 2 })
    const { sky } = medium
    const { direct, ambient, sun } = sky.light
    const info = attribute('ridge', 'vec4') as unknown as Node<'vec4'>
    material.positionNode = positionGeometry.add(vec3(cameraPosition.x, 0, cameraPosition.z))
    const direction = normalize(positionWorld.sub(cameraPosition)).toVar()
    // Metres above the lake, by which forest gives way to pale granite.
    const ridgeAt = atan(direction.x, direction.z)
    const height = info.w.mul(info.x).mul(info.z)
    const rock = smoothstep(560, 980, height)
    // Spurs that run down and across each other, so that snow lies in three-sided hollows between them.
    const fold = (wide: number, lean: number, late: number) => sin(ridgeAt.mul(wide).add(height.div(lean)).add(sin(ridgeAt.mul(wide * 0.23).sub(height.div(lean * 2.6)).add(late)).mul(1.9)))
    const rib = fold(61, 130, 1).mul(fold(83, -105, 2)).add(fold(211, 48, 3).mul(fold(173, -57, 4)).mul(0.55)).add(fold(509, -19, 5).mul(0.2)).mul(0.28).add(0.5)
    const bare = snowy ? mix(vec3(0.72, 0.79, 0.88), vec3(0.13, 0.145, 0.175), smoothstep(0.44, 0.86, rib).mul(smoothstep(40, 420, height)).mul(0.8)) : mix(vec3(0.045, 0.066, 0.052), vec3(0.25, 0.24, 0.225), rock)
    const facing = dot(normalize(vec3(direction.x.negate(), 0.9, direction.z.negate())), sun).max(0)
    const lit = bare.mul(direct.mul(facing.mul(0.24)).add(ambient.mul(0.75)))
    const clear = exp(info.z.div(sky.light.visibility).pow(1.1).negate())
    const colour = mix(sky.haze(direction), lit, clear)
    material.outputNode = vec4(mix(medium.beyond(direction), colour, step(0, medium.lensHeight(direction))), float(100))
    this.object = new Mesh(geometry, material)
    this.object.frustumCulled = false
  }
}
