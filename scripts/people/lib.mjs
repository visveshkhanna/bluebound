import fs from 'node:fs'
import sharp from 'sharp'
import * as T from 'three'
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js'
import { BONES } from '../../src/view/character/skeleton.ts'

globalThis.self = globalThis.window = globalThis
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) }

export function readFbx(file) {
  const b = fs.readFileSync(file)
  const root = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), '')
  root.updateMatrixWorld(true)
  return root
}

export function readTga(file) {
  const b = fs.readFileSync(file)
  const width = b.readUInt16LE(12), height = b.readUInt16LE(14), n = b[16] / 8, top = b[17] & 32, start = 18 + b[0]
  if (b[2] !== 2) throw new Error(`${file}: unsupported TGA`)
  const data = Buffer.alloc(width * height * 4)
  for (let y = 0; y < height; y++) {
    const row = start + (top ? y : height - 1 - y) * width * n
    for (let x = 0; x < width; x++) {
      const i = row + x * n, j = (y * width + x) * 4
      data[j] = b[i + 2]; data[j + 1] = b[i + 1]; data[j + 2] = b[i]; data[j + 3] = n === 4 ? b[i + 3] : 255
    }
  }
  return { data, width, height }
}

export async function resized(image, size) {
  const data = await sharp(image.data, { raw: { width: image.width, height: image.height, channels: 4 } })
    .resize(size, size, { fit: 'fill', kernel: 'lanczos3' }).raw().toBuffer()
  return { data, width: size, height: size }
}
export const webp = (image, options) =>
  sharp(image.data, { raw: { width: image.width, height: image.height, channels: 4 } }).webp({ effort: 5, ...options }).toBuffer()

/** Source bones for each of ours. The three spreader bones are split off by position. */
const arm = (s) => ({
  [`clav${s}`]: 'Clavicle', [`arm${s}`]: 'UpperArm', [`fore${s}`]: 'Forearm', [`hand${s}`]: 'Hand', [`thumb${s}`]: 'Finger01',
  [`fingers${s}`]: 'Finger2', [`tips${s}`]: 'Finger21', [`thigh${s}`]: 'Thigh', [`shin${s}`]: 'Calf', [`foot${s}`]: 'Foot', [`toes${s}`]: 'Toe0',
})
const named = { hips: 'Pelvis', spine: 'Spine', ribs: 'Spine1', chest: 'Spine2', neck: 'Neck', head: 'Head', lids: 'REyeBlinkTop', eyeR: 'REye', eyeL: 'LEye', jaw: 'MJaw' }
for (const s of 'RL') for (const [k, v] of Object.entries(arm(s))) named[k] = `${s}_${v}`
export const SOURCE = Object.fromEntries(Object.entries(named).map(([k, v]) => [k, `Bip01_${v}`]))
const B = Object.fromEntries(BONES.map((b, i) => [b[0], i]))

export function toOurs(name) {
  const n = name.replace('Bip01_', '').replace('Bip01', 'Pelvis')
  const side = /^([RL])_(.*)/.exec(n)
  if (side) {
    const [, s, rest] = side
    if (/Finger0/.test(rest)) return B[(rest === 'Finger0' ? 'hand' : 'thumb') + s]
    if (/Finger\d$/.test(rest)) return B['fingers' + s]
    if (/Finger\d\d/.test(rest)) return B['tips' + s]
    return B[{ Clavicle: 'clav', UpperArm: 'arm', Forearm: 'fore', Hand: 'hand', Thigh: 'thigh', Calf: 'shin', Foot: 'foot', Toe0: 'toes' }[rest] + s]
  }
  if (/EyeBlinkTop/.test(n)) return B.lids
  if (n === 'REye') return B.eyeR
  if (n === 'LEye') return B.eyeL
  if (/Jaw|Tongue|MouthBottom|BottomLip/.test(n)) return B.jaw
  return B[{ Pelvis: 'hips', Spine: 'spine', Spine1: 'ribs', Spine2: 'chest', Neck: 'neck' }[n] ?? 'head']
}

/** Centimetres facing +Z to metres facing -Z. */
export const flip = (v) => v.set(-v.x / 100, v.y / 100, -v.z / 100)

export function joints(root) {
  const found = {}
  root.traverse((o) => o.isBone && (found[o.name] ??= flip(new T.Vector3().setFromMatrixPosition(o.matrixWorld))))
  const at = BONES.map(([n]) => found[SOURCE[n]]?.clone())
  for (const s of 'RL') {
    at[B['cap' + s]] = at[B['arm' + s]].clone()
    at[B['twist' + s]] = at[B['fore' + s]].clone()
    at[B['hip' + s]] = at[B['thigh' + s]].clone()
  }
  const eyes = at[B.eyeR].clone().lerp(at[B.eyeL], 0.5)
  at[B.lids] = eyes
  return at
}

