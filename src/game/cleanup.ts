import { Group, Vector3 } from 'three/webgpu'
import { nameOf } from '../input/keys'
import type { Manner } from '../people/manner'
import { TICK, type Vec3 } from '../sim/types'
import { BONE } from '../view/character/skeleton'
import { beachObject } from '../view/finds'
import { leaveBehind, remember, type Find } from './finds'
import type { Game, Feature } from './game'
import { Recorder } from './recorder'
import { Rescue } from './rescue'
import { direction, distanceTo, nearest, offerUse, type Offer } from './use'

const litter = ['Bottle', 'Can', 'Bag', 'Mask', 'Line']
const day = 86400000

export function stillHere(note: Find | undefined, now: number) {
  return !note || note.kind === 'look' || (note.kind === 'clean' && now - note.at > day)
}

function scatter(game: Game, root: Group) {
  const { site: { info }, stage } = game
  const e = info.entries.find(entry => entry.id === game.choices.entry)!
  const a = Math.atan2(e.facing[0] - e.x, e.facing[1] - e.z)
  const x = Math.sin(a), z = Math.cos(a)
  function place(name: string, along: number, side: number, lift: number, drift = false) {
    const object = beachObject(name)
    const at = object.position.set(e.x + along * x - side * z, 0, e.z + along * z + side * x)
    at.y = stage.groundAt(at.x, at.z) + lift
    const key = [info.id, e.id, name, side].join('/')
    object.rotation.y = side * 2
    if (['Bottle', 'Can', 'Old bottle'].includes(name)) object.rotation.z = 1.57
    root.add(object)
    return { name, object, at, key, drift, lift }
  }
  const pieces = [
    place('Bottle', 1.38, 0.32, 0.06), place('Can', 4, -3, 0.05),
    place('Gold ring', 5.2, 0.1, 0.02), place('Coin', 8, 2, 0.012),
    place('Mask', 10, -1.5, 0.03),
  ]
  const bin = place('Bin', 0.6, -2.25, 0)
  if (!info.id.includes('pool')) {
    let shore = 2
    const bed = (d: number) => stage.groundAt(e.x + d * x, e.z + d * z)
    while (shore < 100 && bed(shore) > 0) shore++
    let water = shore
    while (water < shore + 90 && bed(water) > -1) water++
    if (info.honu?.length || info.seaLions?.length) pieces.push(place('Sea glass', shore, -2, 0.022), place('Empty shell', shore + 2, 1, 0.024))
    pieces.push(
      place('Bag', water, 0, 0.015, true), place('Bottle', water + 10, -5, 0.045, true),
      place('Old bottle', water + 1, 2, 0.05))
    let best = water, rough = 0
    for (let d = water; d < water + 80; d++) {
      const value = stage.ground.brokenAt(e.x + d * x, e.z + d * z)
      if (value > rough && bed(d) < -0.5) { best = d; rough = value }
    }
    pieces.push(place('Line', best, 0, 0.08))
    if (info.honu?.length && info.reef.cover && info.reef.growth !== 'cold' && rough > 0.25) pieces.push(place('Living coral', best + 2, 1, 0))
  }
  return { pieces, bin }
}

