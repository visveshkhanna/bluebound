import { expect, test } from 'vitest'
import { FixedClock } from '../view/loop'
import { Weather } from '../view/weather'
import { Daylight } from '../view/water/sun'
import { conditions } from './features'
import type { Game } from './game'

test('the crowd and fish get the same rain and night on every tick at different frame rates', () => {
  const simulate = (fps: number) => {
    const weather = new Weather()
    const light = new Daylight({ latitude: 21.27, longitude: -157.69 })
    const world = { time: 0, day: { hour: 12 } }
    const stage = { weather, setTime: (_time: number, hour: number) => light.update(hour) }
    const feature = conditions({ stage, world } as unknown as Game)
    const clock = new FixedClock()
    const readings: number[][] = []
    weather.choice = 'Rain'
    for (let i = 0; i < fps * 4; i++) clock.advance(1 / fps, () => {
      world.time = (readings.length + 1) / 60
      world.day.hour = 17 + world.time
      feature.tick!()
      readings.push([weather.rain, light.night.value])
    })
    return readings
  }
  const slow = simulate(15)
  expect(slow).toEqual(simulate(120))
  expect(slow.at(-1)![0]).toBeCloseTo(0.5)
  expect(slow.at(-1)![1]).toBe(1)
})
