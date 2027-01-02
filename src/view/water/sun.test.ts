import { expect, test } from 'vitest'
import { Daylight, PHOTO } from './sun'

const bay = { latitude: 21.27, longitude: -157.69 }

test('midday matches the photographed direction, lamp and exposure', () => {
  const light = new Daylight(bay)
  expect(light.direction.value.distanceTo(PHOTO)).toBeLessThan(1e-12)
  expect(light.direct.value.x).toBeCloseTo(4.1, 12)
  expect(light.direct.value.y).toBeCloseTo(0.93 * 4.1, 12)
  expect(light.direct.value.z).toBeCloseTo(0.82 * 4.1, 12)
  expect(light.exposure.value).toBe(1)
  expect(light.ambient.value.toArray()).toEqual([1, 1, 1])
})

test('the source rises in the east and the full moon takes over in darkness', () => {
  const light = new Daylight(bay)
  const { direction, below } = light
  light.update(6.5)
  expect(direction.value.x).toBeGreaterThan(0)
  light.update(16.25)
  expect(direction.value.x).toBeLessThan(0)
  expect(light.direct.value.z).toBeLessThan(light.direct.value.x / 2)
  light.update(19.5)
  expect(light.night.value).toBe(1)
  expect(direction.value).toEqual(light.moon.value)
  expect(light.moon.value.dot(light.sun.value)).toBeCloseTo(-1)
  for (let minute = 0; minute < 1440; minute += 5) {
    light.update(minute / 60)
    expect(direction.value.y).toBeGreaterThanOrEqual(0)
    expect(below.value.length()).toBeCloseTo(1, 10)
    expect(below.value.y).toBeLessThan(0)
    expect(below.value.x * 1.333).toBeCloseTo(-direction.value.x)
    expect(below.value.z * 1.333).toBeCloseTo(-direction.value.z)
  }
})

test('latitude and longitude each change the path of the sun', () => {
  const light = new Daylight(bay)
  const south = new Daylight({ ...bay, latitude: -21 })
  const east = new Daylight({ ...bay, longitude: -153 })
  expect(south.sun.value.z).toBeLessThan(0)
  expect(east.sun.value.x).not.toBeCloseTo(light.sun.value.x)
})

test('diffuse light still reaches the sand after sunset and fades by full night', () => {
  const light = new Daylight({ latitude: 39.2, longitude: -119.9 })
  light.season(0)
  light.update(18.25)
  expect(light.sun.value.y).toBeLessThan(0)
  expect(light.ambient.value.y).toBeGreaterThan(0.25)
  light.update(20)
  expect(light.ambient.value.y).toBeLessThan(0.03)
})
