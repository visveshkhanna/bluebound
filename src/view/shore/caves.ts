import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshLambertNodeMaterial, RepeatWrapping, SRGBColorSpace, TextureLoader, type Node, type Texture } from 'three/webgpu'
import { attribute, float, mix, normalize, normalWorld, positionWorld, smoothstep, texture, transformNormalToView, vec2, vec3 } from 'three/tsl'
import { arch, nearest, type Caves } from '../../site/caves'
import type { Ground } from '../ground'
import type { Layer } from '../stage'
import { layers } from './cliff'

/** Vertices across the arch, and across the floor. */
const ARCH = 40
const FLOOR = 24
/** Metres between rings along a cave, and rings that close its ends. */
const STEP = 0.8
const CAP = 9

const { sin: s, cos: c, abs, min, hypot, PI } = Math

/** How far ledges and hollows cut into the rock behind its even surface. Never negative, so that the surface is what one touches. */
function worn(x: number, y: number, z: number): number {
  const bed = y * 1.1 + 0.3 * s(x * 0.5) + 0.3 * s(z * 0.4)
  const ledge = (bed - Math.floor(bed)) ** 3
  const lumps = 0.5 + 0.25 * s(x * 1.9 + y * 1.3) * s(z * 1.7 - y) + 0.25 * s(x * 0.9 - z * 1.2 + y * 2.1)
  return 0.4 * ledge + 0.55 * lumps
}

