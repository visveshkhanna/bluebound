import { expect, test } from 'vitest'
import { season } from './seasons'

test('winter migration crosses New Year and leaves resident swimmers', () => {
  const winter = season('waimea-bay', 1), summer = season('waimea-bay', 7)
  expect(winter.present('Humpback whale', 0)).toBe(true)
  expect(summer.present('Humpback whale', 0)).toBe(false)
  expect(summer.present('Spinner dolphin', 4)).toBe(true)
  expect(summer.temperature).toBeGreaterThan(winter.temperature)
  expect(summer.swell).toBeLessThan(winter.swell)
  expect(summer.clarity).toBeGreaterThan(winter.clarity)
  expect(summer.tilt).toBeGreaterThan(winter.tilt)
  expect(season('la-jolla', 12).present('Gray whale', 0)).toBe(true)
  expect(season('la-jolla', 7).present('Gray whale', 0)).toBe(false)
  expect(season('la-jolla', 8).present('Leopard shark', 4)).toBe(true)
  expect(season('la-jolla', 1).present('Leopard shark', 4)).toBe(false)
  expect(season('trunk-bay', 10).present('Hawksbill turtle', 3)).toBe(true)
  expect(season('pool', 1).swell).toBe(1)
})
