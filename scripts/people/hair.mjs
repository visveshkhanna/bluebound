import * as T from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { BONE, BONE_COUNT } from '../../src/view/character/skeleton.ts'

export const CHAINS = 16
export const LINKS = 6
const STEPS = 44
/** Share of the strand picture, from the top, that holds full locks. Below it are short hairs. */
const LOCKS = 0.75
/** Longest step a shape or wet hair can take, which is what one byte spans. */
export const REACH = { face: 0.016, hair: 0.064 }

export function random(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t) }

/** A direction as two bytes. */
function octahedral(v) {
  const l = Math.abs(v.x) + Math.abs(v.y) + Math.abs(v.z)
  let x = v.x / l, y = v.y / l
  if (v.z < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)]
  return [x, y].map((c) => Math.round((c * 0.5 + 0.5) * 255))
}

export function surface(mesh) {
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(mesh.position.flatMap((p) => p.toArray()), 3))
  g.setIndex([...mesh.index])
  const bvh = new MeshBVH(g)
  const hit = {}
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), tri = new T.Triangle()
  return {
    bvh,
    /** The three corners of a triangle that a ray met, and how near the hit is to each. */
    corners(hit) {
      const ix = [0, 1, 2].map((k) => g.index.getX(hit.faceIndex * 3 + k))
      const [p, q, r] = ix.map((i) => mesh.position[i])
      const w = T.Triangle.getBarycoord(hit.point, p, q, r, new T.Vector3())
      return { ix, w: w ? w.toArray() : [1, 0, 0] }
    },
    /** Closest point, outward normal there and signed distance. */
    near(p) {
      bvh.closestPointToPoint(p, hit)
      const i = hit.faceIndex * 3, ix = g.index
      tri.set(a.fromBufferAttribute(g.attributes.position, ix.getX(i)), b.fromBufferAttribute(g.attributes.position, ix.getX(i + 1)), c.fromBufferAttribute(g.attributes.position, ix.getX(i + 2)))
      const normal = tri.getNormal(new T.Vector3())
      const d = p.clone().sub(hit.point)
      return { point: hit.point.clone(), normal, distance: d.dot(normal) < 0 ? -d.length() : d.length(), tri: hit.faceIndex }
    },
  }
}

const empty = (at) => ({ at, position: [], normal: [], uv: [], part: [], bones: [], weights: [], index: [], ao: [], kind: [], tint: [], morph: [] })
const still = new T.Vector3()

/** Adds one point of a strip. `along` is the way the strand runs. */
function put(mesh, { p, n, uv, along, ao = 1, tint = 0.5, bones, weights, morph = still }) {
  const [ox, oy] = octahedral(along)
  mesh.position.push(p.clone()); mesh.normal.push(n.clone().normalize()); mesh.uv.push(uv)
  mesh.part.push(ox); mesh.kind.push(oy / 255); mesh.ao.push(ao); mesh.tint.push(tint)
  mesh.bones.push(bones); mesh.weights.push(weights); mesh.morph.push(morph.clone())
}
const onHead = { bones: [BONE.head, 0, 0, 0], weights: [1, 0, 0, 0] }

/** Short strips: cell 0 tufts, 1 brow hairs, 2 lashes, 3 a few stray hairs. */
const cell = (k, e, t) => [(k + 0.5 + e * 0.46) / 4, LOCKS + 0.01 + (1 - LOCKS - 0.02) * t]

