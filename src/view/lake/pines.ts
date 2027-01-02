import {
  BufferGeometry, Color, CylinderGeometry, DoubleSide, Euler, Group, InstancedMesh, Matrix4, MeshLambertNodeMaterial, Object3D, PlaneGeometry,
  Quaternion, RepeatWrapping, SRGBColorSpace, TextureLoader, Vector3, type Node,
} from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { diffuseColor, materialColor, positionGeometry, positionLocal, sin, uniform, vec3 } from 'three/tsl'
import type { Ground } from '../ground'
import { randomAt } from '../reef/reef'
import { Scatter } from '../scatter'
import { STILL } from '../shadows'
import type { Frame, Layer, Quality } from '../stage'
import type { Pines as Info } from '../../site/site'

/** Trees of different build. */
const KINDS = 3
const TIERS = 15
/** Metres within which a tree is drawn bough by bough. */
const FULL: Record<Quality, number> = { low: 45, medium: 80, high: 120 }
/** Most whole trees of each kind. */
const ROOM = 220
/** Metres the eye goes before near and far trees are told apart again. */
const STEP = 5
const root = `${import.meta.env.BASE_URL}ground/`

interface Tree {
  x: number
  y: number
  z: number
  /** Metres. */
  tall: number
  turn: number
  shade: number
}

function picture(name: string) {
  const map = new TextureLoader().load(`${root}${name}.webp`)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 4
  return map
}

/** A tree one metre tall: its trunk, and its boughs as two sheets each. */
function build(kind: number): { trunk: BufferGeometry; boughs: BufferGeometry } {
  const rand = randomAt(61 + kind, 907)
  const trunk = new CylinderGeometry(0.0035, 0.0165, 1, 9, 5, true).translate(0, 0.5, 0)
  const wide = trunk.getAttribute('position')
  for (let i = 0; i < wide.count; i++) {
    // The foot spreads into the roots.
    const flare = 1 + 0.55 * Math.max(0, 1 - wide.getY(i) / 0.05) ** 2
    wide.setX(i, wide.getX(i) * flare)
    wide.setZ(i, wide.getZ(i) * flare)
  }
  const bark = trunk.getAttribute('uv')
  for (let i = 0; i < bark.count; i++) bark.setXY(i, bark.getX(i) * 2, bark.getY(i) * 17)
  const parts: BufferGeometry[] = []
  const bare = 0.2 + 0.07 * kind
  const matrix = new Matrix4()
  const q = new Quaternion()
  const n = new Vector3()
  for (let tier = 0; tier < TIERS; tier++) {
    const t = bare + (1 - bare) * (tier / (TIERS - 0.3)) ** 0.9
    const around = tier < 3 ? 3 : 4
    const start = rand() * 6.28
    for (let k = 0; k < around; k++) {
      const long = (0.155 * (1 - ((t - bare) / (1 - bare)) ** 1.8) + 0.03) * (0.68 + rand() * 0.5)
      const yaw = start + (k / around) * 6.28 + (rand() - 0.5) * 0.7
      // Low boughs hang, high ones reach up.
      const rise = -0.3 + 1.05 * ((t - bare) / (1 - bare)) + (rand() - 0.5) * 0.3
      for (const roll of [0.35, -1.05]) {
        const sheet = new PlaneGeometry(1, 1, 2, 2).translate(0, 0.5, 0)
        const p = sheet.getAttribute('position')
        for (let i = 0; i < p.count; i++) {
          const y = p.getY(i)
          p.setZ(i, 0.34 * Math.abs(p.getX(i)) * y + 0.16 * y * y)
        }
        q.setFromEuler(new Euler(Math.PI / 2 - rise, 0, 0))
        matrix.compose(new Vector3(0, t + (rand() - 0.5) * 0.02, 0), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw).multiply(q).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), roll)), new Vector3(long * 0.92, long * 1.12, long * 0.92))
        sheet.applyMatrix4(matrix)
        // Lit as a round crown and not as flat sheets, which would flicker between light and dark.
        const normal = sheet.getAttribute('normal')
        for (let i = 0; i < p.count; i++) {
          n.set(p.getX(i), (p.getY(i) - t) * 2.5 + 0.055, p.getZ(i)).normalize()
          normal.setXYZ(i, n.x, n.y, n.z)
        }
        parts.push(sheet)
      }
    }
  }
  return { trunk, boughs: mergeGeometries(parts) }
}

