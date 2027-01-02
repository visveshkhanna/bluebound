import { Group, Vector3 } from 'three/webgpu'
import { expect, test, vi } from 'vitest'
import { ringGlint, stillHere } from './cleanup'
import { counts, leaveBehind, remember, type Find } from './finds'
import type { Game } from './game'
import { createProfile } from './profile'
import { Rescue, safeCall } from './rescue'
import { combine, pack, readProfile, unpack } from './store'
import { nearest, offerUse } from './use'

const site = 'hanauma-bay'
const bottle: Find = { name: 'Bottle', kind: 'bag', at: 50, site }

test('a pickup stays in the bag until handed in and stays off the beach for a day', () => {
  const profile = createProfile()
  remember(profile, 'bottle', bottle)
  const saved = readProfile(profile)
  expect(stillHere(saved.finds!.bottle, 1e9)).toBe(false)
  const now = structuredClone(saved)
  remember(now, 'bottle', { ...bottle, kind: 'clean', at: 100 })
  const merged = combine(readProfile(saved), saved, now)
  expect(stillHere(merged.finds!.bottle, 86400000)).toBe(false)
  expect(stillHere(merged.finds!.bottle, 86400200)).toBe(true)
})

test('protected and living finds stay where they were seen', () => {
  expect(leaveBehind({}, 'Empty shell')).toBeTruthy()
  expect(leaveBehind({ keepsakes: ['Empty shell'] }, 'Empty shell')).toBe('')
  expect(leaveBehind({ keepsakes: ['Living coral'] }, 'Living coral')).toBeTruthy()
  expect(stillHere({ ...bottle, kind: 'look' }, 100)).toBe(true)
})

test('old saves, recordings and repeated sources survive the save round trip', async () => {
  const profile = readProfile({ ...createProfile(), totals: { metres: 56 } })
  const audio = 'data:audio/webm;codecs=opus;base64,AAAA'
  for (const place of [site, 'la-jolla']) remember(profile, place, { site: place, name: 'Surf', at: 60, kind: 'sound', audio })
  const restored = (await unpack(pack({ profile, photos: [] }))).profile
  expect(restored).toEqual(profile)
  expect(counts(restored).finds).toBe(1)
  profile.finds![site]!.audio = 'data:text/html,unsafe'
  await expect(unpack(pack({ profile, photos: [] }))).rejects.toThrow()
})

test('only the closest registered offer responds, and leaving removes it', () => {
  const game = {} as Game
  const used: string[] = []
  const add = (label: string, distance: number) => offerUse(game, () => ({ label, distance, use: () => used.push(label) }))
  add('bin', 2)
  const remove = add('ring', 1)
  nearest(game)?.use()
  remove()
  nearest(game)?.use()
  expect(used).toEqual(['ring', 'bin'])
})

test('a rescue report needs a calm, distant sighting in front of the player', () => {
  expect(safeCall(2, false, false, 0)).toMatch(/Back away/)
  expect(safeCall(30, true, false, 0)).toMatch(/Back away/)
  expect(safeCall(8, false, true, 0)).toMatch(/Slow/)
  expect(safeCall(8, false, false, 2)).toMatch(/Turn/)
  expect(safeCall(8, false, false, 0)).toBe('')
})

function incident(gull = false) {
  const animal = { kind: 'turtle', species: 'Green turtle', position: { x: 0, y: 0, z: -10 }, snagged: false }
  const animals = [animal]
  const profile = createProfile()
  profile.tracked = 'release'
  const world = { time: 4 }
  const position = { x: gull ? 5 : 0, y: 0, z: 0 }
  const game = {
    stage: { scene: new Group(), join() {}, groundAt: () => 0 },
    site: { info: { id: site, birds: gull ? [{ kind: 'gull' }] : [], entries: [{ id: 'shores', x: 0, z: 0, facing: [0, -10] }] } },
    choices: { entry: 'shores' }, profile, world, mode: 'play', herd: { animals, find: () => animals[0] },
    swimmer: { position, velocity: { x: 0, z: 0 } }, settings: { units: 'metric' }, controls: { yaw: 0, pitch: 0, holding: () => true },
    cameras: { watch() {} }, hud: { say() {} }, sound: { ui() {} }, save() {}, environment: { sea: { level: -1 } },
  } as unknown as Game
  const rescue = new Rescue(game)
  rescue.reset()
  const run = (ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      world.time += 1 / 60
      rescue.tick(true)
    }
  }
  return { run, profile, animal, animals, game, rescue }
}

