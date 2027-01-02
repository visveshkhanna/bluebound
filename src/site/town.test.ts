import { beforeAll, describe, expect, it } from 'vitest'
import { createSwimmer, createWorld, step } from '../sim/step'
import type { Intent } from '../sim/types'
import { Beach } from '../people/beach'
import { Streets } from '../view/shore/streets'
import { envOf, readSite } from './fixture'
import { standing } from './town'
import { away } from './walls'

const site = readSite('la-jolla')
const env = envOf(site)
const town = site.town!
const walls = site.terrain.walls!
const ground = (x: number, z: number) => site.terrain.landAt(x, z)
const middle = (line: [number, number][]) => [0, 1].map((k) => line.reduce((sum, p) => sum + p[k]!, 0) / line.length) as [number, number]

const walk = (yaw: number): Intent => ({ forward: 1, strafe: 0, vertical: 0, yaw, pitch: 0, fast: true, stroke: 'freestyle', activity: 'swim' })

/** Buildings that someone on foot can get to, all round. */
const reachable = town.buildings.filter((b) => b.outline.every(([x, z]) => ground(x, z) > 1 && ground(x, z) < 3.4))

describe('the town of La Jolla', () => {
  it('says where its map comes from', () => {
    expect(site.info.credits.join(' ')).toMatch(/OpenStreetMap contributors/)
  })

  it('stands on land and above the ground around it', () => {
    expect(town.buildings.length).toBeGreaterThan(3000)
    for (const b of town.buildings) {
      expect(ground(...middle(b.outline))).toBeGreaterThan(0.5)
      const { eaves } = standing(b, ground)
      for (const [x, z] of b.outline) expect(eaves - ground(x, z)).toBeGreaterThan(2)
    }
  })

  it('keeps street lamps and palms out of the buildings', () => {
    for (const { x, z } of town.lamps) expect(walls.topAt(x, z)).toBe(-Infinity)
    for (const [x, z] of town.palms) expect(walls.topAt(x, z)).toBe(-Infinity)
  })

  it('points street lamps at the street', () => {
    const streets = town.roads.filter((r) => r.way < 2)
    const off = (x: number, z: number) => Math.min(...streets.flatMap((r) => r.line.slice(1).map((b, i) => away(r.line[i]!, b, x, z))))
    const placed = town.lamps.filter((l) => l.turn !== 0).slice(0, 60)
    const right = placed.filter(({ x, z, turn }) => off(x + Math.cos(turn), z + Math.sin(turn)) < off(x, z))
    expect(right.length).toBeGreaterThan(placed.length * 0.95)
  })

  it('lets nothing grow wild in streets and houses', () => {
    const streets = new Streets(town)
    for (const r of town.roads.filter((r) => r.way === 0).slice(0, 200)) expect(streets.built(...r.line[0]!)).toBe(true)
    for (const b of town.buildings.slice(0, 200)) for (const p of b.outline) expect(streets.built(...p)).toBe(true)
    expect(streets.built(-700, -200)).toBe(false)
  })

  it('leaves both starting points and the beach around them free', () => {
    for (const e of site.info.entries) {
      expect(walls.keepOut({ x: e.x, z: e.z }, 3)).toBe(false)
      const beach = new Beach(env, e)
      expect(beach.isOpen(e.x, e.z)).toBe(true)
    }
  })
})

describe('walls of buildings', () => {
  beforeAll(() => expect(reachable.length).toBeGreaterThan(20))

  it('stop someone who runs at them from any side', () => {
    for (const b of reachable.slice(0, 30)) {
      const [cx, cz] = middle(b.outline)
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4
        const start = { x: cx + Math.sin(a) * 25, z: cz + Math.cos(a) * 25 }
        walls.keepOut(start, 0.5)
        if (walls.topAt(start.x, start.z) > 0 || ground(start.x, start.z) > 3.9) continue
        const world = createWorld()
        const s = (world.swimmers.a = createSwimmer('a', { id: 'a', name: '', ...start, facing: [cx, cz] }, env))
        for (let t = 0; t < 600; t++) {
          step(world, { a: walk(a) }, env)
          const { x, z } = s.position
          if (walls.topAt(x, z) > 0) throw new Error(`Inside a building at ${x}, ${z}`)
        }
      }
    }
  })

  it('leave room close by for someone put down inside', () => {
    for (const b of reachable) {
      const [x, z] = middle(b.outline)
      const p = walls.near(x, z)
      expect(walls.near(x, z)).toEqual(p)
      expect(walls.keepOut({ ...p }, 0.4)).toBe(false)
      expect(Math.hypot(p.x - x, p.z - z)).toBeLessThan(40)
    }
  })

  it('leave someone on the open beach alone', () => {
    const p = { x: site.info.entries[0]!.x, z: site.info.entries[0]!.z }
    const before = { ...p }
    expect(walls.keepOut(p, 0.32)).toBe(false)
    expect(p).toEqual(before)
  })
})
