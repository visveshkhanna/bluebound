import { expect, test } from 'vitest'
import { DAYS } from '../../../site/fixture'
import { Ground } from '../../ground'
import { noiseTexture } from '../../noise'
import { ReefBed } from './bed'

test('a long swim never has the bottom around the swimmer made all over again', () => {
  const { terrain } = DAYS[0]!.env
  const bed = new ReefBed(new Ground(terrain), noiseTexture())
  let samples = 0
  const { site } = bed['ground']
  const heightAt = site.heightAt.bind(site)
  site.heightAt = (x, z) => (samples++, heightAt(x, z))
  const look = (x: number) => {
    const before = samples
    for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) bed.topAt(x + i * 6, -200 + j * 6)
    return samples - before
  }
  const first = look(-300)
  let most = 0
  for (let n = 1; n < 120; n++) most = Math.max(most, look(-300 + n * 6))
  site.heightAt = heightAt
  expect(most).toBeLessThan(first / 4)
})
