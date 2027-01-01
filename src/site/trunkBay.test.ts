import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { ROW, Shoals, X, Z } from '../life/fish/shoals'
import { KINDS, type FishInfo } from '../life/fish/species'
import { bay, day } from '../life/minds/fixture'
import { Ground } from '../view/ground'
import { ReefBed } from '../view/life/fish/bed'
import { noiseTexture } from '../view/noise'
import { BRAIN, ELKHORN, BARREL, TUBES, FAN, PLUME, GRASS } from '../view/reef/caribbean'
import { CELL, Reef } from '../view/reef/reef'
import { readSite } from './fixture'

const { terrain, info, sea } = readSite('trunk-bay')
const ground = new Ground(terrain, info)
const fish: FishInfo = JSON.parse(readFileSync('public/sites/trunk-bay/fish.json', 'utf8'))

test('the trail stays underwater, clear of colonies and in sight of the next plaque', () => {
  const trail = info.reef.trail!
  expect(trail.length).toBeGreaterThan(5)
  const kinds = new Set<number>()
  for (const [i, sign] of trail.entries()) {
    const { x, z } = sign
    const next = trail[i + 1]
    if (next) expect(Math.hypot(next.x - x, next.z - z)).toBeLessThan(info.water!.clear![0])
    expect(terrain.heightAt(x, z)).toBeLessThan(-1.5)
    expect(terrain.heightAt(x, z)).toBeGreaterThan(-5.5)
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      for (const h of Reef.populate(ground, Math.floor(x / CELL) + a, Math.floor(z / CELL) + b)) {
        kinds.add(h.kind)
        if (Math.hypot(x - h.x, z - h.z) < 1 + h.r) throw Error('Colony over ' + sign.title)
      }
    }
  }
  for (const kind of [BRAIN, ELKHORN, BARREL, TUBES, FAN, PLUME]) expect(kinds.has(kind)).toBe(true)
})

test('each green turtle comes to rest in a meadow', () => {
  for (const { x, z, species } of info.honu!) {
    if (species) continue
    const cell = Reef.populate(ground, Math.floor(x / CELL), Math.floor(z / CELL))
    expect(cell.some((h) => h.kind === GRASS && Math.hypot(h.x - x, h.z - z) < 1.5)).toBe(true)
  }
})

test('the southern stingrays rest and swim over sand', () => {
  const { world, herd, live } = bay(day('trunk-bay'))
  const rays = herd.animals.filter((a) => a.kind === 'stingray')
  expect(rays).toHaveLength(info.stingrays!.length)
  let low = Infinity, high = 0, rough = 0, shallow = -Infinity
  live(300, () => {
    if (world.tick % 6) return
    for (const { position: { x, y, z } } of rays) {
      low = Math.min(low, y - terrain.heightAt(x, z))
      high = Math.max(high, y - terrain.heightAt(x, z))
      rough = Math.max(rough, ground.brokenAt(x, z))
      shallow = Math.max(shallow, y)
    }
  })
  expect(low).toBeGreaterThan(0)
  expect(low).toBeLessThan(0.05)
  expect(high).toBeGreaterThan(0.25)
  expect(shallow).toBeLessThan(-0.4)
  expect(rough).toBeLessThan(0.28)
})

test('the Caribbean pack has a picture for every resident', () => {
  const data = readFileSync('public/life/' + info.fishPack)
  const pack = JSON.parse(data.toString('utf8', 4, 4 + data.readUInt32LE(0)))
  const names = pack.fish.map((trace: { name: string }) => trace.name)
  expect(names.sort()).toEqual(fish.species.flatMap(({ id }) => Object.keys(KINDS[id].looks)).sort())
  expect(pack.pictures).toHaveLength(names.length + 1)
})

test('a lone barracuda holds position over the outer trail', () => {
  const shoals = new Shoals(7, fish, new ReefBed(ground, noiseTexture()), terrain, sea)
  const watchers = [{ x: -51, z: -95 }]
  shoals.enter(0, watchers)
  expect(shoals.census().barracuda).toBe(1)
  const i = shoals.who.findIndex((id) => fish.species[id]!.id === 'barracuda')
  const x = shoals.now[i * ROW + X]!, z = shoals.now[i * ROW + Z]!
  let far = 0
  for (let tick = 1; tick <= 600; tick++) {
    shoals.tick(tick / 60, watchers)
    far = Math.max(far, Math.hypot(shoals.now[i * ROW + X]! - x, shoals.now[i * ROW + Z]! - z))
  }
  expect(far).toBeLessThan(0.7)
})
