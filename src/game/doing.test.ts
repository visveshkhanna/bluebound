import { expect, test } from 'vitest'
import { CRAFTS, isCraft } from '../sim/craft'
import { launchAt, refusal } from '../sim/launch'
import { DAYS } from '../site/fixture'
import { PLACES } from '../site/places'
import { HeightGrid } from '../site/site'
import { entryFor, specials, starts, surfDay, unfit } from './doing'

test('what the list of places promises is what the game lets one launch there', () => {
  for (const { id, does = [] } of PLACES) {
    const { info, site, env } = DAYS.find((d) => d.info.id === id)!
    const real = CRAFTS.filter((k) => !refusal(env, k) && launchAt(env, info.entries, info.entries[0]!, CRAFTS.length))
    expect(does.filter(isCraft), id).toEqual(real)
    // Explore has the chart only.
    const chart = { info, terrain: new HeightGrid(info.grid, site.terrain.heights) }
    expect([...specials(chart)].sort(), id).toEqual([...does].sort())
  }
})

test('what does not go is explained', () => {
  const at = (id: string) => DAYS.find((d) => d.info.id === id)!.site
  expect(unfit(at('ginnie-springs'), 'sail')).toMatch(/Trees/)
  expect(unfit(at('fifty-metre-pool'), 'kayak')).toMatch(/too little room/)
  expect(unfit(at('hanauma-bay'), 'surf')).toMatch(/no waves/)
  const { info } = at('hanauma-bay')
  expect(starts(info, 'kayak', 0, false).find((s) => s.id === 'boat')!.why).toMatch(/shore/)
  expect(starts(info, 'scuba', 0, false).every((s) => !s.why)).toBe(true)
  expect(starts(info, 'scuba', 0, true).find((s) => s.id === 'boat')!.why).toMatch(/deep/)
  expect(starts(at('fifty-metre-pool').info, 'swim', 0, false).map((s) => s.id)).toEqual(['shore', 'afloat'])
  const waves = at('waimea-bay').info
  expect(starts(waves, 'surf', 0, true).every(s => s.why)).toBe(true)
  expect(starts(waves, 'surf', 0, false)[0]!.why).toBe('')
  const polar = at('neko-harbour').info
  expect(entryFor(polar, 'landing', 'boat').id).toBe('inflatable')
  expect(entryFor(polar, 'inflatable', 'shore').id).toBe('landing')
  expect(surfDay({ ...at('waimea-bay').info, sea: info.sea }, 0)).toBe(1)
})
