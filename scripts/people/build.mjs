/**
 * Turns Microsoft Rocketbox adults (MIT) into the small files the game loads.
 *   node build.mjs <cache folder> <output folder> [players|crowd|motion]
 */
import fs from 'node:fs'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { MeshoptSimplifier } from 'meshoptimizer'
import * as T from 'three'
import { BONE, BONES } from '../../src/view/character/skeleton.ts'
import { DRESSED, MEN, MOTIONS, SWIM, WOMEN } from './cast.mjs'
import { motion } from './clips.mjs'
import { blur, emboss, enrich, expressions, tailor } from './face.mjs'
import { CHAINS, hairline, lashes, LINKS, longHair, random, REACH, shortHair, strandTexture, surface } from './hair.mjs'
import { fuller, hollows, relief, sculpt } from './muscle.mjs'
import { join, pick, readBody, readFbx, readTga, resized, webp } from './lib.mjs'

const [cache, outDir, only] = process.argv.slice(2)
fs.mkdirSync(outDir, { recursive: true })
await MeshoptSimplifier.ready
const fbx = (n) => path.join(cache, 'fbx', `${n}.fbx`)
const tga = (n) => path.join(cache, 'tex', `${n}.tga`)
const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
const linear = (c) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
const name = (b) => BONES[b][0]

// ---- shapes

/** How much open sky each point sees within a hand's width, so folds and armpits darken. */
function shade(mesh, solid = mesh, reach = 0.16) {
  const { bvh } = surface(solid)
  const rnd = random(9), dirs = Array.from({ length: 40 }, () => { const y = rnd(), a = rnd() * 2 * Math.PI, r = Math.sqrt(1 - y * y); return new T.Vector3(r * Math.cos(a), Math.sqrt(y), Math.sin(a) * r).normalize() })
  const ray = new T.Ray(), q = new T.Quaternion(), up = new T.Vector3(0, 1, 0)
  mesh.ao = mesh.position.map((p, i) => {
    q.setFromUnitVectors(up, mesh.normal[i])
    let open = 0
    for (const d of dirs) {
      ray.direction.copy(d).applyQuaternion(q)
      ray.origin.copy(p).addScaledVector(mesh.normal[i], 0.0015)
      const hit = bvh.raycastFirst(ray, T.DoubleSide, 0, reach)
      open += hit ? Math.min(1, hit.distance / reach) ** 1.5 : 1
    }
    return open / dirs.length
  })
  return mesh
}

/** 1 where light can pass through: ears, nostrils, fingers. */
function thinness(mesh) {
  const { bvh } = surface(mesh), ray = new T.Ray()
  return mesh.position.map((p, i) => {
    if (mesh.kind[i]) return 0
    const eye = mesh.at[BONE.eyeR]
    const ear = Math.abs(p.x) > 0.072 && p.z > eye.z + 0.045, nose = Math.abs(p.x) < 0.022 && p.y < eye.y - 0.022 && p.y > eye.y - 0.05 && p.z < eye.z
    if (mesh.part[i] === 1 ? !ear && !nose : !/^(hand|thumb|fing|tips)/.test(name(mesh.bones[i][0]))) return 0
    ray.direction.copy(mesh.normal[i]).negate()
    ray.origin.copy(p).addScaledVector(ray.direction, 0.0008)
    const hit = bvh.raycastFirst(ray, T.DoubleSide, 0, 0.03)
    return hit ? smooth(0.016, 0.005, hit.distance) : 0
  })
}

/** 1 marks eyeballs, 0 everything else. */
function mark(mesh) {
  mesh.kind = mesh.bones.map((b, i) => (mesh.weights[i][b.findIndex((x) => x === BONE.eyeR || x === BONE.eyeL)] > 0.9 ? 1 : 0))
  return mesh
}

function components(mesh) {
  const key = mesh.position.map((p) => p.toArray().map((x) => x.toFixed(4)).join())
  const ids = new Map(), parent = []
  const find = (a) => { while (parent[a] !== a) a = parent[a] = parent[parent[a]]; return a }
  const id = key.map((k) => { if (!ids.has(k)) { ids.set(k, parent.length); parent.push(parent.length) } return ids.get(k) })
  for (let t = 0; t < mesh.index.length; t += 3) { const a = find(id[mesh.index[t]]); parent[find(id[mesh.index[t + 1]])] = a; parent[find(id[mesh.index[t + 2]])] = a }
  return id.map(find)
}

/** Height of the cut around the neck, tilted to run from the nape down to the throat. */
const CUT = {
  man: (z) => 1.522 + (z - -0.065) * 0.42,
  woman: (z) => 1.423 + (z - -0.034) * 0.5,
}

/** The swimmer's own body up to the neck. Above the cut it shrinks away inside whichever head is worn. */
function torso(full, sex) {
  const island = components(full)
  const neck = full.part.findIndex((p, i) => p === 1 && Math.abs(full.position[i].y - CUT[sex](full.position[i].z)) < 0.01 && Math.abs(full.position[i].x) < 0.07)
  const main = island[neck]
  const skin = pick(full, (t) => t.every((i) => full.part[i] === 0 || (full.part[i] === 1 && island[i] === main && full.position[i].y < CUT[sex](full.position[i].z) + 0.035)))
  skin.position.forEach((p, i) => {
    // Starts below the edge of the head, whose flatter skin would otherwise let this one through.
    const over = skin.part[i] === 1 ? p.y - CUT[sex](p.z) + 0.01 : 0
    if (over <= 0) return
    const k = 1 - 0.28 * smooth(0, 0.03, over)
    const z = full.at[BONE.neck].z * 0.5 + 0.002
    p.x *= k
    p.z = z + (p.z - z) * k
  })
  return skin
}

