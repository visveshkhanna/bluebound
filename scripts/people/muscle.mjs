import * as T from 'three'
import { blur } from './face.mjs'
import { BONE, BONES } from '../../src/view/character/skeleton.ts'

const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
/** Rises from `a` to `b`, then falls from `c` to `d`. */
const hump = (a, b, c, d, v) => smooth(a, b, v) * smooth(d, c, v)
const ARM = /^(cap|arm|fore|twist|hand|thumb|fing|tips)/
const LEG = /^(hip|thigh|shin|foot|toes)[RL]$/

/** Metres that each muscle stands out, by body. */
const BUILT = {
  man: { lat: 0.035, waist: 0.07, spine: 0.005, delt: 0.006, calf: 0.01, thigh: 0.007, relief: 1.7, middle: -0.02 },
  woman: { lat: 0.013, waist: 0.0, spine: 0.0025, delt: 0.0025, calf: 0.005, thigh: 0.002, relief: 0.9, middle: 0.02 },
}

/** Heights up the torso are written for him and scaled to her by the joints either side. */
const level = (at, y) => 1.015 + ((y - at[BONE.spine].y) * 0.413) / (at[BONE.armR].y - at[BONE.spine].y)

const share = (mesh, i, kind) => mesh.bones[i].reduce((a, b, k) => a + (kind.test(BONES[b][0]) ? mesh.weights[i][k] : 0), 0)

/** Normals that ignore texture seams. */
function welded(mesh) {
  const sums = new Map()
  const key = mesh.position.map((p) => p.toArray().map((v) => Math.round(v * 1e5)).join())
  const own = key.map((k) => sums.get(k) ?? (sums.set(k, new T.Vector3()), sums.get(k)))
  return () => {
    for (const s of sums.values()) s.set(0, 0, 0)
    const ab = new T.Vector3(), ac = new T.Vector3()
    for (let t = 0; t < mesh.index.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((e) => mesh.index[t + e])
      ab.subVectors(mesh.position[b], mesh.position[a])
      ac.subVectors(mesh.position[c], mesh.position[a])
      ab.cross(ac)
      for (const i of new Set([own[a], own[b], own[c]])) i.add(ab)
    }
    return own.map((n) => n.clone().normalize())
  }
}

/** Gives a swimmer's body the back, waist and legs of someone who swims every day, as far as `strength` says. */
export function sculpt(mesh, sex, strength = 1) {
  const { at } = mesh, m = BUILT[sex]
  const normals = welded(mesh), before = normals()
  const d = new T.Vector3()
  mesh.position.forEach((p, i) => {
    if (mesh.part[i] !== 0) return
    const arm = share(mesh, i, ARM), leg = share(mesh, i, LEG), side = Math.sign(p.x), ax = Math.abs(p.x)
    d.set(0, 0, 0)
    const trunk = (1 - smooth(0.25, 0.75, arm)) * (1 - leg)
    if (trunk > 0) {
      const y = level(at, p.y), round = Math.atan2(p.z - m.middle, ax)
      // Widest just under the armpit, running down to nothing at the waist.
      const lat = Math.pow(smooth(1.07, 1.3, y), 1.15) * smooth(1.45, 1.34, y) * smooth(-0.75, 0.05, round) * (1 - 0.8 * smooth(0.75, 1.35, round))
      d.x += side * m.lat * 0.94 * lat
      d.z += m.lat * 0.34 * lat
      d.x -= p.x * m.waist * hump(1.0, 1.09, 1.13, 1.23, y)
      d.z += m.spine * hump(0.94, 1.02, 1.14, 1.26, y) * hump(0.008, 0.03, 0.045, 0.08, ax) * smooth(0.5, 1, round)
      d.multiplyScalar(trunk)
    }
    if (arm > 0) {
      const a = at[side > 0 ? BONE.armR : BONE.armL], b = at[side > 0 ? BONE.foreR : BONE.foreL]
      const line = b.clone().sub(a), t = p.clone().sub(a).dot(line) / line.lengthSq()
      const out = p.clone().sub(a).addScaledVector(line, -t)
      if (out.lengthSq() > 1e-8) d.addScaledVector(out.normalize(), m.delt * arm * hump(-0.1, 0.2, 0.3, 0.6, t) * smooth(-0.3, 0.6, out.x * side))
    }
    if (leg > 0) {
      const s = side > 0 ? 'R' : 'L'
      for (const [top, end, size, from, to, back] of [['shin', 'foot', m.calf, 0.05, 0.62, 1], ['thigh', 'shin', m.thigh, 0.2, 0.9, -1]]) {
        const a = at[BONE[top + s]], b = at[BONE[end + s]]
        const t = (a.y - p.y) / (a.y - b.y)
        const axis = a.clone().lerp(b, t), out = p.clone().sub(axis).setY(0).normalize()
        d.addScaledVector(out, leg * size * hump(from, from + 0.2, from + 0.28, to, t) * smooth(-0.1, 0.8, out.z * back))
      }
    }
    p.addScaledVector(d, strength)
  })
  const after = normals(), turn = new T.Quaternion()
  mesh.normal.forEach((n, i) => { if (mesh.part[i] === 0) n.applyQuaternion(turn.setFromUnitVectors(before[i], after[i])).normalize() })
}

