import { frontAt, heardAfter, latest, waveAfter, waveOf } from '../sim/calving'
import { chill, FROZEN, NUMB } from '../sim/cold'
import { TICK, type Vec3 } from '../sim/types'
import { injure } from '../sim/vitals'
import { swarmAt } from '../life/krill'
import { SMALL } from '../life/catalogue'
import { NOWHERE } from '../view/life/large/sights'
import { warmthAt, watersOf } from '../site/waters'
import type { Animal } from '../life/minds/animal'
import type { Feature, Game } from './game'
import { gearEffects } from './gear'
import { adopt } from './moment'
import { trial } from './trial'

/** Metres that visitors keep from penguins, and from seals on the ice. */
export const PENGUIN_ROOM = 5
export const SEAL_ROOM = 15
/** Metres to stay from the face of the glacier. */
const KEEP = 200

const { hypot, sin, cos, max, min } = Math

/** Everything that only a place among the ice has to play: cold, a glacier that breaks, and animals to keep away from. */
export function polar(game: Game): Feature {
  const { site, stage, events, hud } = game
  const { info } = site
  const plan = info.polar
  if (!plan) return {}
  const waters = watersOf(info)
  let told = 0, harm = 0, dry = 99, quietly = 0, seals = 0, gave = 0, met = 0, hint = -99, chilled = false, heard = -1, waved = -1, rocked = -1, breath = 0, warned = false
  const sent = new Set<string>()
  const send = (what: 'watched' | 'gaveWay' | 'visited' | 'sealwatch' | 'calved' | 'warmed') => {
    sent.add(what)
    events.send('polar', { what })
  }
  const at = { x: 0, y: 0, z: 0 }
  const near = (name: 'star' | 'urchin') => () => (stage.polar && stage.polar.floor.nearest[name].away < 30 ? stage.polar.floor.nearest[name] : NOWHERE)
  game.sights.push(
    { name: 'Antarctic krill', size: 5, where: () => swarmAt(plan, game.cameras.camera.position.x, game.cameras.camera.position.z, game.world.time, site.sea.level, at) },
    { name: 'Red sea star', size: 0.13, where: near('star') },
    { name: 'Antarctic sea urchin', size: 0.09, where: near('urchin') },
  )
  game.notebook.include(['Antarctic krill', 'Red sea star', 'Antarctic sea urchin'].map((id) => ({ id, ...SMALL[id]! })))

  let vest = false
  function cold() {
    const s = game.swimmer, v = s.vitals
    if (!v || v.out) return
    const before = (v.heat ??= 1)
    const inHut = s.mode === 'walk' && !!site.terrain.refuge?.inside(s.position.x, s.position.z)
    const shelter = inHut || !!s.passage
    const depth = max(0, site.sea.level - s.position.y)
    vest = !!game.tourSuit || (vest && s.mode !== 'walk' && !s.passage)
    chill(v, s, { water: warmthAt(waters, depth) + (game.herd.season?.temperature ?? 0), kit: gearEffects(s.gear).warmth, shelter, heated: vest })
    if (trial.god || trial.limits === false) v.heat = 1
    const heat = v.heat
    const wet = s.immersion > 0.5 && s.mode !== 'walk'
    if (wet && dry > 45 && game.settings.demand > 1) {
      // Icy water on the face takes the breath away for a moment.
      v.air = min(v.air, v.airFull * 0.7)
      hud.say('The cold takes your breath. Float, breathe out slowly, and it passes.', 5, true)
      game.sound.active?.sample(game.sound.active.close, 'gasp', 0.4)
    }
    dry = wet ? 0 : dry + TICK
    if (heat < 0.72) chilled = true
    const say = (stage: number, text: string) => {
      if (told >= stage) return
      told = stage
      hud.say(text, 6, true)
    }
    if (heat < before) {
      if (heat < 0.2) say(3, 'You are dangerously cold. Get out of the water and into the refuge or the boat.')
      else if (heat < NUMB) say(2, 'Your hands are going numb and your strokes are weaker. Warm up at the orange refuge or in the boat.')
      else if (heat < 0.68) say(1, 'Your fingers and face ache with cold. Think about turning back.')
    } else if (heat > 0.8) told = 0
    if (shelter && chilled && heat > 0.95) {
      chilled = false
      hud.say(inHut ? 'Warm again. The stove hums, the kettle sings, and somebody has left tea.' : 'Warm again, with a blanket and something hot from the flask.', 5)
      send('warmed')
    } else if (shelter && before < 0.7 && (told || hint < game.world.time - 40)) {
      told = 0
      hint = game.world.time
      hud.say(inHut ? 'You shelter by the stove. Warmth comes back slowly into your hands.' : 'Out of the wind, with a blanket round you. Warmth comes back slowly.', 5)
    }
    harm += TICK
    if (heat < FROZEN && game.settings.demand > 1 && harm > 9) {
      harm = 0
      injure(v, 0.05, 'cold', game.world.time, game.settings.demand)
    }
  }

  /** What keeping a distance, or not, does for the story. */
  function manners() {
    const { swimmer: s, world: { time }, herd } = game
    const p = s.position
    const walking = s.mode === 'walk' && !s.passage
    let nests = 0, gap = Infinity, seal = Infinity, sleepy = false, walker = false, guest = false
    for (const a of herd.animals as readonly Animal[]) {
      const d = hypot(a.position.x - p.x, a.position.z - p.z, (a.position.y - p.y) * 0.5)
      if (d > 40) continue
      if (a.kind === 'penguin') {
        if (a.nest === 'parent' && d < 18) nests++
        // Those that come over by themselves break no rule.
        if (a.stance && a.plan !== 'inquire' && a.plan !== 'visit') gap = min(gap, d)
        if (a.stance && (a.plan === 'climb' || a.plan === 'descend') && a.speed > 0.2 && d > 2.6 && d < 11) walker = true
        if (d < 3.6) guest = true
      } else if (a.kind === 'seal' && a.stance === 'lie' && d < seal) {
        seal = d
        sleepy = a.plan === 'doze' || a.plan === 'yawn' || a.plan === 'scratch'
      }
    }
    const still = hypot(s.velocity.x, s.velocity.z) < 0.25
    quietly = walking && nests >= 3 && gap >= PENGUIN_ROOM && still ? quietly + TICK : 0
    seals = seal >= SEAL_ROOM && seal < 34 && sleepy && still ? seals + TICK : 0
    gave = walking && walker && still ? gave + TICK : 0
    met = guest && still ? met + TICK : 0
    if (quietly > 8 && quietly - TICK <= 8) send('watched')
    if (seals > 8 && seals - TICK <= 8) send('sealwatch')
    if (gave > 4 && gave - TICK <= 4) {
      send('gaveWay')
      // A curious bird may already be beside us when the walker passes.
      met = 0
    }
    if (met > 2.5 && met - TICK <= 2.5) send('visited')
    if (still || time < hint + 50) return
    if (walking && gap < PENGUIN_ROOM - 0.6) hud.say('Keep five metres from penguins. If one walks up to you, stand still and let it.', 5, true)
    else if (seal < SEAL_ROOM - 3 && !s.passage) hud.say('Keep fifteen metres from resting seals. If it lifts its head, you are close enough.', 5, true)
    else return
    hint = time
  }

  function glacier() {
    const { swimmer: { position: p, mode }, world: { time } } = game
    const front = frontAt(plan!.falls, p.x, p.z)
    if (front < KEEP && !warned) {
      warned = true
      hud.say(`The glacier is ${Math.round(front / 10) * 10} metres away, and breaks without warning. Keep ${KEEP} metres from its front.`, 6, true)
    } else if (front > KEEP + 60) warned = false
    const now = latest(plan!.falls, time)
    if (!now) return
    const { n, fall } = now
    const since = time - fall.at
    if (heard !== n && since >= heardAfter(fall, p.x, p.z)) {
      heard = n
      const away = hypot(p.x - fall.x, p.z - fall.z)
      if (since < 8) {
        const m = game.sound.active
        if (m) {
          const loud = fall.size / (1 + away / 260)
          const to = m.stereo(mode === 'underwater' ? m.reef : m.nature, m.pan(fall.x, fall.z))
          m.rush(to, 2100, 0.35 * loud, 0.2, 0, 0.01, 0.6)
          m.rush(to, 62, 2.2 * loud, 5.5, 0.05, 0.05, 0.7)
          m.rush(to, 160, 1.1 * loud, 4.2, 0.3, 0.16, 0.6)
          m.rush(to, 480, 0.35 * loud, 6, 1.1, 0.35, 0.5)
          m.caption('Ice breaking from the glacier')
        }
        if (away > 140) send('calved')
        if (away < 190) hud.say('The glacier is breaking. You are far too close: turn away from it now.', 6, true)
        else if (fall.size > 0.6) hud.say('Ice has fallen from the glacier. A wave will follow. Stay back from the edge of the water.', 6)
      }
    }
    const arrives = waveAfter(fall, p.x, p.z)
    const swell = waveOf(fall, p.x, p.z)
    if (rocked !== n && since >= arrives && since < arrives + 6 && swell > 0.14 && p.y < site.sea.level + 3) {
      rocked = n
      const m = game.sound.active
      if (m) {
        m.rush(mode === 'underwater' ? m.reef : m.nature, 210, min(0.7, 1.6 * swell), 7, 0, 0.35, 0.7)
        m.caption('A wave from the glacier')
      }
      if (game.swimmer.passage || game.swimmer.crew) hud.say('Here comes the wave from the glacier. Turn the bow towards it.', 5)
      else if (mode !== 'walk') hud.say('The wave from the glacier lifts you. Ride it out, and keep clear of the ice.', 5)
      else if (p.y < site.sea.level + 1.2) hud.say('The wave from the glacier is here. Step back from the water.', 5, true)
    }
    if (waved !== n && since >= arrives && since < arrives + 6) {
      const high = waveOf(fall, p.x, p.z)
      // The front of the wave, as it runs past.
      const away = max(1, hypot(p.x - fall.x, p.z - fall.z)), ux = (p.x - fall.x) / away, uz = (p.z - fall.z) / away
      const on = (since - arrives) * 9 - 18
      if (high > 0.05) for (let i = -5; i <= 5; i++) stage.wakes.touch(p.x + ux * on - uz * i * 3.4, p.z + uz * on + ux * i * 3.4, 2.2, min(0.5, high * 0.5), 0)
      if (on > 20) waved = n
    }
  }

  /** Everybody leaves prints in the snow, and doors can be heard. */
  function tracks() {
    const { marks, door } = stage.polar ?? {}
    if (door) door.onMove ??= (opens) => {
      const m = game.sound.active
      if (!m || hypot(door.object.position.x - game.swimmer.position.x, door.object.position.z - game.swimmer.position.z) > 8) return
      const to = m.stereo(m.close, m.pan(door.object.position.x, door.object.position.z))
      if (opens) m.rush(to, 1400, 0.05, 0.25, 0, 0.02, 5)
      m.rush(to, 130, 0.5, 0.22, opens ? 0.05 : 0.7, 0.004, 1)
      m.caption(opens ? 'Door opening' : 'Door closing')
    }
    if (marks) marks.walkers ??= { people: () => game.company?.afoot() ?? [game.swimmer], animals: () => game.herd.drawn as readonly Animal[] }
  }

  /** Breath that turns to mist in the cold. */
  function mist(dt: number) {
    const { puffs } = stage.polar ?? {}
    // Over the face in the menu it would only blur it.
    if (!puffs || !dt || game.mode === 'menu') return
    breath += dt
    const eye = game.cameras.camera.position
    for (const id in game.world.swimmers) {
      const s = game.world.swimmers[id]!
      if (s.mode === 'underwater' || site.terrain.refuge?.inside(s.position.x, s.position.z) || hypot(s.position.x - eye.x, s.position.z - eye.z) > 24) continue
      const every = 3.6 - 1.4 * min(1, s.effort), late = (id.length * 1.7 + (id.charCodeAt(id.length - 1) % 13) * 0.43) % every
      const was = (breath - dt + late) % every, is = (breath + late) % every
      if (is >= was && !(is < 0.5 && Math.floor(is / 0.12) !== Math.floor(was / 0.12))) continue
      const mine = id === game.me
      const face: Vec3 = mine && game.human ? game.human.eye : { x: s.position.x, y: s.position.y + (s.mode === 'walk' ? s.height * 0.9 : 0.16), z: s.position.z }
      const fx = -sin(s.yaw), fz = -cos(s.yaw)
      puffs.add(face.x + fx * 0.16, face.y - 0.06, face.z + fz * 0.16, fx * 0.7 + s.velocity.x * 0.7, 0.1, fz * 0.7 + s.velocity.z * 0.7, 0.045, 0.19, 1.5, 0.2)
    }
  }

  return {
    name: 'polar',
    keep: () => ({ dry, told, chilled }),
    resume(kept) {
      ({ dry, told, chilled } = adopt({ dry, told, chilled }, kept))
    },
    arrive() {
      told = harm = quietly = seals = gave = met = 0
      dry = 99
      heard = waved = rocked = -1
      warned = false
      chilled = false
      if (game.swimmer.vitals) game.swimmer.vitals.heat = 1
    },
    tick() {
      if (game.mode !== 'play' || game.flying) return
      cold()
      manners()
      glacier()
    },
    frame(dt) {
      tracks()
      mist(dt)
    },
  }
}