/** Roofs, walls and floors, as one skin seen from inside. The mark is 1 on floors. */
export function skin(caves: Caves): BufferGeometry {
  const position: number[] = []
  const mark: number[] = []
  const index: number[] = []
  for (const line of caves.lines) {
    const end = line.at(-1)!
    const before = line.at(-2)!
    const rings: { x: number; z: number; dx: number; dz: number; half: number; past: number }[] = []
    const [start, next] = [line[0]!, line[1]!]
    const first = hypot(next.x - start.x, next.z - start.z)
    for (let k = CAP; k > 0; k--) rings.push({ x: start.x, z: start.z, dx: (next.x - start.x) / first, dz: (next.z - start.z) / first, half: start.half, past: -s((k / CAP) * PI * 0.5) })
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1]!
      const b = line[i]!
      const long = hypot(b.x - a.x, b.z - a.z)
      const n = Math.ceil(long / STEP)
      for (let k = 0; k < n; k++) {
        const t = k / n
        rings.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, dx: (b.x - a.x) / long, dz: (b.z - a.z) / long, half: a.half, past: 0 })
      }
    }
    const long = hypot(end.x - before.x, end.z - before.z)
    for (let k = 0; k <= CAP; k++) rings.push({ x: end.x, z: end.z, dx: (end.x - before.x) / long, dz: (end.z - before.z) / long, half: end.half, past: s((k / CAP) * PI * 0.5) })

    for (const [across, floor] of [[ARCH, false], [FLOOR, true]] as const) {
      const base = position.length / 3
      // Only the floor runs on into the sea.
      const drawn = floor ? rings : rings.slice(CAP)
      for (const r of drawn) {
        for (let k = 0; k <= across; k++) {
          const turn = (k / across) * PI
          const side = -Math.sign(c(turn)) * abs(c(turn)) ** 0.77 * Math.sqrt(1 - r.past ** 2)
          const q = hypot(side, r.past)
          // Steps out to where the wall, which is uneven, is as far away as it should be.
          let reach = r.half
          let x = r.x
          let z = r.z
          for (let n = 0; n < 5 && q > 0; n++) {
            x = r.x + (r.dx * r.past - r.dz * side) * reach
            z = r.z + (r.dz * r.past + r.dx * side) * reach
            reach *= q / Math.max(0.01, nearest(line, x, z).q)
          }
          const at = nearest(line, x, z)
          const land = caves.land.heightAt(x, z)
          if (floor && q > 0.99) {
            // Runs on behind the worn wall, so that no gap is left at its foot.
            const on = caves.deep ? 0.4 : 1
            x += (r.dx * r.past - r.dz * side) * on
            z += (r.dz * r.past + r.dx * side) * on
          }
          let y = floor ? min(land - 0.06, caves.bed(at, land)) : arch({ ...at, q: min(1, at.q) })
          if (!floor) {
            const deep = worn(x, y, z)
            const up = Math.max(0, 1 - q * q) ** 0.5
            x += ((r.dx * r.past - r.dz * side) / Math.max(q, 0.01)) * deep * q
            z += ((r.dz * r.past + r.dx * side) / Math.max(q, 0.01)) * deep * q
            y += deep * up - 0.3 * (1 - up) ** 8
            // So steep at its foot that the least error in its place would leave it hanging.
            if (k === 0 || k === across) y = at.floor - 0.3
          }
          position.push(x, y, z)
          mark.push(Number(floor))
        }
      }
      for (let j = 0; j < drawn.length - 1; j++) {
        for (let k = 0; k < across; k++) {
          const a = base + j * (across + 1) + k
          const b = a + across + 1
          index.push(a, b, a + 1, a + 1, b, b + 1)
        }
      }
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  geometry.setAttribute('mark', new BufferAttribute(new Float32Array(mark), 1))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

/** The inside of sea caves, which the height of the ground cannot show. */
export class CaveRock implements Layer {
  readonly object: Mesh

  constructor(ground: Ground, noise: Texture, stone: readonly [number, number, number] = [1, 1, 1]) {
    const map = new TextureLoader().load(`${import.meta.env.BASE_URL}ground/rock_face_03.webp`)
    map.colorSpace = SRGBColorSpace
    map.wrapS = map.wrapT = RepeatWrapping
    map.anisotropy = 4
    const material = new MeshLambertNodeMaterial({ side: DoubleSide })
    const p = positionWorld
    const mark = attribute('mark', 'float') as unknown as Node<'float'>
    const hollow = ground.hollow(p.xz).toVar()
    const land = ground.land(p.xz).toVar()
    // At the mouth it ends where the cliff does, and stands out a little as a lip so that no gap shows.
    const lip = smoothstep(2, 6, land).mul(1.6)
    material.maskNode = mix(land.add(lip).sub(p.y), (ground.site.caves!.deep ? land.sub(p.y).sub(0.3) : hollow.x.add(0.5)), mark).greaterThan(0) as never

    const facing = normalWorld.abs().pow(3).toVar()
    const weight = facing.div(facing.x.add(facing.y).add(facing.z)).toVar()
    const warp = texture(noise, p.xz.add(p.y).div(9)).ba.sub(0.5).mul(0.3)
    const side = (uv: Node<'vec2'>) => texture(map, uv.add(warp).div(3.7)).rgb
    const rock = side(p.zy).mul(weight.x).add(side(p.xz).mul(weight.y)).add(side(p.xy).mul(weight.z)).toVar()
    const broad = texture(noise, vec2(p.x.add(p.z).div(23), p.y.div(11))).toVar()
    const beds = layers(p, texture(noise, p.xz.div(77)) as unknown as Node<'vec4'>, noise, { beds: 1, shells: 0 })
    // Iron and algae stain the damp walls.
    const stain = mix(vec3(1), mix(vec3(1.15, 0.72, 0.62), vec3(0.7, 0.86, 0.66), smoothstep(0.42, 0.6, broad.a)), smoothstep(0.4, 0.7, broad.b).mul(0.5).mul(smoothstep(2, 14, hollow.x)))
    // Nothing grows on rock that the sun never reaches.
    const lit = ground.site.caves!.deep ? smoothstep(-3, -1, p.y) : float(1)
    const damp = smoothstep(1.3, 0.2, p.y.add(broad.b.mul(0.8))).mul(0.62).mul(lit).oneMinus()
    const weed = smoothstep(0.35, -0.25, p.y.add(broad.a.sub(0.5))).mul(0.6).mul(lit)
    material.colorNode = mix(rock.mul(vec3(1.1, 1.48, 1.96)).mul(vec3(...stone)).mul(beds.shade).mul(stain).mul(damp), rock.mul(vec3(0.42, 0.52, 0.3)), weed)
    // By the mouth the floor is the sand of the bay, washed in, which does not lie on steep rock.
    const sand = vec3(1.18, 1.06, 0.84).mul(rock.g.mul(1.1).add(0.2))
    material.colorNode = mix(material.colorNode as Node<'vec3'>, sand, mark.mul(smoothstep(20, 8, hollow.x)).mul(smoothstep(0.72, 0.9, normalWorld.y.abs())))
    const rough = rock.g.sub(0.2).mul(1.4)
    material.normalNode = transformNormalToView(normalize(normalWorld.add(vec3(rough, rough.mul(0.6), rough.negate()).mul(0.6).add(vec3(0, beds.ledge.mul(0.6), 0)))))
    this.object = new Mesh(skin(ground.site.caves!), material)
    this.object.receiveShadow = true
  }
}
