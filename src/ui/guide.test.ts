import { describe, expect, it } from 'vitest'
import { assign, defaults, describe as show } from '../input/keys'
import { advance } from './guide'

describe('guide', () => {
  it('follows a swimmer who entered deep water before looking around', () => {
    expect(advance('look', 'surface')).toBe('look')
    expect(advance('walk', 'surface')).toBe('dive')
    expect(advance('walk', 'underwater')).toBe('rise')
    expect(advance('rise', 'underwater')).toBe('rise')
    expect(advance('rise', 'surface')).toBe('view')
  })

  it('shares conflict resolution and compound hints with the controls', () => {
    const keys = { ...defaults }
    assign(keys, 'forward', 'KeyF')
    expect(show(keys, 'Shift + W')).toBe('Shift + F')
    expect(show(keys, 'F')).toBe('W')
    assign(keys, 'forward', 'Escape')
    expect(keys.forward).toBe('KeyF')
    assign(keys, 'fast', 'ArrowLeft')
    expect(show(keys, 'Shift + W')).toBe('ArrowLeft + F')
    expect(show(keys, 'W A S D')).toBe('F A S D')
  })
})
