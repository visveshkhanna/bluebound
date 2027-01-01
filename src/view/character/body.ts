import { BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute } from 'three/webgpu'

/** Joint positions in metres for a 1.8 m person standing, arms down, facing -Z. Right is +X. */
export const JOINTS = [
  { name: 'root', parent: -1, at: [0, 1.13, 0] },
  { name: 'hips', parent: 0, at: [0, 0.96, 0] },
  { name: 'spine', parent: 1, at: [0, 1.08, 0.01] },
  { name: 'chest', parent: 2, at: [0, 1.24, 0.01] },
  { name: 'neck', parent: 3, at: [0, 1.5, 0.015] },
  { name: 'head', parent: 4, at: [0, 1.585, 0.005] },
  { name: 'armR', parent: 3, at: [0.192, 1.43, 0.01] },
  { name: 'foreR', parent: 6, at: [0.192, 1.14, 0.01] },
  { name: 'handR', parent: 7, at: [0.192, 0.885, 0.01] },
  { name: 'armL', parent: 3, at: [-0.192, 1.43, 0.01] },
  { name: 'foreL', parent: 9, at: [-0.192, 1.14, 0.01] },
  { name: 'handL', parent: 10, at: [-0.192, 0.885, 0.01] },
  { name: 'thighR', parent: 1, at: [0.092, 0.92, 0] },
  { name: 'shinR', parent: 12, at: [0.092, 0.495, 0] },
  { name: 'footR', parent: 13, at: [0.092, 0.08, 0] },
  { name: 'thighL', parent: 1, at: [-0.092, 0.92, 0] },
  { name: 'shinL', parent: 15, at: [-0.092, 0.495, 0] },
  { name: 'footL', parent: 16, at: [-0.092, 0.08, 0] },
] as const

export type JointName = (typeof JOINTS)[number]['name']
export const JOINT = Object.fromEntries(JOINTS.map((j, i) => [j.name, i])) as Record<JointName, number>

type Colour = readonly [number, number, number]
const SKIN: Colour = [0.56, 0.31, 0.19]
const SHORTS: Colour = [0.02, 0.09, 0.16]
const TRIM: Colour = [0.75, 0.3, 0.1]
const HAIR: Colour = [0.022, 0.014, 0.01]
const EYE: Colour = [0.01, 0.01, 0.012]
const LIP: Colour = [0.36, 0.14, 0.1]

interface Ring {
  at: readonly [number, number, number]
  /** Half width along X, and half depth along the loft's other axis. */
  a: number
  b: number
  colour?: Colour
  /** Joint weights; omitted rings belong wholly to the loft's joint. */
  weights?: readonly (readonly [number, number])[]
}

class Builder {
  readonly position: number[] = []
  readonly colour: number[] = []
  readonly skinIndex: number[] = []
  readonly skinWeight: number[] = []
  readonly index: number[] = []

  /** Skins a tube over a list of ellipses. `plane` is the ring's second axis. */
  loft(open: Ring[], joint: number, colour: Colour, plane: 'z' | 'y' = 'z', sides = 18): void {
    const start = this.position.length / 3
    const closed = (ring: Ring): Ring => ({ ...ring, a: 1e-4, b: 1e-4 })
    const rings = [closed(open[0]!), ...open, closed(open.at(-1)!)]
    for (const ring of rings) {
      const weights = ring.weights ?? [[joint, 1]]
      for (let s = 0; s < sides; s++) {
        const angle = (s / sides) * 2 * Math.PI
        const u = Math.cos(angle) * ring.a
        const v = Math.sin(angle) * ring.b
        const [x, y, z] = ring.at
        this.position.push(x + u, plane === 'y' ? y + v : y, plane === 'z' ? z + v : z)
        this.colour.push(...(ring.colour ?? colour))
        for (let w = 0; w < 4; w++) {
          this.skinIndex.push(weights[w]?.[0] ?? 0)
          this.skinWeight.push(weights[w]?.[1] ?? 0)
        }
      }
    }
    const first = rings[0]!.at
    const last = rings.at(-1)!.at
    const along = plane === 'z' ? last[1] - first[1] : first[2] - last[2]
    for (let r = 0; r < rings.length - 1; r++) {
      for (let s = 0; s < sides; s++) {
        const a = start + r * sides + s
        const b = start + r * sides + ((s + 1) % sides)
        const c = a + sides
        const d = b + sides
        if (along < 0) this.index.push(a, b, c, b, d, c)
        else this.index.push(a, c, b, b, c, d)
      }
    }
  }

