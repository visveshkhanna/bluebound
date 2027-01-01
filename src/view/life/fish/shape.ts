import { DataTexture, FloatType, NearestFilter, RGBAFormat } from 'three/webgpu'

type Point = readonly [number, number]

/** One fish in the pack. Lengths are shares of its whole length, x runs from the snout to the tail and y up. */
export interface Trace {
  name: string
  /** x, top and bottom of the body from the snout to where the tail fin starts. */
  body: readonly (readonly [number, number, number])[]
  /** Greatest thickness, and how the sides close above and below: 0.5 is an oval, more is a keel. */
  wide: number
  round: number
  tail: readonly (readonly [number, number, number])[]
  eye: readonly [number, number, number]
  /** Turns a place on the fish into a place in its picture. */
  picture: readonly [number, number, number, number]
  dorsal?: readonly Point[]
  anal?: readonly Point[]
  /** Front and back of the root, then back and front of the tip. */
  pelvic?: readonly [Point, Point, Point, Point]
  /** Root and length of the side fins, and their part of the last picture. */
  pectoral?: readonly [number, number, number]
  fin?: readonly [number, number, number, number]
}

/** What a vertex belongs to. */
export const BODY = 0, FIN = 1, TAIL = 2, PAIR = 3, SIDE = 4, EYE = 5
/** Texels for each vertex: place and part; normal or reach of the fin; place in the picture. */
export const TEXELS = 3

const STATIONS = 41
const RING = 16
const COLUMNS = 25
const TAIL_COLUMNS = 13
const TAIL_ROWS = 5
const LONG = 6
const BROAD = 5
const RAYS = 10

const WIDTHS = [[0, 0.1], [0.06, 0.4], [0.14, 0.7], [0.24, 0.92], [0.36, 1], [0.5, 0.94], [0.7, 0.66], [0.85, 0.34], [1, 0.05]] as const

function along(points: readonly (readonly number[])[], x: number, of = 1): number {
  const last = points.length - 1
  if (x <= points[0]![0]!) return points[0]![of]!
  for (let i = 1; i <= last; i++) {
    const a = points[i - 1]!
    const b = points[i]!
    if (x <= b[0]!) return a[of]! + ((b[of]! - a[of]!) * (x - a[0]!)) / Math.max(1e-6, b[0]! - a[0]!)
  }
  return points[last]![of]!
}

/** Triangles of a grid of `rows` by `columns` vertices, taking every so many. */
function weave(out: number[], first: number, rows: number, columns: number, down: number, across: number, ring = false): void {
  const steps = (count: number, step: number) => {
    const at: number[] = []
    for (let i = 0; i < count - 1; i += step) at.push(i)
    return [...at, count - 1]
  }
  const r = steps(rows, down)
  const c = ring ? [...steps(columns + 1, across)] : steps(columns, across)
  for (let i = 1; i < r.length; i++) {
    for (let j = 1; j < c.length; j++) {
      const at = (row: number, column: number) => first + row * columns + (ring ? column % columns : column)
      const p = at(r[i - 1]!, c[j - 1]!)
      const q = at(r[i - 1]!, c[j]!)
      const s = at(r[i]!, c[j - 1]!)
      const t = at(r[i]!, c[j]!)
      out.push(p, q, s, s, q, t)
    }
  }
}

/** Every fish has the same triangles, so that one draw can hold them all. Three levels of detail. */
export function triangles(): Uint16Array[] {
  return ([[1, 1, 2, 1, 1], [2, 2, 4, 2, 2], [8, 4, 12, 6, 4]] as const).map(([station, ring, column, tail, row], level) => {
    const out: number[] = []
    let at = 0
    weave(out, at, STATIONS, RING, station, ring, true)
    at += STATIONS * RING
    for (let n = 0; n < 2; n++, at += COLUMNS * 2) weave(out, at, 2, COLUMNS, 1, column)
    weave(out, at, TAIL_COLUMNS, TAIL_ROWS, tail, row)
    at += TAIL_COLUMNS * TAIL_ROWS
    for (let n = 0; n < 2; n++, at += 4) if (level < 2) weave(out, at, 2, 2, 1, 1)
    for (let n = 0; n < 2; n++, at += LONG * BROAD) if (level < 2) weave(out, at, LONG, BROAD, level ? 2 : 1, level ? 2 : 1)
    if (level === 0) {
      for (let n = 0; n < 2; n++, at += 1 + RAYS * 2) {
        for (let i = 0; i < RAYS; i++) out.push(at, at + 1 + i, at + 1 + ((i + 1) % RAYS))
        weave(out, at + 1, 2, RAYS, 1, 1, true)
      }
    }
    return Uint16Array.from(out)
  })
}

export const VERTICES = STATIONS * RING + COLUMNS * 4 + TAIL_COLUMNS * TAIL_ROWS + 8 + LONG * BROAD * 2 + 2 * (1 + RAYS * 2)

/** The vertices of every fish as one texture, a few rows for each. */
export function shapes(traces: readonly Trace[]): DataTexture {
  const data = new Float32Array(VERTICES * TEXELS * traces.length * 4)
  traces.forEach((trace, n) => shape(trace, data.subarray(VERTICES * TEXELS * n * 4, VERTICES * TEXELS * (n + 1) * 4)))
  const texture = new DataTexture(data, VERTICES, TEXELS * traces.length, RGBAFormat, FloatType)
  texture.minFilter = texture.magFilter = NearestFilter
  texture.needsUpdate = true
  return texture
}

