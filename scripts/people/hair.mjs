import * as T from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { BONE, BONE_COUNT } from '../../src/view/character/skeleton.ts'

export const CHAINS = 12
export const LINKS = 5
const STEPS = 36
const LENGTH = 0.6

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

/** Long wavy hair as strips of strands, grown from the scalp and laid over the head and back. */
export function longHair(skin, at) {
  const rnd = random(77)
  const solid = surface(skin)
  const centre = at[BONE.head].clone().add(new T.Vector3(0, 0.115, -0.022))
  const strands = []
  const count = 420
  for (let n = 0, tries = 0; n < count && tries < 9000; tries++) {
    // Even directions over the upper half of the head, limited to where hair grows.
    const y = 1 - 1.45 * ((tries * 0.7548777) % 1), angle = 2 * Math.PI * ((tries * 0.5698403) % 1)
    const r = Math.sqrt(Math.max(0, 1 - y * y))
    const d = new T.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r)
    const front = Math.max(0, -d.z)
    if (d.y < -0.25 + 0.95 * front ** 0.6 + 0.1 * Math.abs(d.x)) continue
    const ray = new T.Ray(centre.clone().addScaledVector(d, 0.3), d.clone().negate())
    const hit = solid.bvh.raycastFirst(ray, T.DoubleSide)
    if (!hit || hit.distance > 0.25) continue
    n++
    const root = hit.point
    const side = d.x + 0.06 * (rnd() - 0.5) >= -0.05 ? 1 : -1
    const layer = rnd()
    const lift = 0.004 + 0.02 * layer * smooth(-0.2, 0.7, d.y) * (1 - 0.75 * front)
    // Locks from the front corners may fall before the shoulder, the rest go behind it.
    const ahead = front > 0.25 && rnd() < 0.5
    // Combed away from the parting in front, straight down behind.
    const behind = smooth(0.1, 0.65, d.z)
    const dir = new T.Vector3(side * (0.75 - 0.6 * Math.abs(d.x)) * (1 - 0.85 * behind), 0.1 - 0.5 * Math.abs(d.x) - 0.9 * behind, 0.5 + 0.5 * front - 0.4 * behind).normalize()
    const p = root.clone().addScaledVector(d, lift * 0.6)
    const path = [p.clone()], out = [d.clone()]
    const length = LENGTH * (0.84 + 0.2 * rnd()) * (1 - 0.1 * front)
    const step = length / STEPS
    const fall = new T.Vector3()
    for (let i = 1; i <= STEPS; i++) {
      const low = smooth(centre.y + 0.02, centre.y - 0.12, p.y)
      const back = ahead ? -0.42 : 0.4 * smooth(0.06, -0.06, p.z - at[BONE.neck].z + 0.02)
      const tuck = ahead ? 0.45 * smooth(0.06, 0.11, Math.abs(p.x)) : 0.5 * smooth(0.05, 0.17, Math.abs(p.x))
      fall.set(-Math.sign(p.x) * tuck * low, -1, back * low).normalize()
      dir.lerp(fall, 0.1 + 0.25 * low).normalize()
      p.addScaledVector(dir, step)
      // Falls in front of the shoulder or behind it, never over the top.
      const widest = 0.088 + 0.02 * layer
      if (low > 0.3 && Math.abs(p.x) > widest) p.x += (Math.sign(p.x) * widest - p.x) * 0.6 * low
      const gap = lift + 0.006 * low + 0.012 * layer * low
      for (let k = 0; k < 2; k++) {
        const c = solid.near(p)
        // Lies on the head until it falls past the jaw, then only keeps clear of the body.
        const most = gap + 0.002 + 0.25 * low
        if (c.distance < gap) p.addScaledVector(c.normal, Math.min(0.03, gap - c.distance))
        else if (c.distance > most) p.addScaledVector(c.normal, Math.max(-0.02, most - c.distance))
      }
      const moved = p.clone().sub(path.at(-1))
      p.copy(path.at(-1)).addScaledVector(moved.normalize(), step)
      dir.lerp(moved, 0.6).normalize()
      path.push(p.clone())
      const c = solid.near(p)
      const o = c.normal.clone().lerp(new T.Vector3(p.x, 0, p.z - at[BONE.neck].z + 0.02).normalize(), 0.5 + 0.3 * low)
      out.push(o.normalize())
    }
    strands.push({ path, out, layer, ahead, side, angle, length, seed: rnd(), root: d })
  }

  // Guides are the strands furthest from one another, so that they spread around the head.
  const ends = strands.map((s) => s.path[26])
  const guides = [ends.reduce((a, e, i) => (e.z > ends[a].z ? i : a), 0)]
  while (guides.length < CHAINS) {
    let best = 0, far = -1
    ends.forEach((e, i) => { const d = Math.min(...guides.map((g) => e.distanceTo(ends[g]))); if (d > far) { far = d; best = i } })
    guides.push(best)
  }
  const node = (i) => 5 + ((STEPS - 5) * i) / (LINKS - 1)
  const chains = guides.map((g) => Array.from({ length: LINKS }, (_, i) => strands[g].path[Math.round(node(i))].toArray()))

  const mesh = { at, position: [], normal: [], uv: [], part: [], bones: [], weights: [], index: [], ao: [], kind: [], tint: [] }
  const order = strands.map((_, i) => i).sort((a, b) => strands[a].layer - strands[b].layer)
  for (const s of order) {
    const { path, out, layer, seed, length } = strands[s]
    const near = guides.map((g, k) => [k, path.reduce((a, p, i) => a + (i > 8 ? p.distanceTo(strands[g].path[i]) : 0), 0)]).sort((a, b) => a[1] - b[1])
    const wa = 1 / (near[0][1] + 0.02) ** 2, wb = 1 / (near[1][1] + 0.02) ** 2
    const share = wa / (wa + wb)
    const column = Math.floor(seed * 4)
    const base = mesh.part.length
    const phase = near[0][0] * 1.7 + layer * 1.5 + seed * 1.1
    const wave = 0.125 + 0.045 * ((near[0][0] * 0.37) % 1)
    const across = new T.Vector3(), along = new T.Vector3()
    for (let i = 0; i <= STEPS; i++) {
      const t = i / STEPS
      along.copy(path[Math.min(STEPS, i + 1)]).sub(path[Math.max(0, i - 1)]).normalize()
      across.crossVectors(along, out[i]).normalize()
      const a = ((i * length) / STEPS / wave) * Math.PI * 2 + phase
      const big = 0.019 * smooth(0.2, 0.62, t)
      const c = path[i].clone().addScaledVector(across, Math.sin(a) * big).addScaledVector(out[i], (0.5 + 0.5 * Math.cos(a)) * big * 0.75)
      const width = (0.017 + 0.007 * Math.sin(t * Math.PI)) * (1 - 0.25 * t) * (0.85 + 0.4 * seed)
      // The strip twists with the wave, which is what catches the light in bands.
      const tilt = Math.cos(a) * 0.5 * smooth(0.2, 0.6, t)
      const edge = across.clone().addScaledVector(out[i], tilt).normalize()
      const n = out[i].clone().addScaledVector(across, -tilt * 0.8).addScaledVector(along, Math.sin(a) * 0.35 * smooth(0.2, 0.6, t)).normalize()
      const depth = 0.42 + 0.58 * smooth(0, 0.55, layer)
      const q = Math.max(0, ((i - 5) / (STEPS - 5)) * (LINKS - 1))
      const k = Math.min(LINKS - 2, Math.floor(q)), f = q - k
      const held = 1 - smooth(1, 6, i)
      for (const e of [-1, 0, 1]) {
        mesh.position.push(c.clone().addScaledVector(edge, e * width).addScaledVector(out[i], e === 0 ? 0.0025 : 0))
        mesh.normal.push(n.clone().addScaledVector(edge, e * 0.45).normalize())
        mesh.uv.push([(column + 0.5 + e * 0.48) / 4, t])
        const [ox, oy] = octahedral(along)
        mesh.part.push(ox); mesh.tint.push((seed * 7.3) % 1); mesh.ao.push(depth); mesh.kind.push(oy / 255)
        const id = (chain, link) => BONE_COUNT + chain * LINKS + link
        if (held > 0.5) { mesh.bones.push([BONE.head, 0, 0, 0]); mesh.weights.push([1, 0, 0, 0]) }
        else {
          const [A, B] = [near[0][0], near[1][0]]
          mesh.bones.push([id(A, k), id(A, k + 1), id(B, k), id(B, k + 1)])
          mesh.weights.push([share * (1 - f), share * f, (1 - share) * (1 - f), (1 - share) * f])
        }
      }
    }
    for (let i = 0; i < STEPS; i++) for (const e of [0, 1]) {
      const a = base + i * 3 + e
      mesh.index.push(a, a + 3, a + 1, a + 1, a + 3, a + 4)
    }
  }
  // Coarser versions drop inner strips and every other ring.
  const strip = (STEPS * 4) * 3
  const total = strands.length
  const coarse = (keep, skip, flat) => {
    const ix = []
    for (let s = 0; s < total; s++) {
      if (!keep(s)) continue
      const base = s * (STEPS + 1) * 3
      for (let i = 0; i < STEPS; i += skip) {
        const a = base + i * 3, b = base + Math.min(STEPS, i + skip) * 3
        if (flat) ix.push(a, b, a + 2, a + 2, b, b + 2)
        else ix.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2)
      }
    }
    return ix
  }
  mesh.lods = [mesh.index, coarse((s) => s % 2 === 0, 2, true), coarse((s) => s % 5 === 0, 4, true)]
  if (strip * total !== mesh.index.length) throw new Error('hair strips')
  return { mesh, chains }
}

