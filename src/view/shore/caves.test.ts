import { Vector3 } from 'three/webgpu'
import { describe, expect, test } from 'vitest'
import { arch } from '../../site/caves'
import { envOf, readSite } from '../../site/fixture'
import { createSwimmer, createWorld, step } from '../../sim/step'
import { Ground } from '../ground'
import { ReefBed } from '../life/fish/bed'
import { noiseTexture } from '../noise'
import { CELL, Reef } from '../reef/reef'
import { skin } from './caves'

const site = readSite('la-jolla')
const { terrain } = site
const caves = terrain.caves!
const { box } = caves
const { floor, min, max, sin, cos, PI } = Math
const edge = { west: box.x + 1, north: box.z + 1, east: box.x + box.width * box.cell - 2, south: box.z + box.height * box.cell - 2 }
const covered = (x: number, z: number) => x > edge.west && z > edge.north && x < edge.east && z < edge.south
const gap = (x: number, z: number) => terrain.landAt(x, z) - caves.floorAt(x, z)!

/** The skin of the caves, sorted into squares of a metre, and where its material shows it. */
const shape = skin(caves)
const corner = shape.attributes.position!
const mark = shape.attributes.mark!
const index = shape.index!
const squares = new Map<string, number[]>()
for (let t = 0; t < index.count; t += 3) {
  const x = [0, 1, 2].map((k) => floor(corner.getX(index.getX(t + k))))
  const z = [0, 1, 2].map((k) => floor(corner.getZ(index.getX(t + k))))
  for (let i = min(...x); i <= max(...x); i++) for (let j = min(...z); j <= max(...z); j++) squares.set(`${i},${j}`, [...(squares.get(`${i},${j}`) ?? []), t])
}
const [a, ab, ac, s, p, q] = Array.from({ length: 6 }, () => new Vector3())

/** Distance along a ray to a part of the skin that is drawn, if it is met before `far`. */
function skinned(from: Vector3, way: Vector3, far: number, walls = false): number | undefined {
  const seen = new Set<number>()
  for (let r = 0; r <= far + 0.25; r += 0.25) {
    for (const t of squares.get(`${floor(from.x + way.x * r)},${floor(from.z + way.z * r)}`) ?? []) {
      if (seen.has(t)) continue
      seen.add(t)
      const [i, j, k] = [index.getX(t), index.getX(t + 1), index.getX(t + 2)]
      if (walls && mark.getX(i)) continue
      a!.fromBufferAttribute(corner as never, i)
      ab!.fromBufferAttribute(corner as never, j).sub(a!)
      ac!.fromBufferAttribute(corner as never, k).sub(a!)
      p!.crossVectors(way, ac!)
      const d = ab!.dot(p!)
      if (Math.abs(d) < 1e-9) continue
      const u = s!.subVectors(from, a!).dot(p!) / d
      const v = way.dot(q!.crossVectors(s!, ab!)) / d
      const at = ac!.dot(q!) / d
      if (u < 0 || v < 0 || u + v > 1 || at < 0 || at > far) continue
      const land = terrain.landAt(from.x + way.x * at, from.z + way.z * at)
      if (mark.getX(i) || land > from.y + way.y * at) return at
    }
  }
  return undefined
}

