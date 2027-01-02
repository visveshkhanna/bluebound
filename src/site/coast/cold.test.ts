import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, test, vi } from 'vitest'
import { bay } from '../../life/minds/fixture'
import { KINDS } from '../../life/fish/species'
import { LARGE, SMALL } from '../../life/catalogue'
import { CRAFTS } from '../../sim/craft'
import { launchAt } from '../../sim/launch'
import { createSwimmer, createWorld, step } from '../../sim/step'
import type { Intent } from '../../sim/types'
import { Ground } from '../../view/ground'
import type { Trace } from '../../view/life/fish/shape'
import { envOf } from '../fixture'
import { readIce } from '../polar'
import { pagesOf } from '../sealife'
import { buildSite } from '../site'
import { buildScene, type Built } from './build'
import { Field } from './field'
import { realmOf } from './nature'
import { Names, type NameFile } from './names'
import { mend } from './shore'
import { SIDE, type Tiles } from './tiles'
import { World } from './world'

vi.setConfig({ testTimeout: 60000 })

const file = (name: string) => readFileSync(`public/world/${name}`)
const world = new World(new Uint8Array(gunzipSync(file('shores.bin'))), new Uint8Array(gunzipSync(file('climate.bin'))))
const names = new Names(JSON.parse(file('names.json').toString()) as NameFile)
const shapes = (raw = gunzipSync(readFileSync('public/ice/bergs.bin'))) => readIce(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer)

/** A winding shore with land to the east, wherever it is. */
const shoreAt = (longitude: number): Tiles => async (zoom, x, y) => {
  const out = new Float32Array(SIDE * SIDE), across = SIDE * 2 ** zoom
  for (let j = 0; j < SIDE; j++) {
    const latitude = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y * SIDE + j + 0.5)) / across))) * 180) / Math.PI
    for (let i = 0; i < SIDE; i++) {
      const east = (((x * SIDE + i + 0.5) / across) * 360 - 180 - longitude) * 111320 * Math.cos((latitude * Math.PI) / 180) + 260 * Math.sin((latitude * 111320) / 700)
      out[j * SIDE + i] = east > 0 ? Math.min(300, 1 + east * 0.05) : zoom > 10 ? 0 : Math.max(-70, east * 0.02)
    }
  }
  return out
}
const made = new Map<string, Promise<Built>>()
const at = (latitude: number, longitude: number) => {
  const key = `${latitude},${longitude}`
  if (!made.has(key)) made.set(key, buildScene(names.at({ latitude, longitude }), world, names, shoreAt(longitude)))
  return made.get(key)!
}
const everybody = ({ info }: Built) => [
  ...(info.seals ?? []).map((s) => s.species), ...(info.pods ?? []).map((p) => p.species), ...(info.seaLions ?? []).map((s) => s.species ?? 'California sea lion'),
  ...(info.frost?.colony ? ['Gentoo penguin'] : []), ...pagesOf(info.small), ...info.fish!.species.map((f) => f.id), ...(info.birds ?? []).map((b) => b.kind),
] as string[]

const BERGEN = [60.39, 5.32], ARCTIC = [78.23, 15.6], SOUTH = [-64.82, -62.86], CAPE = [-33.93, 18.42], GOA = [15.49, 73.77], FLATTERY = [48.37, -124.6] as const