/** Strand picture: shade, strand number, root-to-tip, coverage. */
export function strandTexture(width = 1024, height = 1024) {
  const rnd = random(5)
  const colour = new Float32Array(width * height * 4)
  const w = width / 4
  for (let c = 0; c < 4; c++) {
    const strands = 165
    for (let s = 0; s < strands; s++) {
      // Thinner towards both edges, so that a lock has no hard side.
      const even = ((s * 0.618 + rnd() * 0.2) % 1) * 2 - 1
      const u = 0.5 + 0.5 * Math.sign(even) * Math.abs(even) ** 1.25
      const x0 = 5 + (w - 10) * u
      const lean = (rnd() - 0.5) * 26, bow = (rnd() - 0.5) * 26, f = 1 + rnd() * 2, ph = rnd() * 6
      const edge = Math.min(u, 1 - u) * 2
      const end = Math.min(1, 0.55 + 0.4 * rnd() + 0.12 * edge)
      const shade = 0.25 + 0.75 * rnd(), id = rnd(), thick = 0.7 + rnd() * 1.1
      for (let y = 0; y < height * end; y++) {
        const t = y / height
        const pinch = 1 - 0.28 * t
        const x = w / 2 + (x0 - w / 2 + lean * t + bow * Math.sin(t * f * 3 + ph) * t) * pinch
        const fade = Math.min(1, (end - t) * 9) * Math.min(1, y / 10)
        for (let i = Math.floor(x - 3); i <= x + 3; i++) {
          if (i < 1 || i >= w - 1) continue
          const a = Math.max(0, Math.min(1, thick + 0.5 - Math.abs(i - x))) * fade
          if (a <= 0) continue
          const o = (y * width + c * w + i) * 4
          colour[o] += (shade - colour[o]) * a
          colour[o + 1] += (id - colour[o + 1]) * a
          colour[o + 2] = t
          colour[o + 3] = Math.max(colour[o + 3], a)
        }
      }
    }
  }
  const data = Buffer.alloc(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const a = colour[i * 4 + 3]
    data[i * 4] = 255 * (a > 0 ? colour[i * 4] : 0.5)
    data[i * 4 + 1] = 255 * (a > 0 ? colour[i * 4 + 1] : 0.5)
    data[i * 4 + 2] = 255 * (Math.floor(i / width) / height)
    data[i * 4 + 3] = 255 * a
  }
  return { data, width, height }
}
