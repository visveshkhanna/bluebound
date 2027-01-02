import { expect, test } from 'vitest'
import { DAYS } from '../site/fixture'
import { TICK } from '../sim/types'
import type { Game } from './game'
import { polar } from './polar'

test('a penguin that stays beside you while another walks by counts for the last step', () => {
  const site = DAYS.find(d => d.info.polar)!.site
  const world = { time: 0 }
  const events: string[] = []
  const guest = { kind: 'penguin', stance: 'stand', plan: 'inquire', position: { x: 2, y: 18, z: 80 } }
  const walker = { ...guest, plan: 'climb', speed: 0.5, position: { ...guest.position, x: 8 } }
  const feature = polar({
    site, world, mode: 'play', sights: [], notebook: { include() {} },
    events: { send: (_: string, e: { what: string }) => events.push(e.what) },
    swimmer: { mode: 'walk', position: { x: 0, y: 18, z: 80 }, velocity: { x: 0, z: 0 } },
    herd: { animals: [guest, walker] },
  } as unknown as Game)
  for (; world.time < 8; world.time += TICK) feature.tick!()
  expect(events.slice(events.indexOf('gaveWay'))).toEqual(['gaveWay', 'visited'])
})
