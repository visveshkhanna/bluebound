import { Vector3 } from 'three/webgpu'
import { describe, expect, test } from 'vitest'
import { createSwimmer, createWorld, step } from '../sim/step'
import type { Intent, Swimmer } from '../sim/types'
import { CameraRig } from '../view/cameras'
import type { Character } from '../view/character/character'
import { arch } from './caves'
import { envOf, readSite } from './fixture'

const site = readSite('la-jolla')
const env = envOf(site)
const { terrain, info } = site
const caves = terrain.caves!
const big = caves.lines[0]!

/** Whether a point is in rock: below the top of the land, and not in the space of a cave. */
function inRock(x: number, y: number, z: number) {
  return y < terrain.landAt(x, z) - 0.05 && !(y < terrain.roofAt(x, z) && y >= terrain.heightAt(x, z) - 0.05)
}

/** Metres sideways from a point in rock back to the drawn space of a cave. */
function beyond(x: number, y: number, z: number) {
  const s = caves.section(x, z)
  if (!s) return Infinity
  let q = 1
  while (q > 0 && arch({ ...s, q }) < y) q -= 0.01
  return Math.max(0, s.distance - q * s.half)
}

function swimmer(x: number, z: number, y = -0.17) {
  const world = createWorld()
  const s = (world.swimmers['me'] = createSwimmer('me', info.entries[0]!, env))
  Object.assign(s.position, { x, y, z })
  Object.assign(s, { prone: 1, mode: y < -0.5 ? 'underwater' : 'surface', grounded: false })
  const input: Intent = { forward: 1, strafe: 0, vertical: 0, yaw: 0, pitch: 0, fast: true, stroke: 'freestyle', activity: 'swim' }
  return { world, s, input, tick: () => step(world, { me: input }, env) }
}

const towards = (s: Swimmer, x: number, z: number) => Math.atan2(s.position.x - x, s.position.z - z)

/** Middle of a cave, part of the way from its mouth to its end. */
function inside(line: (typeof caves.lines)[number], share: number) {
  const mouth = caves.mouths[caves.lines.indexOf(line)]!
  const goal = mouth + (line.at(-1)!.along - mouth) * share
  return line.find((p) => p.along >= goal - 1e-6)!
}

test('the caves open to the sea, under solid rock', () => {
  expect(caves.lines.length).toBeGreaterThanOrEqual(5)
  for (const line of caves.lines) {
    expect(terrain.roofAt(line[0]!.x, line[0]!.z)).toBe(Infinity)
    expect(terrain.heightAt(line[0]!.x, line[0]!.z)).toBeLessThan(-0.8)
    for (const share of [0.15, 0.5, 0.8]) {
      const { x, z } = inside(line, share)
      const roof = terrain.roofAt(x, z)
      expect(terrain.heightAt(x, z)).toBeLessThan(0.3)
      expect(roof).toBeGreaterThan(1.2)
      expect(terrain.landAt(x, z) - roof).toBeGreaterThan(3)
    }
  }
})

test('the land away from the caves is the survey, untouched', () => {
  for (const { x, z } of [...info.entries, { x: -400, z: 320 }, { x: -230, z: 450 }]) {
    expect(terrain.heightAt(x, z)).toBe(terrain.landAt(x, z))
    expect(terrain.roofAt(x, z)).toBe(Infinity)
  }
})

test('someone can swim into the large cave, look back out, and leave again', () => {
  const { s, input, tick } = swimmer(-318, 325)
  const go = (way: { x: number; z: number }[]) => {
    for (const { x, z } of way) {
      for (let i = 0; i < 3600 && Math.hypot(s.position.x - x, s.position.z - z) > 1.2; i++) {
        input.yaw = towards(s, x, z)
        tick()
        expect(inRock(s.position.x, s.position.y, s.position.z)).toBe(false)
      }
      expect(Math.hypot(s.position.x - x, s.position.z - z)).toBeLessThan(1.3)
    }
  }
  const way = [big[0]!, inside(big, 0.3), inside(big, 0.6)]
  go(way)
  expect(terrain.roofAt(s.position.x, s.position.z)).toBeLessThan(8)
  expect(caves.openAt(s.position.x, 0, s.position.z)).toBeLessThan(0.4)
  go([...way.reverse(), { x: -318, z: 325 }])
  expect(terrain.roofAt(s.position.x, s.position.z)).toBe(Infinity)
})

