import { readFileSync } from 'node:fs'
import { deflateSync, gunzipSync } from 'node:zlib'
import { beforeAll, describe, expect, test } from 'vitest'
import { FISH } from '../../life/catalogue'
import { edge } from '../../sim/step'
import { PLACES } from '../places'
import { buildSite } from '../site'
import { buildScene, type Built } from './build'
import { Names, type NameFile } from './names'
import { isScene, placeIn, readScene, sceneId, type Scene } from './scenes'
import { NoShore } from './shore'
import { decodeTile, SIDE, type Tiles } from './tiles'
import { World } from './world'

const file = (name: string) => readFileSync(`public/world/${name}`)
const world = new World(new Uint8Array(gunzipSync(file('shores.bin'))), new Uint8Array(gunzipSync(file('climate.bin'))))
const names = new Names(JSON.parse(file('names.json').toString()) as NameFile)

/** A winding shore that runs north through a point, with hills to the east. Like the real maps, only the coarse tiles know the depth of the sea. */
const shoreAt = (longitude: number, hill = 0.06): Tiles => async (zoom, x, y) => {
  const out = new Float32Array(SIDE * SIDE)
  const across = SIDE * 2 ** zoom
  for (let j = 0; j < SIDE; j++) {
    const latitude = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y * SIDE + j + 0.5)) / across))) * 180) / Math.PI
    for (let i = 0; i < SIDE; i++) {
      const east = ((((x * SIDE + i + 0.5) / across) * 360 - 180 - longitude) * 111320 * Math.cos((latitude * Math.PI) / 180)) + 260 * Math.sin((latitude * 111320) / 700)
      out[j * SIDE + i] = east > 0 ? Math.min(400, 1 + east * hill) : zoom > 10 ? 0 : Math.max(-70, east * 0.02)
    }
  }
  return out
}
const make = (scene: Scene, hill?: number) => buildScene(scene, world, names, shoreAt(scene.longitude, hill))

const ASKED: [string, number?][] = [['Goa'], ['Cape Town'], ['Maldives', 0.003], ['Norwegian fjord', 0.5], ['Lake Geneva']]

const builds = new Map<string, Built['info']>()

describe.each(ASKED)('%s', (query, hill) => {
  const scene = names.find(query)[0]!
  let built: Built
  beforeAll(async () => {
    builds.set(query, (built = await make(scene, hill)).info)
  })

  test('everything in it lies where it can be reached', () => {
    const { info, heights, far, town } = built
    const { terrain } = buildSite(info, heights, far, town)
    expect(info).toMatchObject({ id: scene.id, name: scene.name, approximate: true })
    expect(info.credits[0]).toContain('approximate')
    const wet = (p: { x: number; z: number }, least: number) => {
      expect(terrain.heightAt(p.x, p.z)).toBeLessThan(-least)
      expect(edge(info.bounds.water, p.x, p.z).inside).toBe(true)
    }
    for (const e of info.entries) {
      if (e.aboard) wet(e, 2)
      else expect(terrain.heightAt(e.x, e.z)).toBeGreaterThan(0.4)
    }
    const { start, turn, far: end, rough } = info.course!
    for (const p of [start, turn, end, ...rough]) wet(p, 1)
    expect(info.trail!.stops).toHaveLength(8)
    for (const p of info.trail!.stops) wet(p, 1.4)
    for (const p of [...info.moorings ?? [], ...info.honu ?? [], ...info.stingrays ?? []]) wet(p, 1)
    expect(heights.every(Number.isFinite) && far.every(Number.isFinite)).toBe(true)
  })

  test('asked for twice, it is the same place', async () => {
    const again = await make(scene, hill)
    expect(again.info).toEqual(built.info)
    expect(Buffer.from(again.heights.buffer).equals(Buffer.from(built.heights.buffer))).toBe(true)
  })

  test('the hills do not stand up in walls', () => {
    const { far, info } = built
    const { width } = info.far!
    let most = 0
    for (let a = width; a < far.length - width; a++) most = Math.max(most, Math.abs(far[a]! - far[a - 1]!) * +(a % width > 1), Math.abs(far[a]! - far[a - width]!))
    expect(most / info.far!.cell).toBeLessThan(hill === 0.5 ? 6 : 2.5)
  })
})

