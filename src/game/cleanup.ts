import { Group, Mesh, MeshBasicNodeMaterial, SphereGeometry, Vector3 } from 'three/webgpu'
import { nameOf } from '../input/keys'
import { Chance } from '../people/chance'
import type { Spot } from '../people/beach'
import type { Manner } from '../people/manner'
import { TICK, type Vec3 } from '../sim/types'
import { BONE } from '../view/character/skeleton'
import { beachObject, footprint } from '../view/finds'
import { leaveBehind, remember, type Find } from './finds'
import type { Game, Feature } from './game'
import { Recorder } from './recorder'
import { Rescue } from './rescue'
import { direction, distanceTo, nearest, offerUse, type Offer } from './use'
import { icy } from '../site/sealife'

const litter = ['Bottle', 'Can', 'Bag', 'Mask', 'Line']
const day = 86400000

export function ringGlint(time: number, reducedMotion: boolean) {
  return reducedMotion ? 1 : Math.max(0, Math.cos(time * 1.64)) ** 48
}

function recovery(name: string) {
  return name === 'Line' || name === 'Mask' ? 7 * day : name === 'Can' ? 3 * day : day
}

export function stillHere(note: Find | undefined, now: number) {
  return !note || note.kind === 'look' || (note.kind === 'clean' && now - note.at > recovery(note.name))
}

