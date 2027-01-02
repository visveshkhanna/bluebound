import { expect, test, vi } from 'vitest'
import { createBoat } from '../../sim/boat'
import { createCraft } from '../../sim/craft'
import { fresh, injure, revive } from '../../sim/vitals'
import { TRAITS } from '../traits'
import type { Animal } from './animal'
import { bay, day } from './fixture'
import { FIRST } from './whale'

vi.setConfig({ testTimeout: 30000 })

const apart = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z)

test('a turtle that is crowded glides away, and one left in peace stays', () => {
  const at = (crowded: boolean) => {
    const { herd, live, float } = bay(day('hanauma-bay'))
    const turtle = herd.animals.find((a) => a.kind === 'turtle' && a.plan === 'graze')!
    const me = float(turtle.position.x + (crowded ? 1.2 : 15), turtle.position.y + 0.5, turtle.position.z)
    me.effort = 0.8
    const from = { ...turtle.position }
    let fastest = 0
    live(14, () => void (fastest = Math.max(fastest, turtle.speed)))
    return { moved: apart(turtle.position, from), fastest }
  }
  const crowded = at(true)
  expect(crowded.moved).toBeGreaterThan(3)
  expect(crowded.moved).toBeGreaterThan(at(false).moved + 2)
})

test('a stingray bursts from the sand before a foot comes down on it, and settles again', () => {
  const { herd, live, float } = bay(day('trunk-bay'))
  const ray = herd.animals.find((a) => a.kind === 'stingray')!
  ray.until = Infinity
  live(3)
  expect(ray.pose.lift).toBeLessThan(0.1)
  const me = float(ray.position.x + 1, ray.position.y + 0.3, ray.position.z)
  let flew = false
  live(6, () => void (flew ||= ray.pose.lift > 0.7))
  expect(flew).toBe(true)
  expect(apart(ray.position, me.position)).toBeGreaterThan(3)
  me.position.x += 200
  let lay = false
  live(150, () => !(lay = ray.pose.lift < 0.1))
  expect(lay).toBe(true)
})

test('leopard sharks scatter from a swimmer in their midst', () => {
  const { herd, live, float } = bay(day('la-jolla'))
  const sharks = herd.animals.filter((a) => a.kind === 'leopard')
  const middle = sharks[0]!.position
  const me = float(middle.x + 0.8, middle.y + 0.4, middle.z)
  me.effort = 0.9
  live(8)
  expect(Math.min(...sharks.map((a) => apart(a.position, me.position)))).toBeGreaterThan(2)
})

test('a sea lion comes to play with a diver, and flees from a white shark', () => {
  const { world, herd, live, float } = bay(day('la-jolla'))
  const lion = herd.animals.find((a) => a.kind === 'lion' && !a.stance)!
  const me = float(lion.position.x + 9, -1.5, lion.position.z)
  let playing = 0
  let barked = false
  live(300, () => {
    Object.assign(me.position, { x: lion.position.x + (lion.plan === 'play' ? 1.5 : 7), y: lion.position.y })
    if (lion.target === 'me') playing++
    barked ||= (lion.called ?? 0) > 0
  })
  expect(playing / 60).toBeGreaterThan(4)
  expect(barked).toBe(true)
  delete world.swimmers.me
  const shark = herd.summon(world, 'White shark', { ...lion.position, yaw: 0 })!
  Object.assign(shark.position, { x: lion.position.x + 6, y: lion.position.y, z: lion.position.z })
  let fled = false
  live(5, () => void (fled ||= lion.mood === 'flee'))
  expect(me).toBeDefined()
  expect(fled).toBe(true)
  expect(apart(lion.position, shark.position)).toBeGreaterThan(8)
})

test('whales turn from a boat that runs at them, the calf behind its mother', () => {
  const { world, herd, live } = bay(day('waimea-bay'))
  const mother = herd.animals.find((a) => a.role === 'mother')!
  const calf = herd.animals.find((a) => a.role === 'calf')!
  live(20)
  const boat = createBoat({ x: mother.position.x + 30, z: mother.position.z, yaw: 0 })
  boat.speed = 5
  world.boats = [boat]
  let behind = 0
  let ticks = 0
  let alarmed = false
  live(60, () => {
    alarmed ||= mother.mood === 'flee'
    if (!alarmed || mother.mood === 'cruise') return
    ticks++
    if (apart(calf.position, boat) > apart(mother.position, boat)) behind++
  })
  expect(alarmed).toBe(true)
  expect(apart(mother.position, boat)).toBeGreaterThan(45)
  expect(behind / ticks).toBeGreaterThan(0.6)
})

