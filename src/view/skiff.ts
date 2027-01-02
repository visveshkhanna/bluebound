import {
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  MeshBasicNodeMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardNodeMaterial,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
} from 'three/webgpu'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Boat } from '../sim/boat'

const ivory = 0xeeeadd,
  navy = 0x123649,
  rubber = 0x20272a,
  chrome = 0xb6c1c5
const teal = 0x107982,
  cushion = 0xccbba0
type XYZ = [number, number, number]

/** An open motor boat. `soft` makes it the kind that ships carry, with tubes of rubber for its sides. */
export function skiff(ground: (x: number, z: number) => number, soft = false) {
  const root = new Group()
  const parts: BufferGeometry[][] = [[], [], []]
  function add(geometry: BufferGeometry, colour: number, finish = 0) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry
    g.deleteAttribute('uv')
    const rgb = new Color(colour)
    const count = g.getAttribute('position').count
    const colours = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) rgb.toArray(colours, i * 3)
    g.setAttribute('color', new Float32BufferAttribute(colours, 3))
    parts[finish]!.push(g)
  }
  function box(colour: number, centre: XYZ, size: XYZ, radius = 0.018, tilt = 0, finish = 0) {
    add(new RoundedBoxGeometry(...size, 2, radius).rotateX(tilt).translate(...centre), colour, finish)
  }
  function rod(a: XYZ, b: XYZ, radius = 0.019, colour = chrome) {
    const start = new Vector3(...a),
      end = new Vector3(...b)
    const axis = end.clone().sub(start)
    const g = new CylinderGeometry(radius, radius, axis.length(), 10)
    g.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), axis.normalize()))
    add(g.translate(...start.lerp(end, 0.5).toArray()), colour, colour === chrome ? 1 : 0)
  }
  // Station, half beam, sheer. The chine rises into the stem.
  const stations: XYZ[] = [
    [-2.86, 0.025, 0.32],
    [-2.64, 0.42, 0.21],
    [-2.26, 0.76, 0.12],
    [-1.78, 0.97, 0.06],
    [-1.1, 1.07, 0.02],
    [0, 1.09, 0],
    [1.6, 1.05, 0],
    [2.43, 0.99, 0],
  ]
  const profile: XYZ[] = [
    [0, -0.19, navy],
    [0.81, -0.09, navy],
    [0.85, -0.08, teal],
    [0.95, 0.39, teal],
    [0.96, 0.41, ivory],
    [0.971, 0.45, teal],
    [0.995, 0.56, teal],
    [1.015, 0.57, rubber],
    [1.015, 0.62, rubber],
    [1, 0.635, ivory],
    [1, 0.68, ivory],
    [0.87, 0.68, ivory],
    [0.86, 0.34, 0xdddacf],
    [0, 0.34, ivory],
  ]
  /** One side of an inflatable, which curves up and in to meet the other at the bow. */
  function tube(side: number) {
    const path = new CatmullRomCurve3([
      [0.86, 0.38, 2.95], [0.88, 0.36, 2], [0.9, 0.36, 0.6], [0.88, 0.38, -0.9], [0.74, 0.46, -1.9], [0.44, 0.57, -2.55], [0, 0.64, -2.86],
    ].map(([x, y, z]) => new Vector3(side * x!, y, z)))
    add(new TubeGeometry(path, 40, 0.265, 16), 0x3c4246, 2)
    add(new SphereGeometry(0.265, 14, 10).scale(1, 1, 1.5).translate(side * 0.86, 0.38, 2.95), 0x3c4246, 2)
    add(new TubeGeometry(new CatmullRomCurve3(path.points.map((p) => p.clone().add(new Vector3(side * 0.262, -0.03, p.z < -2.4 ? -0.24 : 0)))), 40, 0.03, 6), rubber, 2)
    for (const t of [0.14, 0.32, 0.5, 0.66]) {
      const p = path.getPointAt(t)
      add(new CylinderGeometry(0.272, 0.272, 0.07, 18, 1, true).rotateX(Math.PI / 2).translate(p.x, p.y, p.z), 0xb7bcbd, 2)
    }
    // A line to hold, tied every half metre.
    for (let i = 0; i < 12; i++) {
      const a = path.getPointAt(0.12 + i * 0.055), b = path.getPointAt(0.12 + (i + 1) * 0.055)
      const low = a.clone().lerp(b, 0.5)
      rod([a.x + side * 0.14, a.y + 0.235, a.z], [low.x + side * 0.19, low.y + 0.19, low.z], 0.009, 0xe6e2d2)
      rod([low.x + side * 0.19, low.y + 0.19, low.z], [b.x + side * 0.14, b.y + 0.235, b.z], 0.009, 0xe6e2d2)
    }
    const keel = new BufferGeometry()
    keel.setAttribute('position', new Float32BufferAttribute([
      0, -0.19, 2.5, side * 0.85, 0.16, 2.5, side * 0.85, 0.16, -1.2, 0, -0.19, 2.5, side * 0.85, 0.16, -1.2, 0, -0.19, -1.4,
      0, -0.19, -1.4, side * 0.85, 0.16, -1.2, 0, 0.42, -2.7,
      0, 0.335, 2.5, side * 0.85, 0.335, 2.5, side * 0.85, 0.335, -1.3, 0, 0.335, 2.5, side * 0.85, 0.335, -1.3, 0, 0.345, -2.3,
    ], 3))
    keel.computeVertexNormals()
    add(keel, 0x8d9497)
  }
  for (const side of [-1, 1]) {
    if (soft) tube(side)
    else {
      const at = (i: number, j: number): XYZ => {
        const [z, w, rise] = stations[i]!
        const [x, y] = profile[j]!
        return [side * w * x, y + rise * (y < 0 ? 1.5 : 1), z]
      }
      const face = (colour: number, ...points: XYZ[]) => {
        const g = new BufferGeometry()
        g.setAttribute('position', new Float32BufferAttribute(points.flat(), 3))
        g.computeVertexNormals()
        add(g, colour)
      }
      for (let j = 0; j < profile.length - 1; j++) {
        for (let i = 1; i < stations.length; i++) {
          const a = at(i - 1, j),
            b = at(i, j),
            c = at(i, j + 1),
            d = at(i - 1, j + 1)
          face(profile[j]![2], a, b, c, a, c, d)
        }
        for (const i of [0, stations.length - 1]) face(ivory, at(i, j), at(i, j + 1), [0, 0.22, stations[i]![0]])
      }
      for (let i = 1; i <= 4; i++) {
        const rail = (k: number, height: number): XYZ => {
          const [z, w, rise] = stations[k]!
          return [side * w * 0.93, 0.68 + rise + height, z]
        }
        rod(rail(i - 1, 0.31), rail(i, 0.31))
        if (i % 2 === 0) rod(rail(i, 0), rail(i, 0.31))
      }
      for (const z of [0, 2.16]) {
        rod([side * 0.96, 0.73, z - 0.115], [side * 0.96, 0.73, z + 0.115])
        for (const end of [-0.05, 0.05]) rod([side * 0.96, 0.68, z + end], [side * 0.96, 0.73, z + end])
      }
    }
    box(ivory, [side * 0.62, 0.51, 2.08], [0.55, 0.35, 0.62])
    box(cushion, [side * 0.62, 0.73, 2.08], [0.56, 0.105, 0.61], 0.048, 0, 2)
    box(ivory, [side * 0.62, 0.91, 2.36], [0.58, 0.46, 0.12], 0.04, -0.12)
    box(cushion, [side * 0.62, 0.94, 2.28], [0.54, 0.32, 0.1], 0.04, -0.12, 2)
  }
  for (let i = 0; i < 6; i++) {
    const ring = new TorusGeometry(0.088 + i * 0.017, 0.009, 6, 36)
    add(ring.rotateX(Math.PI / 2).translate(-0.58, 0.354, -0.76), 0xb39b70, 2)
  }
  for (const x of [-0.63, 0.63]) {
    box(0xadaea4, [x, 0.344, 0.26], [0.32, 0.008, 0.87])
    box(0xdad7c9, [x, 0.349, 0.26], [0.307, 0.008, 0.854])
    rod([x, 0.351, 0.49], [x, 0.357, 0.49], 0.034)
  }
  box(ivory, [0, 0.51, -1.86], [1.35, 0.32, 0.68], 0.08)
  box(cushion, [0, 0.71, -1.86], [1.34, 0.105, 0.67], 0.052, 0, 2)
  box(ivory, [0, 0.85, -0.36], [0.83, 1.04, 0.65], 0.08)
  box(navy, [0, 1.398, -0.28], [0.79, 0.12, 0.55], 0.042, -0.16)
  box(rubber, [0, 1.53, -0.32], [0.41, 0.28, 0.068], 0.025, -0.31)
  const display = document.createElement('canvas')
  display.width = 256
  display.height = 148
  const ctx = display.getContext('2d')!
  const map = new CanvasTexture(display)
  map.colorSpace = SRGBColorSpace
  const instrument = new Mesh(new PlaneGeometry(0.35, 0.216), new MeshBasicNodeMaterial({ map }))
  instrument.rotation.x = -0.31
  instrument.position.set(0, 1.544, -0.282)
  root.add(instrument)
  let last = -1
  function readout(b: Boat, time: number) {
    if (time >= last && time - last < 0.25) return
    last = time
    const depth = Math.max(0, b.y - ground(b.x, b.z))
    ctx.fillStyle = '#082433'
    ctx.fillRect(0, 0, 256, 148)
    ctx.fillStyle = '#285064'
    ctx.fillRect(0, 0, 256, 27)
    ctx.fillStyle = '#b9e1e8'
    ctx.font = 'bold 17px sans-serif'
    ctx.fillText('DEPTH   m', 12, 20)
    ctx.fillText('SPEED   kt', 139, 20)
    ctx.font = 'bold 42px monospace'
    ctx.fillStyle = depth < 0.65 ? '#ffb351' : '#82eee7'
    ctx.fillText(depth.toFixed(1), 10, 72)
    ctx.fillStyle = '#f2f6ef'
    ctx.fillText((Math.abs(b.speed) * 1.944).toFixed(1), 140, 72)
    for (let i = 0; i < 128; i++) {
      const d = (i - 32) * 0.15
      const h = -ground(b.x - Math.sin(b.yaw) * d, b.z - Math.cos(b.yaw) * d)
      const y = 84 + Math.max(0, Math.min(60, (h * 60) / Math.max(2, depth * 1.5)))
      ctx.fillStyle = '#207786'
      ctx.fillRect(i * 2, y, 2, 148 - y)
      ctx.fillStyle = '#eac887'
      ctx.fillRect(i * 2, y, 2, 3)
    }
    ctx.fillStyle = '#b9e1e8'
    ctx.fillRect(64, 82, 1, 66)
    map.needsUpdate = true
  }
  for (const x of [-0.37, 0.37]) rod([x, 1.31, -0.58], [x, 1.8, -0.39])
  rod([-0.37, 1.8, -0.39], [0.37, 1.8, -0.39])
  rod([0, 1.28, -0.06], [0, 1.43, 0.19], 0.054)
  rod([0.32, 1.37, -0.09], [0.32, 1.54, 0.01], 0.022)
  rod([0.28, 1.54, 0.01], [0.36, 1.54, 0.01], 0.035, rubber)
  const wheel = new Group()
  wheel.position.set(0, 1.43, 0.19)
  wheel.rotation.x = -0.51
  const steel = new MeshStandardNodeMaterial({ color: chrome, metalness: 0.76, roughness: 0.23 })
  wheel.add(new Mesh(new TorusGeometry(0.19, 0.018, 10, 48), steel))
  for (let i = 0; i < 3; i++) {
    const spoke = new Mesh(new CylinderGeometry(0.012, 0.018, 0.19, 8).translate(0, 0.095, 0), steel)
    spoke.rotation.z = Math.PI * (1 + (2 * i) / 3)
    wheel.add(spoke)
  }
  root.add(wheel)
  for (const z of [1.07, 1.63]) {
    rod([1.19, -0.42, z], [1.19, 0.83, z], 0.024)
    rod([1.19, 0.83, z], [0.96, 0.83, z], 0.024)
    rod([0.96, 0.83, z], [0.96, 0.67, z], 0.024)
  }
  for (const y of [-0.38, -0.1, 0.18, 0.46]) box(rubber, [1.19, y, 1.35], [0.16, 0.046, 0.56])
  box(ivory, [0, 0.49, 2.38], [1.84, 0.36, 0.12])
  box(rubber, [0, 0.39, 2.57], [0.36, 0.51, 0.38], 0.06)
  box(0x242e37, [0, 0.68, 2.76], [0.54, 0.71, 0.79], 0.16, -0.1)
  box(0x647484, [0, 0.72, 2.763], [0.547, 0.098, 0.795], 0.045, -0.1)
  box(0xd24c37, [0, 0.655, 2.77], [0.548, 0.028, 0.795], 0.01, -0.1)
  box(rubber, [0, 0.1, 2.77], [0.19, 0.59, 0.39], 0.069, -0.15)
  rod([0, -0.11, 2.63], [0, -0.11, 3.03], 0.082, rubber)
  for (let i = 0; i < 3; i++)
    add(
      new RoundedBoxGeometry(0.082, 0.14, 0.036, 2, 0.03)
        .rotateY(0.5)
        .translate(0, 0.09, 0)
        .rotateZ(i * 2.094)
        .translate(0, -0.11, 3.03),
      chrome,
      1,
    )
  parts.forEach((geometries, i) => {
    const material = new MeshStandardNodeMaterial({
      vertexColors: true,
      side: DoubleSide,
      roughness: [0.29, 0.23, 0.64][i],
      metalness: i === 1 ? 0.76 : 0.04,
    })
    root.add(new Mesh(mergeGeometries(geometries), material))
  })
  root.traverse((o) => {
    o.castShadow = o.receiveShadow = true
  })
  return {
    root,
    update(b: Boat, time: number) {
      readout(b, time)
      root.position.set(b.x, b.y, b.z)
      root.rotation.set(b.pitch, b.yaw, b.roll, 'YXZ')
      wheel.rotation.z = -b.steer * 0.85
    },
  }
}