/** A head from another person, fitted to the swimmer's neck. `blend` is how far to fade to plain skin. */
function head(full, body, sex, drop) {
  const other = new Set(full.position.filter((_, i) => full.part[i] === 0).map((p) => p.toArray().map((x) => x.toFixed(4)).join()))
  const island = components(pick(full, () => true))
  const whole = pick(full, () => true)
  const loop = whole.position.map((p, i) => whole.part[i] === 1 && other.has(p.toArray().map((x) => x.toFixed(4)).join()))
  const heads = new Map()
  loop.forEach((l, i) => l && heads.set(island[i], (heads.get(island[i]) ?? 0) + 1))
  const main = [...heads].sort((a, b) => b[1] - a[1])[0][0]
  const line = (p) => p.y - CUT[sex](p.z)
  const solid = surface(body)
  const below = whole.position.map((p, i) => island[i] === main && whole.part[i] === 1 && line(p) < -0.012 && solid.near(p).distance < 0.018)
  const out = pick(whole, (t) => t.every((i) => whole.part[i] !== 0) && !t.every((i) => below[i]) && !(drop && t.some((i) => drop(whole, i))))
  const edge = new Set()
  {
    // Everything on the open rim, whether cut by us or modelled that way.
    const key = (i) => out.position[i].toArray().map((x) => x.toFixed(4)).join()
    const count = new Map()
    for (let t = 0; t < out.index.length; t += 3) for (let e = 0; e < 3; e++) { const a = key(out.index[t + e]), b = key(out.index[t + ((e + 1) % 3)]); const k = a < b ? a + b : b + a; const r = count.get(k); r ? r.n++ : count.set(k, { n: 1, a, b }) }
    for (const { n, a, b } of count.values()) if (n === 1) { edge.add(a); edge.add(b) }
    const isl = components(out)
    const rim = out.position.map((p, i) => edge.has(key(i)) && line(p) < 0.02 && line(p) > -0.05 && solid.near(p).distance < 0.03 && out.part[i] === 1)
    const biggest = new Map(); rim.forEach((r, i) => r && biggest.set(isl[i], (biggest.get(isl[i]) ?? 0) + 1))
    const mainHere = [...biggest].sort((a, b) => b[1] - a[1])[0]?.[0]
    const rims = out.position.filter((_, i) => rim[i] && isl[i] === mainHere)
    out.tint = out.position.map((p, i) => {
      if (isl[i] !== mainHere) return 0
      return 1 - smooth(0.002, 0.04, Math.min(...rims.map((r) => r.distanceTo(p))))
    })
    out.position.forEach((p, i) => {
      if (!out.tint[i]) return
      const c = solid.near(p)
      const pull = smooth(0, 0.75, out.tint[i])
      p.lerp(c.point.addScaledVector(c.normal, 0.0018), pull)
      out.normal[i].lerp(c.normal, pull).normalize()
      if (out.normal[i].lengthSq() < 0.5) out.normal[i].copy(c.normal)
    })
  }
  return out
}

/** Loose shorts cut from the body's own surface, so they move with it. */
function boardShorts(body) {
  const hem = 0.575, waist = 1.045
  const legs = /^(hips|hip|thigh|shin|spine)/
  const src = pick(body, (t) => t.every((i) => legs.test(name(body.bones[i][0]))) && t.some((i) => body.position[i].y > hem) && t.some((i) => body.position[i].y < waist))
  // Welded and smoothed, so that muscles and seams do not show through the cloth.
  const key = src.position.map((p) => p.toArray().map((x) => x.toFixed(4)).join())
  const first = new Map(); key.forEach((k, i) => first.has(k) || first.set(k, i))
  const at = key.map((k) => first.get(k))
  const mesh = pick({ ...src, index: src.index.map((i) => at[i]) }, () => true)
  const near = mesh.position.map(() => new Set())
  for (let t = 0; t < mesh.index.length; t += 3) for (let e = 0; e < 3; e++) { const a = mesh.index[t + e], b = mesh.index[t + ((e + 1) % 3)]; near[a].add(b); near[b].add(a) }
  for (let k = 0; k < 16; k++) {
    const next = mesh.position.map((p, i) => { const m = new T.Vector3(); for (const j of near[i]) m.add(mesh.position[j]); return m.divideScalar(near[i].size).lerp(p, 0.5) })
    mesh.position = next
  }
  const hipX = mesh.at[BONE.thighR].x
  // Smoothing shrinks the cloth, so it is pushed back out to hang clear of the leg.
  const solid = surface(body)
  for (let k = 0; k < 3; k++) mesh.position.forEach((p) => {
    const down = smooth(waist, hem + 0.05, p.y)
    const c = solid.near(p)
    const inner = c.normal.x * Math.sign(p.x) < -0.3 && p.y > 0.7 ? 0.5 : 1
    const around = Math.atan2(c.normal.z, c.normal.x), side = Math.sign(p.x)
    const folds = (Math.sin(around * 5 + p.y * 9 + side) * 0.006 + Math.sin(around * 9 - p.y * 23 + side * 2) * 0.0025) * down
    const away = (0.015 + 0.019 * down) * inner + folds
    const now = p.clone().sub(c.point).dot(c.normal)
    if (now < away) p.addScaledVector(c.normal.clone().setY(0).normalize(), away - now)
  })
  // Straight edges at the waist and hem.
  mesh.position.forEach((p) => { if (p.y > waist) p.y = waist + (p.y - waist) * 0.1; if (p.y < hem) p.y = hem + (p.y - hem) * 0.06 })
  const normals = mesh.position.map(() => new T.Vector3())
  const ab = new T.Vector3(), ac = new T.Vector3()
  for (let t = 0; t < mesh.index.length; t += 3) { const [a, b, c] = [0, 1, 2].map((e) => mesh.index[t + e]); ab.copy(mesh.position[b]).sub(mesh.position[a]); ac.copy(mesh.position[c]).sub(mesh.position[a]).crossVectors(ab, ac.clone()); for (const i of [a, b, c]) normals[i].add(ac) }
  mesh.normal = normals.map((n) => n.normalize())
  mesh.uv = mesh.position.map((p) => [0.5 + Math.atan2(p.x - Math.sign(p.x) * hipX * 0.5, -p.z) / 7, (waist - p.y) / (waist - hem)].map((v) => Math.min(1, Math.max(0, v))))
  mesh.part = mesh.part.map(() => 3)
  mesh.kind = mesh.part.map(() => 0)
  Object.assign(mesh, fuller(mesh, 'man'))
  return shade(mesh, join(mesh, body), 0.1)
}