/** Metres that a heavy body stands out beyond the modelled one, by place. */
const FULL = {
  man: { belly: 0.085, flank: 0.034, hip: 0.012, seat: 0.016, back: 0.014, chest: 0.02, thigh: 0.02, calf: 0.006, arm: 0.014, fore: 0.006 },
  woman: { belly: 0.052, flank: 0.03, hip: 0.03, seat: 0.03, back: 0.011, chest: 0.016, thigh: 0.032, calf: 0.009, arm: 0.018, fore: 0.006 },
}

/** The step of each point towards a heavy body, and how its normal changes on the way. */
export function fuller(mesh, sex) {
  const { at } = mesh, k = FULL[sex], { middle } = BUILT[sex]
  const normals = welded(mesh), before = normals(), rest = mesh.position
  const out = new T.Vector3()
  const limb = (p, a, b) => {
    const line = at[b].clone().sub(at[a]), t = p.clone().sub(at[a]).dot(line) / line.lengthSq()
    out.copy(p).sub(at[a]).addScaledVector(line, -t).normalize()
    return t
  }
  const morph = rest.map((p, i) => {
    const d = new T.Vector3()
    const arm = smooth(0.1, 0.9, share(mesh, i, ARM)), leg = share(mesh, i, LEG), ax = Math.abs(p.x), y = level(at, p.y)
    const r = Math.hypot(p.x, p.z - middle) + 1e-6, ahead = -(p.z - middle) / r, aside = ax / r
    const round = k.belly * hump(0.9, 1.07, 1.1, 1.3, y) * smooth(-0.3, 1, ahead)
      + k.flank * hump(0.9, 1.03, 1.1, 1.3, y) * smooth(0.25, 0.9, aside)
      + k.hip * hump(0.76, 0.87, 0.94, 1.05, y) * smooth(0.25, 0.9, aside)
      + k.seat * hump(0.76, 0.86, 0.91, 1.02, y) * smooth(0.1, 0.9, -ahead)
      + k.back * hump(0.95, 1.08, 1.3, 1.42, y) * smooth(0.1, 0.9, -ahead)
      + k.chest * hump(1.17, 1.27, 1.31, 1.42, y) * smooth(0.2, 0.8, ahead) * hump(0, 0.05, 0.12, 0.18, ax)
    d.set((p.x / r) * round, 0, ((p.z - middle) / r) * round).multiplyScalar(1 - arm)
    const s = p.x > 0 ? 'R' : 'L'
    for (const [top, end, size, w, a, b, c, e] of [
      ['thigh', 'shin', k.thigh, leg, -0.1, 0.2, 0.5, 1.1], ['shin', 'foot', k.calf, leg, -0.1, 0.25, 0.5, 0.9],
      ['arm', 'fore', k.arm, arm, -0.15, 0.3, 0.6, 1.15], ['fore', 'hand', k.fore, arm, -0.1, 0.2, 0.5, 0.95],
    ]) {
      if (!w) continue
      const t = limb(p, BONE[top + s], BONE[end + s])
      // Thighs already touch on the inside.
      const inward = size === k.thigh ? 1 - 0.65 * smooth(0, 0.8, -out.x * Math.sign(p.x)) : 1
      d.addScaledVector(out, size * w * hump(a, b, c, e, t) * inward)
    }
    return d
  })
  mesh.position = rest.map((p, i) => p.clone().add(morph[i]))
  const after = normals()
  mesh.position = rest
  return { morph, turn: after.map((n, i) => n.sub(before[i])) }
}

