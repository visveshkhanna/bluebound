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
  type Node,
  type Texture,
} from 'three/webgpu'
import { abs, attribute, float, max, mix, modelViewMatrix, normalGeometry, normalize, normalView, positionGeometry, smoothstep, step, texture, vec2, vec3, vec4 } from 'three/tsl'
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

/** What use, weather and feet have done to a surface, from where on the boat it is. `soft` is cloth. */
function worn(noise: Texture, soft: boolean) {
  const p = positionGeometry
  const paint = attribute<'vec3'>('color', 'vec3')
  const level = smoothstep(0.6, 0.9, abs(normalGeometry.y)).toVar()
  const side = step(0.6, abs(normalGeometry.x))
  // Seen from above on decks and seats, and from the side elsewhere.
  const at = mix(mix(p.xy, p.zy, side), p.xz, level).toVar() as unknown as Node<'vec2'>
  const tilt = (b: Node<'vec2'>) => mix(mix(vec3(b, 0), vec3(0, b.y, b.x), side), vec3(b.x, 0, b.y), level) as unknown as Node<'vec3'>
  const broad = texture(noise, at.mul(0.55)).toVar() as unknown as Node<'vec4'>
  const fine = texture(noise, at.mul(soft ? 9 : 5)).toVar() as unknown as Node<'vec4'>
  if (soft) {
    const faded = paint.mul(broad.a.sub(0.5).mul(0.22).add(1)).mul(fine.b.sub(0.5).mul(0.22).add(1))
    const damp = smoothstep(0.52, 0.66, broad.b.add(level.mul(0.02))).mul(level).mul(0.7).toVar()
    return { colour: faded.mul(mix(float(1), float(0.68), damp)), rough: mix(float(0.74), float(0.42), damp), bump: tilt(fine.rg.sub(0.5).mul(0.4) as unknown as Node<'vec2'>) }
  }
  const deck = level.mul(smoothstep(0.02, 0.008, abs(p.y.sub(0.34)))).toVar()
  const within = (v: Node<'float'>, lo: number, hi: number) => smoothstep(lo, lo + 0.008, v).mul(smoothstep(hi, hi - 0.008, v))
  // Two panels of raised grip, with the smooth channels that drain between them.
  const grip = deck.mul(max(within(abs(p.x), 0.05, 0.42).mul(within(p.z, 0.05, 1.68)), within(abs(p.x), 0.5, 0.76).mul(within(p.z, 0.78, 1.68)))).toVar()
  const studs = vec2(p.x.add(p.z), p.x.sub(p.z)).mul(155).sin().toVar()
  // Most feet pass between the ladder and the wheel.
  const path = smoothstep(0.95, 0.2, p.xz.sub(vec2(0.25, 0.85)).mul(vec2(1, 0.75)).length()).mul(deck)
  const corner = deck.mul(smoothstep(0.6, 0.86, abs(p.x)).add(smoothstep(1.5, 1.72, p.z)).clamp(0, 1))
  const grime = path.mul(0.35).add(corner.mul(0.5)).add(0.1).mul(smoothstep(0.38, 0.68, broad.b.mul(0.7).add(fine.b.mul(0.3))))
  const puddle = deck.mul(smoothstep(0.5, 0.57, broad.a.add(smoothstep(0.9, 0.2, p.xz.sub(vec2(0.72, 1.35)).length()).mul(0.13)))).toVar()
  // Rain and spray leave tracks down upright faces, and the sea a brown line along the hull.
  const tracks = level.oneMinus().mul(smoothstep(0.56, 0.72, texture(noise, vec2(p.x.add(p.z).mul(2.6), p.y.mul(0.16))).b)).mul(0.13)
  const scum = smoothstep(0.1, 0, abs(p.y.add(0.02).sub(fine.b.mul(0.05)))).mul(level.oneMinus()).mul(smoothstep(0.7, 0.85, abs(p.x))).mul(0.4)
  const stained = mix(mix(paint, paint.mul(vec3(0.5, 0.45, 0.36)), grime.add(tracks)), paint.mul(vec3(0.42, 0.38, 0.22)), scum)
  const textured = stained.mul(mix(vec3(1), vec3(0.83, 0.86, 0.88), grip)).mul(broad.a.sub(0.5).mul(0.07).add(1))
  return {
    colour: textured.mul(mix(float(1), float(0.62), puddle)),
    rough: mix(fine.a.sub(0.5).mul(0.16).add(grime.mul(0.5)).add(grip.mul(0.36)).add(0.3), float(0.06), puddle).clamp(0.05, 0.9),
    bump: tilt(studs.mul(grip).mul(0.16).add(fine.rg.sub(0.5).mul(0.05)).mul(puddle.mul(0.9).oneMinus()) as unknown as Node<'vec2'>),
  }
}

