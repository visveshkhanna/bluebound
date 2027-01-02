import { CanvasTexture, CylinderGeometry, DoubleSide, Group, LatheGeometry, Mesh, MeshStandardNodeMaterial, PlaneGeometry, SRGBColorSpace, Vector2 } from 'three/webgpu'
import type { Frame, Layer } from './stage'

function sign(text: string, wide: boolean): Mesh {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = wide ? 256 : 128
  const g = c.getContext('2d')!
  g.fillStyle = wide ? '#f7f4ea' : '#ffd23e'
  if (wide) {
    g.beginPath()
    g.arc(128, 128, 126, 0, 7)
    g.fill()
    g.lineWidth = 16
    g.strokeStyle = '#e8480c'
    g.beginPath()
    g.arc(128, 128, 112, 0, 7)
    g.stroke()
  } else g.fillRect(0, 0, 256, 128)
  g.fillStyle = '#14252e'
  g.font = `600 ${wide ? 74 : 76}px system-ui, sans-serif`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(text, 128, c.height / 2 + 5, 200)
  const map = new CanvasTexture(c)
  map.colorSpace = SRGBColorSpace
  const material = new MeshStandardNodeMaterial({ map, roughness: 0.6, side: DoubleSide, alphaTest: 0.5, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.45 })
  return new Mesh(wide ? new PlaneGeometry(0.8, 0.8) : new PlaneGeometry(0.34, 0.17), material)
}

/** A float with a weighted line under it, a tag every few metres and a plate to turn at. */
export class DiveLine implements Layer {
  readonly object = new Group()
  private readonly rope = new Group()
  private readonly float: Mesh

  constructor(readonly at: { x: number; z: number }, depth: number, label: (metres: number) => string, private readonly water: (x: number, z: number) => number, private readonly level: () => number) {
    const plain = (color: number, roughness = 0.7) => new MeshStandardNodeMaterial({ color, roughness })
    this.float = new Mesh(new LatheGeometry([[0, -0.17], [0.22, -0.14], [0.31, 0], [0.22, 0.14], [0.06, 0.19], [0.04, 0.3], [0, 0.31]].map(([r, y]) => new Vector2(r, y)), 24), plain(0xff5608, 0.45))
    const long = depth + 1
    const line = new Mesh(new CylinderGeometry(0.014, 0.014, long, 6), plain(0xf3efe2))
    line.position.y = -long / 2
    const weight = new Mesh(new CylinderGeometry(0.11, 0.13, 0.3, 14), plain(0x23292d))
    weight.position.y = -long
    this.rope.add(line, weight)
    const step = depth > 12 ? 5 : depth > 5 ? 2.5 : 1
    for (let d = step; d < depth - 0.5; d += step) {
      const tag = sign(label(d), false)
      tag.position.set(0.19, -d, 0)
      this.rope.add(tag)
    }
    const plate = sign(label(depth), true)
    plate.position.set(0, -depth - 0.25, 0.03)
    this.rope.add(plate)
    this.object.add(this.rope, this.float)
    this.object.position.set(at.x, 0, at.z)
  }

  update({ time, camera }: Frame): void {
    const { x, z } = this.at
    this.object.position.y = this.level()
    this.object.rotation.y = Math.atan2(camera.position.x - x, camera.position.z - z)
    this.float.position.y = this.water(x, z) - this.level() + 0.02 * Math.sin(time * 2)
    this.float.rotation.z = 0.06 * Math.sin(time * 1.3)
  }

  dispose(): void {
    this.object.traverse((o) => {
      if (!(o instanceof Mesh)) return
      o.geometry.dispose()
      const m = o.material as MeshStandardNodeMaterial
      m.map?.dispose()
      m.dispose()
    })
  }
}