describe.each(caves.lines.map((line, i) => ({ i, line })))('cave $i', ({ i, line }) => {
  test('nobody gets through its walls or roof, however they swim', () => {
    for (const diving of [false, true]) {
      const start = inside(line, 0.4)
      const { s, input, tick } = swimmer(start.x, start.z, diving ? -1.2 : -0.17)
      let seed = i * 2 + Number(diving) + 1
      const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32
      for (let n = 0; n < 9000; n++) {
        if (n % 150 === 0) {
          input.yaw = random() * 6.28
          input.pitch = diving ? random() * 2 - 1 : 0
          input.vertical = random() > 0.6 ? 1 : 0
          input.strafe = random() * 2 - 1
        }
        const { x, y, z } = s.position
        tick()
        const { x: X, y: Y, z: Z } = s.position
        if (Math.hypot(X - x, Y - y, Z - z) > 0.3) throw Error(`Jumped at ${n}: ${[x, y, z, X, Y, Z]}`)
        // A wave can press a shoulder into the corner of a mouth for a moment, but nobody any further.
        const deep = inRock(X, Y, Z) ? beyond(X, Y, Z) : 0
        if (deep > 0.2) throw Error(`In rock at ${n}: ${[X, Y, Z]}, by ${deep}`)
      }
    }
  })

  test('the camera stays out of the rock', () => {
    for (const share of [0.05, 0.3, 0.6, 0.85]) {
      const middle = inside(line, share)
      for (const side of [-0.6, 0, 0.6]) {
        const { s } = swimmer(middle.x + side * middle.half, middle.z)
        const { x, z } = s.position
        if (!(terrain.roofAt(x, z) > 0.6) || terrain.heightAt(x, z) > -0.5) continue
        for (const y of [-0.15, -1]) {
          if (y < terrain.heightAt(x, z) + 0.2) continue
          s.mode = y < -0.5 ? 'underwater' : 'surface'
          const centre = new Vector3(x, y, z)
          const rig = new CameraRig()
          const around = { dt: 1 / 60, time: 0, groundAt: terrain.heightAt.bind(terrain), roofAt: terrain.roofAt.bind(terrain), waterAt: () => 0 }
          for (let n = 0; n < 240; n++) {
            rig.update(s, { centre, eye: centre } as Character, n * 0.0524, 0.5 * Math.sin(n * 0.11), around)
            const { x: X, y: Y, z: Z } = rig.camera.position
            if (inRock(X, Y, Z)) throw Error(`${share} ${side} ${y} ${n}: ${[X, Y, Z]}, roof ${terrain.roofAt(X, Z)}, ground ${terrain.heightAt(X, Z)}`)
          }
        }
      }
    }
  })
})

test('a boat does not go in', () => {
  const { x, z } = inside(big, 0.5)
  expect(terrain.heightAt(x, z)).toBeLessThan(-1.5)
  const world = createWorld()
  const boat = { x: -318, z: 325, y: 0, yaw: 0, pitch: 0, roll: 0, speed: 0, throttle: 0, steer: 0, engine: false, slap: 0, heave: 0, pilot: 'me' }
  world.boats = [boat]
  const s = (world.swimmers['me'] = createSwimmer('me', info.entries[0]!, env))
  s.passage = { boat: 0, phase: 'helm', elapsed: 0, start: { x: 0, y: 0, z: 0 }, prone: 0, yaw: 0, dive: false, steer: 0, roll: 0, pitch: 0 }
  boat.yaw = Math.atan2(boat.x - x, boat.z - z)
  const input: Intent = { forward: 1, strafe: 0, vertical: 0, yaw: 0, pitch: 0, fast: false, stroke: 'freestyle', activity: 'swim' }
  for (let n = 0; n < 1800; n++) {
    step(world, { me: input }, env)
    expect(terrain.roofAt(boat.x, boat.z)).toBe(Infinity)
  }
})