/** Where on the skin a ray towards the middle of the head lands, and how much hair is painted there. */
function rooter(skin, solid, centre, painted) {
  return (d) => {
    const hit = solid.bvh.raycastFirst(new T.Ray(centre.clone().addScaledVector(d, 0.3), d.clone().negate()), T.DoubleSide)
    if (!hit || hit.distance > 0.25) return
    const { ix, w } = solid.corners(hit)
    if (skin.part[ix[0]] !== 1 || skin.kind[ix[0]] > 0.5) return
    const uv = [0, 1].map((k) => ix.reduce((a, i, j) => a + skin.uv[i][k] * w[j], 0))
    const n = ix.reduce((a, i, j) => a.addScaledVector(skin.normal[i], w[j]), new T.Vector3()).normalize()
    return { point: hit.point.clone(), normal: n, hair: painted(uv, hit.point) }
  }
}
const spot = (tries, low) => {
  const y = 1 - (1 - low) * ((tries * 0.7548777) % 1), a = 2 * Math.PI * ((tries * 0.5698403) % 1), r = Math.sqrt(Math.max(0, 1 - y * y))
  return new T.Vector3(Math.cos(a) * r, y, Math.sin(a) * r)
}
const flatTo = (v, n) => v.addScaledVector(n, -v.dot(n)).normalize()

/** Which way long hair is combed at a point of the head: back from the face, then down. */
function combed(d, side) {
  const front = Math.max(0, -d.z)
  const down = Math.max(smooth(-0.3, 0.4, d.z), 0.6 * smooth(0.55, 0.95, Math.abs(d.x)))
  return new T.Vector3(d.x * (0.9 * front + 0.2), 0.3 * front, 1).multiplyScalar(1 - down).add(new T.Vector3(side * 0.06, -1, 0.15).multiplyScalar(down))
}