export function cleanup(game: Game): Feature {
  const { profile, hud, stage, controls, sound, site: { info } } = game
  const site = info.id
  const root = new Group()
  const bag = beachObject('Mesh bag'), device = beachObject('Recorder')
  stage.scene.add(root, bag, device)
  device.scale.setScalar(0.75)
  const recorder = new Recorder(game)
  const rescue = new Rescue(game)
  const flow = { x: 0, z: 0 }
  const hand = new Vector3()
  let beach: ReturnType<typeof scatter>
  type Piece = typeof beach.pieces[number]
  let pickup: { item: Piece; since: number; start: Vector3 } | undefined
  const manner: Manner = { act: 'stand', seed: 0.5 }
  let guide = ''
  let now = 0
  const bagged = () => Object.values(profile.finds ?? {}).filter(n => n.kind === 'bag')
  function carried(kind: 'bag' | 'lost') {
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
      if (!leaveBehind(site, item.name) || !item.object.visible || item.at.distanceTo(camera.position) > 4) continue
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
    const reason = leaveBehind(site, item.name)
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
    let closest = 7
    guide = ''
    function offer(at: Vec3, label: string, use: () => void, range = 2.3) {
      const distance = distanceTo(game, at)
      if (distance <= range && (!best || distance < best.distance)) best = { distance, label, use }
    }
    for (const item of beach.pieces) {
      if (!item.object.visible || profile.finds?.[item.key]?.kind === 'look') continue
      const d = distanceTo(game, item.at)
      if (d < closest) {
        closest = d
        guide = item.name + ' · ' + direction(game, item.at)
      }
      if (d <= 1.68) offer(item.at, (leaveBehind(site, item.name) ? 'Look at ' : 'Pick up ') + item.name.toLowerCase(), () => take(item))
    }
    const ring = carried('lost')
    if (!ring && !bag.visible) return best
    const guard = game.company?.crowd?.people.find(p => !p.away && p.member.guard)
    const bin = beach.bin.at
    if (bag.visible) {
      offer(bin, 'Empty mesh bag', empty)
      if (guard) offer(guard.body.position, 'Give litter to lifeguard', empty)
      if (game.swimmer.passage || game.swimmer.nearBoat) offer(game.swimmer.position, 'Leave litter aboard', empty)
      if (!guide || profile.tracked === 'tidy') guide = 'Blue bin · ' + direction(game, bin)
    }
    if (ring) {
      const bather = owner()
      const at = bather?.body.position ?? guard?.body.position ?? bin
      guide = (bather ? 'Ring owner' : guard ? 'Lifeguard' : 'Meeting point') + ' · ' + direction(game, at)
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
      waiting = undefined
      beach = scatter(game, root)
      pickup = undefined
      recorder.stop()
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
        if (floor > 0 || !stillHere(profile.finds?.[item.key], now)) continue
        environment.sea.flow(p.x, 0, p.z, world.time, floor, flow)
        p.x += TICK * (flow.x + 0.09 * Math.sin(world.time * 0.13))
        p.z += TICK * (flow.z + 0.06 * Math.cos(world.time * 0.11))
      }
      rescue.tick(!recorder.out && !pickup)
    },
    action(action) {
      if (game.flying || game.swimmer.vitals?.out) return false
      if (action === 'recorder') {
        if (recorder.out) recorder.stop()
        else if (site.includes('pool')) hud.say('No wild sound sources in the pool. Take the recorder to open water.', 4, true)
        else if (profile.stowed?.recorder) hud.say('Pack the hydrophone in Gear first.', 3, true)
        else if (!pickup) recorder.out = true
        return true
      }
      if (action !== 'use') return false
      if (!pickup && !recorder.out) {
        const target = nearest(game)
        if (target) target.use()
        else hud.say(rescue.hint || guide || 'Check the sand near the entry, or take out the recorder with ' + nameOf(controls.keys.recorder), 3, true)
      }
      return true
    },
    frame(_, time) {
      const { human, swimmer } = game
      const play = game.mode === 'play' && !game.flying && !swimmer.vitals?.out
      if (!play || profile.stowed?.recorder) recorder.stop()
      const { posture, root: body } = human.figure
      hand.fromArray(posture.at, BONE.fingersR * 3).applyMatrix4(body)
      device.visible = recorder.out || rescue.gesture === 'film'
      device.position.fromArray(posture.at, BONE.fingersL * 3).applyMatrix4(body).lerp(hand, 0.5)
      device.rotation.set(controls.pitch, controls.yaw, 0, 'YXZ')
      device.translateZ(-0.035)
      bag.visible = !!carried('bag') && game.mode !== 'menu'
      bag.position.set(-0.24, -0.02, 0.12).applyMatrix4(body)
      bag.rotation.y = swimmer.yaw
      for (const item of beach.pieces) {
        const { at, object } = item
        object.visible = at.distanceToSquared(game.cameras.camera.position) < 50 ** 2 && stillHere(profile.finds?.[item.key], now)
        if (item.drift && object.visible && pickup?.item !== item) {
          at.y = Math.max(stage.waterAt(at.x, at.z), stage.groundAt(at.x, at.z) + item.lift)
          object.rotation.x = 0.17 * Math.sin(time * 2)
        }
      }
      rescue.frame()
      hud.use = undefined
      if (!play) {
        if (human.manner === manner) human.manner = undefined
        return
      }
      // The hands may be busy with a signal to the buddy otherwise.
      if (recorder.out || rescue.gesture || pickup) human.manner = manner
      else if (human.manner === manner) human.manner = undefined
      manner.gesture = recorder.out ? 'film' : rescue.gesture
      manner.gaze = rescue.target
      if (pickup) {
        const { item, start, since } = pickup
        const t = Math.max(0, time - since)
        manner.gesture = 'gather'
        manner.gaze = start
        manner.since = since
        item.at.lerpVectors(start, hand, Math.min(1, Math.max(0, (t - 0.35) * 4)))
        if (t >= 0.86) {
          collect(item)
          item.object.visible = false
          pickup = undefined
        }
      } else if (recorder.out) hud.use = ['E', recorder.frame()]
      else {
        const target = nearest(game)
        const hint = rescue.hint || guide
        if (target) hud.use = ['E', target.label]
        else if (hint && game.settings.hints) hud.use = ['E', hint]
      }
    },
  }
}