/** Two crossed pictures of a whole tree, one metre tall. */
function outline(kind: number): BufferGeometry {
  const sheets = [0, Math.PI / 2].map((a) => {
    const g = new PlaneGeometry(0.5, 1).translate(0, 0.5, 0)
    const at = g.getAttribute('uv')
    for (let i = 0; i < at.count; i++) at.setX(i, (at.getX(i) + kind) / 2)
    const normal = g.getAttribute('normal')
    for (let i = 0; i < normal.count; i++) {
      const n = new Vector3(g.getAttribute('position').getX(i) * 1.6, 0.55, 0.6).normalize()
      normal.setXYZ(i, n.x, n.y, n.z)
    }
    return g.rotateY(a)
  })
  return mergeGeometries(sheets)
}

/** A forest of Jeffrey pines. Near ones have every bough, those further off are pictures, and across the lake it is whole stands. */
export class Pines implements Layer {
  readonly object = new Group()
  private readonly wind = uniform(0)
  private readonly trees: Tree[] = []
  private readonly whole: { trunk: InstancedMesh; boughs: InstancedMesh }[]
  private readonly flat: InstancedMesh[]
  private readonly afar = new Scatter(1200, 0)
  private readonly seen = new Vector3(Infinity, 0, 0)
  private reach = FULL.high

  constructor(ground: Ground, info: Info, light: Node<'vec3'>, fallback = false) {
    const sway = sin(this.wind.mul(1.1).add(positionLocal.x.mul(0.21)).add(positionLocal.z.mul(0.17)))
    const foliage = (name: string, near: boolean) => {
      const m = new MeshLambertNodeMaterial({ map: picture(name), side: DoubleSide, alphaTest: near ? 0.34 : 0.42, alphaToCoverage: true })
      if (near) {
        const out = positionGeometry.xz.length().mul(5)
        const shiver = sin(this.wind.mul(2.7).add(positionGeometry.x.mul(40)).add(positionLocal.z)).mul(out).mul(0.05)
        m.positionNode = positionLocal.add(vec3(sway.mul(positionGeometry.y.pow(2)).mul(0.16).add(shiver), shiver.mul(0.5), sway.mul(positionGeometry.y.pow(2)).mul(0.07)))
      }
      // Greener than the dry twigs that were scanned.
      m.colorNode = materialColor.mul(vec3(0.66, 0.84, 0.98))
      m.emissiveNode = diffuseColor.rgb.mul(light).mul(near ? vec3(0.34, 0.4, 0.24) : vec3(0.26, 0.31, 0.2))
      return m
    }
    const barkMap = picture('pine_bark')
    barkMap.wrapS = barkMap.wrapT = RepeatWrapping
    const bark = new MeshLambertNodeMaterial({ map: barkMap })
    const boughs = foliage('pine_bough', true)
    const pictures = foliage('pine_far', false)
    this.plant(ground, info)
    const add = (g: BufferGeometry, m: MeshLambertNodeMaterial, room: number, shadow: boolean) => {
      const mesh = new InstancedMesh(g, m, room)
      mesh.count = 0
      mesh.castShadow = shadow
      mesh.receiveShadow = true
      mesh.frustumCulled = false
      mesh.setColorAt(0, new Color(1, 1, 1))
      this.object.add(mesh)
      return mesh
    }
    this.whole = Array.from({ length: KINDS }, (_, kind) => {
      const { trunk, boughs: crown } = build(kind)
      return { trunk: add(trunk, bark, ROOM, true), boughs: add(crown, boughs, ROOM, !fallback) }
    })
    this.flat = [0, 1].map((kind) => add(outline(kind), pictures, this.trees.length, true))
    this.object.add(this.distant(ground, info, pictures))
  }

  private plant(ground: Ground, { from, to, steep, near, spacing, clear }: Info): void {
    const rand = randomAt(3907, 41)
    const site = ground.site
    for (let z = near.north; z < near.south; z += spacing) {
      for (let x = near.west; x < near.east; x += spacing) {
        const X = x + rand() * spacing, Z = z + rand() * spacing
        const keep = rand(), size = rand(), turn = rand(), shade = rand()
        const y = site.heightAt(X, Z)
        if (y < from || y > to || clear.some((c) => X > c.west && X < c.east && Z > c.north && Z < c.south)) continue
        const slope = Math.hypot(site.heightAt(X + 2, Z) - site.heightAt(X - 2, Z), site.heightAt(X, Z + 2) - site.heightAt(X, Z - 2)) / 4
        // Few stand on the sand, and none in the road, which is smoother than any forest floor.
        if (slope > steep || keep > 0.25 + (y - from) * 0.16 || (ground.brokenAt(X, Z) < 0.012 && y > 4)) continue
        const tall = (13 + 24 * size ** 0.8) * (slope > 0.3 ? 0.8 : 1)
        this.trees.push({ x: X, y: y - 0.25, z: Z, tall, turn: turn * 6.28, shade: 0.72 + 0.5 * shade })
        ground.shade(X, Z, tall * 0.17)
      }
    }
  }

