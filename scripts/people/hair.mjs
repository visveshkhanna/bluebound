import * as T from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { BONE, BONE_COUNT } from '../../src/view/character/skeleton.ts'

export const CHAINS = 16
export const LINKS = 6
const STEPS = 36
const LENGTH = 0.6
/** Locks nearer the head than this share need no soft edge, since others cover them. */
const SOFT = 0.66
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

/** Long wavy hair as strips of strands, grown from the scalp and laid over the head and back. */
export function longHair(skin, at, painted) {
  const rnd = random(77)
  const solid = surface(skin)
  const centre = at[BONE.head].clone().add(new T.Vector3(0, 0.115, -0.022))
  const root = rooter(skin, solid, centre, painted)
  const neck = at[BONE.neck]
  const strands = []
  const count = 400
  for (let tries = 0; strands.length < count && tries < 12000; tries++) {
    const d = spot(tries, -0.45)
    const r = root(d)
    if (!r || r.hair < 0.5) continue
    const front = Math.max(0, -d.z)
    const side = d.x + 0.05 * (rnd() - 0.5) >= 0.03 ? 1 : -1
    const layer = rnd()
    const top = smooth(-0.1, 0.7, d.y)
    const lift = 0.003 + (0.004 + 0.013 * layer) * top
    // Some locks from the temples fall before the shoulder, the rest go behind it.
    const ahead = front > 0.05 && Math.abs(d.x) > 0.5 && d.y < 0.62 && rnd() < 0.5
    const dir = flatTo(combed(d, side), r.normal).addScaledVector(r.normal, 0.35 * top).normalize()
    const p = r.point.clone().addScaledVector(r.normal, 0.0008)
    const path = [p.clone()], out = [r.normal.clone()]
    const length = LENGTH * (0.82 + 0.24 * rnd())
    const step = length / STEPS
    const fall = new T.Vector3(), here = new T.Vector3()
    for (let i = 1; i <= STEPS; i++) {
      here.copy(p).sub(centre).normalize()
      const low = smooth(centre.y - 0.01, centre.y - 0.13, p.y)
      const back = ahead ? -0.34 : 0.45 * smooth(0.06, -0.06, p.z - neck.z + 0.02)
      const tuck = ahead ? 0.5 * smooth(0.055, 0.1, Math.abs(p.x)) : 0.5 * smooth(0.045, 0.15, Math.abs(p.x))
      fall.set(-Math.sign(p.x) * tuck * low, -1, back * low).normalize()
      const want = ahead ? new T.Vector3(side * 0.1, -1, -0.12 + 0.5 * smooth(0.5, 0.2, Math.abs(here.x))) : combed(here, side)
      dir.lerp(want.normalize(), 0.32 * (1 - low)).lerp(fall, 0.05 + 0.3 * low).normalize()
      p.addScaledVector(dir, step)
      const widest = 0.08 + 0.022 * layer
      if (low > 0.3 && Math.abs(p.x) > widest) p.x += (Math.sign(p.x) * widest - p.x) * 0.6 * low
      const rise = smooth(0, 4, i)
      const gap = 0.0015 + (lift + 0.007 * low + 0.012 * layer * low) * rise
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
      out.push(solid.near(p).normal.clone().lerp(new T.Vector3(p.x, 0, p.z - neck.z + 0.02).normalize(), 0.5 + 0.3 * low).normalize())
    }
    strands.push({ path, out, layer, ahead, side, length, seed: rnd(), root: d })
  }

  const spread = (items, far, count) => {
    const picked = [0]
    while (picked.length < count) {
      let best = 0, most = -1
      items.forEach((a, i) => { const d = Math.min(...picked.map((g) => far(a, items[g]))); if (d > most) { most = d; best = i } })
      picked.push(best)
    }
    return picked
  }
  // Neighbouring strands gather into locks, which wave together and close up towards their ends.
  const apart = (a, b) => a.root.distanceTo(b.root) + 2 * a.path[18].distanceTo(b.path[18]) + (a.ahead === b.ahead ? 0 : 1)
  const centres = spread(strands, apart, 78)
  const locks = centres.map((c) => {
    const { path, out, root, ahead } = strands[c]
    const round = Math.atan2(root.x, root.z)
    return { path, out, phase: 2.2 * Math.sin(round * 2.3) + 1.3 * Math.sin(round * 5.1 + 2) + 1.1 * rnd(), wave: (ahead ? 0.115 : 0.135) + 0.03 * rnd(), big: 0.0125 + 0.008 * rnd(), hue: rnd(), turn: root.x > 0 ? 1 : -1 }
  })
  // Guides are the strands furthest from one another, so that they spread around the head.
  const guides = spread(strands, (a, b) => a.path[26].distanceTo(b.path[26]), CHAINS)
  const node = (i) => 4 + ((STEPS - 4) * i) / (LINKS - 1)
  const chains = guides.map((g) => Array.from({ length: LINKS }, (_, i) => strands[g].path[Math.round(node(i))].toArray()))

  const mesh = empty(at)
  const solidStrips = [], softStrips = []
  const order = strands.map((_, i) => i).sort((a, b) => strands[a].layer - strands[b].layer)
  for (const s of order) {
    const strand = strands[s]
    const { path, out, layer, seed, length } = strand
    const lock = locks[centres.map((c, k) => [apart(strand, strands[c]), k]).sort((a, b) => a[0] - b[0])[0][1]]
    const near = guides.map((g, k) => [k, path.reduce((a, p, i) => a + (i > 6 ? p.distanceTo(strands[g].path[i]) : 0), 0)]).sort((a, b) => a[1] - b[1])
    const wa = 1 / (near[0][1] + 0.02) ** 2, wb = 1 / (near[1][1] + 0.02) ** 2
    const share = wa / (wa + wb)
    // Loose strands lie outermost, where they soften the outline.
    const loose = layer > 0.84 || seed < 0.07
    const column = loose ? 3 : Math.floor(seed * 2.999)
    const base = mesh.part.length
    const across = new T.Vector3(), along = new T.Vector3(), off = new T.Vector3()
    // First the line it follows, then the strip around that.
    const line = path.map((p, i) => {
      const t = i / STEPS
      const gather = 0.72 * smooth(0.12, 0.6, t) * (loose ? 0.55 : 1)
      off.copy(p).sub(lock.path[i])
      const middle = lock.path[i].clone().addScaledVector(off, 1 - gather)
      along.copy(path[Math.min(STEPS, i + 1)]).sub(path[Math.max(0, i - 1)]).normalize()
      across.crossVectors(along, out[i]).normalize()
      const a = ((i * length) / STEPS / lock.wave) * Math.PI * 2 * lock.turn + lock.phase + (seed - 0.5) * (loose ? 1.6 : 0.7)
      const big = lock.big * smooth(0.06, 0.34, t) * (loose ? 1.25 : 1)
      middle.addScaledVector(across, Math.sin(a) * big).addScaledVector(out[i], (0.55 + 0.45 * Math.cos(a)) * big)
      if (i > 1) {
        const c = solid.near(middle)
        if (c.distance < 0.006) middle.addScaledVector(c.normal, 0.006 - c.distance)
      }
      // Wet, the strand loses its wave and joins the middle of its lock.
      const wet = lock.path[i].clone().addScaledVector(off, 0.5 - 0.3 * smooth(0.1, 0.7, t)).sub(middle).multiplyScalar(smooth(0.03, 0.3, t))
      return { p: middle, wet, a }
    })
    for (let i = 0; i <= STEPS; i++) {
      const t = i / STEPS
      const { p: c, wet, a } = line[i]
      along.copy(line[Math.min(STEPS, i + 1)].p).sub(line[Math.max(0, i - 1)].p).normalize()
      across.crossVectors(along, out[i]).normalize()
      const width = (0.0113 + 0.004 * Math.sin(t * Math.PI)) * (1 - 0.35 * t) * (0.8 + 0.5 * seed) * (loose ? 1.25 : 1)
      const tilt = Math.cos(a) * 0.35 * smooth(0.15, 0.5, t) + (seed - 0.5) * 0.3
      const edge = across.clone().addScaledVector(out[i], tilt).normalize()
      // Shaded mostly as one soft volume, or every strip would show as a ribbon.
      const round = c.y > centre.y - 0.08 ? c.clone().sub(centre) : new T.Vector3(c.x, 0, c.z - neck.z + 0.03)
      const n = out[i].clone().addScaledVector(across, -tilt * 0.6).addScaledVector(along, Math.sin(a) * 0.3 * smooth(0.15, 0.5, t)).normalize().lerp(round.normalize(), 0.45)
      const depth = (0.55 + 0.45 * smooth(0, 0.6, layer)) * (1 - 0.3 * smooth(centre.y, centre.y - 0.16, c.y) * (1 - layer)) * (1 - (0.24 - 0.24 * Math.cos(a)) * smooth(0.12, 0.4, t))
      const q = Math.max(0, ((i - 4) / (STEPS - 4)) * (LINKS - 1))
      const k = Math.min(LINKS - 2, Math.floor(q)), f = q - k
      const held = 1 - smooth(1, 5, i)
      const id = (chain, link) => BONE_COUNT + chain * LINKS + link
      const [A, B] = [near[0][0], near[1][0]]
      const skinned = held > 0.5 ? onHead : { bones: [id(A, k), id(A, k + 1), id(B, k), id(B, k + 1)], weights: [share * (1 - f), share * f, (1 - share) * (1 - f), (1 - share) * f] }
      for (const e of [-1, 0, 1]) {
        put(mesh, {
          p: c.clone().addScaledVector(edge, e * width).addScaledVector(out[i], e === 0 ? 0.0018 : 0), n: n.clone().addScaledVector(edge, e * 0.3),
          uv: [(column + 0.5 + e * 0.48) / 4, t * LOCKS * 0.99], along, ao: depth, tint: 0.5 + 0.5 * (lock.hue - 0.5) + 0.2 * (((seed * 7.3) % 1) - 0.5),
          ...skinned, morph: wet.clone().addScaledVector(edge, -e * width * 0.45 * smooth(0.1, 0.4, t)),
        })
      }
    }
    const strip = []
    // Locks that others cover bend in fewer places.
    const jump = layer < 0.4 ? 2 : 1
    for (let i = 0; i < STEPS; i += jump) for (const e of [0, 1]) {
      const a = base + i * 3 + e, b = a + jump * 3
      strip.push(a, b, a + 1, a + 1, b, b + 1)
    }
    // Outermost first, so that what it hides costs little.
    if (!loose) solidStrips.unshift(strip)
    if (loose || layer > SOFT) softStrips.push(strip)
  }
  return { mesh, chains, solid, root, centre, strips: [solidStrips.flat(), softStrips.flat()] }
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
export function hairline(mesh, { root, centre }) {
  const rnd = random(31)
  for (let tries = 0, n = 0; n < 330 && tries < 30000; tries++) {
    const d = spot(tries, -0.1)
    if (d.z > 0.15) continue
    const r = root(d)
    if (!r || r.hair < 0.16 || r.hair > 0.85) continue
    n++
    const side = d.x >= 0.03 ? 1 : -1
    const dir = flatTo(combed(d, side).add(new T.Vector3(rnd() - 0.5, rnd() - 0.5, 0).multiplyScalar(0.35)), r.normal)
    wisp(mesh, { p: r.point, n: r.normal, dir, length: 0.022 + 0.03 * rnd(), width: 0.0045 + 0.003 * rnd(), rings: 4, lift: 0.18, kind: 3, ao: 1, tint: 0.35 + 0.4 * rnd() })
  }
  void centre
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
      wisp(mesh, { p: f.p.addScaledVector(dir, -0.002), n: f.n, dir, length: 0.0065 + 0.003 * rnd(), width: 0.0015 + 0.0006 * rnd(), rings: 2, lift: 0.12, kind: 1, ao: 1, tint: 0.2 + 0.4 * rnd(), skinned: skinOf(f.p) })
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
  for (let c = 0; c < 3; c++) draw(c * w, 0, long, { strands: 210, u: even, lean: 26, bow: 30, thick: () => 1.3 + rnd() * 1.6, end: (u) => Math.min(1, 0.62 + 0.34 * rnd() + 0.1 * Math.min(u, 1 - u)), pinch: (t) => 1 - 0.7 * t * t })
  draw(3 * w, 0, long, { strands: 26, u: () => rnd(), lean: 90, bow: 70, thick: () => 0.9 + rnd() * 0.9, end: () => 0.5 + 0.5 * rnd(), pinch: (t) => 1 - 0.25 * t })
  const low = long + 8
  draw(0, low, short, { strands: 34, u: () => rnd(), lean: 70, bow: 20, thick: () => 3.5 + rnd() * 4, end: () => 0.55 + 0.45 * rnd(), pinch: (t) => 1 - 0.3 * t, edge: 0.14 })
  draw(w, low, short, { strands: 7, u: () => rnd(), lean: 60, bow: 30, thick: () => 9 + rnd() * 8, end: () => 0.7 + 0.3 * rnd(), pinch: () => 1, edge: 0.15 })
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