function shape(trace: Trace, data: Float32Array): void {
  const [su, ou, sv, ov] = trace.picture
  let at = 0
  const put = (x: number, y: number, z: number, part: number, a: number, b: number, c: number, share: number, u = x * su + ou, v = y * sv + ov, own = 1, side = 0) => {
    data.set([x, y, z, part], at * 4)
    data.set([a, b, c, share], (VERTICES + at) * 4)
    data.set([u, v, own, side], (VERTICES * 2 + at) * 4)
    at++
  }
  const { body } = trace
  const end = body[STATIONS - 1]![0]
  const half = (x: number) => {
    const deep = along(body, x, 1) - along(body, x, 2)
    return Math.min((along(WIDTHS, x / end) * trace.wide) / 2, deep * 0.49)
  }
  /** Distance of the flank from the middle plane. */
  const flank = (x: number, y: number) => {
    const top = along(body, x, 1)
    const low = along(body, x, 2)
    const t = Math.min(1, Math.abs((2 * y - top - low) / Math.max(1e-4, top - low)))
    return half(x) * (1 - t * t) ** trace.round
  }

  const ring = (i: number, k: number) => {
    const [x, top, low] = body[Math.min(STATIONS - 1, Math.max(0, i))]!
    const turn = (k / RING) * 2 * Math.PI
    const t = Math.cos(turn)
    return [x, (top + low) / 2 + ((top - low) / 2) * t, half(x) * Math.sign(Math.sin(turn)) * Math.max(0, 1 - t * t) ** trace.round * (k % (RING / 2) ? 1 : 0)] as const
  }
  for (let i = 0; i < STATIONS; i++) {
    for (let k = 0; k < RING; k++) {
      const p = ring(i, k)
      const a = ring(i - 1, k)
      const b = ring(i + 1, k)
      const c = ring(Math.max(1, i), k + RING - 1)
      const d = ring(Math.max(1, i), k + 1)
      const s = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const
      const t = [d[0] - c[0], d[1] - c[1], d[2] - c[2]] as const
      const n = [s[1] * t[2] - s[2] * t[1], s[2] * t[0] - s[0] * t[2], s[0] * t[1] - s[1] * t[0]] as const
      const turn = (k / RING) * 2 * Math.PI
      const out = n[1] * Math.cos(turn) + n[2] * Math.sin(turn) < 0 ? -1 : 1
      const size = Math.max(1e-9, Math.hypot(...n)) * out
      put(...p, BODY, n[0] / size, n[1] / size, n[2] / size, 0)
    }
  }

  for (const [edge, of, inside] of [[trace.dorsal, 1, -0.012], [trace.anal, 2, 0.012]] as const) {
    for (const share of [0, 1]) {
      for (let i = 0; i < COLUMNS; i++) {
        if (!edge) {
          put(0.5, 0, 0, FIN, 0, 0, 0, 0)
          continue
        }
        const [x, y] = edge[i]!
        const root = along(body, x, of) + inside
        put(x, root, 0, FIN, 0, share * (y - root), 0, share, x * su + ou, (share ? y : root) * sv + ov)
      }
    }
  }

  for (const [x, top, low] of trace.tail) {
    const middle = (top + low) / 2
    for (let k = 0; k < TAIL_ROWS; k++) {
      const row = 1 - (2 * k) / (TAIL_ROWS - 1)
      const y = (row * (top - low)) / 2
      put(x, middle, 0, TAIL, 0, y, 0, Math.abs(row), x * su + ou, (middle + y) * sv + ov)
    }
  }

  for (const side of [1, -1]) {
    const { pelvic } = trace
    if (!pelvic) {
      for (let i = 0; i < 4; i++) put(0.5, 0, 0, PAIR, 0, 0, 0, 0)
      continue
    }
    const [a, b, c, d] = pelvic
    for (const [root, tip, share] of [[a, d, 0], [b, c, 0], [a, d, 1], [b, c, 1]] as const) {
      const seen = share ? tip : root
      const dy = tip[1] - root[1]
      put(root[0], root[1] + 0.01, side * trace.wide * 0.1, PAIR, share * (tip[0] - root[0]), share * dy, share * side * Math.abs(dy) * 0.45, share, seen[0] * su + ou, seen[1] * sv + ov)
    }
  }

  for (const side of [1, -1]) {
    const { pectoral, fin } = trace
    for (let i = 0; i < LONG; i++) {
      for (let k = 0; k < BROAD; k++) {
        if (!pectoral || !fin) {
          put(0.3, 0, 0, SIDE, 0, 0, 0, 0, 0, 0, 0, side)
          continue
        }
        const a = i / (LONG - 1)
        const b = k / (BROAD - 1)
        const [x, y, long] = pectoral
        put(x, y, side * (flank(x, y) + 0.001), SIDE, a * long, (0.5 - b) * long, 0, a, fin[0] + a * fin[2], fin[1] + b * fin[3], 0, side)
      }
    }
  }

  const [ex, ey, er] = trace.eye
  for (const side of [1, -1]) {
    const dome = (x: number, y: number, r: number) => {
      const t = r / er
      const nz = Math.sqrt(Math.max(0.1, 1 - t * t * 0.55))
      put(x, y, side * (flank(x, y) - 0.0015 + er * 0.34 * (1 - t ** 3)), EYE, (x - ex) / er, (y - ey) / er, side * nz, 0)
    }
    dome(ex, ey, 0)
    for (const r of [0.62, 1]) for (let i = 0; i < RAYS; i++) dome(ex + Math.cos((i / RAYS) * 2 * Math.PI) * er * r, ey + Math.sin((i / RAYS) * 2 * Math.PI) * er * r, er * r)
  }
  if (at !== VERTICES) throw new Error('A fish has the wrong number of vertices')
}