test('the sea decides what lives there', () => {
  const [norway, maldives, lake] = ['Norwegian fjord', 'Maldives', 'Lake Geneva'].map((q) => builds.get(q)!) as [Built['info'], Built['info'], Built['info']]
  expect(norway.reef.cover).toBe(0)
  for (const key of ['honu', 'stingrays', 'eagleRay', 'leopardSharks', 'seaLions'] as const) expect(norway[key]).toBeUndefined()
  expect(norway.plants.palms.east).toBe(norway.plants.palms.west)
  expect(norway.waters!.warmth!.top).toBeLessThan(12)
  expect(norway.fish!.species.length).toBeGreaterThan(0)
  expect(maldives.reef.cover).toBeGreaterThan(0.4)
  expect(maldives.waters!.warmth!.top).toBeGreaterThan(26)
  expect(maldives.fish!.species.every((s) => FISH[s.id])).toBe(true)
  expect(lake).toMatchObject({ waters: { body: 'lake', density: 1 } })
  expect(lake.tide).toBeUndefined()
})

test('without a shore nearby it names the closest one', async () => {
  for (const [latitude, longitude, least] of [[0, -140, 500], [23, 10, 500]] as const) {
    const failed = await make(names.at({ latitude, longitude })).catch((e: unknown) => e)
    expect(failed).toBeInstanceOf(NoShore)
    expect((failed as NoShore).nearest!.away).toBeGreaterThan(least)
  }
})

test('names, countries and coordinates find coasts', () => {
  const first = (q: string) => names.find(q)[0]
  expect(first('goa')).toMatchObject({ name: 'Goa', region: 'India' })
  expect(first('Byron Bay')).toMatchObject({ region: 'Australia' })
  expect(names.find('India').every((s) => s.region === 'India')).toBe(true)
  for (const q of ['Côte d’Ivoire', 'España', 'USA', 'Bombay', 'Cabo Verde']) expect(first(q), q).toBeDefined()
  expect(names.find('zzzz')).toEqual([])
  expect(names.at({ latitude: 0, longitude: -140 }).region).toBe('Far from any town')
})

test('an id holds the coordinates, and nothing else counts as one', () => {
  expect(sceneId({ latitude: -0.0001, longitude: 7 })).toBe('near_0.000_7.000')
  expect(isScene('near_15.494_73.768')).toBe(true)
  for (const id of ['near_15.4_73.7', 'near_95.000_0.000', 'near_1.000_190.000', 'near_-0.000_1.000', '../near_1.000_1.000', 3, undefined]) expect(isScene(id)).toBe(false)
  expect(PLACES.some((p) => isScene(p.id))).toBe(false)
  expect(readScene({ id: 'near_1.000_1.000', name: 'x'.repeat(99), region: 'y' })).toBeUndefined()
  expect(placeIn('?site=near_1.500_2.500&name=Somewhere&region=There').place).toMatchObject({ name: 'Somewhere', approximate: true })
})

test('tiles come out of every PNG filter as they went in', async () => {
  const row = SIDE * 3
  const pixels = Uint8Array.from({ length: row * SIDE }, (_, i) => (i * 31 + (i >> 7) * 17) & 255)
  const raw = new Uint8Array((row + 1) * SIDE)
  for (let j = 0; j < SIDE; j++) {
    const kind = (raw[j * (row + 1)] = j % 5)
    for (let i = 0; i < row; i++) {
      const at = j * row + i
      const a = i > 2 ? pixels[at - 3]! : 0, b = j ? pixels[at - row]! : 0, c = j && i > 2 ? pixels[at - row - 3]! : 0
      const [pa, pb, pc] = [Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)]
      raw[j * (row + 1) + 1 + i] = pixels[at]! - [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][kind]!
    }
  }
  const chunk = (name: string, data: Uint8Array) => {
    const size = Buffer.alloc(4)
    size.writeUInt32BE(data.length)
    return Buffer.concat([size, Buffer.from(name), data, Buffer.alloc(4)])
  }
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', Buffer.from([0, 0, 1, 0, 0, 0, 1, 0, 8, 2, 0, 0, 0])), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())])
  const out = await decodeTile(Uint8Array.from(png).buffer)
  for (const n of [0, 1, 300, 1291, 65535]) expect(out[n]).toBeCloseTo(pixels[n * 3]! * 256 + pixels[n * 3 + 1]! + pixels[n * 3 + 2]! / 256 - 32768, 2)
})
