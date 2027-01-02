import { DataTexture, RepeatWrapping, LinearFilter, PlaneGeometry, MeshBasicNodeMaterial, BoxGeometry, BufferAttribute, type BufferGeometry, Color, CylinderGeometry, Mesh, MeshStandardNodeMaterial, SphereGeometry, TorusGeometry } from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Chance } from '../people/chance'

function grain(growth: boolean) {
  const data = new Uint8Array(128 * 128 * 4)
  const random = new Chance(352)
  for (let i = 0; i < data.length; i += 4) {
    const x = (i / 4) % 128, y = Math.floor(i / 512)
    const stain = Math.sin(x * 0.147 + Math.cos(y * 0.245)) * Math.cos(y * 0.196 + x * 0.098)
    const dirt = random.next() + stain * 0.12
    const c = random.between(172, 255)
    const sand = growth ? [91, 107, 62] : [209, 182, 139]
    data.set(dirt < (growth ? 0.29 : 0.08) ? [...sand, 255] : [c, c, c, 255], i)
  }
  const texture = new DataTexture(data, 128, 128)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.magFilter = LinearFilter
  texture.repeat.set(3, 1.5)
  texture.needsUpdate = true
  return texture
}

const material = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.86, map: grain(false) })
const patina = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.78, map: grain(true) })
const plastic = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.33, transparent: true, map: material.map })
const glass = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.22, transparent: true, map: patina.map })
const metal = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.24, metalness: 0.48 })
const shade = new Uint8Array(32 * 32 * 4)
for (let i = 0; i < 1024; i++) {
  const r = Math.hypot(i % 32 - 15.5, Math.floor(i / 32) - 15.5) / 16
  shade.set([53, 34, 18, 145 * Math.max(0, 1 - r * r) ** 2], i * 4)
}
const mask = new DataTexture(shade, 32, 32)
mask.needsUpdate = true
const shadow = new MeshBasicNodeMaterial({ map: mask, transparent: true, depthWrite: false })
const plane = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2)

export function footprint(name: string) {
  const oval = new Mesh(plane, shadow)
  const size = name === 'Bin' ? 0.77 : name === 'Bag' || name === 'Mask' ? 0.39 : name === 'Line' ? 0.45 : 0.15
  oval.scale.set(size, 1, name.includes('ottle') ? 0.36 : size)
  return oval
}

const cache = new Map<string, BufferGeometry>()

export function beachObject(name: string, submerged = false) {
  let geometry = cache.get(name)
  if (!geometry) {
    geometry = shape(name)
    cache.set(name, geometry)
  }
  const translucent = ['Bag', 'Bottle', 'Old bottle', 'Sea glass', 'Mask'].includes(name)
  const finish = name === 'Gold ring' || name === 'Coin' ? metal : translucent ? (submerged ? glass : plastic) : submerged ? patina : material
  return new Mesh(geometry, finish)
}

function shape(name: string) {
  const parts: BufferGeometry[] = []
  const add = (g: BufferGeometry, color: string, x = 0, y = 0, z = 0) => {
    const n = g.getAttribute('position').count
    const rgb = new Color(color)
    const colors = new Float32Array(n * 4)
    const random = new Chance(n)
    const p = g.getAttribute('position')
    const clear = ['#cbd4cd', '#45603a', '#326878', '#35b599'].includes(color)
    const base = name === 'Bag' ? 0.62 : clear ? 0.48 : 1
    const rust = new Color('#84472b')
    const dust = new Color('#d4b992')
    const tint = new Color()
    for (let i = 0; i < n; i++) {
      const v = random.next()
      tint.copy(rgb).multiplyScalar(0.82 + v * 0.25)
      if (v < 0.09 && name === 'Can') tint.lerp(rust, 0.7)
      else if (v < 0.16 && (clear || name === 'Bin')) tint.lerp(dust, 0.47)
      tint.toArray(colors, i * 4)
      colors[i * 4 + 3] = v < 0.14 ? 1 : base
      if (name === 'Bag' || name === 'Can' || color === '#cbd4cd') {
        const a = p.getX(i), b = p.getY(i), c = p.getZ(i)
        const crease = Math.sin(75 * a + 19 * b) * Math.sin(94 * c + 37 * b)
        if (name === 'Bag') p.setXYZ(i, a + 0.012 * Math.sin(26 * c), b + 0.018 * crease, c)
        else p.setX(i, a * (1 + 0.13 * crease))
      }
    }
    g.setAttribute('color', new BufferAttribute(colors, 4))
    parts.push(g.translate(x, y, z))
    return g
  }
  const round = (r: number, height: number, y: number, color: string, top = r) =>
    add(new CylinderGeometry(top, r, height, 18), color, 0, y)
  const loop = (r: number, tube: number) => new TorusGeometry(r, tube, 5, 24)
  const oval = (x: number, y: number, z: number) => new SphereGeometry(1, 12, 8).scale(x, y, z)
  const silver = '#d7dcdf', dark = '#232933', gold = '#ffbd40', blue = '#3d6272'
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
        add(new CylinderGeometry(0.009, 0.009, 0.62, 5).rotateX(0.08).rotateY(a), '#38505a', 0.28 * Math.sin(a), 0.34, 0.28 * Math.cos(a))
      }
      break
    case 'Bottle':
    case 'Old bottle': {
      const old = name === 'Old bottle'
      const body = old ? '#45603a' : '#cbd4cd'
      round(0.048, 0.19, -0.023, body)
      round(0.048, 0.044, 0.094, body, 0.021)
      round(0.02, 0.044, 0.135, body)
      round(0.024, 0.02, 0.158, old ? body : '#aa3530')
      if (!old) {
        round(0.049, 0.044, -0.01, '#7b978f')
        round(0.05, 0.007, 0, '#e5dfd1')
        for (let i = 0; i < 4; i++) round(0.049, 0.006, -0.065 - i * 0.014, body)
      }
      break
    }
    case 'Can':
      round(0.038, 0.134, 0, '#a03a29')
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
  const result = mergeGeometries(parts)
  if (name === 'Bin') result.scale(0.74, 0.78, 0.74)
  if (name === 'Bottle') result.scale(0.7, 0.74, 0.7)
  if (name === 'Can') result.scale(0.87, 0.83, 0.87)
  if (name === 'Gold ring' || name === 'Coin') result.scale(0.53, 0.53, 0.53)
  return result
}
