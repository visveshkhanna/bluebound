import { Vector3 } from 'three/webgpu'
import { describe } from '../input/keys'
import { BOARDS, coming, leaveBoard, lineup, takeBoard, type Surfing } from '../sim/surf'
import type { Intent } from '../sim/types'
import { createFace } from '../sim/waves'
import { Boards, type Carried } from '../view/boards'
import { activities } from './activities'
import type { CreateFeature, Game } from './game'
import { gearList } from './gear'

/** Rides for which the next step is explained. */
const LESSONS = 4
/** Metres from the rack at which a board can be taken from it. */
const AT_RACK = 4.5
/** Further than this from the place to wait, paddling there may be skipped. */
const FAR = 45

const { hypot, sin, cos, min, max, exp, abs } = Math
const wrap = (a: number) => Math.atan2(sin(a), cos(a))
const smooth = (from: number, to: number, v: number) => {
  const t = min(1, max(0, (v - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

/** Boards the player may ride, in the order of the catalogue. */
export const boardsOf = ({ profile }: Pick<Game, 'profile'>): string[] =>
  gearList.filter((g) => g.slot === 'board' && g.id in BOARDS && (!g.unlock || profile.unlocked.includes(g.id) || !!profile.goals[g.unlock]?.done)).map((g) => g.id)

/** Whether the player should have a board. One is not picked up under water, but is kept when a wave pushes it there. */
export const surfs = (game: Game): boolean =>
  game.controls.activity === 'surf' && !game.swimmer.passage && (!!game.swimmer.ride || activities.find((a) => a.id === 'surf')!.allowed(game))

/** What a ride adds to the skill. The first ones teach the most. */
export const practice = (skill: number, ride: { seconds: number; waveHeight: number }): number =>
  min(1, skill + (1 - skill) * 0.022 * min(1.5, ride.seconds / 8) * (0.7 + 0.3 * min(3, ride.waveHeight)))

export const surf: CreateFeature = async (game) => {
  const { site, stage, cameras, controls, hud, settings, environment, events, profile } = game
  const surfable = [site.info.sea, ...(site.info.otherSeas ?? [])].some((sea) => sea.break)
  if (!surfable) return {}

  const key = (names: string) => describe(settings.keys, names)
  const figure = (id: string) => (id === game.me ? game.human.figure : game.company?.figure(id)) as { board?: Carried } | undefined
  function* riders(): Iterable<readonly [string, Carried]> {
    for (const id in game.world.swimmers) {
      const board = game.world.swimmers[id]!.ride && figure(id)?.board
      if (board?.board) yield [id, board]
    }
  }
  const boards = new Boards(riders, stage.waterAt)
  await stage.prepare(boards.sample, cameras.camera)
  stage.add(boards)

  const spot = () => site.sea.field.peel?.spot
  const first = spot() ?? site.info.sea.break!
  // On the dry sand of the beach that is nearest to the waves.
  const near = site.info.entries.reduce((a, b) => (hypot(a.x - first.from[0], a.z - first.from[1]) < hypot(b.x - first.from[0], b.z - first.from[1]) ? a : b))
  const seaward = Math.atan2(near.x - near.facing[0], near.z - near.facing[1])
  const rack = { x: near.x + cos(seaward) * 7 + sin(seaward) * 2.5, z: near.z - sin(seaward) * 7 + cos(seaward) * 2.5 }
  stage.scene.add(boards.rack(rack.x, rack.z, seaward + Math.PI, stage.groundAt))

  let held = false
  let told = ''
  let toldAt = -99
  let shown: Surfing['done']
  let heading = 0
  let fell = false
  let sprayed = 0
  let inside = 0
  let over = 0
  const wave = { seconds: 0, tall: 0, yaw: 0 }
  const face = createFace()
  const { follow } = cameras
  const at = new Vector3()
  const look = new Vector3()

  /** Each hint is shown once until another takes its place. */
  const say = (what: string, text: string, seconds = 4) => {
    const { time } = game.world
    if (told === what && time - toldAt < 25) return
    told = what
    toldAt = time
    hud.say(text, seconds)
  }
  const atRack = () => {
    const { x, z } = game.swimmer.position
    return hypot(x - rack.x, z - rack.z) < AT_RACK && game.swimmer.mode !== 'underwater'
  }
  const wants = () => surfs(game)
  const mine = () => {
    const list = boardsOf(game)
    const { board } = profile.gear
    return board && list.includes(board) ? board : 'softtop'
  }
  const give = () => {
    const s = game.swimmer
    const r = takeBoard(s, mine(), { demand: settings.demand, skill: profile.skills.surfing, time: game.world.time })
    shown = undefined
    heading = s.yaw
    return r
  }
  const learning = () => (profile.totals.rides ?? 0) < LESSONS

  const away = () => {
    const line = spot()
    if (!line) return 0
    const { x, z } = lineup(line)
    return hypot(game.swimmer.position.x - x, game.swimmer.position.z - z)
  }
  /** Skips the long way out, as a friend with a jet ski would. */
  const towOut = () => {
    const to = lineup(spot()!)
    game.drop(to.x, to.z)
    controls.yaw = game.swimmer.yaw = to.yaw
    controls.pitch = -0.12
    give()
    told = ''
  }

  const advise = (r: Surfing) => {
    const line = spot()
    if (!line) return say('flat', 'No waves to surf today. Choose a day with swell.')
    const s = game.swimmer
    const { x, z } = s.position
    const { time } = game.world
    switch (r.phase) {
      case 'carry':
        if (learning()) say('carry', `Walk into the water with your board, or press ${key('G')} to go straight to the waves`, 6)
        return
      case 'paddle': {
        if (time - toldAt < 2.2) return
        if (away() > FAR) return say('far', `${key('W')} to paddle, ${key('Shift')} to sprint. ${key('G')} takes you to the waves`, 6)
        const sees = coming(environment, x, z, time, wave) && wave.tall > 0.6 * line.height
        const faces = abs(wrap(wave.yaw - s.yaw)) < 0.7
        if (r.caught) return say('up', `The wave has you. ${key('Space')} to stand up!`, 2.5)
        if (sees && environment.sea.faceAt(x, z, time, face) && face.since > 1 && !faces && wave.seconds < 4) return say('under', `White water! Hold ${key('C')} to go under it`, 2.5)
        if (!learning()) return
        if (sees && wave.seconds < 6.5) {
          if (!faces) return say('turn', 'A wave is coming. Turn towards the beach', 3)
          return say('go', wave.seconds < 3.4 ? `Paddle now! ${key('W')} + ${key('Shift')}` : 'A good one is coming. Get ready…', 2.5)
        }
        return say('wait', 'Wait here for a set. Face the beach and look over your shoulder with the mouse', 5)
      }
      case 'stand':
        if (r.tube) return say('tube', `You are in the barrel! Hold ${key('C')} to stay low`, 2.5)
        if (!learning()) return
        if (time - r.since > 5) return say('out', `${key('Space')} to ride out over the back before it closes`, 3)
        if (time - r.since > 0.4) return say('turnIt', `${key('A')} and ${key('D')} lean the board. Stay on the open face`, 4)
        return
      case 'wipeout':
        if (time - r.since > 0.6) say('fell', REASONS[r.fall ?? 'balance'], 4)
    }
  }

  const finish = (done: NonNullable<Surfing['done']>) => {
    const { seconds, metres, topSpeed, waveHeight } = done
    profile.totals.rides = (profile.totals.rides ?? 0) + 1
    const before = profile.skills.surfing
    profile.skills.surfing = practice(before, done)
    const r = game.swimmer.ride
    if (r) r.skill = profile.skills.surfing
    events.send('ride', { seconds, metres, topSpeed, waveHeight })
    if (Math.floor(before * 10) !== Math.floor(profile.skills.surfing * 10)) events.send('skill', { id: 'surfing', level: profile.skills.surfing })
    if (done.how === 'fell') return
    told = 'ride'
    toldAt = game.world.time
    hud.say(`${seconds.toFixed(0)} seconds · ${metres.toFixed(0)} m · ${(topSpeed * 3.6).toFixed(0)} km/h${done.tube > 0.4 ? ` · ${done.tube.toFixed(1)} s in the barrel` : ''}`, 5)
  }

  /** Stands off towards the beach and a little behind, where both the rider and the face can be seen. */
  const film = (dt: number) => {
    const s = game.drawn
    const r = s.ride
    const riding = r && (r.phase === 'stand' || r.phase === 'popup')
    const goal = riding || (r?.phase === 'wipeout' && follow.weight > 0) ? 1 : 0
    const snap = follow.weight === 0
    follow.weight = min(1, max(0, follow.weight + (goal ? dt / 0.9 : -dt / 0.8)))
    if (!r || !follow.weight) return
    if (r.phase === 'wipeout') {
      // Waits over the spot until the surfer comes up, with the board to look at meanwhile.
      const x = s.position.x + at.x, z = s.position.z + at.z
      const k = 1 - exp(-3 * dt)
      at.y += (max(stage.waterAt(x, z), stage.groundAt(x, z)) + 1.5 - at.y) * k
      follow.at.set(x, max(at.y, stage.waterAt(x, z) + 0.5), z)
      look.x += ((r.at.x - s.position.x) / 2 - look.x) * k
      look.z += ((r.at.z - s.position.z) / 2 - look.z) * k
      follow.look.set(s.position.x + look.x, max(s.position.y, r.at.y) + 0.2, s.position.z + look.z)
      return
    }
    if (!riding) return
    const on = environment.sea.faceAt(s.position.x, s.position.z, game.world.time, face) && face.tall > 0.2
    const nx = on ? face.nx : -sin(s.yaw), nz = on ? face.nz : -cos(s.yaw)
    const tall = on ? face.tall : 1
    const v = s.velocity
    const pace = max(1, hypot(v.x, v.z))
    // The way along the wave, smoothed by the easing below.
    let ax = v.x / pace, az = v.z / pace
    const side = ax * nx + az * nz
    ax -= nx * side * 0.75
    az -= nz * side * 0.75
    const reach = (3.5 + 0.85 * min(6, tall))
    // Behind the curtain of a barrel nobody is seen, but from ahead one can look in.
    inside += (Number(!!r.tube) - inside) * (1 - exp(-(r.tube ? 2.6 : 1.4) * dt))
    const back = -0.72 + 1.75 * inside, out = 0.8 - 0.42 * inside
    const x = s.position.x + ax * reach * back + nx * reach * out
    const z = s.position.z + az * reach * back + nz * reach * out
    const up = 1 + 0.17 * min(6, tall) + reach * 0.9 * max(-0.1, -controls.pitch - 0.1)
    // A rider who leaves over the top is watched from above the crest, or the wave would swallow the camera.
    const leaves = r.leaving || (!r.tube && s.position.y > 0.8 * tall)
    over += (Number(leaves) - over) * (1 - exp(-(leaves ? 7 : 1.5) * dt))
    const crest = over > 0.02 ? max(stage.waterAt(x - nx * tall * 0.5, z - nz * tall * 0.5), stage.waterAt(x - nx * tall, z - nz * tall)) + 1.2 : 0
    const floor = max(stage.waterAt(x, z), stage.groundAt(x, z), crest * over) + 0.55
    const k = snap ? 1 : 1 - exp(-3.2 * dt)
    // Eased relative to the surfer, so that speed does not leave the camera behind.
    at.x += (x - s.position.x - at.x) * k
    at.z += (z - s.position.z - at.z) * k
    at.y += (max(floor, s.position.y * 0.3 + up) - at.y) * (snap ? 1 : 1 - exp(-(4 + 5 * over) * dt))
    follow.at.set(s.position.x + at.x, max(at.y, stage.waterAt(s.position.x + at.x, s.position.z + at.z) + 0.4), s.position.z + at.z)
    look.x += (-ax * 0.2 * tall - look.x) * k
    look.z += (-az * 0.2 * tall - look.z) * k
    follow.look.set(s.position.x + look.x, s.position.y + 0.75 + 0.12 * tall, s.position.z + look.z)
  }

  /** Water off the rail, and the white line a board draws on the face. */
  const splash = (dt: number) => {
    const s = game.drawn
    const r = s.ride
    if (!r || dt <= 0) return
    if (r.phase === 'wipeout' && !fell) {
      fell = true
      stage.plunge(s.position.x, s.position.z, 3 + min(6, r.speed * 0.6), 1.2)
    }
    if (r.phase !== 'wipeout') fell = false
    if (r.phase !== 'stand' && r.phase !== 'popup') return
    const { speed } = r
    if (speed < 2.5 || r.airborne) return
    const b = BOARDS[r.board]!
    const fx = -sin(r.yaw), fz = -cos(r.yaw)
    const rx = cos(r.yaw), rz = -sin(r.yaw)
    const bank = -r.lean
    const hard = smooth(0.1, 0.6, abs(bank))
    const quick = smooth(2.5, 9, speed)
    const out = Math.sign(bank) || 1
    const tail = b.length * 0.36
    const px = r.at.x - fx * tail + rx * out * b.width * 0.4, pz = r.at.z - fz * tail + rz * out * b.width * 0.4
    const level = stage.waterAt(px, pz)
    stage.wakes.touch(r.at.x - fx * tail, r.at.z - fz * tail, 0.3, dt * speed * 1.4, dt * speed * (0.1 + 0.22 * hard))
    sprayed += dt * (20 + 90 * quick + 420 * hard * quick)
    const { spray } = stage
    for (; sprayed >= 1; sprayed--) {
      const k = Math.random()
      // The rail throws water out of the turn and up, the fins a thin line straight back.
      const thrown = (0.25 + 0.55 * hard * k) * speed
      const along = -0.05 - 0.3 * Math.random()
      spray.drop(
        px + fx * (Math.random() - 0.3) * 0.7, level + 0.03, pz + fz * (Math.random() - 0.3) * 0.7,
        s.velocity.x * 0.35 + fx * speed * along - rx * out * -thrown * (0.3 + 0.7 * hard),
        (0.5 + 0.34 * speed * hard * Math.sqrt(Math.random())) * (0.5 + 0.6 * Math.random()),
        s.velocity.z * 0.35 + fz * speed * along - rz * out * -thrown * (0.3 + 0.7 * hard),
        Math.random() < 0.05 * hard ? 0.09 + 0.1 * Math.random() : 0.003 + 0.007 * Math.random() ** 2,
      )
    }
  }

  return {
    tick() {
      const s = game.swimmer
      const on = game.mode === 'play' && wants()
      let r = s.ride
      if (r && (!on || s.passage) && (r.phase === 'carry' || r.phase === 'paddle' || s.passage)) {
        leaveBoard(s)
        r = undefined
      }
      if (on && !r && s.mode !== 'underwater') r = give()
      if (!r) {
        follow.weight = max(0, follow.weight - 0.02)
        return
      }
      if ((r.phase === 'carry' || r.phase === 'paddle') && r.board !== mine() && r.mount === 1) r = give()
      r.demand = settings.demand
      if (r.done && r.done !== shown) {
        shown = r.done
        finish(r.done)
      }
      // The view swings round with the board, and the mouse only leans it: what it adds wears off.
      if (r.phase === 'stand' || r.phase === 'popup') {
        controls.yaw += wrap(s.yaw - heading)
        controls.yaw -= wrap(controls.yaw - s.yaw) * (1 - exp(-2.2 / 60))
      }
      heading = s.yaw
      if (!game.flying) advise(r)
    },
    intent(intent: Intent): Intent {
      const s = game.swimmer
      const press = !!intent.board && !held
      held = !!intent.board
      if (!s.ride) {
        if (press && atRack() && !s.passage) {
          controls.activity = 'surf'
          hud.say(BOARDS[mine()]!.name)
          return { ...intent, board: false, activity: 'surf' }
        }
        if (atRack() && !s.passage) say('rack', `${key('G')} to take a board`, 4)
        return intent
      }
      const { phase } = s.ride
      if (press && phase === 'carry' && atRack()) {
        const list = boardsOf(game)
        profile.gear.board = list[(list.indexOf(mine()) + 1) % list.length]!
        hud.say(BOARDS[mine()]!.name)
      } else if (press && (phase === 'carry' || phase === 'paddle') && spot() && away() > FAR) towOut()
      return { ...intent, board: false }
    },
    frame(dt) {
      if (game.mode === 'photo') return
      film(dt)
      splash(dt)
    },
    action(action) {
      if (action !== 'activity') return false
      const s = game.swimmer
      if (s.passage) return false
      if (s.ride && s.ride.phase !== 'carry' && s.ride.phase !== 'paddle') return true
      const list = activities.filter((a) => a.allowed(game))
      const next = list[(list.findIndex((a) => a.id === controls.activity) + 1) % list.length]!
      controls.activity = next.id
      hud.say(next.id === 'surf' ? `${next.name} · ${BOARDS[mine()]!.name}` : next.name)
      told = ''
      toldAt = game.world.time
      return true
    },
    arrive() {
      follow.weight = 0
      shown = undefined
      told = ''
      toldAt = -99
    },
  }
}

const REASONS = {
  late: 'Too late. Stand up before the wave gets steep',
  nose: 'The nose dug in. Stand up sooner, and angle along the wave',
  lip: 'The lip got you. Stay ahead of it, or go out over the back',
  foam: 'The white water took the board. Keep to the open face',
  balance: 'Too hard on the rail. Ease the turns',
} as const
