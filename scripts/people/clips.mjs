import path from 'node:path'
import * as T from 'three'
import { BONES, PARENT } from '../../src/view/character/skeleton.ts'
import { flip, readFbx, SOURCE } from './lib.mjs'

const RATE = 15
export const CYCLE = 32
const Q = () => new T.Quaternion()
const named = BONES.map(([n]) => n)
const spread = /^(cap|twist|hip[RL])/
const still = /^(lids|eye|jaw)/

function binds(root) {
  const b = {}
  root.traverse((o) => o.isBone && (b[o.name] ??= o.getWorldQuaternion(Q())))
  return b
}

/** Poses one frame as turns away from the modelled pose, each relative to its parent bone. */
function frame(nodes, bind, at) {
  const world = [], local = []
  named.forEach((name, i) => {
    const p = PARENT[i]
    if (spread.test(name) || still.test(name)) { world.push(world[p].clone()); local.push(Q()); return }
    const q = nodes[SOURCE[name]].getWorldQuaternion(Q()).multiply(bind[SOURCE[name]].clone().invert())
    q.set(-q.x, q.y, -q.z, q.w)
    world.push(q)
    local.push(p < 0 ? q.clone() : world[p].clone().invert().multiply(q))
  })
  const hips = flip(new T.Vector3().setFromMatrixPosition(nodes[SOURCE.hips].matrixWorld)).sub(at[0])
  const foot = (s) => flip(new T.Vector3().setFromMatrixPosition(nodes[`Bip01_${s}_Foot`].matrixWorld))
  return { local, hips, right: foot('R'), left: foot('L') }
}

export function motion(file, bindRoot, at, seconds) {
  const root = readFbx(file)
  const bind = binds(bindRoot)
  const nodes = {}
  root.traverse((o) => (nodes[o.name] ??= o))
  const clip = root.animations.sort((a, b) => b.duration - a.duration)[0]
  const mixer = new T.AnimationMixer(root)
  mixer.clipAction(clip).play()
  const grab = (t) => { mixer.setTime(Math.min(clip.duration - 1e-4, Math.max(0, t))); root.updateMatrixWorld(true); return frame(nodes, bind, at) }
  const moving = !seconds
  let frames = [], length = 0, duration
  if (moving) {
    // Each walk and run is recorded as exactly one stride. It is turned to start as the right foot lands.
    duration = clip.duration
    const n = 120
    const all = Array.from({ length: n }, (_, i) => grab((i / n) * duration))
    const total = grab(duration).hips.sub(all[0].hips)
    const reach = all.map((f) => f.left.z - f.right.z)
    const start = reach.indexOf(Math.max(...reach))
    frames = Array.from({ length: CYCLE + 1 }, (_, i) => {
      const t = start / n + i / CYCLE
      const f = grab((t % 1) * duration)
      f.hips.addScaledVector(total, Math.floor(t) - t)
      return f
    })
    // Ground covered per stride, from how fast the planted foot passes under the body.
    const speeds = []
    for (let i = 0; i < n - 1; i++) for (const s of ['right', 'left']) {
      const v = all[i + 1][s].z - all[i + 1].hips.z - (all[i][s].z - all[i].hips.z)
      if (all[i][s].y < 0.13 && v > 0) speeds.push(v)
    }
    speeds.sort((a, b) => a - b)
    const middle = speeds.slice(speeds.length >> 2, -(speeds.length >> 2))
    length = (middle.reduce((a, b) => a + b, 0) / middle.length) * n
    console.log(path.basename(file), 'stride', length.toFixed(2), 'root', total.length().toFixed(2), 'period', duration.toFixed(2))
  } else {
    duration = Math.min(seconds, clip.duration)
    const n = Math.round(duration * RATE)
    frames = Array.from({ length: n + 1 }, (_, i) => grab((i * duration) / n))
  }
  // Ends where it began, so that it repeats without a jump.
  const last = frames.length - 1
  const blend = Math.round(RATE * 0.8)
  if (moving) { const x = frames.reduce((a, f) => a + f.hips.x, 0) / frames.length, z = frames.reduce((a, f) => a + f.hips.z, 0) / frames.length; for (const f of frames) { f.hips.x -= x; f.hips.z -= z } }
  if (!moving) for (let i = last - blend; i <= last; i++) {
    const t = (i - (last - blend)) / blend, s = t * t * (3 - 2 * t)
    const from = frames[0]
    frames[i].local.forEach((q, b) => q.slerp(from.local[b], s))
    frames[i].hips.lerp(from.hips, s)
  }
  frames.pop()
  const kept = named.map((n, i) => (spread.test(n) || still.test(n) ? -1 : i)).filter((i) => i >= 0)
  const data = new Int16Array(frames.length * (kept.length * 4 + 3))
  let o = 0
  for (const f of frames) {
    for (const v of f.hips.toArray()) data[o++] = Math.round(v * 20000)
    for (const b of kept) { const q = f.local[b]; const s = q.w < 0 ? -1 : 1; for (const v of q.toArray()) data[o++] = Math.round(v * s * 32767) }
  }
  return { data, frames: frames.length, duration, length, bones: kept }
}