/** Sweep from a side part, round the skull, then down over the shoulders. */
export function longHair(skin, at, painted) {
  const rnd = random(77)
  const solid = surface(skin)
  const centre = at[BONE.head].clone().add(new T.Vector3(0, 0.11, -0.015))
  const root = rooter(skin, solid, centre, painted)
  const mesh = empty(at)
  const opaque = [], soft = []
  const crown = 14
  const start = centre.y - 0.037, fall = 0.114
  const rear = CHAINS - 2
  const curtain = (u, y, depth) => {
    const front = Math.abs(u) > 1
    const side = Math.sign(u)
    const around = Math.min(1, Math.abs(u))
    const low = smooth(start, 1.412, y)
    const tip = smooth(1.38, 1.02, y)
    const angle = around * 1.82
    const x = Math.sin(angle) * (0.083 + depth)
    const z = 0.043 + Math.cos(angle) * (0.098 + depth)
    const spread = front ? 0.087 - 0.033 * tip : around * (0.108 - 0.04 * tip)
    const back = front ? -0.046 - depth - 0.055 * smooth(1.45, 1.3, y)
      : 0.157 + depth - 0.016 * around ** 2 - 0.044 * smooth(1.35, 1.09, y)
    return new T.Vector3(side * (x + (spread - x) * low), y, z + (back - z) * low)
  }
  const chains = Array.from({ length: CHAINS }, (_, j) => {
    const u = j < rear ? (2 * j) / (rear - 1) - 1 : j === rear ? -1.1 : 1.1
    return Array.from({ length: LINKS }, (_, i) => curtain(u, start - i * fall, 0.015).toArray())
  })
  const attach = (u, y) => {
    if (y >= start) return onHead
    const q = Math.min(LINKS - 1, (start - y) / fall)
    const k = Math.min(LINKS - 2, Math.floor(q)), f = q - k
    const j = Math.abs(u) > 1 ? (u < 0 ? rear : rear + 1) : (u + 1) * 0.5 * (rear - 1)
    const a = Math.floor(j), g = j - a
    const b = Math.min(a + 1, CHAINS - 1)
    const id = (chain) => BONE_COUNT + chain * LINKS + k
    return { bones: [id(a), id(a) + 1, id(b), id(b) + 1], weights: [(1 - f) * (1 - g), f * (1 - g), (1 - f) * g, f * g] }
  }
  const groups = 68
  for (let layer = 0; layer < 8; layer++) for (let j = 0; j < groups; j++) {
    const front = j < 5
    const centreU = front ? (j < 3 ? -1.1 : 1.1) : (j - 4.5) * 2 / (groups - 5) - 1
    const u = centreU + (rnd() - 0.5) * 0.025
    const side = Math.sign(u)
    const loose = layer >= 6
    const column = front ? (layer < 6 ? 2 : 3) : layer < 3 ? 0 : layer < 5 ? 1 : layer < 7 ? 2 : 3
    const height = (layer + rnd()) / 8
    const depth = 0.004 + height * 0.031
    const angle = Math.min(1, Math.abs(u)) * 1.82
    const startAngle = 0.68 - 1.36 * Math.abs(u) + (rnd() - 0.5) * 0.205
    const part = new T.Vector3(0.085 + 0.045 * Math.sin(j) + side * rnd() * 0.075, Math.cos(startAngle), Math.sin(startAngle)).normalize()
    const end = new T.Vector3(side * Math.sin(angle), -0.35, Math.cos(angle)).normalize()
    const points = []
    for (let i = 0; i <= crown; i++) {
      const t = i / crown
      const d = part.clone().lerp(end, t).normalize()
      const r = root(d)
      const p = r?.point ?? centre.clone().addScaledVector(d, 0.09)
      const lift = (0.004 + depth * 0.55 + 0.003 * Math.sin(j * 0.73 + t * 5)) * smooth(0, 0.35, t)
      p.addScaledVector(d, lift - 0.001)
      p.lerp(curtain(u, start + (1 - t) * 0.19, depth), smooth(0.63, 1, t))
      points.push(p)
    }
    const bottom = front ? 1.298 + 0.106 * rnd() + (u > 0 ? 0.085 : 0)
      : 1.01 + 0.046 * Math.abs(u) + 0.09 * Math.sin(j * 0.65 + 0.25 * layer) ** 2 + 0.058 * rnd()
    for (let i = crown + 1; i <= STEPS; i++) {
      const y = start + (bottom - start) * (i - crown) / (STEPS - crown)
      points.push(curtain(u, y, depth))
    }
    for (let pass = 0; pass < 3; pass++) {
      const copy = points.map((p) => p.clone())
      for (let i = 1; i <= crown + 2; i++) points[i].lerp(copy[i - 1].lerp(copy[i + 1], 0.5), 0.6)
    }
    const phase = 0.86 * Math.sin(j * 0.71) + 2.5 * Math.sin(centreU * 5) + 0.34 * layer + 0.5 * rnd()
    const wave = 30 + 2.5 * Math.sin(j * 0.5) + rnd() * 1.8
    const amplitude = (0.012 + 0.006 * rnd()) * (front ? 0.78 : loose ? 1.35 : 1)
    const hue = 0.5 + 0.23 * Math.sin(0.83 * j) + (rnd() - 0.5) * 0.44
    const width = (0.0035 + 0.002 * rnd()) * (front ? 1.25 : layer < 3 ? 1.85 : 1)
    const line = points.map((p, i) => {
      const low = smooth(1.64, 1.42, p.y)
      const n = p.clone().sub(centre).normalize().lerp(new T.Vector3(u * 0.55, 0, front ? -1 : 1).normalize(), low).normalize()
      const a = (start - p.y) * wave + phase
      const offset = new T.Vector3(Math.sin(a) * amplitude, 0, 0.64 * Math.cos(a) * amplitude)
      offset.multiplyScalar(smooth(1.68, 1.47, p.y))
      if (loose) offset.addScaledVector(n, 0.006 * Math.sin(a * 1.3 + j) * smooth(0, 7, i))
      const wet = offset.clone().multiplyScalar(-0.61).addScaledVector(n, -depth * 0.34 * smooth(0, crown, i))
      return { p: p.add(offset), n, wet, a }
    })
    const base = mesh.part.length
    const strip = []
    for (let i = 0; i <= STEPS; i++) {
      const { p, n, wet, a } = line[i]
      const t = i / STEPS
      const along = line[Math.min(STEPS, i + 1)].p.clone().sub(line[Math.max(0, i - 1)].p).normalize()
      const across = new T.Vector3().crossVectors(n, along).normalize()
      const edge = across.clone().addScaledVector(n, 0.27 * Math.cos(a)).normalize()
      const radius = width * (0.45 + 0.55 * smooth(0, 0.18, t)) * (1 - 0.88 * smooth(0.54, 1, t))
      const shade = (0.49 + 0.51 * height) * (1 - smooth(0.19, 0.48, t) * 0.19 * (1 - Math.cos(a)))
      const skinned = attach(u, p.y)
      for (const e of [-1, 1]) {
        put(mesh, {
          p: p.clone().addScaledVector(edge, e * radius), n: n.clone().addScaledVector(across, e * 0.16),
          uv: [(column + 0.5 + e * 0.49) / 4, t * LOCKS * 0.99], along, ao: shade, tint: hue,
          ...skinned, morph: wet.clone().addScaledVector(edge, -e * radius * 0.22 * smooth(0.2, 0.5, t)),
        })
      }
      if (!i) continue
      const k = base + 2 * (i - 1)
      strip.push(k, k + 2, k + 1, k + 1, k + 2, k + 3)
    }
    if (column < 2) opaque.unshift(strip)
    soft.push(column === 0 ? strip.slice(6 * Math.floor(STEPS * 0.53)) : strip)
  }
  return { mesh, chains, root, strips: [opaque.flat(), soft.flat()] }
}