test('each ocean has its own animals, and every one of them has a page', async () => {
  const [bergen, arctic, south, cape, goa, flattery] = await Promise.all([BERGEN, ARCTIC, SOUTH, CAPE, GOA, FLATTERY].map(([a, o]) => at(a!, o!)))
  expect(everybody(bergen!)).toEqual(expect.arrayContaining(['Harbour seal', 'Harbour porpoise', 'Moon jellyfish', 'Shore crab', 'Common starfish', 'cod', 'ballan']))
  expect(everybody(arctic!)).toEqual(expect.arrayContaining(['Ringed seal', 'Beluga', 'polarCod']))
  expect(everybody(south!)).toEqual(expect.arrayContaining(['Crabeater seal', 'Leopard seal', 'Gentoo penguin', 'emeraldRockcod', 'skua']))
  expect(everybody(cape!)).toEqual(expect.arrayContaining(['Brown fur seal', 'hottentot']))
  expect(everybody(flattery!)).toEqual(expect.arrayContaining(['Harbour seal', 'Ochre star', 'blackRockfish']))
  const only = { 'Gentoo penguin': south, 'Leopard seal': south, 'Crabeater seal': south, skua: south, Beluga: arctic, 'Ringed seal': arctic }
  for (const [name, home] of Object.entries(only)) for (const b of [bergen, arctic, south, cape, goa, flattery]) if (b !== home) expect(everybody(b!), name).not.toContain(name)
  for (const name of ['Harbour seal', 'Moon jellyfish', 'Shore crab', 'cod']) expect(everybody(goa!)).not.toContain(name)
  for (const b of [bergen, arctic, south, cape, flattery]) {
    for (const name of [...(b!.info.seals ?? []), ...(b!.info.pods ?? [])].map((s) => s.species)) expect(LARGE[name], name).toBeDefined()
    for (const name of pagesOf(b!.info.small)) expect(SMALL[name], name).toBeDefined()
  }
})

test('coasts that icebergs reach are polar, and milder ones at the same latitude are not', () => {
  const realm = (latitude: number, longitude: number) => realmOf({ latitude, longitude }, world.climateAt({ latitude, longitude }))
  for (const [a, o] of [[69.22, -51.12], [64.17, -51.75], [72.7, -78], [71.3, -156.8], [71.6, 128.9], [78.2, 15.6], [-64.8, -62.9]]) expect(realm(a!, o!), `${a}, ${o}`).toBe('polar')
  for (const [a, o] of [[64.15, -21.9], [65.7, -18.1], [69.6, 18.9], [71.1, 25.7], [47.6, -52.7], [58.3, -134.4]]) expect(realm(a!, o!), `${a}, ${o}`).not.toBe('polar')
})

test('only polar seas carry ice, and it keeps clear of the beach, the boats and the races', async () => {
  for (const [a, o] of [BERGEN, GOA, CAPE]) expect((await at(a!, o!)).info.frost).toBeUndefined()
  for (const [a, o] of [ARCTIC, SOUTH]) {
    const { info, heights, far, town } = await at(a!, o!)
    const { terrain } = buildSite(info, heights, far, town, undefined, undefined, shapes())
    const { bergs, floes } = info.frost!
    expect(bergs.length).toBeGreaterThan(5)
    expect(floes.length).toBeGreaterThan(5)
    const { start, turn, far: end, rough } = info.course!
    for (const p of [...bergs, ...floes]) {
      expect(-terrain.heightAt(p.x, p.z)).toBeGreaterThan(1.5)
      for (const q of [...info.entries.filter((e) => !e.aboard), ...(info.moorings ?? []), start, turn, end, ...rough, ...info.trail!.stops]) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThan(p.size * 1.3)
    }
    for (const s of info.seals!) if (s.on === 'floe') expect(terrain.ice!.deckAt(s.x, s.z)).toBeGreaterThan(0)
  }
})