// ---- pictures

/** For every texel, where it lies on the body. */
function atlas(mesh, part, size) {
  const pos = new Float32Array(size * size * 3).fill(NaN), arm = new Float32Array(size * size), fore = new Float32Array(size * size)
  const on = (bones) => (i) => mesh.bones[i].reduce((a, b, k) => a + (bones.test(name(b)) ? mesh.weights[i][k] : 0), 0)
  const isArm = on(/^(cap|arm|fore|twist|hand|thumb|fing|tips)/), isFore = on(/^(fore|twist|hand|thumb|fing|tips)/)
  for (let t = 0; t < mesh.index.length; t += 3) {
    const ix = [0, 1, 2].map((e) => mesh.index[t + e])
    if (mesh.part[ix[0]] !== part) continue
    const [a, b, c] = ix.map((i) => mesh.uv[i].map((v) => v * size))
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
    if (Math.abs(area) < 1e-6) continue
    const arms = ix.map(isArm), fores = ix.map(isFore)
    const pad = 2
    for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]) - pad)); y < Math.min(size, Math.max(a[1], b[1], c[1]) + pad); y++)
      for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]) - pad)); x < Math.min(size, Math.max(a[0], b[0], c[0]) + pad); x++) {
        const px = x + 0.5, py = y + 0.5
        const wb = ((px - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (py - a[1])) / area
        const wc = ((b[0] - a[0]) * (py - a[1]) - (px - a[0]) * (b[1] - a[1])) / area
        const w = [1 - wb - wc, wb, wc]
        const slack = -pad * 1.5 / Math.sqrt(Math.abs(area))
        if (Math.min(...w) < slack) continue
        const o = y * size + x, inside = Math.min(...w) >= 0
        if (!inside && !Number.isNaN(pos[o * 3])) continue
        for (let k = 0; k < 3; k++) pos[o * 3 + k] = ix.reduce((s, i, e) => s + mesh.position[i].getComponent(k) * w[e], 0)
        arm[o] = ix.reduce((s, _, e) => s + arms[e] * w[e], 0)
        fore[o] = ix.reduce((s, _, e) => s + fores[e] * w[e], 0)
      }
  }
  return { pos, arm, fore, size }
}

const lum = (d, o) => 0.3 * d[o] + 0.59 * d[o + 1] + 0.11 * d[o + 2]
function average(img, test) {
  const sum = [0, 0, 0]; let n = 0
  for (let i = 0; i < img.width * img.height; i++) if (test(i)) { for (let k = 0; k < 3; k++) sum[k] += linear(img.data[i * 4 + k]); n++ }
  return sum.map((s) => +(s / Math.max(1, n)).toFixed(4))
}

/** Two-piece or trunks, one-piece or longer trunks, and optional swim shirt. */
function suitMask(map, sex) {
  const { size, pos, arm } = map
  const out = Buffer.alloc(size * size * 4, 255)
  for (let i = 0; i < size * size; i++) {
    const x = Math.abs(pos[i * 3]), y = pos[i * 3 + 1], z = pos[i * 3 + 2]
    if (Number.isNaN(y)) continue
    const inside = (distance) => smooth(-0.0018, 0.0018, distance)
    const torso = 1 - smooth(0.38, 0.5, arm[i])
    const front = smooth(0.065, -0.025, z)
    let suit, long, shirt
    if (sex === 'woman') {
      const waist = 1.03 - 0.034 * front + 0.22 * x * x
      const cut = 0.789 + (0.46 + 0.29 * front) * x + 1.62 * x * x
      const brief = inside(y - cut) * inside(waist - y)
      // The halter wraps around the neck on its own UV island.
      const u = (i % size) / size, v = Math.floor(i / size) / size
      const halter = v > 0.76 && u > 0.25 && u < 0.75
      const band = 1.17 + 0.022 * front + 0.58 * x * x
      const chest = inside(1.223 + 0.04 * front - y)
      const top = halter ? 1 : chest
      suit = Math.max(brief, top * inside(y - band))
      long = Math.max(brief, top * inside(y - cut))
      shirt = inside(y - 0.985) * inside(1.405 - y + 0.3 * Math.max(0, x - 0.06) - 0.02 * front) * inside(0.262 - x)
    } else {
      const waist = inside(1.046 - 0.019 * front - y)
      suit = waist * inside(y - 0.752)
      long = waist * inside(y - 0.695)
      shirt = inside(y - 0.975) * inside(1.475 - y + 0.35 * Math.max(0, x - 0.07) - 0.02 * front) * inside(0.32 - x)
    }
    out[i * 4] = 255 * suit * torso
    out[i * 4 + 1] = 255 * long * torso
    out[i * 4 + 2] = 255 * shirt
  }
  return pad({ data: out, width: size, height: size }, map)
}