/** One short strip lying on the skin: from `p`, running `dir`, bending back towards the surface. */
function wisp(mesh, { p, n, dir, length, width, rings, lift, kind, ao, tint, skinned = onHead }) {
  const base = mesh.part.length
  const across = new T.Vector3().crossVectors(dir, n).normalize()
  const at = p.clone(), along = new T.Vector3()
  for (let i = 0; i < rings; i++) {
    const t = i / (rings - 1)
    along.copy(dir).addScaledVector(n, lift * (1 - 1.5 * t)).normalize()
    for (const e of [-1, 1]) put(mesh, { p: at.clone().addScaledVector(across, e * width * (1 - 0.3 * t)), n: n.clone().addScaledVector(across, e * 0.3), uv: cell(kind, e, t), along, ao: ao * (0.85 + 0.15 * t), tint, ...skinned })
    at.addScaledVector(along, length / (rings - 1))
  }
  for (let i = 0; i < rings - 1; i++) {
    const a = base + i * 2
    mesh.index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
  }
}

/** Fine hairs along the edge of long hair, so that it does not start at a line. */
export function hairline(mesh, { root }) {
  const rnd = random(31)
  for (let tries = 0, n = 0; n < 330 && tries < 30000; tries++) {
    const d = spot(tries, -0.1)
    if (d.z > 0.15) continue
    const r = root(d)
    if (!r || r.hair < 0.16 || r.hair > 0.85) continue
    n++
    const side = d.x >= 0.03 ? 1 : -1
    const dir = flatTo(combed(d, side).add(new T.Vector3(rnd() - 0.5, rnd() - 0.5, 0).multiplyScalar(0.35)), r.normal)
    wisp(mesh, { p: r.point, n: r.normal, dir, length: 0.022 + 0.03 * rnd(), width: 0.003 + 0.002 * rnd(), rings: 4, lift: 0.32, kind: 3, ao: 1, tint: 0.35 + 0.4 * rnd() })
  }
}