  blob(at: readonly [number, number, number], r: readonly [number, number, number], joint: number, colour: Colour): void {
    const rings: Ring[] = []
    for (let i = 0; i <= 12; i++) {
      const t = (i / 12) * Math.PI
      const k = Math.max(0.01, Math.sin(t))
      rings.push({ at: [at[0], at[1] + r[1] * Math.cos(t), at[2]], a: r[0] * k, b: r[2] * k })
    }
    this.loft(rings, joint, colour)
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(this.position, 3))
    geometry.setAttribute('color', new Float32BufferAttribute(this.colour, 3))
    geometry.setAttribute('skinIndex', new Uint16BufferAttribute(this.skinIndex, 4))
    geometry.setAttribute('skinWeight', new Float32BufferAttribute(this.skinWeight, 4))
    geometry.setIndex(this.index)
    geometry.computeVertexNormals()
    return geometry
  }
}

const ease = (t: number) => {
  const c = Math.min(1, Math.max(0, t))
  return c * c * (3 - 2 * c)
}

/** Shares a ring between a chain of joints, each taking over around its own height. */
function chain(y: number, joints: readonly (readonly [number, number])[], soft: number): [number, number][] {
  const shares = joints.map(([joint, from], i): [number, number] => {
    const mine = i === 0 ? 1 : ease((from - y) / soft + 0.5)
    const next = joints[i + 1]
    return [joint, mine * (next ? 1 - ease((next[1] - y) / soft + 0.5) : 1)]
  })
  const total = shares.reduce((t, [, w]) => t + w, 0)
  return shares
    .map(([j, w]): [number, number] => [j, w / total])
    .filter(([, w]) => w > 0.001)
    .slice(0, 4)
}