/** Upper and lower clothes of someone dressed, told from skin by colour. */
function dressedMask(img, map, tone) {
  const { size, pos, fore } = map
  const out = Buffer.alloc(size * size * 4, 255)
  const [tr, tg, tb] = tone
  for (let i = 0; i < size * size; i++) {
    const [r, g, b] = [0, 1, 2].map((k) => linear(img.data[i * 4 + k])), y = pos[i * 3 + 1]
    const s = r + g + b + 1e-4, q = tr + tg + tb
    const d = Math.hypot(r / s - tr / q, g / s - tg / q, b / s - tb / q)
    const cloth = Number.isNaN(y) || fore[i] > 0.5 ? 0 : Math.max(smooth(0.045, 0.085, d), smooth(0.28, 0.2, s / q)) * smooth(0.13, 0.17, y)
    // The middle strip of the picture is the shirt, down to its hem.
    const u = (i % size) / size, upper = y > 1.05 || (u > 0.32 && u < 0.68)
    out[i * 4] = upper ? 255 * cloth : 0
    out[i * 4 + 1] = upper ? 0 : 255 * cloth
    out[i * 4 + 2] = 0
  }
  return { data: out, width: size, height: size }
}

/** Packs a normal map with a picture of where hair grows, which shines differently from skin. */
function detail(normal, colour, isHead, dark, shine) {
  const { width, height } = normal, d = Buffer.from(normal.data)
  for (let i = 0; i < width * height; i++) {
    const u = (i % width) / width, v = Math.floor(i / width) / height
    let hair = 0
    if (isHead) {
      const e = Math.hypot((u - 0.5) / 0.175, (v - 0.31) / (v < 0.31 ? 0.17 : 0.3))
      const up = Math.max(smooth(0.95, 1.15, e) * smooth(0.62, 0.5, v), smooth(0.66, 0.7, v) * smooth(0.36, 0.42, u))
      const l = linear(lum(colour.data, i * 4))
      const warm = (colour.data[i * 4] - colour.data[i * 4 + 2]) / (colour.data[i * 4] + 1)
      hair = up * Math.max(smooth(dark * 0.75, dark * 0.5, l), smooth(0.44, 0.52, warm) * 0.9)
    }
    d[i * 4 + 2] = 255 * hair
    d[i * 4 + 3] = shine ? Math.min(255, 30 + 2.6 * shine.data[i * 4 + 1]) : 255
  }
  return { data: d, width, height }
}

const pad = (img, map) => {
  // Bleeds colour past the islands so that small mipmaps do not pick up black.
  const { width: w, height: h } = img, d = Buffer.from(img.data)
  const has = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) has[i] = +!Number.isNaN(map.pos[i * 3])
  for (let pass = 0; pass < 10; pass++) {
    const now = has.slice()
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (now[i]) continue
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const j = (y + b) * w + x + a
        if (x + a < 0 || x + a >= w || y + b < 0 || y + b >= h || !now[j]) continue
        for (let k = 0; k < 3; k++) d[i * 4 + k] = d[j * 4 + k]
        has[i] = 1
        break
      }
    }
  }
  return { ...img, data: d }
}

/** Spreads the colour of each lock into the clear part round it, which is black in the source. */
function spill(img) {
  const { width: w, height: h } = img, d = Buffer.from(img.data)
  let edge = []
  const done = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) if (d[i * 4 + 3] > 200) { done[i] = 1; edge.push(i) }
  while (edge.length) {
    const next = []
    for (const i of edge) {
      const x = i % w
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= w * h || done[j]) continue
        done[j] = 1
        for (let k = 0; k < 3; k++) d[j * 4 + k] = d[i * 4 + k]
        next.push(j)
      }
    }
    edge = next
  }
  return { ...img, data: d }
}

/** Brings broad patches of skin nearer to one tone, keeping their detail: painted legs are far redder than arms. */
function even(img, map, tone, amount) {
  const { size, pos } = map, d = Buffer.from(img.data), r = Math.round(size / 40)
  const on = Float32Array.from({ length: size * size }, (_, i) => +!Number.isNaN(pos[i * 3])), near = blur(on, size, r)
  const srgb = tone.map((c) => 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055))
  for (let c = 0; c < 3; c++) {
    const wide = blur(on.map((v, i) => v * img.data[i * 4 + c]), size, r)
    for (let i = 0; i < on.length; i++) if (on[i]) d[i * 4 + c] = Math.min(255, d[i * 4 + c] * (1 + amount * smooth(0.95, 0.8, pos[i * 3 + 1]) * ((srgb[c] * near[i]) / wide[i] - 1)))
  }
  return { ...img, data: d }
}

// ---- files

class Pack {
  parts = []; size = 0; head = {}
  blob(bytes) { const at = this.size; this.parts.push(bytes); this.size += bytes.length; return [at, bytes.length] }
  write(file) {
    const json = Buffer.from(JSON.stringify(this.head)), n = Buffer.alloc(4)
    n.writeUInt32LE(json.length)
    fs.writeFileSync(file, Buffer.concat([n, json, ...this.parts]))
    console.log(path.basename(file), (fs.statSync(file).size / 1e6).toFixed(2), 'MB')
  }
}
const s16 = (v, scale) => Math.max(-32767, Math.min(32767, Math.round((v / scale) * 32767)))

