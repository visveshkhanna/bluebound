import { expect, test, vi } from 'vitest'
import { Events } from './events'
import type { Game } from './game'
import { people } from './people'

test('a departing animal in the last rendered frame cannot attract the crowd', async () => {
  const where = vi.fn(() => ({ x: 1, y: 0, z: 1 }))
  const crowd = { alarm: { phase: 'calm' }, cues: [] }
  const feature = await people({
    events: new Events(), world: { tick: 30, creatures: {} }, company: { crowd },
    sights: [{ name: 'Green turtle', where }], stage: { weather: { rain: 0 } },
  } as unknown as Game)
  feature.tick!()
  expect(where).not.toHaveBeenCalled()
})