test('a whale minds a swimmer no further off than its page says, and the page says whom it minds', () => {
  const { space } = TRAITS['Humpback whale']
  const minds = (gap: number) => {
    const { herd, live, float } = bay(day('waimea-bay'))
    const whale = herd.animals.find((a) => a.role === 'singer')!
    const me = float(whale.position.x + gap, -3, whale.position.z)
    live(1, () => void Object.assign(me.position, { x: whale.position.x + gap, z: whale.position.z }))
    return whale
  }
  expect(minds(space * 0.5)).toMatchObject({ mood: 'wary', target: 'me' })
  expect(minds(space * 1.1).mood).toBe('rest')
})

test('a whale at the surface goes down before a boat can run over it', () => {
  const { world, herd, live } = bay(day('waimea-bay'))
  const mother = herd.animals.find((a) => a.role === 'mother')!
  for (const a of herd.animals) if (a.role === 'mother' || a.role === 'calf') a.clock = FIRST.mother - 4
  const boat = createBoat({ x: mother.position.x + 60, z: mother.position.z, yaw: 0 })
  boat.speed = 5
  world.boats = [boat]
  let over = Infinity
  live(40, () => {
    const { x, z } = mother.position
    const gap = Math.max(0.1, Math.hypot(x - boat.x, z - boat.z))
    boat.x += ((x - boat.x) / gap) * (5 / 60)
    boat.z += ((z - boat.z) / gap) * (5 / 60)
    if (gap < mother.length * 0.4) over = Math.min(over, -mother.position.y)
  })
  expect(over).toBeGreaterThan(4)
  expect(over).toBeLessThan(20)
})

test('dolphins ride with a boat under way', () => {
  const { world, herd, live } = bay(day('waimea-bay'))
  const pod = herd.animals.filter((a) => a.kind === 'dolphin')
  live(15)
  const { x, z } = pod[0]!.position
  // Runs out along the pod's own lane, bow towards it.
  const yaw = pod[0]!.home.heading
  const boat = createBoat({ x, z, yaw: yaw + Math.PI })
  boat.speed = 5
  world.boats = [boat]
  let riding = 0
  live(30, () => {
    boat.x += (Math.sin(yaw) * 5) / 60
    boat.z += (Math.cos(yaw) * 5) / 60
    if (world.tick > 2000) riding = Math.max(riding, pod.filter((a) => a.mood === 'play' && apart(a.position, boat) < 9).length)
  })
  expect(riding).toBeGreaterThan(3)
})

/** One shark brought to a swimmer, who splashes on without looking round, or keeps calm eyes on it. */
function hunt(seed: number, demand: number, how: 'splash' | 'calm', seconds = 150, each?: (shark: Animal, time: number, push: () => unknown) => void | boolean) {
  const { world, herd, live, float, player } = bay(day('hanauma-bay'), seed)
  const at = { x: -150, y: -0.2, z: -150 }
  const me = float(at.x, at.y, at.z)
  me.effort = how === 'splash' ? 1 : 0.1
  herd.animals.length = 0
  const shark = herd.summon(world, 'Tiger shark', { ...at, yaw: 0 })!
  const bites: number[] = []
  const moods: Record<string, number> = {}
  live(seconds, () => {
    Object.assign(me.position, at)
    const { x, y, z } = shark.position
    player.yaw = how === 'calm' ? Math.atan2(at.x - x, at.z - z) : 2
    player.pitch = how === 'calm' ? Math.atan2(y - at.y, apart(shark.position, at)) : 0
    for (const n of herd.news) {
      if (n.mood) moods[n.mood] ??= world.time
      if (n.kind === 'struck' && n.harm! > 0.05) bites.push(world.time)
    }
    return each?.(shark, world.time, () => herd.push(world, { ...player, yaw: Math.atan2(at.x - x, at.z - z) }))
  }, demand)
  return { shark, bites, moods }
}
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8]

test.each([1, 2] as const)('a tiger shark looks but never bites at demand %i', (demand) => {
  for (const seed of SEEDS) for (const how of ['splash', 'calm'] as const) {
    const { bites, moods } = hunt(seed, demand, how)
    expect(moods.curious).toBeGreaterThan(0)
    expect(bites).toEqual([])
    if (demand === 1) expect(moods.charge).toBeUndefined()
  }
})

