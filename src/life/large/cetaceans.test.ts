import { expect, test } from 'vitest'
import { DAYS } from '../../site/fixture'
import { humpback, podSize, spinner, whales, type Offshore } from './cetaceans'

const water = { terrain: { heightAt: () => -40 }, sea: { height: () => 0.4 } }
const range: Offshore = {
  nursery: { x: 0, z: 0, depth: 9, heading: 0 },
  singer: { x: 200, z: 0, depth: 19, heading: 1 },
  traveller: { x: -180, z: 0, depth: 16, heading: 0.3, radius: 55, run: 200 },
  spinners: { x: 350, z: 0, depth: 4, heading: 1.2, radius: 50, run: 240 },
}
const adult = (t: number) => humpback(range, 'traveller', water, t)

test('travels at the measured cruising pace with glides between bouts of fluking', () => {
  const poses = Array.from({ length: 201 }, (_, i) => adult(210 + i * 0.5))
  let distance = 0
  for (let i = 1; i < poses.length; i++) {
    const a = poses[i - 1]!, b = poses[i]!
    distance += Math.hypot(a.x - b.x, a.z - b.z)
  }
  expect(distance / 100).toBeCloseTo(1.77, 1)
  expect((adult(310).stroke - adult(210).stroke) / (200 * Math.PI)).toBeCloseTo(0.229, 2)
  expect(poses.some(p => p.effort < 0.4)).toBe(true)
  expect(poses.some(p => p.effort > 0.9)).toBe(true)
})

test('no whale ever hangs still in the water', () => {
  for (const role of whales) {
    for (let t = 0; t < 700; t += 10) {
      const poses = Array.from({ length: 41 }, (_, i) => humpback(range, role, water, t + i * 0.25))
      const [from, to] = [poses[0]!, poses[40]!]
      expect(Math.hypot(to.x - from.x, to.z - from.z)).toBeGreaterThan(2)
      const beats = poses.map((p) => p.effort * Math.sin(p.stroke))
      expect(Math.max(...beats) - Math.min(...beats)).toBeGreaterThan(0.2)
    }
  }
})

test('the mother and calf stay side by side and the calf takes an extra breathing trip', () => {
  let nearest = Infinity, farthest = 0
  const visits = { mother: 0, calf: 0 }
  for (let t = 0; t < 600; t += 0.25) {
    const mother = humpback(range, 'mother', water, t)
    const calf = humpback(range, 'calf', water, t)
    const gap = Math.hypot(mother.x - calf.x, mother.z - calf.z)
    nearest = Math.min(nearest, gap)
    farthest = Math.max(farthest, gap)
    if (mother.age === 0) visits.mother++
    if (calf.age === 0) visits.calf++
  }
  expect(humpback(range, 'calf', water, 0).y).toBeLessThan(humpback(range, 'mother', water, 0).y)
  expect(nearest).toBeGreaterThan(3)
  expect(farthest).toBeGreaterThan(15)
  expect(visits).toEqual({ mother: 3, calf: 6 })
  expect(humpback(range, 'mother', water, 494).y).toBeLessThan(-8)
  expect(humpback(range, 'calf', water, 494).age).toBe(0)
})

test('blowholes clear the moving surface, with a fluke dive after the last breath and a rare breach', () => {
  for (const t of [15, 35, 55]) {
    const p = adult(t)
    expect(p.age).toBe(0)
    expect(p.blowhole.y).toBeGreaterThan(p.surface)
  }
  const dive = adult(60)
  expect(dive.pitch).toBeLessThan(-0.6)
  expect(dive.y - 6 * Math.sin(dive.pitch)).toBeGreaterThan(dive.surface)
  expect(adult(180).y).toBeGreaterThan(2)
  expect(adult(180.55).impact).toBeCloseTo(0)
  expect(adult(780).y).toBeLessThan(-12)
})

test('the breathing roll takes the head under as the arched back comes up', () => {
  const fin = (p: ReturnType<typeof adult>) => p.y + 1.77 * Math.cos(p.pitch) - 1.2 * Math.sin(p.pitch)
  for (const t of [15, 35, 55]) {
    const crest = adult(t)
    const eye = crest.y + 0.41 * Math.cos(crest.pitch) + 4.65 * Math.sin(crest.pitch)
    expect(eye).toBeLessThan(crest.surface)
    expect(fin(crest)).toBeLessThan(crest.surface)
    const back = adult(t + 2.2)
    expect(back.blowhole.y).toBeLessThan(back.surface)
    expect(back.arch).toBeGreaterThan(0.1)
    expect(fin(back)).toBeGreaterThan(back.surface)
  }
  expect(fin(adult(20))).toBeLessThan(water.sea.height())
})

test('paths are repeatable and continuous through circuit and breathing cycle boundaries', () => {
  for (const role of whales) {
    const at = (time: number) => humpback(range, role, water, time)
    const sample = at(72)
    let prev = at(0)
    let fastest = 0
    for (let t = 0.125; t <= 1200; t += 0.125) {
      const p = at(t)
      fastest = Math.max(fastest, Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z) * 8)
      prev = p
    }
    expect(fastest).toBeLessThan(11)
    expect(at(72)).toEqual(sample)
  }
})

test('the pod surfaces in a group with isolated aerial spins', () => {
  const pod = (time: number) => Array.from({ length: podSize }, (_, i) => spinner(range.spinners, i, water, time))
  expect(pod(2).every(p => p.y < -3)).toBe(true)
  expect(pod(9.4).every(p => p.y > -0.4)).toBe(true)
  const airborne = pod(9.4).filter(p => p.y > 1)
  expect(airborne).toHaveLength(1)
  expect(airborne[0]!.bank).toBeGreaterThan(2 * Math.PI)
  expect(pod(9.4).every(p => p.length >= 1.7 && p.length <= 2.1)).toBe(true)
})

const homes = DAYS.filter(({ info }) => info.offshore)
test.each(homes)('whales and dolphins keep clear of the seabed: $label', ({ info, env }) => {
  const place = info.offshore!
  let clearance = Infinity
  for (let t = 0; t < 3600; t += 2) {
    const all = [...whales.map((role) => humpback(place, role, env, t)), ...Array.from({ length: podSize }, (_, i) => spinner(place.spinners, i, env, t))]
    for (const p of all) clearance = Math.min(clearance, (p.y - env.terrain.heightAt(p.x, p.z)) / p.length)
  }
  expect(homes.length).toBeGreaterThan(0)
  expect(clearance).toBeGreaterThan(0.5)
})