/** Cropped hair as thousands of small tufts, longer on top. Every other one has a soft edge. */
export function shortHair(skin, at, painted) {
  const rnd = random(12)
  const solid = surface(skin)
  const centre = at[BONE.head].clone().add(new T.Vector3(0, 0.105, -0.012))
  const root = rooter(skin, solid, centre, painted)
  const mesh = empty(at), eye = at[BONE.eyeR]
  for (let tries = 0, n = 0; n < 5200 && tries < 60000; tries++) {
    const d = spot(tries, -0.62)
    const r = root(d)
    // Not in or behind the ears, where the skin turns away from the middle of the head.
    if (!r || r.hair < 0.6 + 0.2 * rnd() || r.normal.dot(d) < 0.62 || (Math.abs(r.point.x) > 0.074 && Math.hypot((r.point.y - eye.y + 0.014) / 0.042, (r.point.z - eye.z - 0.088) / 0.029) < 1)) continue
    // Painted stubble below the temples is enough for sideburns.
    if (r.point.y < eye.y - 0.018 && r.point.z < eye.z + 0.1) continue
    n++
    const top = smooth(0.35, 0.8, d.y)
    const crown = smooth(0.2, 0.55, d.z)
    const dir = new T.Vector3(-0.35 * top + (rnd() - 0.5) * 0.7, -1 * (1 - top), (-0.9 * (1 - crown) + 0.5 * crown) * top + 0.35 * (1 - top) + (rnd() - 0.5) * 0.5)
    flatTo(dir, r.normal)
    const length = 0.007 + 0.011 * top * (0.7 + 0.5 * rnd())
    wisp(mesh, { p: r.point.clone().addScaledVector(r.normal, -0.0005), n: r.normal, dir, length, width: 0.0028 + 0.0015 * rnd(), rings: 3, lift: 0.3 + 0.5 * top, kind: 0, ao: 0.8 + 0.2 * rnd(), tint: 0.3 + 0.4 * rnd() })
  }
  return mesh
}

/** The edge of each lid as seen from the front, from the inner corner outwards. */
function openings(skin, solid, at) {
  const ray = new T.Ray()
  ray.direction.set(0, 0, 1)
  const isEye = (hit) => solid.corners(hit).ix.every((i) => skin.kind[i] > 0.5)
  return [[BONE.eyeR, 1], [BONE.eyeL, -1]].map(([bone, side]) => {
    const c = at[bone]
    const upper = [], lower = []
    for (let out = -0.0115; out <= 0.0151; out += 0.0011) {
      let high, low, last
      for (let dy = 0.012; dy > -0.012; dy -= 0.0001) {
        ray.origin.set(c.x + side * out, c.y + dy, c.z - 0.1)
        const hit = solid.bvh.raycastFirst(ray, T.DoubleSide)
        if (!hit) continue
        const eye = isEye(hit)
        if (eye && !high) high = last
        if (!eye && high && !low) low = hit.point.clone()
        last = hit.point.clone()
      }
      if (high && low) (upper.push(high), lower.push(low))
    }
    return { c, side, upper, lower }
  })
}

