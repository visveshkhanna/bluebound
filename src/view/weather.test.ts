import { expect, test } from 'vitest'
import { Weather } from './weather'
import { Daylight } from './water/sun'

test('a shower eases in over eight seconds, independent of the clock and frame rate', () => {
  const weather = new Weather()
  expect(weather.choice).toBe('Clear')
  expect([weather.rain, weather.cloud]).toEqual([0, 0])
  weather.choice = 'Rain'
  weather.advance(2)
  expect(weather.rain).toBeLessThan(0.25)
  weather.advance(2)
  expect([weather.rain, weather.cloud]).toEqual([0.5, 0.5])
  weather.choice = 'Rain'
  weather.advance(4)
  expect([weather.rain, weather.cloud]).toEqual([1, 1])
  weather.choice = 'Cloudy'
  weather.advance(20)
  expect([weather.rain, weather.cloud]).toEqual([0, 1])
})

test('changing course starts from what is on screen and clears completely', () => {
  const weather = new Weather()
  weather.choice = 'Rain'
  weather.advance(6)
  const before = weather.rain
  weather.choice = 'Cloudy'
  weather.advance(0)
  expect(weather.rain).toBe(before)
  weather.advance(4)
  expect(weather.rain).toBe(before / 2)
  expect(weather.cloud).toBeGreaterThan(before)
  weather.choice = 'Clear'
  weather.advance(8)
  expect([weather.rain, weather.cloud]).toEqual([0, 0])
})

test('cloud blocks direct light at every hour and clearing restores the same light with a held clock', () => {
  const light = new Daylight({ latitude: 21.27, longitude: -157.69 })
  for (let hour = 0; hour < 24; hour += 0.25) {
    light.update(hour)
    const direct = light.direct.value.clone()
    const water = light.water.value.clone()
    const ambient = light.ambient.value.clone()
    expect(light.update(hour, 0.5)).toBe(true)
    expect(light.direct.value.length()).toBeCloseTo(direct.length() / 4)
    light.update(hour, 1)
    expect(light.direct.value.length()).toBe(0)
    expect(light.update(hour, 1, 1)).toBe(true)
    expect(light.water.value.length()).toBeLessThan(water.length())
    expect(light.ambient.value.length()).toBeGreaterThan(0)
    expect(light.update(hour, 1, 1)).toBe(false)
    light.update(hour)
    expect(light.direct.value).toEqual(direct)
    expect(light.water.value).toEqual(water)
    expect(light.ambient.value).toEqual(ambient)
  }
})

test('a front follows game time across Continue, with the same conditions for each race', () => {
  const here = { id: 'hanauma-bay', latitude: 21.27, longitude: -157.69 }
  const make = (month = 12) => {
    const w = new Weather()
    w.climate(here, month)
    w.choice = 'Changing'
    return w
  }
  const sky = make()
  sky.advance(3)
  const resumed = make()
  resumed.resume(sky.keep())
  expect(resumed.cloud).toBe(sky.cloud)
  sky.advance(57)
  for (let n = 0; n < 57 * 60; n++) resumed.advance(1 / 60)
  expect(resumed.cloud).toBeCloseTo(sky.cloud, 9)
  expect(resumed.rain).toBeCloseTo(sky.rain, 9)
  expect(sky.rain).toBeGreaterThan(0.5)
  const other = make(1)
  other.advance(60)
  expect(other.cloud).toBeLessThan(0.1)
  resumed.advance(100, false)
  expect(resumed.seconds).toBeCloseTo(60)
  resumed.startRace()
  sky.advance(400)
  sky.startRace()
  for (let n = 0; n < 300; n++) {
    const last = sky.rain
    resumed.advance(1)
    sky.advance(1)
    expect(sky.rain).toBe(resumed.rain)
    expect(Math.abs(sky.rain - last)).toBeLessThan(0.08)
  }
})
