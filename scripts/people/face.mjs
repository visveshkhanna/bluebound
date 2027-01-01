import * as T from 'three'
import { BONE } from '../../src/view/character/skeleton.ts'
import { random } from './hair.mjs'
import { flip, readFbx } from './lib.mjs'

const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t) }

/** How the face rests, and how far it goes when it smiles, as shares of the modelled muscle shapes. */
const REST = { AK_44_MouthSmileLeft: 0.2, AK_45_MouthSmileRight: 0.24, AK_07_CheekSquintLeft: 0.2, AK_08_CheekSquintRight: 0.2, AK_19_EyeSquintLeft: 0.3, AK_20_EyeSquintRight: 0.3, AK_03_BrowInnerUp: 0.1 }
const SMILE = { AK_44_MouthSmileLeft: 0.62, AK_45_MouthSmileRight: 0.55, AK_07_CheekSquintLeft: 0.6, AK_08_CheekSquintRight: 0.6, AK_19_EyeSquintLeft: 0.25, AK_20_EyeSquintRight: 0.25, AK_28_MouthDimpleLeft: 0.2, AK_29_MouthDimpleRight: 0.2 }

/** Puts a face at rest and returns the further step of each point towards a smile. */
export function expressions(file, skin) {
  let source
  readFbx(file).traverse((o) => o.isMesh && (source = o))
  const g = source.geometry, P = g.attributes.position
  const turn = new T.Matrix3().setFromMatrix4(source.matrixWorld)
  const low = skin.at[BONE.neck].y
  const cells = new Map()
  const key = (p) => [p.x, p.y, p.z].map((v) => Math.round(v * 250)).join()
  const p = new T.Vector3()
  for (let i = 0; i < P.count; i++) {
    flip(p.fromBufferAttribute(P, i).applyMatrix4(source.matrixWorld))
    if (p.y < low) continue
    const k = key(p)
    if (!cells.has(k)) cells.set(k, [])
    cells.get(k).push([i, p.clone()])
  }
  const shapes = (mix) => Object.entries(mix).map(([name, w]) => {
    const i = Object.entries(source.morphTargetDictionary).find(([n]) => n.endsWith(name))?.[1]
    if (i === undefined) throw new Error(`no shape ${name}`)
    return [g.morphAttributes.position[i], w]
  })
  const rest = shapes(REST), smile = shapes(SMILE)
  const d = new T.Vector3()
  const sum = (list, i) => list.reduce((a, [m, w]) => a.addScaledVector(d.fromBufferAttribute(m, i), w), new T.Vector3()).applyMatrix3(turn).multiply(new T.Vector3(-0.01, 0.01, -0.01))
  let lost = 0
  const steps = skin.position.map((v, n) => {
    if (skin.part[n] !== 1 || skin.kind[n] > 0.5 || v.y < low) return new T.Vector3()
    let best, far = 1e-5
    for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1])
      for (const [i, q] of cells.get(key(p.copy(v).add(d.set(x, y, z).multiplyScalar(0.004)))) ?? []) { const e = q.distanceToSquared(v); if (e < far) { far = e; best = i } }
    if (best === undefined) { lost++; return new T.Vector3() }
    return { rest: sum(rest, best), smile: sum(smile, best) }
  })
  if (lost) console.log('points without a facial shape:', lost)
  skin.position.forEach((v, n) => steps[n].rest && v.add(steps[n].rest))
  return steps.map((s) => s.smile ?? s)
}

const blur = (src, size, r) => {
  const t = new Float32Array(src.length), o = new Float32Array(src.length)
  for (const [from, to, step, line] of [[src, t, 1, size], [t, o, size, 1]]) for (let a = 0; a < size; a++) {
    const first = a * line
    let s = 0
    for (let k = -r; k <= r; k++) s += from[first + Math.min(size - 1, Math.max(0, k)) * step]
    for (let i = 0; i < size; i++) {
      to[first + i * step] = s / (2 * r + 1)
      s += from[first + Math.min(size - 1, i + r + 1) * step] - from[first + Math.max(0, i - r) * step]
    }
  }
  return o
}
export { blur }

/**
 * Brings out the skin's own unevenness, which even light hides: veins, flush, freckles, pores.
 * `cloth` darkens skin right beside swimwear.
 */