/** An open motor boat. `soft` makes it the kind that ships carry, with tubes of rubber for its sides. */
export function skiff(ground: (x: number, z: number) => number, noise: Texture, soft = false) {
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
  function tubeOf(points: XYZ[], radius: number, colour: number, finish = 2, closed = false, steps = points.length * 5) {
    add(new TubeGeometry(new CatmullRomCurve3(points.map((p) => new Vector3(...p)), closed), steps, radius, 7, closed), colour, finish)
  }
  /** A cushion with a seam run round its edge. */
  function pad(centre: XYZ, [w, h, d]: XYZ, tilt = 0) {
    box(cushion, centre, [w, h, d], 0.046, tilt, 2)
    const flat = h < d
    const seam = new RoundedBoxGeometry(w + 0.007, flat ? 0.011 : h + 0.007, flat ? d + 0.007 : 0.011, 2, 0.005).rotateX(tilt).translate(...centre)
    add(seam, 0x6d6252, 2)
    // Panels stitched across.
    for (const x of [-w / 6, w / 6]) add(new RoundedBoxGeometry(0.006, h + 0.003, d + 0.003, 1, 0.003).rotateX(tilt).translate(centre[0] + x, centre[1], centre[2]), 0x8f8370, 2)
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
    pad([side * 0.62, 0.73, 2.08], [0.56, 0.105, 0.61])
    box(ivory, [side * 0.62, 0.91, 2.36], [0.58, 0.46, 0.12], 0.04, -0.12)
    pad([side * 0.62, 0.94, 2.28], [0.54, 0.32, 0.1], -0.12)
    // A locker under each seat.
    box(0xcfcabb, [side * 0.62, 0.5, 1.766], [0.43, 0.24, 0.014], 0.006)
    box(ivory, [side * 0.62, 0.5, 1.762], [0.412, 0.222, 0.014], 0.006)
    rod([side * 0.5, 0.575, 1.75], [side * 0.5, 0.535, 1.75], 0.012)
  }
  // A mooring line, coiled where it is out of the way, with its end lying loose.
  const coil: XYZ[] = []
  for (let i = 0; i <= 74; i++) {
    const a = (i / 12) * 2 * Math.PI, turn = i / 74
    const r = 0.075 + 0.1 * ((turn * 2.99) % 1) + 0.006 * Math.sin(i * 2.3)
    coil.push([-0.6 + r * Math.cos(a), 0.352 + 0.017 * Math.floor(turn * 2.99) + 0.002 * Math.sin(i * 1.7), -0.8 + r * Math.sin(a)])
  }
  coil.push([-0.45, 0.352, -0.68], [-0.5, 0.35, -0.5], [-0.66, 0.35, -0.43], [-0.72, 0.35, -0.3])
  tubeOf(coil, 0.0095, 0xa98f62, 2, false, 300)
  for (const x of [-0.63, 0.63]) {
    box(0xadaea4, [x, 0.344, 0.26], [0.32, 0.008, 0.87])
    box(0xdad7c9, [x, 0.349, 0.26], [0.307, 0.008, 0.854])
    rod([x, 0.351, 0.49], [x, 0.357, 0.49], 0.034)
  }
  box(ivory, [0, 0.51, -1.86], [1.35, 0.32, 0.68], 0.08)
  pad([0, 0.71, -1.86], [1.34, 0.105, 0.67])
  box(ivory, [0, 0.85, -0.36], [0.83, 1.04, 0.65], 0.08)
  box(navy, [0, 1.398, -0.28], [0.79, 0.12, 0.55], 0.042, -0.16)
  box(rubber, [0, 1.53, -0.32], [0.41, 0.28, 0.068], 0.025, -0.31)
  fittings()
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
  /** Everything small that a working boat is full of. */
  function fittings() {
    // The console: a door with its latch, switches, dials, a cup holder and somewhere to hold on.
    box(0xc9c5b6, [0, 0.8, -0.034], [0.52, 0.62, 0.016], 0.007)
    box(ivory, [0, 0.8, -0.03], [0.495, 0.595, 0.018], 0.007)
    rod([0.19, 0.84, -0.018], [0.19, 0.78, -0.018], 0.014)
    for (const y of [0.6, 1]) rod([-0.262, y - 0.03, -0.024], [-0.262, y + 0.03, -0.024], 0.01)
    box(rubber, [-0.255, 1.452, -0.17], [0.17, 0.014, 0.1], 0.006, 0.16 - 0.32)
    for (let i = 0; i < 4; i++) {
      box(0x0d1012, [-0.315 + i * 0.04, 1.462, -0.17], [0.024, 0.016, 0.046], 0.004, -0.05)
      box(i === 1 ? 0x4fd17a : 0xb13a2a, [-0.315 + i * 0.04, 1.468, -0.198], [0.01, 0.008, 0.008], 0.003)
    }
    for (const x of [-0.305, -0.21]) {
      add(new CylinderGeometry(0.041, 0.041, 0.03, 20).rotateX(1.1).translate(x, 1.492, -0.315), chrome, 1)
      add(new CylinderGeometry(0.035, 0.035, 0.032, 20).rotateX(1.1).translate(x, 1.493, -0.313), 0x0c1114)
      box(0xe7e4da, [x + 0.008, 1.502, -0.297], [0.026, 0.003, 0.003], 0.001, 0.4)
    }
    add(new TorusGeometry(0.043, 0.006, 6, 20).rotateX(Math.PI / 2 - 0.16).translate(0.2, 1.452, -0.13), chrome, 1)
    add(new CylinderGeometry(0.04, 0.036, 0.05, 16, 1, true).translate(0.2, 1.428, -0.13), 0x0b0e10)
    box(rubber, [0.32, 1.44, -0.08], [0.1, 0.05, 0.13], 0.018, -0.16)
    for (const side of [-1, 1]) {
      rod([side * 0.44, 1.02, -0.56], [side * 0.44, 1.02, -0.14], 0.013)
      for (const z of [-0.56, -0.14]) rod([side * 0.41, 1.02, z], [side * 0.44, 1.02, z], 0.013)
    }
    // The cord that stops the engine, and a radio with its microphone.
    const cord: XYZ[] = Array.from({ length: 46 }, (_, i) => [0.12 + 0.012 * Math.cos(i * 1.55), 1.43 - i * 0.0042, -0.012 + 0.012 * Math.sin(i * 1.55)])
    tubeOf(cord, 0.0035, 0xc8301f, 0, false, 150)
    box(0x15191c, [-0.445, 1.2, -0.3], [0.05, 0.085, 0.13], 0.01)
    tubeOf([[-0.455, 1.16, -0.25], [-0.475, 1.02, -0.23], [-0.47, 0.98, -0.3], [-0.46, 1.09, -0.36]], 0.006, 0x101315, 0)
    // A fire extinguisher strapped to the console, and a whip aerial.
    add(new CylinderGeometry(0.052, 0.052, 0.27, 16).translate(0.475, 0.6, -0.42), 0xb3241a)
    add(new SphereGeometry(0.052, 14, 8).scale(1, 0.6, 1).translate(0.475, 0.735, -0.42), 0xb3241a)
    rod([0.475, 0.74, -0.42], [0.475, 0.8, -0.42], 0.016, rubber)
    box(rubber, [0.475, 0.79, -0.4], [0.022, 0.014, 0.1], 0.005)
    for (const y of [0.53, 0.67]) add(new CylinderGeometry(0.0545, 0.0545, 0.018, 16, 1, true).translate(0.475, y, -0.42), 0x15191b)
    rod([-0.4, 1.3, -0.64], [-0.43, 2.95, -0.5], 0.006, 0xe8e8e4)
    rod([-0.4, 1.24, -0.645], [-0.404, 1.42, -0.63], 0.013, rubber)
    // Two drains, and a strap of worn rubber where feet land from the ladder.
    for (const x of [-0.3, 0.3]) {
      add(new CylinderGeometry(0.036, 0.036, 0.006, 18).translate(x, 0.342, 1.735), chrome, 1)
      add(new CylinderGeometry(0.027, 0.027, 0.008, 14).translate(x, 0.342, 1.735), 0x0c0f11)
    }
    if (soft) return
    for (const side of [-1, 1]) {
      const wall = (z: number, y: number, inset: number): XYZ => {
        const i = Math.max(1, stations.findIndex((s) => s[0] >= z))
        const [z0, w0, r0] = stations[i - 1]!, [z1, w1, r1] = stations[i]!
        const t = (z - z0) / (z1 - z0)
        return [side * ((w0 + (w1 - w0) * t) * 0.865 - inset), y + r0 + (r1 - r0) * t, z]
      }
      // A padded edge to lean the thighs on, held by straps.
      const along = (from: number, to: number, y: number, inset: number, n = 9) => Array.from({ length: n }, (_, i) => wall(from + ((to - from) * i) / (n - 1), y, inset))
      for (const [from, to] of side > 0 ? [[-1.35, 0.98]] : [[-1.35, 1.66]]) {
        tubeOf(along(from!, to!, 0.615, 0.022), 0.034, cushion)
        tubeOf(along(from!, to!, 0.5, 0.008), 0.011, 0xb7b2a2, 0)
      }
      // Rod holders let into the gunwale.
      for (const z of [0.52, 1.84]) {
        const [x, y] = wall(z, 0.684, -0.065)
        add(new TorusGeometry(0.028, 0.008, 7, 18).rotateX(Math.PI / 2).translate(x, y, z), chrome, 1)
        add(new CylinderGeometry(0.023, 0.023, 0.004, 14).translate(x, y + 0.001, z), 0x090b0c)
      }
    }
    // Fenders stowed along the side, with their lines.
    for (const [z, colour] of [[0.3, 0xdfe2e0], [0.96, 0x1c4a74]] as const) {
      const x = -0.835
      add(new CylinderGeometry(0.068, 0.068, 0.34, 16).rotateX(Math.PI / 2).translate(x, 0.412, z), colour)
      for (const end of [-1, 1]) {
        add(new SphereGeometry(0.068, 14, 8).scale(1, 1, 0.75).translate(x, 0.412, z + end * 0.17), colour)
        add(new CylinderGeometry(0.018, 0.018, 0.05, 10).rotateX(Math.PI / 2).translate(x, 0.412, z + end * 0.235), 0x2b5c8c)
      }
      tubeOf([[x, 0.412, z - 0.26], [x + 0.05, 0.37, z - 0.3], [x + 0.02, 0.43, z - 0.34], [x - 0.02, 0.6, z - 0.32]], 0.006, 0xe3dfd0)
    }
    // A line made fast round the cleat at the bow end, and a folded towel on the seat.
    for (let k = 0; k < 3; k++) tubeOf([[-0.93, 0.75 + k * 0.012, -0.07], [-0.99, 0.752 + k * 0.012, 0], [-0.93, 0.75 + k * 0.012, 0.07], [-0.9, 0.756 + k * 0.012, 0]], 0.0075, 0xa98f62, 2, true, 26)
    tubeOf([[-0.92, 0.75, -0.06], [-0.84, 0.72, -0.16], [-0.8, 0.5, -0.24], [-0.76, 0.36, -0.36], [-0.72, 0.35, -0.3]], 0.0085, 0xa98f62)
    for (let k = 0; k < 3; k++) box([0xe9e4d6, 0x2f7f8c, 0xe9e4d6][k]!, [-0.34 + k * 0.006, 0.776 + k * 0.021, -1.84 - k * 0.006], [0.34, 0.023, 0.24], 0.011, 0, 2)
  }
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
  const shield = new Mesh(new PlaneGeometry(0.72, 0.4), new MeshStandardNodeMaterial({ color: 0x9fb4b8, transparent: true, opacity: 0.2, roughness: 0.08, metalness: 0.1, side: DoubleSide, depthWrite: false }))
  shield.rotation.x = 0.372
  shield.position.set(0, 1.6, -0.47)
  root.add(shield)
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
      vertexColors: i === 1,
      side: DoubleSide,
      roughness: 0.23,
      metalness: i === 1 ? 0.76 : 0.04,
    })
    if (i !== 1) {
      const { colour, rough, bump } = worn(noise, i === 2)
      material.colorNode = colour
      material.roughnessNode = rough
      material.normalNode = normalize(normalView.add(modelViewMatrix.mul(vec4(bump, 0)).xyz))
    }
    root.add(new Mesh(mergeGeometries(geometries), material))
  })
  root.traverse((o) => {
    o.castShadow = o.receiveShadow = o !== shield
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