  /** The forest on the slopes far off, in stands of a few trees to a picture. */
  private distant(ground: Ground, { from, near, slopes: [inner, outer] }: Info, material: MeshLambertNodeMaterial): Group {
    const rand = randomAt(19, 7753)
    const group = new Group()
    const places: [number, number, number, number][][] = [[], []]
    const { x: west, z: north, width, height, cell } = ground.extent
    const east = west + (width - 2) * cell, south = north + (height - 2) * cell
    for (const [gap, least, most, size] of [[13, 0, inner, 1], [27, inner, outer, 2.1]] as const) {
      for (let z = Math.max(north, -most); z < Math.min(south, most); z += gap) {
        for (let x = Math.max(west, -most); x < Math.min(east, most); x += gap) {
          const X = x + rand() * gap, Z = z + rand() * gap
          const keep = rand(), tall = (19 + 15 * rand()) * size
          const away = Math.hypot(X, Z)
          if (away < least || away > most) continue
          if (X > near.west && X < near.east && Z > near.north && Z < near.south) continue
          const y = ground.site.heightAt(X, Z)
          if (y < from + 1 || keep > 0.86 - Math.max(0, y - 420) / 900) continue
          places[Math.floor(rand() * 2)]!.push([X, y - 1, Z, tall])
        }
      }
    }
    const at = new Object3D()
    const tint = new Color()
    places.forEach((list, kind) => {
      const mesh = new InstancedMesh(outline(kind), material, list.length)
      list.forEach(([x, y, z, tall], i) => {
        at.position.set(x, y, z)
        at.rotation.y = rand() * 3.14
        // A stand is wider than one tree, and no taller.
        const big = tall > 36
        at.scale.set(big ? tall * 1.3 : tall, big ? tall * 0.55 : tall, big ? tall * 1.3 : tall)
        at.updateMatrix()
        mesh.setMatrixAt(i, at.matrix)
        mesh.setColorAt(i, tint.setScalar(0.66 + rand() * 0.5))
      })
      mesh.castShadow = false
      this.afar.add(group, mesh)
    })
    return group
  }

  setQuality(_: Quality, distance: Quality): void {
    this.reach = FULL[distance]
    this.seen.x = Infinity
  }

  update({ time, camera: { position: eye } }: Frame): void {
    this.wind.value = time % 1000
    this.afar.face(eye)
    if (eye.distanceToSquared(this.seen) < STEP * STEP) return
    this.seen.copy(eye)
    const meshes = [...this.whole.flatMap((w) => [w.trunk, w.boughs]), ...this.flat]
    for (const mesh of meshes) mesh.count = 0
    for (let n = 0; n < this.trees.length; n++) {
      const t = this.trees[n]!
      put.position.set(t.x, t.y, t.z)
      put.rotation.y = t.turn
      put.scale.setScalar(t.tall)
      put.updateMatrix()
      const kind = n % KINDS
      const { trunk, boughs } = this.whole[kind]!
      tone.setScalar(t.shade)
      if (Math.hypot(t.x - eye.x, t.z - eye.z, Math.max(0, eye.y - t.y - t.tall)) < this.reach && trunk.count < ROOM) {
        for (const mesh of [trunk, boughs]) {
          mesh.setMatrixAt(mesh.count, put.matrix)
          mesh.setColorAt(mesh.count++, mesh === trunk ? white : tone)
        }
      } else {
        const mesh = this.flat[n % 2]!
        mesh.setMatrixAt(mesh.count, put.matrix)
        mesh.setColorAt(mesh.count++, tone)
      }
    }
    for (const mesh of meshes) {
      mesh.layers.set(STILL)
      mesh.visible = mesh.count > 0
      mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true
    }
  }
}
const put = new Object3D()
const tone = new Color()
const white = new Color(1, 1, 1)