export function enrich(image, map, { at, sex, head, cloth, seed = 0, spots = 1, warmth: warm = 1 }) {
  const { width: size, data } = image
  const out = Buffer.from(data)
  const fine = Math.round(size / 340), wide = Math.round(size / 42)
  const rnd = random((head ? 3 : 4) + seed)
  const inside = (i) => !Number.isNaN(map.pos[i * 3])
  const beside = cloth && blur(cloth, size, Math.round(size / 220))
  const eye = at[BONE.eyeR]
  const flush = (x, y, z) => {
    const ax = Math.abs(x)
    if (!head) {
      const patch = (bone, radius) => {
        const joint = at[bone]
        return smooth(radius, radius * 0.45, Math.hypot(ax - joint.x, y - joint.y, z - joint.z))
      }
      return 0.32 * patch(BONE.armR, 0.14) + 0.36 * patch(BONE.foreR, 0.1) + 0.25 * patch(BONE.shinR, 0.13)
    }
    const nose = Math.exp(-((ax / 0.016) ** 2) - ((y - eye.y + 0.037) / 0.016) ** 2) * +(z < eye.z)
    const cheek = Math.exp(-(((ax - 0.044) / 0.02) ** 2) - ((y - eye.y + 0.04) / 0.018) ** 2) * +(z < eye.z + 0.04)
    const ear = smooth(0.072, 0.082, ax) * smooth(0.05, 0.035, Math.abs(y - eye.y + 0.01)) * +(z > eye.z + 0.05)
    const lids = Math.exp(-(((ax - eye.x) / 0.018) ** 2) - ((y - eye.y + 0.012) / 0.006) ** 2) * +(z < eye.z)
    return 0.5 * nose + 0.3 * cheek + 0.6 * ear + 0.3 * lids
  }
  const warmth = Float32Array.from({ length: size * size }, (_, i) =>
    inside(i) ? flush(map.pos[i * 3], map.pos[i * 3 + 1], map.pos[i * 3 + 2]) : 0)
  for (let c = 0; c < 3; c++) {
    const plane = new Float32Array(size * size)
    for (let i = 0; i < plane.length; i++) plane[i] = data[i * 4 + c]
    const near = blur(plane, size, fine), far = blur(plane, size, wide)
    for (let i = 0; i < plane.length; i++) {
      if (!inside(i)) continue
      const v = plane[i], f = warmth[i] * warm
      let now = v + 0.75 * (v - near[i]) + 0.4 * (near[i] - far[i])
      now *= 1 + f * [0.04, -0.13, -0.12][c]
      if (beside) now *= 1 - [0.3, 0.42, 0.45][c] * smooth(0.02, 0.55, beside[i]) * (1 - cloth[i])
      out[i * 4 + c] = Math.max(0, Math.min(255, now))
    }
  }
  // Freckles and the odd mole, where the sun reaches.
  const many = spots * (head ? (sex === 'woman' ? 900 : 260) : sex === 'woman' ? 1500 : 1100)
  for (let n = 0, tries = 0; n < many && tries < many * 60; tries++) {
    const x = Math.floor(rnd() * size), y = Math.floor(rnd() * size), i = y * size + x
    if (!inside(i) || (cloth && cloth[i] > 0.1)) continue
    const [px, py, pz] = [map.pos[i * 3], map.pos[i * 3 + 1], map.pos[i * 3 + 2]]
    const chance = head ? (Math.abs(px) < 0.06 && pz < eye.z + 0.03 && py < eye.y + 0.05 && py > eye.y - 0.06 ? 1 : 0.06) : smooth(1.15, 1.35, py) * 0.9 + 0.1
    if (rnd() > chance) continue
    n++
    const mole = rnd() < 0.006, r = (mole ? 2.2 : 0.8 + 1.1 * rnd()) * (size / 2048) * (head ? 1.5 : 0.8), deep = mole ? 0.55 : 0.08 + 0.17 * rnd()
    for (let b = -4; b <= 4; b++) for (let a = -4; a <= 4; a++) {
      const o = ((y + b) * size + x + a) * 4
      if (o < 0 || o >= out.length) continue
      const k = deep * smooth(r + 0.8, r - 0.6, Math.hypot(a, b))
      for (let c = 0; c < 3; c++) out[o + c] *= 1 - k * [0.5, 0.85, 1][c]
    }
  }
  return { ...image, data: out }
}