/** Vertices are shared by every level of detail; only the triangle lists differ. */
function putMesh(pack, mesh, ratios, lods) {
  const n = mesh.part.length
  if (n > 65535) throw new Error('too many vertices')
  const P = new Int16Array(n * 4), N = new Int8Array(n * 4), U = new Uint16Array(n * 2), B = new Uint8Array(n * 4), W = new Uint8Array(n * 4), K = new Uint8Array(n * 4)
  // One more shape: a smile, hair clinging when wet, or a heavier body.
  const M = mesh.morph && new Int8Array(n * 4)
  for (let i = 0; i < n; i++) {
    const p = mesh.position[i], m = mesh.normal[i]
    P.set([s16(p.x, 1.2), s16(p.y - 0.95, 1.2), s16(p.z, 1.2), 32767], i * 4)
    // The change of normal that goes with a heavier body takes whatever room is left over.
    const turn = mesh.turn?.[i]
    N.set([m.x, m.y, m.z, turn?.y ?? 0].map((v) => Math.round(Math.max(-1, Math.min(1, v)) * 127)), i * 4)
    U.set(mesh.uv[i].map((v) => Math.round(Math.min(1, Math.max(0, v)) * 65535)), i * 2)
    B.set(mesh.bones[i], i * 4)
    const w = mesh.weights[i].map((v) => Math.round(v * 255))
    // The first influence can be zero. Subtracting a rounding error there wraps to 255.
    w[w.indexOf(Math.max(...w))] += 255 - w.reduce((a, b) => a + b)
    W.set(w, i * 4)
    if (M) M.set([...mesh.morph[i].toArray().map((v) => v / mesh.reach), turn?.z ?? 0].map((v) => Math.max(-127, Math.min(127, Math.round(v * 127)))), i * 4)
    K.set([mesh.part[i], turn ? (turn.x * 0.5 + 0.5) * 255 : mesh.kind[i] * 255, (mesh.ao?.[i] ?? 1) * 255, (mesh.tint?.[i] ?? 0) * 255], i * 4)
  }
  lods ??= ratios.map((r) => {
    if (r === 1) return mesh.index
    const flat = new Float32Array(mesh.position.flatMap((p) => p.toArray()))
    const extra = new Float32Array(mesh.position.flatMap((_, i) => [...mesh.normal[i].toArray(), ...mesh.uv[i]]))
    const target = Math.floor((mesh.index.length / 3) * r) * 3
    const [ix] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(mesh.index), flat, 3, extra, 5, [0.25, 0.25, 0.25, 0.6, 0.6], null, target, 0.06, [])
    return [...ix]
  })
  const index = new Uint16Array(lods.flat())
  const bytes = Buffer.concat([P, N, U, B, W, K, ...(M ? [M] : []), index].map((a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength)))
  return { vertices: n, ...(M ? { reach: mesh.reach } : {}), lods: lods.map((l) => l.length), data: pack.blob(gzipSync(bytes, { level: 9 })) }
}
const flatten = (at) => at.flatMap((p) => p.toArray().map((x) => +x.toFixed(4)))

const swim = {}
for (const [sex, [folder]] of Object.entries(SWIM)) swim[sex] = mark(readBody(fbx(folder)))

/** Cubic edge midpoints soften the body silhouette. Coincident UV seams must bend together. */
function roundEdges(mesh, skip = () => false) {
  const normals = new Map()
  const shared = mesh.position.map((p, i) => {
    const key = p.toArray().map((v) => Math.round(v * 1e5)).join()
    if (!normals.has(key)) normals.set(key, new T.Vector3())
    return normals.get(key).add(mesh.normal[i])
  })
  for (const n of normals.values()) n.normalize()
  const edges = new Map()
  const middle = (a, b) => {
    const key = Math.min(a, b) * 65536 + Math.max(a, b)
    if (edges.has(key)) return edges.get(key)
    const at = mesh.part.length
    edges.set(key, at)
    const p = mesh.position[a], q = mesh.position[b], d = q.clone().sub(p)
    const v = p.clone().lerp(q, 0.5)
    for (const i of [a, b]) v.addScaledVector(shared[i], shared[i].dot(d) * (i === a ? -0.125 : 0.125))
    mesh.position.push(v)
    mesh.normal.push(mesh.normal[a].clone().add(mesh.normal[b]).normalize())
    mesh.uv.push(mesh.uv[a].map((u, k) => (u + mesh.uv[b][k]) / 2))
    const w = new Map()
    for (const i of [a, b]) mesh.bones[i].forEach((bone, k) => w.set(bone, (w.get(bone) ?? 0) + mesh.weights[i][k]))
    const top = [...w].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 4)
    const total = top.reduce((sum, [, weight]) => sum + weight, 0)
    while (top.length < 4) top.push([0, 0])
    mesh.bones.push(top.map(([bone]) => bone))
    mesh.weights.push(top.map(([, weight]) => weight / total))
    mesh.part.push(mesh.part[a])
    mesh.kind.push(mesh.kind[a])
    mesh.morph.push(mesh.morph[a].clone().lerp(mesh.morph[b], 0.5))
    return at
  }
  const triangles = mesh.index
  mesh.index = []
  for (let i = 0; i < triangles.length; i += 3) {
    const tri = triangles.slice(i, i + 3)
    if (skip(tri[0])) { mesh.index.push(...tri); continue }
    const split = tri.map((a, j) => mesh.position[a].distanceTo(mesh.position[tri[(j + 1) % 3]]) > 0.017)
    const count = split.filter(Boolean).length
    if (!count) { mesh.index.push(...tri); continue }
    // Rotate so the first edge is split and, when there are two, the last stays whole.
    const k = count === 2 ? (split.indexOf(false) + 1) % 3 : split.indexOf(true)
    const a = tri[k], b = tri[(k + 1) % 3], c = tri[(k + 2) % 3]
    const u = middle(a, b)
    if (count === 1) { mesh.index.push(a, u, c, u, b, c); continue }
    const v = middle(b, c)
    mesh.index.push(u, b, v)
    if (count === 2) { mesh.index.push(a, u, c, u, v, c); continue }
    const w = middle(c, a)
    mesh.index.push(a, u, w, w, v, c, u, v, w)
  }
}

/** Middle of the ball that an eye's surface lies on. */
function eyeball(mesh, bone) {
  const points = mesh.position.filter((_, i) => mesh.kind[i] && mesh.bones[i].includes(bone))
  const c = mesh.at[bone].clone()
  for (let k = 0; k < 400; k++) {
    const r = points.reduce((a, p) => a + p.distanceTo(c), 0) / points.length
    const step = new T.Vector3()
    for (const p of points) { const d = p.clone().sub(c); step.addScaledVector(d, (1 - r / d.length()) / points.length) }
    c.addScaledVector(step, 1.5)
  }
  return c
}