test('a tracked call waits for a visible swimmer before freeing the turtle', () => {
  const { run, profile, animal, game } = incident()
  run(160)
  expect(animal.snagged).toBe(true)
  expect(counts(profile).has('help')).toBe(false)
  nearest(game)!.use()
  run(130)
  expect(animal.snagged).toBe(true)
  run(380)
  expect(animal.snagged).toBe(true)
  const diver = { member: {}, body: { position: { x: 1, y: 0, z: -10 } } }
  const figure = vi.fn<() => object | undefined>(() => undefined)
  Object.assign(game, { company: { figure, crowd: { people: [diver], cry() {} } } })
  run(600)
  expect(animal.snagged).toBe(true)
  figure.mockReturnValue({})
  run(310)
  expect(animal.snagged).toBe(false)
  expect(counts(profile).has('help')).toBe(true)
  expect(nearest(game)).toBeUndefined()
})

test('a distant gull waits until the swimmer is free ashore or near the net', () => {
  for (const ashore of [true, false]) {
    const { game, run } = incident(true)
    const say = vi.spyOn(game.hud, 'say')
    game.swimmer.mode = 'surface'
    game.swimmer.position.z = -260
    run(60)
    expect(say).not.toHaveBeenCalled()
    if (ashore) game.swimmer.mode = 'walk'
    else game.swimmer.position.z = -20
    run(60)
    expect(say).toHaveBeenCalledOnce()
    expect(say.mock.calls[0]![0]).toContain('gull')
  }
})

test('lifting the loose end lets the gull leave without touching it', () => {
  const { run, profile, game, rescue } = incident(true)
  run(3)
  rescue.frame()
  expect(nearest(game)?.label).toMatch(/lift net/)
  nearest(game)!.use()
  run(125)
  expect(counts(profile).has('help')).toBe(true)
  expect(nearest(game)).toBeUndefined()
})

test('changing the herd cancels a rescue for an animal that left', () => {
  const { run, animal, animals, game, rescue } = incident()
  run(5)
  expect(animal.snagged).toBe(true)
  animals.length = 0
  rescue.frame()
  expect(animal.snagged).toBe(false)
  expect(nearest(game)).toBeUndefined()
  expect(rescue.hint).toBe('')
})

test('the lost ring keeps a steady highlight with reduced motion', () => {
  expect(ringGlint(0, true)).toBe(1)
  expect(ringGlint(2, true)).toBe(1)
  expect(ringGlint(0, false)).toBe(1)
  expect(ringGlint(2, false)).toBe(0)
})

test('a stalled responder cannot trigger a release at a distance', () => {
  const { run, animal, game, rescue } = incident()
  Object.assign(game, { company: { crowd: { people: [
    { member: {}, outing: {}, body: { position: { x: 3, z: 0 } } },
    { member: {}, body: { position: { x: 200, z: 0 } } },
  ], cry() {} } } })
  run(5)
  nearest(game)!.use()
  run(140)
  expect(rescue.hint).toMatch(/200 m away · Approaching/)
  game.swimmer.position.z = -9
  run(3600)
  expect(animal.snagged).toBe(true)
  expect(rescue.hint).toContain('200 m away')
})

test('the rescue prompt yields to the tour and comes back afterwards', () => {
  const { run, game } = incident()
  run(2)
  expect(nearest(game)).toBeDefined()
  game.guidance = { name: 'Reef walk', progress: 0 }
  run(2)
  expect(nearest(game)).toBeUndefined()
  game.guidance = undefined
  run(2)
  expect(nearest(game)).toBeDefined()
})

test('a completed rescue does not prompt another trip to the coast', () => {
  const { run, game, profile, animals } = incident()
  animals.length = 0
  profile.goals.release = { progress: 1, done: 1 }
  const say = vi.spyOn(game.hud, 'say')
  game.world.time += 300
  run(2)
  expect(say).not.toHaveBeenCalled()
})

