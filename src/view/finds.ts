import { BoxGeometry, BufferAttribute, type BufferGeometry, Color, CylinderGeometry, Mesh, MeshStandardNodeMaterial, SphereGeometry, TorusGeometry } from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const material = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.46 })
const cache = new Map<string, BufferGeometry>()

export function beachObject(name: string) {
  let geometry = cache.get(name)
  if (!geometry) {
    geometry = shape(name)
    cache.set(name, geometry)
  }
  return new Mesh(geometry, material)
}

function shape(name: string) {
  const parts: BufferGeometry[] = []
  const add = (g: BufferGeometry, color: string, x = 0, y = 0, z = 0) => {
    const n = g.getAttribute('position').count
    const rgb = new Color(color)
    const colors = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) rgb.toArray(colors, i * 3)
    g.setAttribute('color', new BufferAttribute(colors, 3))
    parts.push(g.translate(x, y, z))
    return g
  }
  const round = (r: number, height: number, y: number, color: string, top = r) =>
    add(new CylinderGeometry(top, r, height, 18), color, 0, y)
  const loop = (r: number, tube: number) => new TorusGeometry(r, tube, 5, 24)
  const oval = (x: number, y: number, z: number) => new SphereGeometry(1, 12, 8).scale(x, y, z)
  const silver = '#d7dcdf', dark = '#232933', gold = '#ffbd40', blue = '#1276a2'
  switch (name) {
    case 'Net':
      for (let i = 0; i <= 40; i++) add(new CylinderGeometry(0.004, 0.004, 0.42, 4), '#557464', 0, -0.19, i / 40 - 0.5)
      for (let i = 0; i <= 4; i++) add(new CylinderGeometry(0.005, 0.005, 1, 4).rotateX(1.57), '#557464', 0, -0.1 * i)
      break
    case 'Buoy':
      add(oval(0.115, 0.15, 0.115), '#ff631d')
      round(0.118, 0.034, 0, silver)
      break
    case 'Bin':
      round(0.25, 0.83, 0.4, blue, 0.32)
      round(0.34, 0.085, 0.81, dark)
      round(0.278, 0.01, 0.856, '#10131a')
      round(0.314, 0.05, 0.7, silver)
      for (let i = 0; i < 16; i++) {
        const a = i * Math.PI / 8
        add(new CylinderGeometry(0.009, 0.009, 0.62, 5).rotateX(0.08).rotateY(a), '#195c81', 0.28 * Math.sin(a), 0.34, 0.28 * Math.cos(a))
      }
      break
    case 'Bottle':
    case 'Old bottle': {
      const old = name === 'Old bottle'
      const body = old ? '#45603a' : '#99d4df'
      round(0.048, 0.19, -0.023, body)
      round(0.048, 0.044, 0.094, body, 0.021)
      round(0.02, 0.044, 0.135, body)
      round(0.024, 0.02, 0.158, old ? body : blue)
      if (!old) {
        round(0.049, 0.08, -0.01, blue)
        round(0.05, 0.025, 0, '#fbf5da')
        for (let i = 0; i < 4; i++) round(0.049, 0.006, -0.065 - i * 0.014, body)
      }
      break
    }
    case 'Can':
      round(0.038, 0.134, 0, '#d64129')
      round(0.039, 0.023, -0.015, '#f1cf83')
      for (const sign of [-1, 1]) round(0.036, 0.009, 0.07 * sign, silver)
      add(loop(0.008, 0.002).rotateX(1.57), dark, 0, 0.075, 0.01)
      break
    case 'Mask':
      add(loop(0.106, 0.01).scale(1, 1, 0.55).rotateX(1.57), dark, 0, 0.05)
      for (const side of [-1, 1]) {
        add(loop(0.05, 0.012).rotateX(1.57).scale(1, 1, 0.77), '#f57c2f', side * 0.053)
        add(oval(0.047, 0.008, 0.035), '#326878', side * 0.053)
      }
      break
    case 'Bag':
      for (let i = 0; i < 8; i++) add(oval(0.034, 0.022, 0.15).rotateY(0.1 * Math.sin(i)), i % 2 ? '#eae4cd' : '#c4ccc1', i * 0.03 - 0.1, 0.01 * Math.sin(i))
      for (const side of [-1, 1]) add(loop(0.05, 0.012).rotateX(1.57), '#dddccf', side * 0.074, 0, 0.154)
      break
    case 'Line':
    case 'Snag':
      for (let i = 0; i < 5; i++) add(loop(0.14 + i * 0.013, 0.004).rotateX(1.5 - i * 0.08).rotateY(i), '#909f72', i * 0.025)
      add(oval(0.028, 0.042, 0.028), '#fd6126', -0.15)
      break
    case 'Gold ring':
      add(loop(0.024, 0.005).rotateX(1.38), gold)
      add(oval(0.007, 0.007, 0.007), silver, 0, 0.009, 0.022)
      break
    case 'Coin':
      round(0.021, 0.004, 0, gold)
      round(0.016, 0.005, 0, '#c28d32')
      break
    case 'Sea glass':
      add(oval(0.041, 0.017, 0.029), '#35b599')
      break
    case 'Empty shell':
      for (let i = -5; i <= 5; i++) add(oval(0.012, 0.015, 0.054).translate(0, 0, 0.04).rotateY(i * 0.18), i % 2 ? '#f1c698' : '#fdf1d7')
      break
    case 'Living coral':
      for (let i = 0; i < 12; i++) add(oval(0.028, 0.14, 0.026).translate(0, 0.09, 0).rotateZ(i * 0.1).rotateY(i * 2.4), i % 2 ? '#df9e76' : '#debc92')
      break
    case 'Recorder':
      add(new BoxGeometry(0.077, 0.156, 0.046), dark)
      add(new BoxGeometry(0.057, 0.05, 0.049), '#70b7ad', 0, 0.04)
      add(oval(0.014, 0.014, 0.008), '#ef5334', 0, -0.016, 0.024)
      round(0.024, 0.047, 0.099, silver)
      for (let i = 0; i < 5; i++) round(0.025, 0.003, 0.085 + i * 0.008, dark)
      break
    case 'Mesh bag':
      for (let i = 0; i < 14; i++) {
        add(loop(0.118, 0.003).rotateX(1.57), dark, 0, -0.021 * i)
        add(loop(0.118, 0.0025).scale(1, 1.26, 1).rotateY(i * 0.225), dark, 0, -0.14)
      }
      add(loop(0.12, 0.009).rotateX(1.57), gold)
      add(new CylinderGeometry(0.04, 0.04, 0.21, 12).rotateZ(0.4), blue, 0, -0.14)
      break
    default: throw new Error(name)
  }
  return mergeGeometries(parts)
}