/** Her tied-back hair is a separate lump, which long hair replaces. */
function withoutBun(mesh) {
  const bun = mesh.part.map((p, i) => p === 1 && mesh.position[i].z > 0.02 && mesh.position[i].y > 1.45 && mesh.uv[i][1] > 0.6 && mesh.uv[i][0] > 0.42 && (mesh.position[i].y > 1.5 || mesh.uv[i][1] > 0.76))
  const out = pick(mesh, (t) => !t.every((i) => bun[i]))
  // Close the gap it leaves in the back of the head.
  const key = out.position.map((p) => p.toArray().map((x) => x.toFixed(4)).join())
  const edges = new Map()
  for (let t = 0; t < out.index.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = out.index[t + e], b = out.index[t + ((e + 1) % 3)]
    const back = `${key[b]}|${key[a]}`
    if (edges.has(back)) edges.delete(back)
    else edges.set(`${key[a]}|${key[b]}`, [a, b])
  }
  const rim = [...edges.values()].filter((e) => e.every((i) => out.part[i] === 1 && out.position[i].z > 0.03 && out.position[i].y > 1.52))
  const middle = rim.reduce((m, [a]) => m.add(out.position[a]), new T.Vector3()).divideScalar(rim.length)
  const normal = middle.clone().sub(new T.Vector3(0, 1.63, 0.03)).normalize()
  const at = out.part.length, like = rim[0][0]
  for (const k of ['uv', 'bones', 'weights']) out[k].push([...out[k][like]])
  out.position.push(middle.addScaledVector(normal, 0.008)); out.normal.push(normal); out.part.push(1); out.kind.push(0)
  for (const [a, b] of rim) out.index.push(b, a, at)
  console.log('closed', rim.length, 'edges')
  return out
}

/** Reads one channel of a picture at a place given from 0 to 1. */
const reader = ({ data, width, height }, value) => ([u, v]) => value((Math.min(height - 1, Math.floor(v * height)) * width + Math.min(width - 1, Math.floor(u * width))) * 4, data)

// The two people you can be.
if (!only || only === 'players') for (const [sex, [folder, tex]] of Object.entries(SWIM)) {
  const pack = new Pack()
  let mesh = pick(swim[sex], () => true)
  if (sex === 'woman') mesh = withoutBun(mesh)
  mesh.morph = expressions(path.join(cache, 'face', `${folder}_facial.fbx`), mesh)
  roundEdges(mesh)
  sculpt(mesh, sex)
  shade(mesh)
  Object.assign(mesh, { reach: REACH.face, tint: thinness(mesh) })
  const picture = (what) => readTga(tga(`${tex}_${what}`))
  const bodyColour = picture('body_color'), headColour = picture('head_color')
  const map = atlas(mesh, 0, 2048), headMap = atlas(mesh, 1, 2048)
  const half = await resized(bodyColour, 1024), halfMap = atlas(mesh, 0, 1024)
  const mask = suitMask(halfMap, sex)
  const tone = average(half, (i) => halfMap.pos[i * 3 + 1] > 1.05 && mask.data[i * 4] < 5 && halfMap.arm[i] > 0.5)
  const worn = Float32Array.from({ length: 1024 * 1024 }, (_, i) => mask.data[i * 4 + (sex === 'woman' ? 0 : 1)] / 255)
  const { height, tone: folds } = tailor(worn, halfMap, sex)
  for (let i = 0; i < folds.length; i++) mask.data[i * 4 + 3] = Math.max(0, Math.min(255, 200 * folds[i]))
  const wide = (await resized(mask, 2048)).data
  const cloth = Float32Array.from({ length: 2048 * 2048 }, (_, i) => wide[i * 4 + (sex === 'woman' ? 0 : 1)] / 255)
  const headDetail = detail(picture('head_normal'), headColour, true, linear(190), picture('head_specular'))
  const bodyDetail = await resized(detail(picture('body_normal'), bodyColour, false, 0, picture('body_specular')), 1024)
  // The source normal map includes the seams of the original suit.
  for (let i = 0; i < worn.length; i++) {
    if (worn[i] < 0.1) continue
    for (const c of [0, 1]) {
      const j = i * 4 + c
      bodyDetail.data[j] = 128 + 0.12 * (bodyDetail.data[j] - 128)
    }
  }
  const muscle = relief(halfMap, mesh.at, sex)
  for (let i = 0; i < height.length; i++) height[i] += muscle[i] * (1 - 0.7 * worn[i])
  const skinColour = enrich(pad(headColour, headMap), headMap, { at: mesh.at, sex, head: true })
  const img = async (image, o) => pack.blob(await webp(image, o))
  pack.head = {
    sex, joints: flatten(mesh.at), tone,
    eyes: [BONE.eyeR, BONE.eyeL].map((b) => ({ at: eyeball(mesh, b).toArray().map((v) => +v.toFixed(5)) })),
    mesh: putMesh(pack, mesh, [1]),
    textures: {
      body: await img(enrich(hollows(pad(bodyColour, map), map, mesh.at, sex), map, { at: mesh.at, sex, head: false, cloth }), { quality: 84 }), head: await img(skinColour, { quality: 90 }),
      bodyDetail: await img(emboss(bodyDetail, height, halfMap, [1, -1]), { quality: 88, alphaQuality: 80 }),
      headDetail: await img(await resized(headDetail, 1024), { quality: 88, alphaQuality: 85 }),
      mask: await img(mask, { lossless: true }),
    },
  }
  const painted = reader(headDetail, (o, d) => d[o + 2] / 255)
  const light = reader(await resized(headColour, 1024), (o, d) => lum(d, o))
  let hair, strips
  if (sex === 'woman') {
    const long = longHair(mesh, mesh.at, painted)
    hairline(long.mesh, long)
    hair = long.mesh
    strips = long.strips
    pack.head.chains = { points: long.chains, links: LINKS }
    if (long.chains.length !== CHAINS) throw new Error('guides')
  } else {
    hair = shortHair(mesh, mesh.at, painted)
    const tuft = 12
    strips = [hair.index, hair.index.filter((_, i) => Math.floor(i / tuft) % 2)]
    hair.index = []
  }
  console.log(sex, 'brow hairs', lashes(hair, mesh, mesh.at, sex, light), 'points of hair', hair.part.length, 'triangles', strips.map((s) => (s.length + hair.index.length) / 3).join(' + '))
  hair.reach = REACH.hair
  pack.head.hair = putMesh(pack, hair, null, strips.map((s) => [...s, ...hair.index]))
  pack.head.textures.strands = await img(strandTexture(), { quality: 78, alphaQuality: 88 })
  pack.write(path.join(outDir, `${sex}.bin`))
}

