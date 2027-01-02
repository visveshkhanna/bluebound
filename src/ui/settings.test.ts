import { expect, test, vi } from 'vitest'
import { defaults } from '../input/keys'
import { loadSettings } from './settings'

function load(saved: unknown) {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('localStorage', { getItem: () => (typeof saved === 'string' ? saved : JSON.stringify(saved)) })
  try {
    return loadSettings()
  } finally {
    vi.unstubAllGlobals()
  }
}

test('settings saved before the picture had parts keep their preset, and gain the rest', () => {
  const old = load({ quality: 'low', volume: 0.3, sensitivity: 2, demand: 5 })
  expect(old).toMatchObject({ quality: 'low', shadows: 'low', density: 'low', water: 'low', volume: 0.3, sensitivity: 2, demand: 5 })
  expect(old).toMatchObject({ units: 'metric', hints: true, textSize: 1, fov: 58 })
})

test('choices of single parts outlive the preset', () => {
  expect(load({ quality: 'high', custom: true, shadows: 'off', resolution: 0.5, frameLimit: 60 })).toMatchObject({ quality: 'high', custom: true, shadows: 'off', resolution: 0.5, frameLimit: 60, water: 'high' })
})

test('a surf stance is kept, and regular until one is chosen', () => {
  expect(load({}).stance).toBe('regular')
  expect(load({ stance: 'goofy' }).stance).toBe('goofy')
  expect(load({ stance: 'sideways' }).stance).toBe('regular')
})

test('damaged settings never leave the game unplayable', () => {
  expect(load('{ nonsense')).toMatchObject({ quality: 'high', volume: 0.8 })
  expect(load({ volume: 40, fov: 'wide', frameLimit: 7, units: 'cubits', hudOpacity: 0, demand: 99 })).toMatchObject({ volume: 1, fov: 58, frameLimit: 0, units: 'metric', hudOpacity: 0.4, demand: 5 })
})

test('existing key choices survive new clock and torch bindings without duplicates', () => {
  const keys: Partial<typeof defaults> = { ...defaults, forward: 'KeyT', dive: 'KeyJ', camera: 'KeyL' }
  delete keys.earlier
  delete keys.later
  delete keys.torch
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ keys }) })
  try {
    const restored = loadSettings().keys
    expect(restored).toMatchObject(keys)
    expect(new Set(Object.values(restored)).size).toBe(Object.keys(defaults).length)
  } finally {
    vi.unstubAllGlobals()
  }
})

test('comfort and speech settings are checked when restored', () => {
  expect(load({ calmAnimals: true, shallow: 'maybe', spoken: 1, voice: {}, speechVolume: -2, speechRate: 10 }))
    .toMatchObject({ calmAnimals: true, shallow: false, spoken: false, voice: '', speechVolume: 0, speechRate: 2 })
})

test('keys saved before things could be used give up E for it, unless they were changed', () => {
  const old = (activity: string) => load({ keys: { activity } }).keys
  expect(old('KeyE')).toMatchObject({ use: 'KeyE', activity: 'KeyZ' })
  expect(old('KeyI')).toMatchObject({ use: 'KeyE', activity: 'KeyI' })
})

test('settings saved before controllers and touch screens play as they did', () => {
  const { auto, more, lookLeft, lookRight, lookUp, lookDown, ...before } = defaults
  const old = load({ keys: { ...before, dive: auto }, sprint: 'toggle' })
  expect(old).toMatchObject({ sprint: 'toggle', hands: 'both', holds: 'hold', stickSide: 'left' })
  expect(old.keys).toMatchObject({ ...before, dive: auto })
  expect(new Set(Object.values(old.keys)).size).toBe(Object.keys(defaults).length)
})

test('a damaged controller layout keeps its good parts and a way to pause', () => {
  const { pad, deadZone, touchSize, hands } = load({ pad: { south: 'dive', east: 'toString', menu: 'none', west: 7 }, deadZone: 4, touchSize: 0, hands: 'three' })
  expect(pad).toMatchObject({ south: 'dive', east: 'dive', menu: 'pause', west: 'act' })
  expect({ deadZone, touchSize, hands }).toEqual({ deadZone: 0.5, touchSize: 0.8, hands: 'both' })
})

test('only real months and known race opponents survive a restart', () => {
  expect(load({ month: 10, ghost: 'Friend' })).toMatchObject({ month: 10, ghost: 'Friend' })
  expect(load({ month: 1.5 }).month).toBeUndefined()
  expect(load({ ghost: 'online' }).ghost).toBeUndefined()
})
