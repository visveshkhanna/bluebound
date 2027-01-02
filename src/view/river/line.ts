import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, CylinderGeometry, DoubleSide, Group, InstancedMesh, Mesh, MeshLambertNodeMaterial, Object3D, PlaneGeometry, SRGBColorSpace, TubeGeometry, Vector3,
} from 'three/webgpu'
import type { CaveInfo, Caves } from '../../site/caves'
import type { Layer } from '../stage'

/** Metres from one arrow to the next. */
const GAP = 7
/** Height of the line over the floor, and how far it runs from the middle as a share of the width. */
const UP = 0.55
const ASIDE = 0.3

const { cos, sin, atan2, hypot, max, min } = Math
const at = new Object3D()

/** Yellow line with arrows to the way out, from open water to the end of each cave, the signs and the grates. */
export class CaveLines implements Layer {
  readonly object = new Group()

  constructor(caves: Caves, infos: readonly CaveInfo[]) {
    const gold = new MeshLambertNodeMaterial({ color: 0xf2c318, emissive: 0x2a1f00 })
    const white = new MeshLambertNodeMaterial({ color: 0xf4f4ee, side: DoubleSide, emissive: 0x181818 })
    const steel = new MeshLambertNodeMaterial({ color: 0x6d6a62 })
    const arrows: { x: number; y: number; z: number; yaw: number }[] = []
    const pegs: { x: number; y: number; z: number }[] = []
    caves.lines.forEach((line, n) => {
      const total = line.at(-1)!.along
      const points: Vector3[] = []
      const place = (along: number) => {
        const p = caves.spot(n, along), q = caves.spot(n, min(total, along + 0.5)), o = caves.spot(n, max(0, along - 0.5))
        const long = hypot(q.x - o.x, q.z - o.z) || 1
        const dx = (q.x - o.x) / long, dz = (q.z - o.z) / long
        return { x: p.x - dz * p.half * ASIDE, y: p.floor + min(UP, 0.4 * (p.roof - p.floor)), z: p.z + dx * p.half * ASIDE, yaw: atan2(dx, dz), floor: p.floor }
      }
      for (let along = 1; along < total - 0.5; along += 1.5) {
        const p = place(along)
        // Hangs a little between the rocks it is tied to.
        points.push(new Vector3(p.x, p.y - 0.06 * sin(along * 0.9) ** 2, p.z))
      }
      this.object.add(new Mesh(new TubeGeometry(new CatmullRomCurve3(points), points.length * 3, 0.011, 5), gold))
      for (let along = caves.mouths[n]! + 2; along < total - 1; along += GAP) arrows.push(place(along))
      for (let along = 1; along < total; along += 4.5) {
        const p = place(along)
        pegs.push({ x: p.x, y: p.floor + 0.05, z: p.z })
      }
      const sign = caves.signs[n]
      if (sign !== undefined) this.sign(caves, n, sign, steel)
      if (infos[n]!.grate) this.grate(caves, n, total, steel)
    })
    const arrow = new BufferGeometry()
    // A flat arrowhead that points along −z.
    arrow.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, -0.1, -0.055, 0.045, 0.05, 0.055, -0.045, 0.05, 0, 0, 0.02]), 3))
    arrow.setAttribute('normal', new BufferAttribute(new Float32Array(12).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
    arrow.setIndex([0, 1, 3, 0, 3, 2])
    const heads = new InstancedMesh(arrow, white, arrows.length)
    arrows.forEach((a, i) => {
      at.position.set(a.x, a.y, a.z)
      at.rotation.set(0, a.yaw, 0)
      at.scale.setScalar(1.3)
      at.updateMatrix()
      heads.setMatrixAt(i, at.matrix)
    })
    const posts = new InstancedMesh(new CylinderGeometry(0.02, 0.05, UP, 6), steel, pegs.length)
    pegs.forEach((p, i) => {
      at.position.set(p.x, p.y + UP / 2 - 0.05, p.z)
      at.rotation.set(0.1 * sin(i * 2.1), 0, 0.1 * cos(i * 1.7))
      at.scale.setScalar(1)
      at.updateMatrix()
      posts.setMatrixAt(i, at.matrix)
    })
    this.object.add(heads, posts)
  }

  private sign(caves: Caves, n: number, along: number, steel: MeshLambertNodeMaterial): void {
    const p = caves.spot(n, along), o = caves.spot(n, along - 1)
    const long = hypot(p.x - o.x, p.z - o.z) || 1
    const dx = (p.x - o.x) / long, dz = (p.z - o.z) / long
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 384
    const pen = canvas.getContext('2d')!
    pen.fillStyle = '#f5f2e8'
    pen.fillRect(0, 0, 512, 384)
    pen.fillStyle = '#b3261e'
    pen.fillRect(0, 0, 512, 104)
    pen.textAlign = 'center'
    pen.fillStyle = '#fff'
    pen.font = '700 82px system-ui, sans-serif'
    pen.fillText('STOP', 256, 82)
    pen.fillStyle = '#222'
    pen.font = '600 33px system-ui, sans-serif'
    const lines = ['Go no farther without', 'cave training,', 'a line to open water', 'and three lights.', 'Nothing in here', 'is worth it.']
    lines.forEach((t, i) => pen.fillText(t, 256, 152 + i * 42))
    const map = new CanvasTexture(canvas)
    map.colorSpace = SRGBColorSpace
    map.anisotropy = 4
    const board = new Group()
    const face = new Mesh(new PlaneGeometry(0.9, 0.675), new MeshLambertNodeMaterial({ map, emissiveMap: map, emissive: 0x151515 }))
    const back = new Mesh(new BoxGeometry(0.94, 0.715, 0.02), steel)
    back.position.z = -0.015
    const post = new Mesh(new CylinderGeometry(0.025, 0.025, 1.3, 8), steel)
    post.position.set(0, -0.65, -0.03)
    board.add(face, back, post)
    // Stands on the other side of the way from the line, and faces whoever comes in.
    board.position.set(p.x + dz * p.half * 0.34, p.floor + 1.15, p.z - dx * p.half * 0.34)
    board.rotation.y = atan2(-dx, -dz)
    this.object.add(board)
  }

  private grate(caves: Caves, n: number, total: number, steel: MeshLambertNodeMaterial): void {
    const p = caves.spot(n, total - 1.2), o = caves.spot(n, total - 2.2)
    const turn = atan2(p.x - o.x, p.z - o.z)
    const tall = p.roof - p.floor + 0.8
    const wide = p.half * 2 + 0.6
    const bars = Math.ceil(wide / 0.28), rails = Math.ceil(tall / 0.7)
    const mesh = new InstancedMesh(new CylinderGeometry(0.018, 0.018, 1, 6), steel, bars + rails)
    for (let i = 0; i < bars + rails; i++) {
      const up = i < bars
      const off = up ? (i + 0.5) / bars - 0.5 : 0
      at.position.set(p.x + cos(turn) * off * wide, up ? p.floor + tall / 2 - 0.3 : p.floor + (i - bars + 0.5) * (tall / rails) - 0.3, p.z - sin(turn) * off * wide)
      at.rotation.set(0, turn, up ? 0 : Math.PI / 2, 'YXZ')
      at.scale.set(1, up ? tall : wide, 1)
      at.updateMatrix()
      mesh.setMatrixAt(i, at.matrix)
    }
    this.object.add(mesh)
  }
}