test('at demand 3 it bites only somebody who splashes on through every warning, and then once', () => {
  let bitten = 0
  for (const seed of SEEDS) {
    expect(hunt(seed, 3, 'calm').bites).toEqual([])
    const { bites, moods } = hunt(seed, 3, 'splash')
    expect(bites.length).toBeLessThan(2)
    if (!bites.length) continue
    bitten++
    expect(moods.warn! - moods.curious!).toBeGreaterThan(5)
    expect(bites[0]! - moods.warn!).toBeGreaterThan(8)
    expect(moods.charge).toBeGreaterThan(moods.warn!)
  }
  expect(bitten).toBeGreaterThan(3)
})

test('a charge leaves time to act, with the jaws open, and ends in flight after the bite', () => {
  for (const seed of SEEDS) {
    let began = 0
    let widest = 0
    const { bites } = hunt(seed, 5, 'splash', 80, (shark, time) => {
      if (shark.plan === 'charge') {
        began ||= time
        widest = Math.max(widest, shark.jaw)
      } else if (shark.plan !== 'bite') began = 0
      if (shark.plan !== 'bite') return
      expect(time - began).toBeGreaterThan(1.7)
      expect(widest).toBeGreaterThan(0.6)
      return false
    })
    const after = hunt(seed, 5, 'splash', (bites[0] ?? 0) + 8)
    if (bites.length) {
      expect(after.shark.mood).toBe('flee')
      expect(apart(after.shark.position, { x: -150, z: -150 })).toBeGreaterThan(8)
    }
  }
})

test('a shove at arm’s length breaks off a charge', () => {
  let pushed = 0
  for (const seed of SEEDS) {
    let at = 0
    const { bites } = hunt(seed, 3, 'splash', 150, (shark, time, push) => {
      if (shark.plan !== 'charge' || at) return at && time > at + 4 ? false : undefined
      if (!push()) return
      at = time
      pushed++
      expect(shark.mood).toBe('flee')
    })
    if (at) expect(bites.every((t) => t < at)).toBe(true)
  }
  expect(pushed).toBeGreaterThan(3)
})

test('the first visitor reaches deep water early on standard demand but stays away on easy', () => {
  for (const demand of [2, 3]) {
    const { herd, live, float } = bay(day('hanauma-bay'))
    float(-150, -0.2, -150)
    herd.animals.length = 0
    live(185, () => !herd.animals.some(a => a.kind === 'hunter'), demand)
    expect(herd.animals.some(a => a.kind === 'hunter')).toBe(demand === 3)
  }
})

test('predators come by themselves only now and then, and go again', () => {
  const { world, herd, live, float } = bay(day('hanauma-bay'))
  float(-150, -0.2, -150)
  herd.animals.length = 0
  let present = 0
  let visits = 0
  let here = false
  live(60 * 60, () => {
    if (world.tick % 30) return
    const now = herd.animals.some((a) => a.kind === 'hunter')
    if (now && !here) visits++
    here = now
    if (now) present++
  })
  expect(visits).toBeGreaterThan(0)
  expect(visits).toBeLessThan(8)
  expect(present / 7200).toBeLessThan(0.5)
})

test('animals smell blood from a cut, and nothing from a shove, a sting or the cold', () => {
  const nerve = (cut: boolean, rescued = false) => {
    const { world, herd, live, float, player } = bay(day('hanauma-bay'))
    const me = float(-150, -0.2, -150)
    herd.animals.length = 0
    const shark = herd.summon(world, 'Tiger shark', { x: -150, z: -150, yaw: 0 })!
    me.vitals = fresh()
    live(6)
    injure(me.vitals, 0.03, 'something', world.time, 3, cut)
    if (rescued) herd.news.push({ kind: 'struck', animal: shark, swimmer: me.id, harm: 0.4 })
    live(1 / 60)
    if (rescued) revive(me.vitals)
    live(5, () => {
      Object.assign(me.position, { x: -150, y: -0.2, z: -150 })
      player.yaw = Math.atan2(shark.position.x - me.position.x, shark.position.z - me.position.z)
    })
    return shark.nerve
  }
  expect(nerve(false)).toBeLessThan(0.1)
  expect(nerve(true, true)).toBeLessThan(0.1)
  expect(nerve(true)).toBeGreaterThan(nerve(false) + 0.2)
})