describe.each(caves.lines.map((line, i) => ({ line, i })))('cave $i', ({ line, i }) => {
  test('shows rock wherever one looks under water', () => {
    const way = new Vector3()
    for (const [n, here] of line.entries()) {
      const { x: dx, z: dz } = line[n + 1] ?? here
      const turn = Math.atan2(dz - here.z, dx - here.x)
      for (const side of [-0.6, 0, 0.6]) for (const y of [-0.3, -1.4]) {
        const from = new Vector3(here.x - sin(turn) * side * here.half, y, here.z + cos(turn) * side * here.half)
        if (y < terrain.heightAt(from.x, from.z) + 0.15 || y > terrain.roofAt(from.x, from.z)) continue
        for (let k = 0; k < 60; k++) {
          const up = (((k * 0.618) % 1) - 0.5) * 0.9
          way.set(sin(k * 2.4) * cos(up), sin(up), cos(k * 2.4) * cos(up))
          const wall = skinned(from, way, 14) ?? Infinity
          // Metres that the view has gone through rock.
          let deep = 0
          let over = y > terrain.landAt(from.x, from.z)
          for (let r = 0.1; r < min(14, wall) && deep < 1; r += 0.1) {
            const [X, Y, Z] = [from.x + way.x * r, from.y + way.y * r, from.z + way.z * r]
            if (Y > 0 || !covered(X, Z)) break
            // The land itself is drawn where there is no cave below it.
            const land = terrain.landAt(X, Z)
            const section = caves.section(X, Z)
            if (over !== Y > land && (gap(X, Z) < 0.1 || !section || land > arch(section))) break
            over = Y > land
            // Walls are worn into the rock by up to a metre.
            deep = Y < caves.floorAt(X, Z)! - 0.1 && (!section || section.distance > section.half + 1.1 || Y < caves.bed(section, land) - 0.4) ? deep + 0.1 : 0
          }
          if (deep >= 1) throw Error(`Through the rock from ${from.toArray()} towards ${way.toArray()}`)
        }
      }
    }
  })

  test('stops a swimmer at the rock that is drawn', () => {
    const mouth = caves.mouths[i]!
    const env = envOf(site)
    const way = new Vector3()
    const from = new Vector3()
    for (const share of [-3, 0.5, 4]) for (let n = 0; n < 16; n++) {
      const here = line.find((l) => l.along >= mouth + share)!
      const world = createWorld()
      const me = (world.swimmers.me = createSwimmer('me', site.info.entries[0]!, env))
      Object.assign(me.position, { x: here.x, y: -0.9, z: here.z })
      Object.assign(me, { prone: 1, mode: 'underwater', grounded: false })
      for (let k = 0; k < 420; k++) {
        from.copy(me.position as Vector3)
        step(world, { me: { forward: 1, strafe: 0, vertical: 0, yaw: (n * PI) / 8, pitch: 0, fast: true, stroke: 'freestyle', activity: 'swim' } }, env)
        way.copy(me.position as Vector3).sub(from)
        const far = way.length()
        if (far < 1e-4 || skinned(from, way.divideScalar(far), far, true) === undefined) continue
        // Brushing over the brim of a low step is no way through.
        if (terrain.landAt(from.x, from.z) - from.y > 0.4) throw Error(`Out through a wall at ${from.toArray()}`)
      }
    }
  })
})

test('nothing floats beside the caves', () => {
  const ground = new Ground(terrain, { sands: [], reef: site.info.reef })
  const bed = new ReefBed(ground, noiseTexture())
  let stones = 0
  for (let i = floor(box.x / CELL); i < (box.x + box.width * box.cell) / CELL; i++) {
    for (let j = floor(box.z / CELL); j < (box.z + box.height * box.cell) / CELL; j++) {
      for (const { x, y, z } of Reef.populate(ground, i, j)) {
        if (!covered(x, z)) continue
        stones++
        expect(y - caves.floorAt(x, z)!).toBeLessThan(0.65)
      }
    }
  }
  expect(stones).toBeGreaterThan(1000)
  for (const line of caves.lines) {
    for (let x = line[0]!.x - 12; x < line[0]!.x + 12; x += 0.7) {
      for (let z = line[0]!.z - 4; z < line[0]!.z + 20; z += 0.7) {
        if (!covered(x, z) || !terrain.firm(x, z) || terrain.heightAt(x, z) > 0) continue
        // Rocks here are at most about a metre high, and a plant stands on them or on the ground.
        expect(bed.solidAt(x, z) - caves.floorAt(x, z)!).toBeLessThan(1.1)
      }
    }
  }
})

test('the ground that holds a swimmer is the ground that is drawn', () => {
  let spots = 0
  let off = 0
  for (const line of caves.lines) for (const { x, z, half } of line) {
    for (let k = 0; k < 40; k++) {
      const r = half * 0.75 * Math.sqrt(k / 40)
      const [X, Z] = [x + r * sin(k * 2.4), z + r * cos(k * 2.4)]
      if (!((caves.section(X, Z)?.q ?? 1) < 0.75)) continue
      spots++
      if (Math.abs(terrain.heightAt(X, Z) - caves.floorAt(X, Z)!) > 0.3) off++
    }
  }
  expect(off / spots).toBeLessThan(0.01)
})