/** How far each covered texel lies from the edge of the cloth, in texels. */
function depthIn(cloth, size) {
  const d = new Float32Array(size * size)
  for (let i = 0; i < d.length; i++) d[i] = cloth[i] > 0.5 ? 1e6 : 0
  const pass = (from, to, step, near) => { for (let i = from; i !== to; i += step) for (const [o, w] of near) { const j = i + o; if (j >= 0 && j < d.length && d[j] + w < d[i]) d[i] = d[j] + w } }
  pass(0, d.length, 1, [[-1, 1], [-size, 1], [-size - 1, 1.41], [-size + 1, 1.41]])
  pass(d.length - 1, -1, -1, [[1, 1], [size, 1], [size + 1, 1.41], [size - 1, 1.41]])
  return d
}

/** Hems, seams and pulled folds of close swimwear: its height in metres and how dark each part is. */
export function tailor(cloth, map, sex) {
  const { size, pos } = map
  const inner = depthIn(cloth, size)
  const height = new Float32Array(size * size), tone = new Float32Array(size * size).fill(1)
  const wave = (v) => Math.sin(v) * 0.6 + Math.sin(v * 1.7 + 1.3) * 0.4
  for (let i = 0; i < size * size; i++) {
    const [x, y, z] = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]
    if (Number.isNaN(y)) continue
    const ax = Math.abs(x), mm = (inner[i] * 1800) / size
    // Folds fan out from where the cloth is held.
    const fan = (cx, cy, reach, count, tight = 0.012) => { const r = Math.hypot(ax - cx, y - cy); return wave(Math.atan2(y - cy, ax - cx) * count + 40 * r) * smooth(tight, tight + 0.02, r) * smooth(reach, reach * 0.35, r) }
    let fold
    if (sex === 'man') {
      fold = z < 0 ? fan(0.005, 0.845, 0.16, 11) + 0.5 * fan(0.13, 0.93, 0.12, 9) : 0.9 * fan(0.01, 0.83, 0.15, 10)
      fold += 0.45 * wave(y * 210 + Math.sin(ax * 40) * 2 + z * 30) * smooth(0.78, 0.73, y)
    } else {
      fold = y > 1.1 ? (z < 0.02 ? fan(0.088, 1.345, 0.11, 10, 0.006) + 0.7 * fan(0.005, 1.245, 0.08, 9, 0.004) : 0.4 * wave(y * 320))
        : fan(0.15, 0.95, 0.15, 10) * 0.9 + 0.5 * fan(0, 0.85, 0.09, 8)
    }
    const on = smooth(0, 1.5, mm)
    const hem = smooth(0, 2, mm) * smooth(9, 6.5, mm)
    const stitch = Math.exp(-(((mm - 7.5) / 1.1) ** 2))
    height[i] = on * 0.0011 + hem * 0.0007 - stitch * 0.0006 + fold * 0.0011 * smooth(4, 14, mm)
    if (cloth[i] > 0.02) {
      const binding = 1 - 0.17 * hem - 0.32 * stitch - 0.25 * smooth(2.5, 0, mm)
      tone[i] = (1 + 0.2 * fold * smooth(4, 14, mm)) * binding
    }
  }
  return { height: blur(height, size, 1), tone }
}

/** Adds the slopes of a height field to a normal map of the same size. */
export function emboss(normal, height, map, [su, sv]) {
  const { width: size } = normal, d = Buffer.from(normal.data), { pos } = map
  const gap = (a, b) => Math.hypot(pos[a * 3] - pos[b * 3], pos[a * 3 + 1] - pos[b * 3 + 1], pos[a * 3 + 2] - pos[b * 3 + 2])
  for (let y = 1; y < size - 1; y++) for (let x = 1; x < size - 1; x++) {
    const i = y * size + x
    const wide = gap(i - 1, i + 1), tall = gap(i - size, i + size)
    if (!(wide > 2e-4 && tall > 2e-4 && wide < 0.02 && tall < 0.02)) continue
    const u = (height[i - 1] - height[i + 1]) / wide, v = (height[i - size] - height[i + size]) / tall
    for (const [c, s] of [[0, u * su], [1, v * sv]]) d[i * 4 + c] = Math.max(0, Math.min(255, d[i * 4 + c] + 127 * Math.max(-0.7, Math.min(0.7, s))))
  }
  return { ...normal, data: d }
}