/** Lashes along both lids and hairs over the painted brows. */
export function lashes(mesh, skin, at, sex, colour) {
  const rnd = random(8)
  const solid = surface(skin)
  const lids = skin.position.map((_, i) => i).filter((i) => skin.part[i] === 1 && skin.kind[i] < 0.5 && skin.position[i].distanceTo(at[BONE.lids]) < 0.07)
  const skinOf = (p) => {
    const i = lids.reduce((a, b) => (skin.position[b].distanceToSquared(p) < skin.position[a].distanceToSquared(p) ? b : a))
    return { bones: [...skin.bones[i]], weights: [...skin.weights[i]] }
  }
  const long = sex === 'woman' ? 0.0088 : 0.0062
  for (const { side, upper, lower } of openings(skin, solid, at)) {
    for (const [edge, up, length] of [[upper, 1, long], [lower, -1, long * 0.45]]) {
      const base = mesh.part.length
      const n = edge.length
      edge.forEach((p, i) => {
        const s = i / (n - 1)
        // Longest and most swept towards the outer corner.
        const l = length * (0.55 + 0.6 * Math.sin(Math.PI * Math.min(1, s * 0.72 + 0.12)))
        const sweep = side * (s - 0.35) * 0.9
        const skinned = skinOf(p)
        const line = [new T.Vector3(0, up * 0.0007, -0.0002), new T.Vector3(sweep * 0.3, up * (up > 0 ? 0.02 : 0.25), -0.5), new T.Vector3(sweep * 0.8, up * (up > 0 ? 0.55 : 0.6), -0.86)]
        line.forEach((q, r) => put(mesh, {
          p: p.clone().add(r ? q.multiplyScalar(l) : q), n: new T.Vector3(0, 0.3, -1), uv: [(2 + 0.03 + 0.94 * s) / 4, cell(2, 0, r / 2)[1]],
          along: new T.Vector3(sweep, up * 0.5, -1).normalize(), ao: 0.8, tint: 0, ...skinned,
        }))
      })
      for (let i = 0; i < n - 1; i++) for (const r of [0, 1]) {
        const a = base + i * 3 + r
        mesh.index.push(a, a + 3, a + 1, a + 1, a + 3, a + 4)
      }
    }
  }
  // Brow hairs grow where the picture is darker than the skin around it.
  const eye = at[BONE.eyeR]
  const ray = new T.Ray()
  ray.direction.set(0, 0, 1)
  const found = []
  for (let x = 0.008; x < 0.062; x += 0.0009) for (let y = 0.011; y < 0.036; y += 0.0009) for (const side of [1, -1]) {
    ray.origin.set(side * x, eye.y + y, eye.z - 0.12)
    const hit = solid.bvh.raycastFirst(ray, T.DoubleSide)
    if (!hit) continue
    const { ix, w } = solid.corners(hit)
    const uv = [0, 1].map((k) => ix.reduce((a, i, j) => a + skin.uv[i][k] * w[j], 0))
    found.push({ side, x, y, p: hit.point.clone(), n: ix.reduce((a, i, j) => a.addScaledVector(skin.normal[i], w[j]), new T.Vector3()).normalize(), light: colour(uv) })
  }
  const columns = new Map()
  for (const f of found) { const k = `${f.side}${f.x.toFixed(4)}`; columns.set(k, [...(columns.get(k) ?? []), f]) }
  let hairs = 0
  for (const list of columns.values()) {
    const lights = list.map((f) => f.light).sort((a, b) => a - b)
    const plain = lights[Math.floor(lights.length * 0.75)]
    for (const f of list) {
      const dark = 1 - f.light / plain
      if (dark < (sex === 'woman' ? 0.2 : 0.13) || rnd() > Math.min(1, dark * 2.2) * (sex === 'woman' ? 0.2 : 0.3)) continue
      hairs++
      const out = smooth(0.012, 0.03, f.x)
      const dir = flatTo(new T.Vector3(f.side * (0.35 + 0.65 * out), 0.75 - 0.95 * out + (rnd() - 0.5) * 0.3, 0.1), f.n)
      wisp(mesh, { p: f.p.addScaledVector(dir, -0.002), n: f.n, dir, length: 0.0065 + 0.003 * rnd(), width: 0.0015 + 0.0006 * rnd(), rings: 2, lift: 0.12, kind: 1, ao: 1, tint: 0.4 + 0.4 * rnd(), skinned: skinOf(f.p) })
    }
  }
  return hairs
}