// Everyone else.
/** Metres that the step towards a heavy body spans. */
const BUILD_REACH = 0.11
const SIZE = { head: 768, headDetail: 512, cards: 512, body: 1024 }
const crowd = new Pack()
crowd.head = { joints: {}, bodies: {}, heads: {}, dressed: {}, garments: {}, reach: { face: REACH.face, build: BUILD_REACH }, layers: { head: [], cards: [], body: [], worn: [] }, size: SIZE }
/** Triangles at each level of detail. */
const levels = (mesh, ...counts) => counts.map((c) => Math.min(1, (c * 3) / mesh.index.length))
const COARSE = [1, 0.42, 0.14, 0.045], LOCKS = [1, 0.6, 0.3, 0.12]
const store = async (image, px, options) => crowd.blob(await webp(await resized(image, px), options))
const push = (kind, item) => crowd.head.layers[kind].push(item) - 1

/** Skin of the neck, just below the jaw, where head and body have to agree. */
function neckTone(img) {
  const at = (i) => { const u = (i % img.width) / img.width, v = Math.floor(i / img.width) / img.height; return Math.abs(u - 0.5) < 0.12 && v > 0.46 && v < 0.55 }
  const light = []
  for (let i = 0; i < img.width * img.height; i += 7) if (at(i)) light.push(lum(img.data, i * 4))
  // The darker half is beard, folds and shadow.
  const middle = light.sort((a, b) => a - b)[light.length >> 1]
  return average(img, (i) => at(i) && lum(img.data, i * 4) >= middle)
}
/** Where a beard covers the neck, the tone is read from the cheeks by eye. */
const KNOWN = { m006: [0.19, 0.082, 0.038] }
/** Browsers lose colour where alpha is low, so how much skin shines only uses its upper half. */
const lift = (img) => { for (let i = 3; i < img.data.length; i += 4) img.data[i] = 128 + (img.data[i] >> 1); return img }
const maybe = (file) => (fs.existsSync(file) ? readTga(file) : undefined)

async function headLayers(tex, mesh, sex) {
  const map = atlas(mesh, 1, 2048), seed = Number(tex.slice(1))
  const colour = pad(readTga(tga(`${tex}_head_color`)), map)
  const tone = KNOWN[tex] ?? neckTone(colour)
  const normal = detail(readTga(tga(`${tex}_head_normal`)), colour, true, 0.3 * tone[0] + 0.59 * tone[1] + 0.11 * tone[2], maybe(tga(`${tex}_head_specular`)))
  const rich = enrich(colour, map, { at: mesh.at, sex, head: true, seed, spots: [0.15, 0.5, 1][seed % 3] })
  const layer = push('head', { colour: await store(rich, SIZE.head, { quality: 84 }), detail: await store(lift(normal), SIZE.headDetail, { quality: 82, alphaQuality: 70 }) })
  const cards = maybe(tga(`${tex}_opacity_color`))
  return { tone, layer, cards: cards ? push('cards', { colour: await store(spill(cards), SIZE.cards, { quality: 82, alphaQuality: 80 }) }) : -1 }
}

/** Somebody else's whole mesh, at ease, with a smile to come. */
function other(folder) {
  const mesh = mark(readBody(fbx(folder)))
  mesh.morph = expressions(path.join(cache, 'face', `${folder}_facial.fbx`), mesh)
  roundEdges(mesh, (i) => mesh.part[i] === 2)
  return mesh
}
/** The middle of an eye, as if both were alike. */
function eyes(mesh) {
  const [r, l] = [BONE.eyeR, BONE.eyeL].map((b) => eyeball(mesh, b))
  return [(r.x - l.x) / 2, (r.y + l.y) / 2, (r.z + l.z) / 2].map((v) => +v.toFixed(5))
}