export function buildBody(): BufferGeometry {
  const body = new Builder()
  const trunk: [y: number, a: number, b: number, z: number, colour?: Colour][] = [
    [0.845, 0.05, 0.05, 0, SHORTS],
    [0.86, 0.115, 0.085, 0.004, SHORTS],
    [0.9, 0.16, 0.112, 0.008, SHORTS],
    [0.95, 0.172, 0.12, 0.01, SHORTS],
    [1.0, 0.166, 0.112, 0.006, SHORTS],
    [1.03, 0.157, 0.103, 0.002, SHORTS],
    [1.031, 0.16, 0.106, 0.002, TRIM],
    [1.05, 0.157, 0.103, 0, TRIM],
    [1.051, 0.149, 0.096, 0],
    [1.1, 0.143, 0.092, -0.002],
    [1.16, 0.148, 0.096, -0.002],
    [1.23, 0.163, 0.106, 0],
    [1.3, 0.176, 0.117, 0.002],
    [1.36, 0.182, 0.118, 0.004],
    [1.41, 0.184, 0.108, 0.008],
    [1.44, 0.18, 0.092, 0.012],
    [1.465, 0.152, 0.077, 0.014],
    [1.49, 0.116, 0.07, 0.014],
    [1.518, 0.082, 0.065, 0.012],
    [1.55, 0.064, 0.062, 0.008],
    [1.6, 0.058, 0.061, 0.004],
    [1.635, 0.045, 0.05, 0.004],
  ]
  // The trunk chain runs upwards, so heights are negated for the shared helper.
  const trunkChain = [
    [JOINT.hips, 0],
    [JOINT.spine, -1.08],
    [JOINT.chest, -1.22],
    [JOINT.neck, -1.5],
    [JOINT.head, -1.6],
  ] as const
  body.loft(
    trunk.map(([y, a, b, z, colour]) => ({
      at: [0, y, z],
      a,
      b,
      colour,
      weights: chain(-y, trunkChain, 0.13),
    })),
    JOINT.hips,
    SKIN,
    'z',
    28,
  )

  const { head } = JOINT
  body.loft(
    [
      { at: [0, 1.566, -0.042], a: 0.006, b: 0.006 },
      { at: [0, 1.57, -0.042], a: 0.028, b: 0.03 },
      { at: [0, 1.585, -0.035], a: 0.043, b: 0.05 },
      { at: [0, 1.61, -0.022], a: 0.056, b: 0.068 },
      { at: [0, 1.64, -0.01], a: 0.066, b: 0.083 },
      { at: [0, 1.68, -0.002], a: 0.073, b: 0.093 },
      { at: [0, 1.72, 0.002], a: 0.075, b: 0.096 },
      { at: [0, 1.755, 0.004], a: 0.068, b: 0.087 },
      { at: [0, 1.785, 0.006], a: 0.048, b: 0.062 },
      { at: [0, 1.798, 0.006], a: 0.02, b: 0.026 },
    ],
    head,
    SKIN,
    'z',
    24,
  )
  body.blob([0, 1.738, 0.008], [0.081, 0.074, 0.101], head, HAIR)
  body.blob([0, 1.672, 0.048], [0.066, 0.07, 0.056], head, HAIR)
  body.blob([0, 1.668, -0.097], [0.011, 0.022, 0.014], head, SKIN)
  body.blob([0, 1.628, -0.089], [0.022, 0.006, 0.008], head, LIP)
  for (const side of [1, -1]) {
    body.blob([side * 0.029, 1.694, -0.085], [0.012, 0.007, 0.008], head, EYE)
    body.blob([side * 0.029, 1.712, -0.0885], [0.017, 0.004, 0.006], head, HAIR)
    body.blob([side * 0.075, 1.676, 0.004], [0.008, 0.026, 0.016], head, SKIN)

    const right = side === 1
    const arm = right ? JOINT.armR : JOINT.armL
    const fore = right ? JOINT.foreR : JOINT.foreL
    const hand = right ? JOINT.handR : JOINT.handL
    const armChain = [
      [arm, 0],
      [fore, 1.14],
      [hand, 0.885],
    ] as const
    const x = 0.192
    const arms: [number, number, number, number][] = [
      [1.478, 0.008, 0.01, -0.03],
      [1.472, 0.03, 0.034, -0.026],
      [1.455, 0.05, 0.052, -0.016],
      [1.425, 0.06, 0.063, -0.005],
      [1.38, 0.056, 0.062, 0],
      [1.32, 0.048, 0.055, 0],
      [1.25, 0.046, 0.051, 0],
      [1.18, 0.039, 0.042, 0],
      [1.14, 0.037, 0.039, 0],
      [1.09, 0.041, 0.041, 0],
      [1.04, 0.039, 0.04, 0],
      [0.96, 0.029, 0.033, 0],
      [0.9, 0.022, 0.028, 0],
      [0.87, 0.021, 0.03, 0],
    ]
    body.loft(
      arms.map(([y, a, b, dx]) => ({ at: [side * (x + dx), y, 0.01], a, b, weights: chain(y, armChain, 0.07) })),
      arm,
      SKIN,
    )
    body.loft(
      [
        { at: [side * x, 0.89, 0.01], a: 0.018, b: 0.026 },
        { at: [side * x, 0.86, 0.008], a: 0.019, b: 0.036 },
        { at: [side * x, 0.82, 0.006], a: 0.018, b: 0.043 },
        { at: [side * x, 0.79, 0.006], a: 0.015, b: 0.042 },
        { at: [side * x, 0.778, 0.006], a: 0.008, b: 0.036 },
      ],
      hand,
      SKIN,
    )
    const fingers = [
      [-0.026, 0.07],
      [-0.005, 0.08],
      [0.016, 0.074],
      [0.036, 0.057],
    ] as const
    for (const [z, long] of fingers) {
      const tip = (t: number) => side * (x - 0.014 * t * t)
      body.loft(
        [
          { at: [tip(0), 0.8, z], a: 0.009, b: 0.01 },
          { at: [tip(0.5), 0.79 - long * 0.5, z], a: 0.0085, b: 0.0092 },
          { at: [tip(0.9), 0.79 - long * 0.92, z], a: 0.0075, b: 0.008 },
          { at: [tip(1), 0.79 - long, z], a: 0.002, b: 0.002 },
        ],
        hand,
        SKIN,
        'z',
        8,
      )
    }
    body.loft(
      [
        { at: [side * x, 0.868, -0.014], a: 0.012, b: 0.014 },
        { at: [side * (x - 0.004), 0.835, -0.042], a: 0.011, b: 0.011 },
        { at: [side * (x - 0.008), 0.805, -0.056], a: 0.009, b: 0.0095 },
        { at: [side * (x - 0.01), 0.787, -0.062], a: 0.002, b: 0.002 },
      ],
      hand,
      SKIN,
      'z',
      8,
    )

    const thigh = right ? JOINT.thighR : JOINT.thighL
    const shin = right ? JOINT.shinR : JOINT.shinL
    const foot = right ? JOINT.footR : JOINT.footL
    const legChain = [
      [thigh, 0],
      [shin, 0.495],
      [foot, 0.08],
    ] as const
    const legs: [number, number, number, number, Colour?][] = [
      [0.985, 0.05, 0.06, 0.006, SHORTS],
      [0.96, 0.08, 0.095, 0.008, SHORTS],
      [0.9, 0.092, 0.105, 0.008, SHORTS],
      [0.8, 0.09, 0.1, 0.004, SHORTS],
      [0.67, 0.084, 0.09, 0, SHORTS],
      [0.669, 0.07, 0.076, 0],
      [0.6, 0.063, 0.068, 0],
      [0.54, 0.054, 0.06, 0],
      [0.495, 0.052, 0.058, -0.002],
      [0.45, 0.049, 0.055, 0.002],
      [0.38, 0.053, 0.06, 0.012],
      [0.31, 0.049, 0.055, 0.012],
      [0.22, 0.037, 0.042, 0.006],
      [0.13, 0.03, 0.035, 0.002],
      [0.08, 0.032, 0.038, 0.002],
      [0.05, 0.03, 0.036, 0.004],
    ]
    const hip = 0.092
    body.loft(
      legs.map(([y, a, b, z, colour]) => ({
        at: [side * hip, y, z],
        a,
        b,
        colour,
        weights: chain(y, legChain, 0.09),
      })),
      thigh,
      SKIN,
    )
    body.loft(
      [
        { at: [side * hip, 0.03, 0.062], a: 0.008, b: 0.01 },
        { at: [side * hip, 0.034, 0.055], a: 0.026, b: 0.028 },
        { at: [side * hip, 0.042, 0.03], a: 0.033, b: 0.041 },
        { at: [side * hip, 0.044, -0.02], a: 0.034, b: 0.043 },
        { at: [side * (hip + 0.002), 0.035, -0.07], a: 0.039, b: 0.034 },
        { at: [side * (hip + 0.004), 0.024, -0.13], a: 0.045, b: 0.023 },
        { at: [side * (hip + 0.002), 0.018, -0.175], a: 0.041, b: 0.016 },
        { at: [side * hip, 0.014, -0.198], a: 0.022, b: 0.009 },
        { at: [side * hip, 0.013, -0.203], a: 0.004, b: 0.003 },
      ],
      foot,
      SKIN,
      'y',
    )
  }
  return body.build()
}