export function scatter(game: Game, root: Group, seed: number) {
  const { site: { info }, stage, environment } = game
  const crowd = game.company?.crowd
  const e = info.entries.find(entry => entry.id === game.choices.entry)!
  const rng = new Chance(seed)
  const a = Math.atan2(e.facing[0] - e.x, e.facing[1] - e.z)
  const x = Math.sin(a), z = Math.cos(a)
  const offset = (d: number, side: number) => ({ x: e.x + d * x - side * z, z: e.z + d * z + side * x })
  const tower = crowd?.props.find(p => p.kind === 'tower')
  const beach = crowd?.beach
  const clear = info.pool ? info.plants.from : Math.min(info.land.grass[0], info.plants.from) - 0.12
  const sand = ({ x, z }: Spot) => {
    if (info.pool) return Math.abs(stage.groundAt(x, z) - info.pool.deck) < 0.02
    if (!info.sands.some(s => x > s.west && x < s.east && z > s.north && z < s.south)) return false
    const h = stage.groundAt(x, z)
    return h < clear && stage.ground.brokenAt(x, z) < 0.6 &&
      Math.abs(stage.groundAt(x + 0.5, z) - stage.groundAt(x - 0.5, z)) < 0.28 &&
      Math.abs(stage.groundAt(x, z + 0.5) - stage.groundAt(x, z - 0.5)) < 0.28
  }
  const { level } = environment.sea
  // Heights of the beach are measured from the highest water of the day.
  const line = beach?.level ?? level
  const dry = beach?.find(e, (h, d, p) => h > 0.35 && d > 2 && d < 21 && sand(p)) ?? []
  const tide = info.pool ? dry : beach?.find(e, (h, d) => Math.abs(h) < 0.55 && Math.abs(d) <= 3) ?? []
  const wet = beach?.find(e, h => h + line < level - 0.9) ?? []
  const towels = crowd?.props.filter(p => p.kind === 'towel' && p.out && stage.groundAt(p.x, p.z) < clear) ?? []
  const shades = crowd?.props.filter(p => p.kind === 'umbrella' && p.out) ?? []
  const path = dry.find(p => (p.x - e.x) * x + (p.z - e.z) * z < -3)
  const binAt = tower ? dry.find(p => {
    const d = Math.hypot(p.x - tower.x, p.z - tower.z)
    return d > 2.5 && d < 5 && (p.x - tower.x) * x + (p.z - tower.z) * z < 0
  }) : undefined
  const normal = new Vector3()
  const up = new Vector3(0, 1, 0)
  const lifts: Record<string, number> = { Bottle: 0.024, 'Old bottle': 0.027, Can: 0.025, Mask: 0.012, Line: 0.016, Bag: 0.009, 'Gold ring': 0.006 }
  function place(name: string, point: Spot, slot: string, drift = false) {
    const floor = stage.groundAt(point.x, point.z)
    const object = beachObject(name, floor < -0.4 && !drift)
    const lift = lifts[name] ?? 0.005
    object.name = name
    const at = object.position.set(point.x, floor + lift, point.z)
    const key = [info.id, e.id, slot].join('/')
    if (!drift && name !== 'Bin') {
      environment.terrain.normalAt(at.x, at.z, normal)
      object.quaternion.setFromUnitVectors(up, normal)
    }
    const yaw = rng.next() * 6.28
    object.rotateY(yaw)
    if (['Bottle', 'Can', 'Old bottle'].includes(name)) object.rotateZ(1.57)
    if (drift) at.y = stage.waterAt(at.x, at.z)
    const shade = !drift && floor > level - 0.45 && !info.pool ? footprint(name) : undefined
    if (shade) {
      shade.position.set(at.x, floor + 0.006, at.z)
      environment.terrain.normalAt(at.x, at.z, normal)
      shade.quaternion.setFromUnitVectors(up, normal)
      if (name.includes('ottle')) shade.rotateY(yaw + Math.PI / 2)
      root.add(shade)
    }
    root.add(object)
    return { name, object, at, key, drift, lift, shade }
  }
  const bin = place('Bin', binAt ?? path ?? dry.find(p => Math.hypot(e.x - p.x, e.z - p.z) > 5) ?? offset(-4, 3), 'bin')
  // Everything that is landed on a place like this goes back to the ship.
  if (icy(info)) {
    bin.at.x += 1e5
    return { pieces: [], bin }
  }
  const pieces: ReturnType<typeof place>[] = []
  const space = (p: Spot) => !pieces.some(({ at }) => Math.hypot(at.x - p.x, at.z - p.z) < 0.5)
  const pick = (spots: Spot[], fallback: Spot, count = spots.length) => {
    if (!spots.length) return fallback
    const n = Math.min(count, spots.length)
    const start = Math.floor(rng.next() * n)
    for (let i = 0; i < n; i++) {
      const p = spots[(i + start) % n]!
      if (space(p)) return p
    }
    return fallback
  }
  const pool = !!info.pool
  const shore = pick(tide, offset(7, 2), 12)
  pieces.push(place('Gold ring', shore, 'Gold ring/0.1'), place('Coin', pick(dry, offset(4, -3), 35), 'Coin/2'))
  for (let i = 0; i < (pool ? 6 : 13); i++) {
    const base = i < 4 ? pick(towels, pick(dry, e)) : pick(tide, pick(dry, e), i < 7 ? 18 : tide.length)
    for (let j = 0; j < (i % 3 ? 1 : 3); j++) {
      const p = { x: base.x + rng.between(-2, 2), z: base.z + rng.between(-2, 2) }
      if ((beach && !beach.isOpen(p.x, p.z)) || !space(p)) continue
      if (!sand(p) && (stage.groundAt(p.x, p.z) > line + 0.45 || stage.ground.brokenAt(p.x, p.z) > 0.65)) continue
      if (Math.hypot(e.x - p.x, e.z - p.z) < 2 || towels.some(t => Math.hypot(t.x - p.x, t.z - p.z) < 1.2)) continue
      if (shades.some(t => Math.hypot(t.x - p.x, t.z - p.z) < 2.6)) continue
      pieces.push(place(rng.pick(['Can', 'Bag', 'Bottle', 'Bottle']), p, 'shore' + i + '-' + j))
    }
  }
  if (!pool) {
    if (info.honu?.length || info.seaLions?.length) {
      pieces.push(place('Sea glass', pick(tide, offset(10, 3)), 'Sea glass/-2'), place('Empty shell', pick(tide, offset(8, -2)), 'Empty shell/1'))
    }
    for (let i = 0; i < 12; i++) {
      const p = pick(wet, offset(24, 5), i < 3 ? 40 : wet.length)
      const floating = i < 5
      pieces.push(place(floating ? rng.pick(['Bag', 'Bottle']) : rng.pick(['Can', 'Mask', 'Line']), p, 'sea' + i, floating))
    }
    let reef = pick(wet, offset(32, 2)), rough = 0
    for (let i = 0; i < 95; i++) {
      const p = offset(rng.between(22, 125), rng.between(-65, 65))
      const h = stage.groundAt(p.x, p.z)
      const value = stage.ground.brokenAt(p.x, p.z)
      if (h < level - 1 && h > level - 7 && value > rough && space(p)) { reef = p; rough = value }
    }
    pieces.push(place('Line', reef, 'reef'), place('Old bottle', pick(wet, reef), 'Old bottle/2'))
    if (info.honu?.length && rough > 0.25) pieces.push(place('Living coral', { x: reef.x + 0.5, z: reef.z }, 'Living coral/1'))
  }
  return { pieces, bin }
}

