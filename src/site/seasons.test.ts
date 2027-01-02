import { expect, test } from 'vitest'
import { DAYS } from './fixture'
import { season } from './seasons'

const at = (site: string, month: number) => season(month, DAYS.find(d => d.info.id === site)!.info.seasons)

test('winter migration crosses New Year and leaves resident swimmers', () => {
  const winter = at('waimea-bay', 1), summer = at('waimea-bay', 7)
  expect(winter.present('Humpback whale', 0)).toBe(true)
  expect(summer.present('Humpback whale', 0)).toBe(false)
  expect(summer.present('Spinner dolphin', 4)).toBe(true)
  expect(summer.temperature).toBeGreaterThan(winter.temperature)
  expect(summer.swell).toBeLessThan(winter.swell)
  expect(summer.clarity).toBeGreaterThan(winter.clarity)
  expect(summer.tilt).toBeGreaterThan(winter.tilt)
  expect(at('la-jolla', 12).present('Gray whale', 0)).toBe(true)
  expect(at('la-jolla', 7).present('Gray whale', 0)).toBe(false)
  expect(at('la-jolla', 8).present('Leopard shark', 4)).toBe(true)
  expect(at('la-jolla', 1).present('Leopard shark', 4)).toBe(false)
  expect(at('trunk-bay', 10).present('Hawksbill turtle', 3)).toBe(true)
  expect(season(1).swell).toBe(1)
})