const smooth = (t) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c) }

/** One welded mesh with positions in metres and our bone weights. `part` is the source material. */
export function readBody(file) {
  const root = readFbx(file)
  const at = joints(root)
  let mesh
  root.traverse((o) => o.isMesh && (mesh = o))
  const g = mesh.geometry
  const names = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((m) => m.name)
  const kinds = names.map((n) => (/opacity/.test(n) ? 2 : /head/.test(n) ? 1 : 0))
  const normalMatrix = new T.Matrix3().getNormalMatrix(mesh.matrixWorld)
  const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, I = g.attributes.skinIndex, W = g.attributes.skinWeight
  const ours = mesh.skeleton.bones.map((b) => toOurs(b.name))
  const out = { at, position: [], normal: [], uv: [], part: [], bones: [], weights: [], index: [] }
  const seen = new Map()
  const p = new T.Vector3(), n = new T.Vector3()
  const along = (v, a, b) => { const d = at[b].clone().sub(at[a]); return v.clone().sub(at[a]).dot(d) / d.lengthSq() }
  for (const group of g.groups) {
    const part = kinds[group.materialIndex]
    for (let i = group.start; i < group.start + group.count; i++) {
      flip(p.fromBufferAttribute(P, i).applyMatrix4(mesh.matrixWorld))
      n.fromBufferAttribute(N, i).applyMatrix3(normalMatrix).normalize()
      n.set(-n.x, n.y, -n.z)
      const u = U.getX(i), v = 1 - U.getY(i)
      const key = [part, ...p.toArray().map((x) => x.toFixed(4)), u.toFixed(4), v.toFixed(4), ...n.toArray().map((x) => x.toFixed(1))].join()
      let id = seen.get(key)
      if (id === undefined) {
        id = out.part.length
        seen.set(key, id)
        out.position.push(p.clone()); out.normal.push(n.clone()); out.uv.push([u, v]); out.part.push(part)
        const w = new Map()
        const add = (b, x) => w.set(b, (w.get(b) ?? 0) + x)
        for (let k = 0; k < 4; k++) {
          const x = W.getComponent(i, k)
          if (x < 1e-4) continue
          const b = ours[I.getComponent(i, k)]
          const name = BONES[b][0], s = name.at(-1)
          if (name.startsWith('arm')) { const t = smooth(along(p, b, B['fore' + s]) * 1.5); add(B['cap' + s], x * (1 - t)); add(b, x * t) }
          else if (name.startsWith('fore')) { const t = smooth((along(p, b, B['hand' + s]) - 0.15) / 0.75); add(b, x * (1 - t)); add(B['twist' + s], x * t) }
          else if (name.startsWith('thigh')) { const t = smooth(along(p, b, B['shin' + s]) * 1.6); add(B['hip' + s], x * (1 - t)); add(b, x * t) }
          else add(b, x)
        }
        const top = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4)
        const sum = top.reduce((a, x) => a + x[1], 0)
        while (top.length < 4) top.push([0, 0])
        out.bones.push(top.map((x) => x[0])); out.weights.push(top.map((x) => x[1] / sum))
      }
      out.index.push(id)
    }
  }
  return out
}

/** Keeps the triangles that pass, and only the vertices they use. */
export function pick(mesh, test) {
  const map = new Map(), index = []
  for (let t = 0; t < mesh.index.length; t += 3) {
    const tri = [mesh.index[t], mesh.index[t + 1], mesh.index[t + 2]]
    if (!test(tri, t / 3)) continue
    for (const i of tri) { if (!map.has(i)) map.set(i, map.size); index.push(map.get(i)) }
  }
  const from = [...map.keys()]
  const out = { at: mesh.at, index }
  for (const k of ['position', 'normal', 'uv', 'part', 'bones', 'weights', 'ao', 'tint', 'kind', 'morph', 'turn']) if (mesh[k]) out[k] = from.map((i) => { const x = mesh[k][i]; return x?.clone ? x.clone() : Array.isArray(x) ? [...x] : x })
  return out
}

export function join(...meshes) {
  const out = { at: meshes[0].at, index: [] }
  const keys = Object.keys(meshes[0]).filter((k) => k !== 'at' && k !== 'index' && meshes.every((m) => m[k]))
  for (const k of keys) out[k] = []
  for (const m of meshes) {
    const base = out.part.length
    for (const k of keys) for (const x of m[k]) out[k].push(x)
    for (const i of m.index) out.index.push(base + i)
  }
  return out
}
