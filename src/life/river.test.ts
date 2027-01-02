import { expect, test } from 'vitest'
import { DAYS } from '../site/fixture'
import { season } from '../site/seasons'
import { warmthAt, watersOf } from '../site/waters'
import { Baskers, trunks } from './baskers'

const { info, env } = DAYS.find((d) => d.info.id === 'ginnie-springs')!
const heightAt = (x: number, z: number) => env.terrain.heightAt(x, z)
const logs = trunks(info.river!, heightAt)
const sunning = () => new Baskers(5, logs, (x, z) => -heightAt(x, z))
const far = { x: -300, y: 0, z: 250, speed: 0 }

test('fallen trees reach from the bank into the water, and turtles lie on the dry part', () => {
  for (const l of logs) {
    const ends = [heightAt(l.ax, l.az), heightAt(l.bx, l.bz)]
    expect(Math.max(...ends)).toBeGreaterThan(-0.3)
    expect(Math.min(...ends)).toBeLessThan(-0.8)
  }
  const { all } = sunning()
  expect(all.length).toBeGreaterThan(12)
  for (const b of all) {
    expect(b.y).toBeGreaterThan(0.05)
    expect(heightAt(b.x, b.z)).toBeLessThan(-0.4)
  }
})

test('a turtle stays for someone who drifts by, slides off for a splash, and comes back when it is quiet', () => {
  const quiet = sunning(), loud = sunning()
  const b = loud.all[0]!
  const by = { x: b.x + 4.2, y: 0, z: b.z, speed: 0.5 }
  let splashes = 0
  for (let i = 0; i < 300; i++) {
    quiet.tick(i / 60, 0, [by])
    loud.tick(i / 60, 0, [{ ...by, speed: 1.6 }], () => splashes++)
  }
  expect(quiet.all[0]!.up).toBe(1)
  expect(loud.all[0]!.state).toBe('gone')
  expect(splashes).toBeGreaterThan(0)
  for (let i = 300; i < 60 * 170; i++) loud.tick(i / 60, 0, [far])
  expect(loud.all[0]!.state).toBe('bask')
})

test('nobody basks at night', () => {
  const night = sunning()
  for (let i = 0; i < 120; i++) night.tick(i / 60, 1, [far])
  expect(night.all.every((b) => b.up === 0)).toBe(true)
})

test('manatees come to the springs in the cold months', () => {
  expect(season(1, info.seasons).present('Manatee', 0)).toBe(true)
  expect(season(7, info.seasons).present('Manatee', 0)).toBe(false)
  expect(season(7, info.seasons).present('Suwannee cooter', 0)).toBe(true)
})

test('a spring keeps its warmth while the river follows the season', () => {
  const river = env.sea.river!
  const at = (x: number, z: number, y: number, month: number) =>
    warmthAt(watersOf(info), -y, season(month, info.seasons).temperature * river.brownAt(x, z, y))
  expect(Math.abs(at(-160, -55, -2, 1) - at(-160, -55, -2, 8))).toBeLessThan(0.5)
  expect(at(0, -111, -1, 8) - at(0, -111, -1, 2)).toBeGreaterThan(8)
  expect(at(186, 57, -9, 2)).toBeGreaterThan(21)
})