test('both responders keep their jobs until someone reaches the line and draws it off', () => {
  const { run, animal, game, rescue } = incident()
  const person = (x: number) => ({ member: {}, body: { position: { x, y: 0, z: -10 } }, gesture: '', duty: undefined })
  const first = person(150), second = person(200)
  Object.assign(game, { company: { figure: () => ({}), crowd: { people: [first, second], cry() {} } } })
  run(5)
  nearest(game)!.use()
  run(3900)
  expect(animal.snagged).toBe(true)
  expect(rescue.hint).toContain('Backup on the way')
  const watch = vi.spyOn(game.cameras, 'watch')
  second.body.position.x = 1
  run(245)
  expect(second.gesture).toBe('gather')
  expect(Math.cos(watch.mock.calls[0]![3]!)).toBeGreaterThan(0.4)
  expect(first.duty).toMatchObject({ wildlife: { x: 4.8 } })
  expect(animal.snagged).toBe(true)
  run(65)
  expect(animal.snagged).toBe(false)
  for (const p of [first, second]) expect(p.duty).toMatchObject({ stage: 'back' })
})

test('the gull and the entire line stay clear of beach umbrellas', () => {
  const { game, run, rescue } = incident(true)
  Object.assign(game, { company: { crowd: { props: [{ x: 8, z: 0, kind: 'umbrella' }], people: [] } } })
  run(3)
  const end = rescue.destination!.at
  for (let i = 0; i <= 6; i++) expect(Math.hypot(end.x + i - 8, end.z)).toBeGreaterThanOrEqual(4)
})

test('the loose end follows the hand as the player stands back up', () => {
  const { game, run, rescue } = incident(true)
  run(3)
  nearest(game)!.use()
  run(70)
  const hand = new Vector3(5.1, 0.7, 0.2)
  rescue.frame(hand)
  expect(rescue.target?.y).toBeCloseTo(0.1)
  expect(game.stage.scene.children.filter(o => o.position.equals(hand))).toHaveLength(2)
  run(55)
  rescue.frame()
  expect(game.stage.scene.children.some(o => o.position.equals(hand))).toBe(false)
})

test('a responder leaving midway pauses release until another swimmer works at the animal', () => {
  const { run, game, animal, rescue } = incident()
  const volunteer = (x: number) => ({ member: {}, body: { position: { x, y: 0, z: -10 } }, away: false })
  const first = volunteer(1), second = volunteer(20)
  Object.assign(game, { company: { figure: () => ({}), crowd: { people: [first, second], cry() {} } } })
  run(5)
  nearest(game)!.use()
  run(320)
  first.away = true
  run(300)
  expect(rescue.hint).toContain('20 m away')
  second.body.position.x = 1
  run(200)
  expect(animal.snagged).toBe(true)
  run(110)
  expect(animal.snagged).toBe(false)
})

test('Continue restores a loose net and never restarts a released gull', () => {
  const { game, run, rescue } = incident(true)
  run(3)
  const saved = game.rescueCall!()
  expect(saved).toEqual({ call: 'Gull', reported: false })
  rescue.reset()
  expect(game.startRescue!(saved.call, saved.reported)).toBe(true)
  expect(rescue.destination?.name).toBe('Loose net')
  run(1)
  nearest(game)!.use()
  run(125)
  expect(game.rescueCall!().call).toBe('')
})

test.each(['turtle', 'lion', 'eagle', 'stingray'])('Continue keeps the location report for a %s', kind => {
  const { game, run, rescue, animal } = incident()
  Object.assign(animal, { kind, species: kind })
  if (kind === 'lion') animal.position.z = -60
  run(4)
  expect(game.rescueCall!()).toEqual({ call: kind, reported: false })
  nearest(game)!.use()
  run(130)
  const saved = game.rescueCall!()
  expect(saved.reported).toBe(true)
  rescue.reset()
  expect(game.startRescue!(saved.call, saved.reported)).toBe(true)
  run(2)
  expect(rescue.destination?.name).toBe('Orange float')
  expect(rescue.hint).toMatch(/Waiting for an available responder/)
  expect(nearest(game)).toBeUndefined()
})

test('both helpers stand inland until the gull has cleared the flight path', () => {
  const { game, run } = incident(true)
  const person = () => ({ member: {}, body: { position: { x: 10, y: 0, z: 0 } } })
  Object.assign(game, { company: { crowd: { people: [person(), person()], cry() {} } } })
  run(3)
  nearest(game)!.use()
  run(130)
  const team = game.company!.crowd!.people
  for (const p of team) expect(p.duty!.wildlife!.z).toBeGreaterThan(4)
  expect(team[0]!.duty!.wildlife!.x).not.toBe(team[1]!.duty!.wildlife!.x)
  run(185)
  for (const p of team) expect(p.duty?.stage).toBe('back')
})
