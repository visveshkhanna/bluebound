import { held as travelHold } from './travel'
import { surfHeat } from './heat'
import { Vector3 } from 'three/webgpu'
import { distanceIn, speedIn } from '../ui/units'
import { declare } from '../input/actions'
import { describe } from '../input/keys'
import { BOARDS, coming, createComing, leaveBoard, lineup, RIDEABLE, surferIntent, takeBoard, type Surfing } from '../sim/surf'
import type { Intent, Swimmer } from '../sim/types'
import { createFace } from '../sim/waves'
import { Boards, type Carried } from '../view/boards'
import { activities, DEEP_SURF, rideable } from './activities'
import type { CreateFeature, Game } from './game'
import { gearList, owns } from './gear'
import { adopt } from './moment'
import { safeSurface } from './return'

/** Rides for which the next step is explained. */
const LESSONS = 4
/** Metres from the rack at which a board can be taken from it. */
const AT_RACK = 4.5
/** Metres at which the spray of other surfers can be made out. */
const SEEN = 120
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
  gearList.filter((g) => g.slot === 'board' && g.id in BOARDS && owns(profile, g)).map((g) => g.id)

/** Whether the player should have a board. One is not picked up under water, but is kept when a wave pushes it there. */
export const surfs = (game: Game): boolean =>
  !game.settings.shallow && game.controls.activity === 'surf' && !game.swimmer.passage && (!!game.swimmer.ride || activities.find((a) => a.id === 'surf')!.allowed(game))