/** Strand picture: shade, strand number, root-to-tip, coverage. Four long locks above four kinds of short hair. */
export function strandTexture(width = 1024, height = 1024) {
  const rnd = random(5)
  const colour = new Float32Array(width * height * 4)
  const w = width / 4
  const draw = (left, top, tall, { strands, u, lean, bow, thick, end, pinch, edge = 0.05, shade = () => 0.2 + 0.8 * rnd() }) => {
    for (let s = 0; s < strands; s++) {
      const at = u(s), x0 = w * (edge + (1 - 2 * edge) * at)
      const l = (rnd() - 0.5) * lean, b = (rnd() - 0.5) * bow, f = 1 + rnd() * 2, ph = rnd() * 6
      const stop = end(at), tone = shade(), id = rnd(), wide = thick()
      for (let y = 0; y < tall * stop; y++) {
        const t = y / tall
        const x = w / 2 + (x0 - w / 2 + l * t + b * Math.sin(t * f * 3 + ph) * t) * pinch(t)
        const body = wide * Math.min(1, (stop - t) / stop * 3) * Math.min(1, 0.4 + y / (tall * 0.03))
        for (let i = Math.floor(x - 3); i <= x + 3; i++) {
          if (i < 1 || i >= w - 1) continue
          const a = Math.max(0, Math.min(1, body / 2 + 0.5 - Math.abs(i + 0.5 - x))) * Math.min(1, body)
          if (a <= 0) continue
          const o = ((top + y) * width + left + i) * 4
          colour[o] += (tone - colour[o]) * a
          colour[o + 1] += (id - colour[o + 1]) * a
          colour[o + 2] = t
          colour[o + 3] = Math.max(colour[o + 3], a)
        }
      }
    }
  }
  const long = Math.floor(height * LOCKS) - 4, short = height - long - 8
  const even = (s) => { const e = ((s * 0.618 + rnd() * 0.2) % 1) * 2 - 1; return 0.5 + 0.5 * Math.sign(e) * Math.abs(e) ** 1.15 }
  for (let c = 0; c < 4; c++) draw(c * w, 0, long, {
    strands: [190, 145, 65, 12][c], u: even, lean: 21, bow: 36,
    thick: () => 2 + 2 * rnd(), end: () => 0.72 + 0.28 * rnd(), pinch: (t) => 1 - 0.18 * t,
  })
  // Dense roots, soft edges and increasingly isolated fibres near the tips.
  for (let y = 0; y < long; y++) for (let x = 0; x < width; x++) {
    const o = (y * width + x) * 4, c = Math.floor(x / w), t = y / long
    const u = Math.abs((x % w) / w - 0.5) * 2
    const core = smooth(0.97, 0.42, u + 0.45 * smooth(0.53, 0.82, t))
    const root = smooth(0, 0.028, t)
    const tip = smooth(1, 0.57, t)
    const fibre = colour[o + 3]
    const group = 0.12 * Math.sin(x * 0.17 + 2 * Math.sin(7 * t)) + 0.08 * Math.sin(x * 0.38 + t * 7)
    colour[o] = Math.min(1, Math.max(0.05, (fibre ? colour[o] : 0.47) + group))
    colour[o + 3] = root * tip * (c < 2 ? Math.max(core, fibre * (0.47 + 0.51 * core)) : fibre * 0.58 * smooth(1, 0.8, u))
  }
  const low = long + 8
  draw(0, low, short, { strands: 34, u: () => rnd(), lean: 70, bow: 20, thick: () => 3.5 + rnd() * 4, end: () => 0.55 + 0.45 * rnd(), pinch: (t) => 1 - 0.3 * t, edge: 0.14 })
  draw(w, low, short, { strands: 7, u: () => rnd(), lean: 60, bow: 30, thick: () => 6 + rnd() * 5, end: () => 0.7 + 0.3 * rnd(), pinch: () => 1, edge: 0.15 })
  draw(2 * w, low, short, { strands: 74, u: (s) => s / 73, lean: 14, bow: 10, thick: () => 1.3 + rnd() * 1.2, end: () => 0.45 + 0.55 * rnd(), pinch: () => 1, edge: 0.01, shade: () => 0.3 })
  // The lid's own edge, where lashes are too close together to tell apart.
  for (let y = 0; y < short * 0.1; y++) for (let i = 1; i < w - 1; i++) {
    const o = ((low + y) * width + 2 * w + i) * 4
    colour[o + 3] = Math.max(colour[o + 3], 0.85 * (1 - y / (short * 0.1)) * Math.min(1, Math.min(i, w - i) / 20))
  }
  draw(3 * w, low, short, { strands: 7, u: () => rnd(), lean: 90, bow: 50, thick: () => 4 + rnd() * 3, end: () => 0.5 + 0.5 * rnd(), pinch: () => 1, edge: 0.15 })
  const data = Buffer.alloc(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const a = colour[i * 4 + 3], y = Math.floor(i / width)
    data[i * 4] = 255 * (a > 0 ? colour[i * 4] : 0.5)
    data[i * 4 + 1] = 255 * (a > 0 ? colour[i * 4 + 1] : 0.5)
    data[i * 4 + 2] = 255 * (y < low ? Math.min(1, y / long) : (y - low) / short)
    data[i * 4 + 3] = 255 * a
  }
  return { data, width, height }
}
