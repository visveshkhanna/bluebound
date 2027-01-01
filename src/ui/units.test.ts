import { expect, test } from 'vitest'
import { stopwatch } from '../game/races'
import { distanceIn, lengthIn, speedIn, warmthIn, weightIn } from './units'

test('amounts read the same way in both systems of units', () => {
  expect([lengthIn(2.94, 'metric'), lengthIn(12.4, 'metric'), lengthIn(2.94, 'imperial')]).toEqual(['2.9 m', '12 m', '9.6 ft'])
  expect([distanceIn(218.4, 'metric'), distanceIn(1530, 'metric'), distanceIn(100, 'imperial'), distanceIn(1609, 'imperial')]).toEqual(['218 m', '1.5 km', '330 ft', '1.0 mi'])
  expect([weightIn(0.056, 'metric'), weightIn(150, 'metric'), weightIn(30000, 'metric')]).toEqual(['56 g', '150 kg', '30 t'])
  expect([speedIn(1, 'metric'), warmthIn(26, 'metric'), warmthIn(26, 'imperial')]).toEqual(['3.6 km/h', '26 °C', '79 °F'])
})

test('a stopwatch never shows sixty seconds', () => {
  expect([stopwatch(0), stopwatch(48.3), stopwatch(59.97), stopwatch(125.04)]).toEqual(['0:00.0', '0:48.3', '1:00.0', '2:05.0'])
})