test('a shark that is far from somebody does not threaten them', () => {
  for (const seed of SEEDS) {
    const { world, herd, live, float } = bay(day('hanauma-bay'), seed)
    const entry = day('hanauma-bay').info.entries[0]!
    const from = { x: entry.x + 60, z: entry.z + 60 }
    const me = float(from.x, -0.2, from.z)
    herd.animals.length = 0
    const shark = herd.summon(world, 'Tiger shark', { ...from, yaw: 0 })
    if (!shark) continue
    let furthest = 0
    live(70, () => {
      // Makes for the beach, splashing and bleeding.
      const left = Math.max(0, 1 - world.time / 45)
      Object.assign(me.position, { x: entry.x + 60 * left + 6, z: entry.z + 60 * left + 6 })
      me.effort = 1
      me.vitals = { ...fresh(), bled: world.time }
      for (const n of herd.news) if (n.mood === 'warn' || n.mood === 'stalk') furthest = Math.max(furthest, apart(shark.position, me.position))
    })
    expect(furthest).toBeLessThan(30)
  }
})

/** Somebody who only swims ahead, and the shark that comes to them. `turn` may change where they look. */
function ahead(place: string, species: string, from: { x: number; z: number; yaw: number }, seed: number, seconds: number, each: (e: { shark: Animal; angle: number; gap: number; time: number; herd: ReturnType<typeof bay>['herd'] }) => void | boolean, turn?: (shark: Animal, me: { x: number; z: number }) => number) {
  const { world, herd, live, float, player } = bay(day(place), seed)
  const me = float(from.x, -0.15, from.z)
  me.effort = 0.9
  herd.animals.length = 0
  const shark = herd.summon(world, species, from)
  if (!shark) return
  // Back and forth over the same stretch, as the water is only so wide.
  const start = world.time
  live(seconds, () => {
    const lap = Math.floor((world.time - start) / 50)
    me.yaw = player.yaw = turn?.(shark, me.position) ?? from.yaw + Math.PI * (lap % 2)
    me.velocity.x = -Math.sin(from.yaw + Math.PI * (lap % 2)) * 1.1
    me.velocity.z = -Math.cos(from.yaw + Math.PI * (lap % 2)) * 1.1
    me.position.x += me.velocity.x / 60
    me.position.z += me.velocity.z / 60
    const dx = shark.position.x - me.position.x
    const dz = shark.position.z - me.position.z
    const off = Math.atan2(-dx, -dz) - player.yaw
    return each({ shark, angle: Math.abs(Math.atan2(Math.sin(off), Math.cos(off))), gap: Math.hypot(dx, dz), time: world.time, herd })
  })
}
const WATERS = [
  ['hanauma-bay', 'Tiger shark', { x: -150, z: -150, yaw: 1 }],
  ['trunk-bay', 'Caribbean reef shark', { x: -100, z: -160, yaw: 1.5 }],
  ['la-jolla', 'White shark', { x: -620, z: 100, yaw: 0.5 }],
] as const

test.each(WATERS)('at %s a %s is plainly in front of somebody who only swims ahead, twice, before it charges', (place, species, from) => {
  let charges = 0
  for (const seed of SEEDS) {
    let looks = 0
    let since = 0
    let away = Infinity
    let before = ''
    ahead(place, species, from, seed, 170, ({ shark, angle, gap, time }) => {
      if (angle < 0.65 && gap < 9) {
        since ||= time
        if (time - since > 0.6 && away - since < 0) { looks++; away = Infinity }
      } else {
        since = 0
        away = time
      }
      if (shark.plan === 'charge' && before !== 'charge') {
        charges++
        expect(looks).toBeGreaterThan(1)
        looks = 0
      }
      before = shark.plan
    })
  }
  expect(charges).toBeGreaterThan(3)
})

test('nobody is charged who never had the shark in view, and a bite from behind comes past the face', () => {
  let bites = 0
  for (const seed of SEEDS) {
    const [place, species, from] = WATERS[0]
    ahead(place, species, from, seed, 120, ({ shark }) => {
      expect(shark.plan).not.toBe('charge')
    }, (shark, me) => Math.atan2(shark.position.x - me.x, shark.position.z - me.z))
    let least = Infinity
    ahead(place, species, from, seed, 110, ({ shark, angle, gap, time, herd }) => {
      if (shark.plan === 'charge' && shark.blind) {
        expect(angle).toBeGreaterThan(0.3)
        // Small fish clear out from that side of the swimmer.
        const near: { x: number; y: number; z: number; r: number }[] = []
        herd.threats(near)
        expect(near.length).toBe(2)
        expect(Math.hypot(near[1]!.x - shark.position.x, near[1]!.z - shark.position.z)).toBeLessThan(gap)
      }
      if (shark.plan !== 'bite' || !shark.blind) return
      const me = herd.people.get('me')!
      const x = shark.position.x + Math.sin(shark.yaw) * shark.length * 0.45 - me.x
      const z = shark.position.z + Math.cos(shark.yaw) * shark.length * 0.45 - me.z
      // From the eyes, which are ahead of the middle of the body.
      const before = x * me.lookX + z * me.lookZ - 0.6
      const beside = Math.abs(z * me.lookX - x * me.lookZ)
      if (time - shark.began < 0.4) least = Math.min(least, Math.atan2(beside, before))
      expect(shark.jaw).toBeGreaterThan(0.3)
    })
    if (least === Infinity) continue
    bites++
    expect(least).toBeLessThan(0.6)
  }
  expect(bites).toBeGreaterThan(2)
})

