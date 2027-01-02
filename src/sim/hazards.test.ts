import { expect, test } from 'vitest'
import { gearEffects } from '../game/gear'
import { watersOf } from '../site/waters'
import { DAYS } from '../site/fixture'
import { offshore, ripAt } from './currents'
import { drift, exposure, hazards, jellies } from './hazards'
import { createSwimmer } from './step'
import { TICK } from './types'
import { fresh } from './vitals'
import { Sea } from './waves'

test.each(DAYS.filter((d) => (d.info.waters?.body ?? 'sea') === 'sea' && !d.info.polar))('$label has a localised offshore current in the water that moves swimmers', ({ env, info }) => {
  const sea = new Sea(env.sea.field)
  const r = ripAt(info, sea.field.swells[0].amplitude)!
  const x = r.x + r.dx * r.length * 0.45
  const z = r.z + r.dz * r.length * 0.45
  const floor = env.terrain.heightAt(x, z)
  const before = { x: 0, z: 0 }, after = { x: 0, z: 0 }
  sea.flow(x, 0, z, 0, floor, before)
  sea.rip = r
  sea.flow(x, 0, z, 0, floor, after)
  expect((after.x - before.x) * r.dx + (after.z - before.z) * r.dz).toBeGreaterThan(0.15)
  expect(offshore(r, x + 2 * r.width * r.dz, 0, z - 2 * r.width * r.dx, 0, floor)).toBe(0)
  expect(offshore(r, x, -8, z, 0, floor)).toBe(0)
})

const at = (site: string) => DAYS.find(day => day.info.id === site)!.info

function shore(site: string) {
  const { info, env } = DAYS.find(day => day.info.id === site)!
  const s = createSwimmer('me', info.entries[0]!, env)
  const state = exposure(), v = fresh()
  const water = { running: false, shoreBreak: info.shoreBreak, warmth: watersOf(info).warmth.top, floor: -1, surface: 0, broken: 0, sea: env.sea, flow: { x: 0, z: 0 }, jellies: jellies(info, 10986) }
  s.mode = 'wade'
  s.position.y = -1
  s.effort = 1
  let time = 0
  const tick = () => hazards(state, s, v, gearEffects(s.gear), 3, time += TICK, water)
  return { tick, s, v, state, water, env }
}

test('a breaking Waimea crest can knock over a wader after a warning', () => {
  const { tick, s, v, water, env, state } = shore('waimea-bay')
  const { sea } = water
  const x = 176, z = 392
  Object.assign(s.position, { x, z, y: env.terrain.heightAt(x, z) })
  water.floor = s.position.y
  expect(tick()).toMatch(/shore break/)
  expect(v.health).toBe(1)
  for (let i = 1; i < 60 * 100 && !state.tumble; i++) {
    water.surface = sea.height(x, z, i * TICK, water.floor)
    sea.flow(x, s.position.y, z, i * TICK, water.floor, water.flow)
    tick()
  }
  expect(state.tumble).toBeGreaterThan(1)
  expect(s.velocity.y).toBeGreaterThan(0)
  expect(v.hurt?.by).toBe('shore break')
  for (let i = 0; i < 36; i++) tick()
  expect(s.prone).toBeGreaterThan(0.7)
})

test('walking carefully over broken reef is safe, running barefoot can hurt', () => {
  for (const broken of [0, 0.6, 0.9]) {
    const { s, v, tick, water } = shore('trunk-bay')
    water.broken = broken
    for (let i = 0; i < 300; i++) tick()
    expect(v.health).toBe(1)
    expect(v.unsafe).toBeFalsy()
    water.running = true
    s.gear = { fins: 'short-fins' }
    for (let i = 0; i < 120; i++) tick()
    expect(v.health).toBe(1)
    s.gear = {}
    if (broken) expect(tick()).toMatch(/reef/)
    expect(v.health).toBe(1)
    for (let i = 0; i < 120; i++) tick()
    expect(v.hurt?.by).toBe(broken === 0 ? undefined : broken > 0.75 ? 'urchin' : 'sharp rock')
  }
})

test('La Jolla gets cold after a warning, unless suited', () => {
  for (const suit of [undefined, 'full']) {
    const { tick, s, v } = shore('la-jolla')
    s.gear = { suit }
    let warned = false
    for (let i = 0; i < 120 * 60; i++) {
      if (tick()?.includes('Getting cold')) warned = true
      if (v.hurt) expect(warned).toBe(true)
    }
    expect(v.hurt?.by).toBe(suit ? undefined : 'cold')
  }
})

test('Hawaiian box jellyfish visit only around days eight to ten after a full moon and warn before stinging', () => {
  const moon = 10977.196
  for (const site of ['waimea-bay', 'hanauma-bay']) {
    expect(jellies(at(site), moon + 7)).toHaveLength(0)
    expect(jellies(at(site), moon + 11)).toHaveLength(0)
    const { water, env, tick, s, v } = shore(site)
    drift(water.jellies, env, 10)
    const j = water.jellies[0]!
    expect(j.y).toBeGreaterThan(env.terrain.heightAt(j.x, j.z))
    Object.assign(s.position, j)
    s.prone = 1
    s.mode = 'underwater'
    expect(tick()).toMatch(/jellyfish/)
    expect(v.health).toBe(1)
    for (let i = 0; i < 60; i++) tick()
    expect(v.hurt?.by).toBe('box jellyfish')
  }
  expect(jellies(at('trunk-bay'), moon + 9)).toHaveLength(0)
})
