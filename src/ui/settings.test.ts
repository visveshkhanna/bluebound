import { expect, test, vi } from 'vitest'
import { defaults } from '../input/keys'
import { loadSettings } from './settings'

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