/** Height in metres of the edges between muscles, too fine for the mesh to carry. */
export function relief(map, at, sex) {
  const { pos, arm, size } = map, { relief: k, middle } = BUILT[sex]
  const height = new Float32Array(size * size)
  // How far a point lies above the line from a to b, going outwards.
  const above = (x, y, [ax, ay], [bx, by]) => ((y - ay) * (bx - ax) - (x - ax) * (by - ay)) / Math.hypot(bx - ax, by - ay)
  for (let i = 0; i < height.length; i++) {
    const x = Math.abs(pos[i * 3]), z = pos[i * 3 + 2]
    if (Number.isNaN(x)) continue
    const y = level(at, pos[i * 3 + 1])
    const skin = (1 - smooth(0.2, 0.5, arm[i])) * hump(0.98, 1.05, 1.44, 1.5, y)
    if (!skin) continue
    const back = smooth(0.02, 0.06, z - middle)
    // The lat comes off the low spine and rises to the armpit.
    const lat = smooth(-0.011, 0.011, above(x, y, [0.03, 1.05], [0.145, 1.2]))
    // The trapezius lies over it as a long V, and the shoulder blade stands beside that.
    const trap = smooth(-0.009, 0.009, above(x, y, [0.008, 1.2], [0.085, 1.42]))
    const blade = Math.exp(-(((x - 0.088 - (1.36 - y) * 0.12) / 0.03) ** 2) - ((y - 1.355) / 0.05) ** 2)
    const under = Math.exp(-((above(x, y, [0.07, 1.3], [0.16, 1.345]) / 0.011) ** 2)) * hump(0.05, 0.08, 0.15, 0.18, x)
    const furrow = Math.exp(-((x / 0.009) ** 2)) * smooth(1.42, 1.3, y)
    let h = back * (0.003 * lat + 0.0013 * trap + 0.003 * blade - 0.0016 * under - 0.0015 * furrow)
    // A hint of ribs between the lat and the belly.
    const beside = hump(-0.085, -0.055, -0.02, 0.01, z - middle) * smooth(0.1, 0.13, x) * hump(1.16, 1.2, 1.28, 1.33, y)
    h += 0.0002 * beside * Math.sin((y + 0.9 * (z - middle)) * 190)
    height[i] = h * skin * k
  }
  return height
}

/** Skin gathers a little more colour in the hollows between muscles. */
export function hollows(image, map, at, sex) {
  const { size } = map, height = relief(map, at, sex), around = blur(height, size, Math.round(size / 64))
  const data = Buffer.from(image.data)
  for (let i = 0; i < height.length; i++) {
    const k = Math.max(-0.17, Math.min(0.05, (height[i] - around[i]) * 62))
    for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.min(255, data[i * 4 + c] * (1 + k * [0.75, 1, 1.05][c]))
  }
  return { ...image, data }
}