export const surf: CreateFeature = async (game) => {
  const { site, stage, cameras, controls, hud, settings, environment, events, profile } = game
  if (!rideable(site.info)) return {}

  const key = (names: string) => describe(settings.keys, names)
  function* riders(): Iterable<readonly [string, Carried]> {
    for (const id in game.world.swimmers) {
      if (!game.world.swimmers[id]!.ride) continue
      const board = id === game.me ? (game.human.figure as { board?: Carried }).board : game.company?.carried(id)
      if (board?.board) yield [id, board]
    }
  }
  const boards = new Boards(riders, stage.waterAt)
  const sample = boards.sample
  await stage.prepare(sample, cameras.camera).finally(() => sample.traverse(o => o.dispose()))
  stage.add(boards)

  const spot = () => site.sea.field.peel?.spot
  const first = spot() ?? site.info.sea.break!
  // On the dry sand of the beach that is nearest to the waves.
  const near = site.info.entries.reduce((a, b) => (hypot(a.x - first.from[0], a.z - first.from[1]) < hypot(b.x - first.from[0], b.z - first.from[1]) ? a : b))
  const seaward = Math.atan2(near.x - near.facing[0], near.z - near.facing[1])
  const rack = { x: near.x + cos(seaward) * 7 + sin(seaward) * 2.5, z: near.z - sin(seaward) * 7 + cos(seaward) * 2.5 }
  const display = boards.rack(rack.x, rack.z, seaward + Math.PI, stage.groundAt)
  stage.scene.add(display)

  let held = false
  let told = ''
  let toldAt = -99
  let shown: Surfing['done']
  let heading = 0
  /** Whether each surfer has made their splash, and the drops still to be thrown. */
  const marks = new Map<string, { fell: boolean; owed: number }>()
  let bubbled = 0
  let inside = 0
  /** The camera has gone under after a fall, and how far it is back up. */
  let sunk = false
  let risen = 0
  let gloom = 0
  const dark = document.createElement('div')
  dark.style.cssText = 'position:fixed;inset:0;pointer-events:none;opacity:0;background:radial-gradient(ellipse 70% 75% at 50% 12%,rgba(2,32,40,.18),rgba(1,14,22,.97))'
  stage.renderer.domElement.after(dark)
  let over = 0
  const wave = createComing()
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
    const r = takeBoard(s, mine(), { demand: settings.demand, skill: profile.skills.surfing, stance: settings.stance, time: game.world.time })
    shown = undefined
    heading = s.yaw
    return r
  }
  const learning = () => (profile.totals.rides ?? 0) < LESSONS

  const away = () => {
    const line = spot()
    if (!line) return 0
    const { x, z } = lineup(line, undefined, site.sea.level)
    return hypot(game.swimmer.position.x - x, game.swimmer.position.z - z)
  }
  declare('boat', {
    when: () => !game.swimmer.passage && (game.swimmer.ride ? game.swimmer.ride.phase === 'paddle' && !!spot() && away() > FAR : atRack()),
    label: () => (game.swimmer.ride ? 'To the waves' : !game.swimmer.passage && atRack() ? 'Take a board' : 'Board'),
  })
  /** Skips the long way out, as a friend with a jet ski would. */
  const towOut = () => {
    const to = lineup(spot()!, undefined, site.sea.level)
    game.drop(to.x, to.z)
    controls.yaw = game.swimmer.yaw = to.yaw
    controls.pitch = -0.12
    give()
    told = ''
  }

  game.rideOut = () => {
    if (settings.shallow || !spot()) return false
    towOut()
    return true
  }

  let automatic: number | undefined
  const heat = surfHeat(game, () => { automatic = undefined; towOut() })
  const blocked = () => settings.shallow ? DEEP_SURF : !spot() ? 'Choose breaking waves in Explore.' : game.flying ? 'Land the drone first.' :
    heat.on ? 'Leave the surf heat first.' : game.swimmer.ride?.phase === 'paddle' || game.swimmer.ride?.phase === 'carry' ? '' : travelHold(game)
  ;(game.outings ??= []).push({
    id: 'guided-surf', name: 'Guided surf ride',
    state: () => automatic !== undefined ? 'Take over' : blocked() ? 'Blocked' : 'Start',
    story: () => automatic !== undefined ? 'Take the controls and keep surfing.' : blocked() ||
      'Watch your surfer line up, paddle and stand for one wave. Use any control to take over immediately.',
    go() {
      if (automatic !== undefined) { automatic = undefined; game.play(); return }
      if (blocked()) return
      game.play()
      game.notebook.habitat.stop()
      controls.activity = game.choices.activity = game.swimmer.activity = 'surf'
      towOut()
      automatic = controls.inputCount
      hud.say('Guided ride · Any control takes over', 5)
    },
  })

  const advise = (r: Surfing) => {
    const line = spot()
    if (!line) return say('flat', 'No waves to surf today. Choose a day with swell.')
    const s = game.swimmer
    const { x, z } = s.position
    const { time } = game.world
    switch (r.phase) {
      case 'carry':
        if (learning()) say('carry', `Walk in, or press ${key('G')} to reach the waves`, 6)
        return
      case 'paddle': {
        if (r.caught) return say('up', `${key('Space')} to stand up!`, 2.5)
        if (time - toldAt < 2.2) return
        if (away() > FAR) return say('far', `${key('W')} to paddle. ${key('G')} takes you out`, 6)
        const on = coming(environment, x, z, time, wave)
        const sees = on && wave.share > RIDEABLE
        const faces = abs(wrap(wave.yaw - s.yaw)) < 0.7
        if (sees && environment.sea.faceAt(x, z, time, face) && face.since > 1 && !faces && wave.seconds < 4) return say('under', `White water! Hold ${key('C')} to go under`, 2.5)
        if (!learning()) return
        if (sees && wave.seconds < 7) {
          if (!faces) return say('turn', 'A wave! Turn to the beach', 3)
          return wave.seconds < 3.4 ? say('go', `Paddle now! ${key('W')} + ${key('Shift')}`, 2.5) : say('ready', 'Here comes a good one', 2.5)
        }
        if (!on || wave.seconds < 2.5) return
        for (let n = sees ? 0 : 1; n < 3; n++) {
          if (!coming(environment, x, z, time, wave, n) || wave.seconds > 17) break
          if (wave.share > 0.95) return say('set', 'Set coming! Watch the horizon', 3.5)
          if (wave.share > RIDEABLE) return say('next', wave.seconds > 9 ? 'The wave after this one is for you' : 'The next one is for you', 3)
        }
        return say('wait', 'Sit up, breathe, and watch for a set', 4)
      }
      case 'stand':
        if (r.tube) return say('tube', `In the barrel! Hold ${key('C')} to stay low`, 2.5)
        if (!learning()) return
        if (time - r.since > 5) return say('out', `${key('Space')} to ride out over the back`, 3)
        if (time - r.since > 0.4) return say('turnIt', `${key('A')} and ${key('D')} turn. Keep to the open face`, 4)
        return
      case 'wipeout':
        if (time - r.since > 0.6) say('fell', REASONS[r.fall ?? 'balance'], 4)
    }
  }

  const finish = (done: NonNullable<Surfing['done']>) => {
    const { seconds, metres, topSpeed, waveHeight } = done
    // Getting to one's feet and straight off again is no ride.
    if (seconds >= 2) events.send('ride', { seconds, metres, topSpeed, waveHeight })
    if (done.how === 'fell') return
    told = 'ride'
    toldAt = game.world.time
const { units } = settings
    hud.say([`${seconds.toFixed(0)} s`, distanceIn(metres, units), speedIn(topSpeed, units), ...(done.tube > 0.4 ? [`${done.tube.toFixed(1)} s in the barrel`] : [])].join(' · '), 5)
  }

  /** Goes under with a surfer who fell, looks up at them against the light, and comes up when they do. */
  const sink = (s: Readonly<Swimmer>, r: Surfing, dt: number) => {
    const { x, y, z } = s.position
    const t = game.world.time - r.since
    const flat = hypot(at.x, at.z) || 1
    const deep = stage.waterAt(x, z) - y
    // Rises a moment before they do, to see them break the surface beside the board.
    risen += (Number(t > r.hold && deep < 0.9) - risen) * (1 - exp(-3.5 * dt))
    const k = 1 - exp(-(4 - 2.5 * risen) * dt)
    const far = 2.3 + 1.1 * risen
    at.x += ((at.x / flat) * far - at.x) * k
    at.z += ((at.z / flat) * far - at.z) * k
    const px = x + at.x, pz = z + at.z
    const roof = stage.waterAt(px, pz)
    const low = max(stage.groundAt(px, pz) + 0.3, min(y - 0.75, roof - 0.55))
    const goal = low + (roof + 0.75 - low) * smooth(0.25, 0.9, risen)
    if (sunk) at.y += (goal - at.y) * (1 - exp(-(5 + 4 * risen) * dt))
    else at.y = min(at.y, roof + 1.6)
    sunk = true
    const sway = settings.reducedMotion ? 0 : 0.16 * exp(-t / max(0.6, 0.5 * r.hold))
    follow.at.set(px + sway * sin(t * 4.3), max(at.y + sway * sin(t * 5.9), stage.groundAt(px, pz) + 0.25), pz + sway * sin(t * 3.7 + 1))
    // The board comes into the picture with the air.
    const aside = 0.4 * smooth(0.3, 1, risen)
    look.x += ((r.at.x - x) * aside - look.x) * k
    look.z += ((r.at.z - z) * aside - look.z) * k
    follow.look.set(x + look.x, y - 0.3 * (1 - risen), z + look.z)
  }

  /** The white cloud that a fallen surfer is rolled in, and how little light comes through it. */
  const churn = (s: Readonly<Swimmer>, dt: number) => {
    const r = s.ride
    const t = r?.phase === 'wipeout' ? game.world.time - r.since : -1
    const under = cameras.camera.position.y < stage.waterAt(cameras.camera.position.x, cameras.camera.position.z)
    const held = t >= 0 && r ? 1 - smooth(0.55 * r.hold, r.hold + 0.6, t) : 0
    gloom += ((under ? held * min(0.9, 0.5 + 0.06 * (r?.hold ?? 0)) : 0) - gloom) * (1 - exp(-(under ? 4 : 9) * dt))
    dark.style.opacity = gloom < 0.01 ? '0' : gloom.toFixed(3)
    if (!r || t < 0 || t > r.hold + 0.4 || dt <= 0) return
    const { x, y, z } = s.position
    const wild = exp(-t / max(0.7, 0.4 * r.hold))
    const above = stage.waterAt(x, z)
    bubbled += dt * (30 + 950 * wild)
    for (; bubbled >= 1; bubbled--) {
      const a = Math.random() * 7, d = (0.35 + 1.6 * Math.random()) * (0.6 + 0.6 * wild)
      const h = min(above - 0.05, y + (Math.random() - 0.35) * (0.9 + 1.2 * wild))
      const fast = 0.5 + 2.6 * wild
      stage.bubbles.bubble(
        x + d * sin(a), h, z + d * cos(a),
        s.velocity.x + (Math.random() - 0.5) * fast, (Math.random() - 0.75) * fast, s.velocity.z + (Math.random() - 0.5) * fast,
        0.006 + 0.03 * Math.random() ** 2, above,
      )
    }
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
    if (r.phase === 'wipeout') return sink(s, r, dt)
    if (!riding) return
    sunk = false
    risen = 0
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
    const leaves = r.leaving || (!r.tube && s.position.y - site.sea.level > 0.8 * tall)
    over += (Number(leaves) - over) * (1 - exp(-(leaves ? 7 : 1.5) * dt))
    const crest = over > 0.02 ? max(stage.waterAt(x - nx * tall * 0.5, z - nz * tall * 0.5), stage.waterAt(x - nx * tall, z - nz * tall)) + 1.2 : 0
    const floor = max(stage.waterAt(x, z), stage.groundAt(x, z), site.sea.level + (crest - site.sea.level) * over) + 0.55
    const k = snap ? 1 : 1 - exp(-3.2 * dt)
    // Eased relative to the surfer, so that speed does not leave the camera behind.
    at.x += (x - s.position.x - at.x) * k
    at.z += (z - s.position.z - at.z) * k
    at.y += (max(floor, s.position.y * 0.3 + site.sea.level * 0.7 + up) - at.y) * (snap ? 1 : 1 - exp(-(4 + 5 * over) * dt))
    follow.at.set(s.position.x + at.x, max(at.y, stage.waterAt(s.position.x + at.x, s.position.z + at.z) + 0.4), s.position.z + at.z)
    look.x += (-ax * 0.2 * tall - look.x) * k
    look.z += (-az * 0.2 * tall - look.z) * k
    follow.look.set(s.position.x + look.x, s.position.y + 0.75 + 0.12 * tall, s.position.z + look.z)
  }

  /** Water off the rail, and the white line a board draws on the face. */
  const splash = (s: Readonly<Swimmer>, dt: number) => {
    const r = s.ride
    if (!r || dt <= 0) return
    let mark = marks.get(s.id)
    if (!mark) marks.set(s.id, (mark = { fell: false, owed: 0 }))
    if (r.phase === 'wipeout' && !mark.fell) {
      mark.fell = true
      stage.plunge(s.position.x, s.position.z, 3 + min(6, r.speed * 0.6), 1.2)
    }
    if (r.phase !== 'wipeout') mark.fell = false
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
    mark.owed += dt * (20 + 90 * quick + 420 * hard * quick)
    const { spray } = stage
    for (; mark.owed >= 1; mark.owed--) {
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
    name: 'surf',
    keep: () => ({ phase: game.swimmer.ride?.phase ?? '', heat: heat.on }),
    resume(kept) {
      const { phase, heat } = adopt({ phase: '', heat: false }, kept)
      const s = game.swimmer
      if (settings.shallow || !phase || phase === 'carry') return
      const { x, z } = s.position
      const line = spot()
      const rode = phase !== 'paddle'
      // Where a ride broke off, the next wave may be about to land.
      const to = rode && line && !safeSurface(game, { x, z, yaw: s.yaw }) ? lineup(line, undefined, site.sea.level) : { x, z, yaw: s.yaw }
      game.drop(to.x, to.z)
      controls.yaw = s.yaw = to.yaw
      if (rode || heat) return `${heat ? 'The heat' : 'That ride'} is over. You are on your board${rode && to.x !== x ? ', out where the waves begin' : ''}.`
    },
    tick() {
      const s = game.swimmer
      if (settings.shallow && (s.ride || controls.activity === 'surf')) {
        if (s.ride) leaveBoard(s)
        controls.activity = game.choices.activity = s.activity = 'swim'
        hud.say(DEEP_SURF, 4)
      }
      const on = game.mode === 'play' && wants()
      let r = s.ride
      if (r && (!on || s.passage) && (r.phase === 'carry' || r.phase === 'paddle' || s.passage)) {
        leaveBoard(s)
        r = undefined
      }
      if (on && !r && s.mode !== 'underwater') r = give()
      if (!r) {
        automatic = undefined
        heat.stop()
        follow.weight = max(0, follow.weight - 0.02)
        return
      }
      if ((r.phase === 'carry' || r.phase === 'paddle') && r.board !== mine() && r.mount === 1) r = give()
      r.demand = settings.demand
      if (r.phase === 'carry' || r.phase === 'paddle') r.stance = settings.stance
      r.skill = profile.skills.surfing
      if (r.done && r.done !== shown) {
        automatic = undefined
        shown = r.done
        finish(r.done)
        heat.score(r.done, r.done.how === 'out')
      }
      heat.tick(r)
      // The view swings round with the board, and the mouse only leans it: what it adds wears off.
      if (r.phase === 'stand' || r.phase === 'popup') {
        controls.yaw += wrap(s.yaw - heading)
        controls.yaw -= wrap(controls.yaw - s.yaw) * (1 - exp(-2.2 / 60))
      }
      heading = s.yaw
      if (automatic !== undefined && (game.flying || !on || r.phase === 'wipeout')) automatic = undefined
      if (automatic !== undefined) {
        controls.yaw = s.yaw
        const label = r.phase === 'stand' ? 'Riding the face' : r.caught ? 'Standing up' : r.sit > 0.5 ? 'Waiting for a wave' : 'Paddling into position'
        say(label, label + ' · Any control takes over', 5)
      } else if (!game.flying && game.world.time >= (r.paddleUntil ?? 0)) advise(r)
    },
    intent(intent: Intent): Intent {
      const s = game.swimmer
      if (automatic !== undefined) {
        if (controls.inputCount === automatic && !intent.forward && !intent.strafe && !intent.vertical && !intent.fast && !intent.board && intent.activity === 'surf')
          return surferIntent(s, game.world, environment, 0.8, 3)
        automatic = undefined
        hud.say('You have control', 2)
      }
      const press = !!intent.board && !held
      held = !!intent.board
      if (s.vitals?.out) return intent
      if (!s.ride) {
        if (settings.shallow && atRack()) {
          if (press) hud.say(DEEP_SURF, 4)
          else say('rack', DEEP_SURF, 4)
          return { ...intent, board: false }
        }
        if (press && atRack() && !s.passage) {
          controls.activity = game.choices.activity = 'surf'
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
      display.visible = !game.liftingNet
      if (game.mode === 'photo') return
      film(dt)
      churn(game.drawn, dt)
      splash(game.drawn, dt)
      const riders = stage.breaker?.riders
      if (riders) riders.length = 0
      const part = ({ position, ride }: Readonly<Swimmer>) => {
        if (ride && (ride.phase === 'stand' || ride.phase === 'popup' || ride.caught)) riders?.push(position)
      }
      part(game.drawn)
      const eye = cameras.camera.position
      for (const id in game.world.swimmers) {
        const s = game.world.swimmers[id]!
        if (id === game.me || !s.ride || hypot(s.position.x - eye.x, s.position.z - eye.z) >= SEEN) continue
        splash(s, dt)
        part(s)
      }
    },
    arrive() {
      heat.stop()
      held = sunk = false
      marks.clear()
      inside = over = risen = bubbled = gloom = 0
      dark.style.opacity = '0'
      follow.weight = 0
      shown = undefined
      told = ''
      toldAt = -99
    },
  }
}

const REASONS = {
  late: 'Too late. Stand up sooner',
  nose: 'The nose dug in. Angle along the wave',
  lip: 'The lip got you. Stay ahead of it',
  foam: 'The white water took your board',
  balance: 'Too hard a turn. Ease the rail',
} as const