test.each([['Bergen', BERGEN], ['Svalbard', ARCTIC], ['the Antarctic Peninsula', SOUTH], ['Cape Flattery', FLATTERY]])('the animals of %s live two minutes where they belong', async (_, [a, o]) => {
  const { info, heights, far, town } = await at(a!, o!)
  const site = buildSite(info, heights, far, town, undefined, undefined, info.frost && shapes())
  const env = envOf(site)
  const { herd, live, world: w } = bay({ site, env, info, label: '' } as unknown as Parameters<typeof bay>[0])
  const wrong = new Set<string>()
  const breathed = new Set<string>()
  live(120, () => {
    if (w.tick % 10) return
    for (const q of herd.animals) {
      const { x, y, z } = q.position
      if (q.breathed !== undefined) breathed.add(q.id)
      const floor = env.terrain.heightAt(x, z)
      if (![x, y, z, q.yaw, q.pitch, q.roll].every(Number.isFinite)) wrong.add(`${q.id} is lost`)
      if (y < floor - 0.05) wrong.add(`${q.id} is ${(floor - y).toFixed(2)} in the ground, ${q.plan}`)
      if (q.kind === 'pod' && y > 1.5) wrong.add(`${q.id} flies`)
    }
  })
  expect([...wrong]).toEqual([])
  for (const q of herd.animals) if (q.kind === 'pod' && q.species === 'Harbour porpoise') expect(breathed).toContain(q.id)
})

test.each([['a fjord', BERGEN], ['a reef', GOA], ['an icy bay', SOUTH]])('the beach of %s is sand all the way in, even a little off course', async (_, [a, o]) => {
  const { info, heights, far, town } = await at(a!, o!)
  const site = buildSite(info, heights, far, town, undefined, undefined, info.frost && shapes())
  const env = envOf(site), ground = new Ground(site.terrain, info)
  for (const e of info.entries.filter((e) => !e.aboard)) {
    expect(launchAt(env, info.entries, e, CRAFTS.length)).toBeDefined()
    for (const angle of [-5, 0, 5]) {
      const w = createWorld(), s = (w.swimmers.me = createSwimmer('me', e, env))
      const me: Intent = { forward: 1, strafe: 0, yaw: s.yaw + (angle * Math.PI) / 180, pitch: 0, vertical: 0, fast: false, stroke: 'freestyle', activity: 'swim' }
      let rough = 0
      for (let n = 0; n < 15000 && s.mode !== 'surface'; n++) {
        step(w, { me }, env)
        const { x, z } = s.position
        if (s.mode === 'wade' && env.sea.level - env.terrain.heightAt(x, z) > 0.25) rough = Math.max(rough, ground.brokenAt(x, z))
      }
      expect(s.mode).toBe('surface')
      expect(rough).toBeLessThanOrEqual(0.52)
    }
  }
})

test('towers stand on land, far off, and only where a great city is', async () => {
  expect((await at(...(BERGEN as [number, number]))).info.city).toBeUndefined()
  const { info } = await at(18.95, 72.82)
  const { name, towers } = info.city!
  expect(name).toBe('Mumbai')
  expect(info.credits.join(' ')).toMatch(/towers of Mumbai .* invented/)
  for (let n = 0; n < towers.length; n += 8) {
    expect(Math.hypot(towers[n]!, towers[n + 1]!)).toBeGreaterThan(1200)
    expect(towers[n + 5]!).toBeGreaterThan(0)
  }
})

test('a tower that a fault in the map leaves is cut down, and a mountain stays', () => {
  const hill = (x: number, z: number) => Math.max(0, 600 - Math.hypot(x + 900, z) * 0.7)
  const fault = (x: number, z: number) => (Math.hypot(x - 900, z) < 150 ? 700 : 0)
  const ground = mend(Field.of(2000, 10, (x, z) => hill(x, z) + fault(x, z)))
  expect(ground.at(900, 0)).toBeLessThan(5)
  expect(ground.at(-900, 0)).toBeCloseTo(600)
})

test.each(['atlantic', 'mediterranean', 'northpacific', 'southern'])('every fish of %s has its picture in the pack', (pack) => {
  const data = readFileSync(`public/life/${pack}.bin`)
  const { fish, pictures }: { fish: Trace[]; pictures: unknown[] } = JSON.parse(data.toString('utf8', 4, 4 + data.readUInt32LE()))
  expect(pictures).toHaveLength(fish.length + 1)
  const looks = new Set(Object.values(KINDS).flatMap((k) => Object.keys(k.looks)))
  for (const { name } of fish) expect(looks, name).toContain(name)
})