export function cleanup(game: Game): Feature {
  const { profile, hud, stage, controls, sound, site: { info } } = game
  const site = info.id
  const root = new Group()
  const bag = beachObject('Mesh bag'), device = beachObject('Recorder')
  const glint = new Mesh(new SphereGeometry(0.016, 6, 4), new MeshBasicNodeMaterial({ color: '#fff4c2' }))
  stage.scene.add(root, bag, device, glint)
  device.scale.setScalar(0.75)
  const recorder = new Recorder(game)
  const rescue = new Rescue(game)
  const flow = { x: 0, z: 0 }
  const hand = new Vector3()
  let visit = 0, placed = false
  let beach: ReturnType<typeof scatter>
  type Piece = typeof beach.pieces[number]
  let pickup: { item: Piece; since: number; start: Vector3 } | undefined
  const manner: Manner = { act: 'stand', seed: 0.5 }
  let guide = ''
  let now = 0
  const bagged = () => Object.values(profile.finds ?? {}).filter(n => n.kind === 'bag')
  function carried(kind: 'bag' | 'lost' | 'returned') {
    const shelf = profile.finds
    for (const key in shelf) {
      const note = shelf[key]!
      if (note.kind === kind && (kind === 'bag' || note.site === site)) return note
    }
  }
  const tell = (text: string, caption: string) => {
    hud.say(text, 4, true)
    const mix = sound.active
    if (mix) {
      mix.caption(caption)
      mix.rush(mix.close, 1950, 0.11, 0.32)
      mix.rush(mix.close, 720, 0.08, 0.24, 0.18)
    }
    sound.ui('confirm')
    game.save()
  }
  const log = (item: Piece, kind: Find['kind']) => remember(profile, item.key, { site, kind, name: item.name, at: Date.now() })
  const projected = new Vector3()
  game.events.on('photo', () => {
    const camera = game.cameras.camera
    for (const item of beach.pieces) {
      if (!leaveBehind(game.site.info, item.name) || !item.object.visible || item.at.distanceTo(camera.position) > 4) continue
      projected.copy(item.at).project(camera)
      if (Math.abs(projected.x) > 0.9 || Math.abs(projected.y) > 0.9 || projected.z > 1 || projected.z < -1 || !game.sees(item.at)) continue
      log(item, 'look')
      game.save()
    }
  })
  function collect(item: Piece) {
    const { name } = item
    if (litter.includes(name)) {
      log(item, 'bag')
      const size = bagged().length
      tell(`Mesh bag · ${size} ${size === 1 ? 'piece' : 'pieces'}. Empty at a blue bin, guard or boat.`, 'Mesh rustles')
    } else if (name === 'Gold ring') {
      log(item, 'lost')
      tell('“My wedding ring! I lost it on the way in.” Follow the prompt back.', 'Someone calls out')
    } else {
      log(item, 'kept')
      tell(name + ' · On your shelf in the notebook', 'Pocket closes')
    }
  }
  function take(item: Piece) {
    const reason = leaveBehind(game.site.info, item.name)
    if (reason) {
      log(item, 'look')
      tell(reason + ' ' + nameOf(controls.keys.photo) + ' for a photo.', 'Notebook page turns')
    } else if (litter.includes(item.name) && profile.stowed?.bag) hud.say('Pack the mesh bag in Gear first.', 3, true)
    else pickup = { item, since: game.world.time, start: item.at.clone() }
  }
  function empty() {
    const contents = bagged()
    for (const n of contents) { n.kind = 'clean'; n.at = Date.now() }
    tell('Handed in ' + contents.length + '. The shore is cleaner.', 'Bag empties')
  }
  let waiting: string | undefined
  let looking = 0
  const owner = () => {
    const people = game.company?.crowd?.people
    const same = people?.find(p => p.id === waiting && !p.away && p.body.mode === 'walk')
    if (same) return same
    const person = people?.find(p => !p.away && !p.member.guard && p.doing === 'rest' && p.body.mode === 'walk' &&
      beach.bin.at.distanceTo(p.body.position) < 28)
    waiting = person?.id
    return person
  }
  offerUse(game, () => {
    let best: Offer | undefined
    guide = ''
    game.errand = undefined
    function offer(at: Vec3, label: string, use: () => void, range = 2.3) {
      const distance = distanceTo(game, at)
      if (distance <= range && (!best || distance < best.distance)) best = { distance, label, use }
    }
    for (const item of beach.pieces) {
      if (!item.object.visible || profile.finds?.[item.key]?.kind === 'look') continue
      const d = distanceTo(game, item.at)
      if (d <= (game.swimmer.prone > 0.5 ? 1.25 : 0.97) && !game.swimmer.passage && !game.swimmer.ride && !game.swimmer.crew) offer(item.at, (leaveBehind(game.site.info, item.name) ? 'Look at ' : 'Pick up ') + item.name.toLowerCase(), () => take(item))
    }
    const ring = carried('lost')
    if (!ring && !bag.visible) return best
    const guard = game.company?.crowd?.people.find(p => !p.away && p.member.guard)
    const bin = beach.bin.at
    if (bag.visible) {
      offer(bin, 'Empty mesh bag', empty)
      if (guard) offer(guard.body.position, 'Give litter to lifeguard', empty)
      if (game.swimmer.passage || game.swimmer.nearBoat) offer(game.swimmer.position, 'Leave litter aboard', empty)
      game.errand = { name: 'Blue bin', at: bin }
      guide = 'Blue bin · ' + direction(game, bin)
    }
    if (ring) {
      const bather = owner()
      const at = bather?.body.position ?? guard?.body.position ?? bin
      if (!guide || profile.tracked !== 'tidy') {
        const name = bather ? 'Ring owner' : guard ? 'Lifeguard' : 'Meeting point'
        game.errand = { name, at }
        guide = name + ' · ' + direction(game, at)
      }
      offer(at, bather ? 'Return wedding ring' : 'Meet the owner to return the ring', () => {
        ring.kind = 'returned'
        ring.at = Date.now()
        tell('“That little nick on the inside. That’s ours! Thank you.”', 'A relieved laugh')
      }, 3)
    }
    return best
  })
  return {
    arrive() {
      root.clear()
      looking = 6
      placed = !!game.company?.crowd
      waiting = undefined
      visit = game.seed ^ Date.now() ^ (visit + 1)
      beach = scatter(game, root, visit)
      pickup = undefined
      recorder.stop()
      game.errand = undefined
      rescue.reset()
      now = Date.now()
    },
    tick() {
      const { world, environment } = game
      if (world.tick % 600 === 0) now = Date.now()
      for (const item of beach.pieces) {
        if (!item.drift || pickup?.item === item) continue
        const p = item.at
        const floor = environment.terrain.heightAt(p.x, p.z)
        if (floor > environment.sea.level || !stillHere(profile.finds?.[item.key], now)) continue
        environment.sea.flow(p.x, environment.sea.level, p.z, world.time, floor, flow)
        p.x += TICK * (flow.x + 0.09 * Math.sin(world.time * 0.13))
        p.z += TICK * (flow.z + 0.06 * Math.cos(world.time * 0.11))
      }
      if (game.mode === 'play' && world.time >= looking) {
        looking = carried('returned') ? Infinity : world.time + 17
        const bather = owner()
        if (Number.isFinite(looking) && bather && game.company?.crowd && !bather.duty && !bather.surf) {
          game.company.crowd.show(bather, carried('lost') ? 'hail' : 'shade')
          if (!carried('lost') && distanceTo(game, bather.body.position) < 6) {
            hud.say('“I lost a gold band on the way in. Could you check ' + (info.pool ? 'round the edge' : 'the waterline') + '?”', 4)
          }
        }
      }
      rescue.tick(!recorder.out && !pickup)
    },
    intent(mine) {
      if (!pickup) return mine
      const p = game.swimmer.position
      const yaw = Math.atan2(p.x - pickup.start.x, p.z - pickup.start.z)
      return { ...mine, forward: 0, strafe: 0, vertical: 0, fast: false, yaw }
    },
    action(action) {
      if (game.flying || game.swimmer.vitals?.out) return false
      if (action === 'recorder') {
        if (recorder.out) recorder.stop()
        else if (info.pool) hud.say('No wild sound sources in the pool. Take the recorder to open water.', 4, true)
        else if (profile.stowed?.recorder) hud.say('Pack the hydrophone in Gear first.', 3, true)
        else if (!pickup) recorder.out = true
        return true
      }
      if (action !== 'use') return false
      if (!pickup && !recorder.out) {
        const target = nearest(game)
        if (target) target.use()
        else hud.say(rescue.hint || guide || 'Check the ' + (info.pool ? 'deck' : icy(info) ? 'beach' : 'sand') + ' near the entry, or take out the recorder with ' + nameOf(controls.keys.recorder), 3, true)
      }
      return true
    },
    frame(_, time) {
      const { human, swimmer } = game
      const play = game.mode === 'play' && !game.flying && !swimmer.vitals?.out
      if (play && game.company?.crowd && !placed) {
        root.clear()
        beach = scatter(game, root, visit)
        placed = true
      }
      if (!play || profile.stowed?.recorder) recorder.stop()
      const { posture, root: body } = human.figure
      hand.fromArray(posture.at, BONE.fingersR * 3).applyMatrix4(body)
      device.visible = recorder.out || rescue.gesture === 'film'
      device.position.fromArray(posture.at, BONE.fingersL * 3).applyMatrix4(body).lerp(hand, 0.5)
      device.rotation.set(controls.pitch, controls.yaw, 0, 'YXZ')
      device.translateZ(-0.035)
      bag.visible = !game.liftingNet && !!carried('bag') && game.mode !== 'menu'
      bag.position.set(-0.24, -0.02, 0.12).applyMatrix4(body)
      bag.rotation.y = swimmer.yaw
      glint.visible = false
      beach.bin.object.visible = beach.bin.at.distanceToSquared(game.cameras.camera.position) < 65 ** 2
      if (beach.bin.shade) beach.bin.shade.visible = beach.bin.object.visible
      for (const item of beach.pieces) {
        const { at, object } = item
        object.visible = at.distanceToSquared(game.cameras.camera.position) < 11 ** 2 && stillHere(profile.finds?.[item.key], now)
        if (object.visible && item.name === 'Gold ring' && !pickup &&
          game.world.day.hour > 6 && game.world.day.hour < 18 && distanceTo(game, at) < 12) {
          const flash = ringGlint(time, game.settings.reducedMotion)
          glint.visible = flash > 0.03
          glint.position.copy(at)
          glint.position.y += 0.006
          glint.scale.set(2.2 * flash, flash, 2.2 * flash)
        }
        if (item.shade) item.shade.visible = object.visible && at.y < item.shade.position.y + 0.1
        if (item.drift && object.visible && pickup?.item !== item) {
          at.y = Math.max(stage.waterAt(at.x, at.z), stage.groundAt(at.x, at.z) + item.lift)
          object.rotation.x = 0.17 * Math.sin(time * 2)
        }
      }
      rescue.frame(hand)
      hud.use = undefined
      game.cameras.gathering = undefined
      if (!play) {
        if (human.manner === manner) human.manner = undefined
        return
      }
      // The hands may be busy with a signal to the buddy otherwise.
      if (recorder.out || rescue.gesture || pickup) human.manner = manner
      else if (human.manner === manner) human.manner = undefined
      manner.gesture = recorder.out ? 'film' : rescue.gesture
      manner.gaze = rescue.target
      manner.since = rescue.since
      if (pickup) {
        const { item, start, since } = pickup
        const t = Math.max(0, time - since)
        game.cameras.gathering = { target: start, weight: Math.min(1, t * 2.2, Math.max(0, (1.52 - t) * 1.7)) }
        manner.gesture = 'gather'
        manner.gaze = start
        manner.since = since
        if (t >= 0.74) item.at.copy(hand)
        if (t >= 1.52) {
          collect(item)
          item.object.visible = false
          pickup = undefined
        }
      } else if (recorder.out) hud.use = ['E', recorder.frame()]
      else {
        const target = nearest(game)
        const helping = rescue.following && (profile.tracked === 'release' || (!guide && !!rescue.hint))
        if (helping && rescue.destination) game.errand = rescue.destination
        const hint = helping ? rescue.hint : game.guidance || hud.raceTarget ? '' : guide
        if (target) hud.use = ['E', target.label]
        else if (hint && game.settings.hints) hud.use = hint
      }
    },
  }
}
