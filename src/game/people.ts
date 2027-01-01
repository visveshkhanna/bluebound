import { wonderOf } from '../people/mind'
import type { Crowd } from '../people/crowd'
import type { CreateFeature } from './game'

/** Ticks between looks at the animals that the world itself does not hold. */
const LOOK = 30

/** Metres from the middle of the beach at which whistles and shouts are understood. */
const EARSHOT = 260

/** Lets the people on the beach feel the weather, see the animals and be heard. */
export const people: CreateFeature = (game) => {
  const { events } = game
  const call = () => game.company?.crowd?.help(game.me)
  events.on('blackout', call)
  events.on('struck', ({ swimmer }) => {
    if (swimmer === game.me) call()
  })
  let ours = false
  let phase: Crowd['alarm']['phase'] = 'calm'
  /** Tells a player within earshot of the beach why everyone is leaving the water, and when it is safe again. */
  const tell = ({ alarm, entry }: Crowd) => {
    if (alarm.phase === phase) return
    phase = alarm.phase
    const { x, z } = game.swimmer.position
    if (game.mode !== 'play' || Math.hypot(x - entry.x, z - entry.z) > EARSHOT) return
    if (phase === 'alarm') game.hud.say(`Shark seen! ${game.drawn.mode === 'walk' ? 'Stay out of the water.' : 'Everyone out of the water.'}`, 5, true)
    if (phase === 'clear') game.hud.say('All clear. The water is safe again.', 4)
  }

  events.on('rescued', () => {
    if (!ours) game.company?.crowd?.wake(game.swimmer)
  })

  const look = (crowd: Crowd) => {
    const { sights } = crowd
    sights.length = 0
    for (const sight of game.sights) {
      const species = sight.species ?? sight.name
      const known = Object.values(game.world.creatures ?? {}).some((c) => c.species === species)
      const { x, y, z } = sight.where()
      const kind = known ? undefined : wonderOf(species, y)
      if (kind) sights.push({ id: sight.name, kind, x, y: Math.max(y, 0), z })
    }
  }

  return {
    tick() {
      const crowd = game.company?.crowd
      if (!crowd) return
      tell(crowd)
      crowd.rain = game.stage.weather.rain
      if (game.world.tick % LOOK === 0) look(crowd)
      for (const cue of crowd.cues) {
        if (cue.kind !== 'rescued') {
          events.send('cry', cue)
          continue
        }
        // Someone who has blacked out is brought in by what follows from that.
        if (game.swimmer.vitals?.out) continue
        ours = true
        events.send('rescued', { by: cue.by })
        ours = false
        game.hud.say(cue.by === 'lifeguard' ? 'The lifeguard is with you. Swim in together.' : 'Someone has swum out to help you. Swim in together.', 4)
      }
    },
  }
}