if (!only || only === 'crowd') {
  for (const [sex, [, tex]] of Object.entries(SWIM)) {
    const { at } = swim[sex]
    crowd.head.joints[sex] = flatten(at)
    const full = pick(swim[sex], () => true)
    full.morph = full.position.map(() => new T.Vector3())
    roundEdges(full)
    const strength = sex === 'man' ? 0.45 : 0.6
    sculpt(full, sex, strength)
    const mesh = mark(torso(full, sex))
    Object.assign(mesh, fuller(mesh, sex))
    shade(mesh, full)
    const picture = (what) => readTga(tga(`${tex}_body_${what}`))
    const colour = picture('color'), map = atlas(mesh, 0, 2048), halfMap = atlas(mesh, 0, 1024)
    const normal = lift(await resized(detail(picture('normal'), colour, false, 0, picture('specular')), 1024))
    const styles = suitMask(halfMap, sex), muscle = relief(halfMap, at, sex)
    const worn = []
    for (const style of [0, 1]) {
      const cloth = Float32Array.from({ length: 1024 * 1024 }, (_, i) => styles.data[i * 4 + style] / 255)
      const { height, tone: folds } = tailor(cloth, halfMap, sex)
      const mask = { width: 1024, height: 1024, data: Buffer.alloc(1024 * 1024 * 4) }, flat = { ...normal, data: Buffer.from(normal.data) }
      for (let i = 0; i < cloth.length; i++) {
        height[i] += muscle[i] * strength * (1 - 0.7 * cloth[i])
        mask.data[i * 4] = 255 * cloth[i]
        mask.data[i * 4 + 1] = Math.max(0, Math.min(255, 200 * folds[i]))
        mask.data[i * 4 + 3] = 255
        // The source normal map includes the seams of the original suit.
        if (cloth[i] >= 0.1) for (const c of [0, 1]) flat.data[i * 4 + c] = 128 + 0.12 * (flat.data[i * 4 + c] - 128)
      }
      worn.push(push('worn', { detail: await store(emboss(flat, height, halfMap, [1, -1]), 1024, { quality: 82, alphaQuality: 70 }), mask: await store(mask, 1024, { quality: 88 }) }))
    }
    const own = await headLayers(tex, swim[sex], sex)
    const half = await resized(colour, 1024)
    const tone = average(half, (i) => halfMap.pos[i * 3 + 1] > 1.05 && styles.data[i * 4] < 5 && halfMap.arm[i] > 0.5)
    // How the painted chest differs from the plain tone, where necks join it.
    const chest = readTga(tga(`${tex}_head_color`)), ring = mesh.position.flatMap((p, i) => (mesh.part[i] === 1 && Math.abs(p.y - CUT[sex](p.z)) < 0.025 ? [mesh.uv[i]] : []))
    const collar = [0, 1, 2].map((c) => +(ring.reduce((sum, uv) => sum + reader(chest, (o, d) => linear(d[o + c]))(uv), 0) / ring.length / tone[c]).toFixed(3))
    console.log(sex, 'collar', collar)
    const rich = enrich(hollows(even(pad(colour, map), map, tone, 0.6), map, at, sex), map, { at, sex, head: false, spots: 0.5, warmth: 0.5 })
    crowd.head.bodies[sex] = { mesh: putMesh(crowd, { ...mesh, reach: BUILD_REACH }, levels(mesh, Infinity, 3000, 800, 230)), tone, collar, chest: own.layer, worn, layer: push('body', { colour: await store(rich, SIZE.body, { quality: 82 }) }) }
    if (sex === 'man') { const shorts = boardShorts(full); crowd.head.garments.shorts = { mesh: putMesh(crowd, { ...shorts, reach: BUILD_REACH }, levels(shorts, Infinity, 500, 220, 130)) } }
    const skinOf = surface(mesh)
    for (const [folder, t] of Object.entries(sex === 'man' ? MEN : WOMEN)) {
      const source = other(folder)
      const h = shade(head(source, mesh, sex))
      // At the rim the head is shaded as the body under it is.
      h.position.forEach((p, i) => {
        if (!h.tint[i]) return
        const c = skinOf.near(p), { ix, w } = skinOf.corners({ point: c.point, faceIndex: c.tri })
        h.ao[i] += (ix.reduce((sum, v, k) => sum + mesh.ao[v] * w[k], 0) - h.ao[i]) * smooth(0, 0.75, h.tint[i])
      })
      const skin = pick(h, (q) => h.part[q[0]] === 1), cards = pick(h, (q) => h.part[q[0]] === 2)
      delete cards.morph
      crowd.head.heads[t] = { sex, ...(await headLayers(t, h, sex)), eyes: eyes(source), mesh: putMesh(crowd, { ...skin, reach: REACH.face }, COARSE), hair: cards.index.length ? putMesh(crowd, cards, LOCKS) : null }
      console.log(t, skin.part.length, 'points', skin.index.length / 3, 'triangles')
    }
    console.log(sex, mesh.part.length, 'points', mesh.index.length / 3, 'triangles')
  }
  for (const [folder, t] of Object.entries(DRESSED)) {
    const whole = shade(other(folder))
    const skin = pick(whole, (q) => whole.part[q[0]] !== 2), cards = pick(whole, (q) => whole.part[q[0]] === 2)
    delete cards.morph
    const colour = readTga(tga(`${t}_body_color`)), half = await resized(colour, 1024), map = atlas(skin, 0, 1024)
    const known = crowd.head.heads[t]
    const mask = dressedMask(half, map, known.tone)
    const cloth = average(half, (i) => mask.data[i * 4] > 200), lower = average(half, (i) => mask.data[i * 4 + 1] > 200)
    const normal = lift(detail(readTga(tga(`${t}_body_normal`)), colour, false, 0, maybe(tga(`${t}_body_specular`))))
    crowd.head.dressed[t] = { sex: known.sex, tone: known.tone, cloth, lower, headLayer: known.layer, cards: known.cards, eyes: known.eyes,
      mesh: putMesh(crowd, { ...skin, reach: REACH.face }, COARSE), hair: cards.index.length ? putMesh(crowd, cards, LOCKS) : null,
      layer: push('body', { colour: await store(pad(colour, atlas(skin, 0, 2048)), SIZE.body, { quality: 82 }) }),
      worn: push('worn', { detail: await store(normal, 1024, { quality: 80, alphaQuality: 70 }), mask: await store(mask, 1024, { quality: 85 }) }) }
  }
  crowd.write(path.join(outDir, 'crowd.bin'))
}

// Motion.
if (!only || only === 'motion') {
  const moves = new Pack()
  const bind = { M: readFbx(fbx(SWIM.man[0])), F: readFbx(fbx(SWIM.woman[0])) }
  for (const [id, file, seconds] of MOTIONS) {
    const s = id.at(-1)
    const m = motion(path.join(cache, 'an', `${file}.max.fbx`), bind[s], swim[s === 'M' ? 'man' : 'woman'].at, seconds)
    moves.head.bones = m.bones
    ;(moves.head.clips ??= {})[id] = { frames: m.frames, duration: +m.duration.toFixed(4), length: +m.length.toFixed(3), data: moves.blob(gzipSync(Buffer.from(m.data.buffer), { level: 9 })) }
  }
  moves.write(path.join(outDir, 'motion.bin'))
}