/** A dinghy that runs along a line at a steady pace, with somebody in it. */
function dinghy(world: ReturnType<typeof bay>['world'], x: number, z: number, yaw: number, speed: number) {
  const c = createCraft('sail', x, z, yaw)
  world.crafts = [c]
  Object.assign(c, { rider: 'me', vx: -Math.sin(yaw) * speed, vz: -Math.cos(yaw) * speed })
  return { c, go: () => void Object.assign(c, { x: c.x + c.vx / 60, z: c.z + c.vz / 60 }) }
}

test('dolphins come to the bow of a dinghy too', () => {
  const { world, herd, live } = bay(day('waimea-bay'))
  const pod = herd.animals.filter((a) => a.kind === 'dolphin')
  live(15)
  const { x, z } = pod[0]!.position
  const { c, go } = dinghy(world, x, z, pod[0]!.home.heading + Math.PI, 3)
  let riding = 0
  live(30, () => {
    go()
    if (world.tick > 2000) riding = Math.max(riding, pod.filter((a) => a.mood === 'play' && apart(a.position, c) < 9).length)
  })
  expect(riding).toBeGreaterThan(3)
})

test('a whale keeps its distance from a craft under way, and takes no notice of an empty one', () => {
  const minds = (rider: string | undefined) => {
    const { world, herd, live } = bay(day('waimea-bay'))
    const whale = herd.animals.find((a) => a.role === 'singer')!
    const { c } = dinghy(world, whale.position.x + 12, whale.position.z, 0, 1.5)
    if (!rider) delete c.rider
    live(1, () => void Object.assign(c, { x: whale.position.x + 12, z: whale.position.z }))
    return whale.mood
  }
  expect(minds('me')).not.toBe('rest')
  expect(minds(undefined)).toBe('rest')
})

test('a shark may look a craft over, and never goes for the person on it', () => {
  const { world, herd, live, float } = bay(day('hanauma-bay'))
  const me = float(-150, 0.3, -150)
  herd.animals.length = 0
  const shark = herd.summon(world, 'Tiger shark', { x: -135, z: -150, yaw: 0 })!
  const { c } = dinghy(world, -150, -150, 0, 0)
  let near = Infinity
  const moods = new Set<string>()
  live(120, () => {
    Object.assign(me.position, { x: -150, y: 0.3, z: -150 })
    Object.assign(me, { immersion: 0, mode: 'walk' })
    moods.add(shark.mood)
    near = Math.min(near, apart(shark.position, c))
  })
  expect(near).toBeLessThan(12)
  expect([...moods]).toEqual(['cruise'])
})

test('a resisted push turns a charging shark aside for a second attempt on demand five', () => {
  const { world, herd, player, float, live } = bay(day('hanauma-bay'))
  const me = float(-150, -0.2, -150)
  const a = herd.summon(world, 'Tiger shark', { ...me.position, yaw: 0 })!
  live(0.2, undefined, 5)
  Object.assign(a, { yaw: 0, pitch: 0, speed: 6, plan: 'charge', mood: 'charge', target: 'me', began: -4, until: 10, dice: 4 })
  a.goal.z = 2
  Object.assign(a.position, { x: -150, y: -0.5, z: -151 - a.length * 0.45 })
  expect(herd.push(world, player)).toBeUndefined()
  expect(a.deflectedUntil).toBeGreaterThan(world.time + 1.5)
  live(1.5, () => {
    expect(a.plan).toBe('charge')
    expect(herd.inReach(player)).toBe(a)
  }, 5)
  expect(Math.abs(a.yaw)).toBeGreaterThan(0.2)
  expect(herd.push(world, player)).toBe(a)
  expect(a.mood).toBe('flee')
})
