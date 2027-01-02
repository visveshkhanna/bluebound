import { shallows } from './shallows'
import { TICK } from '../sim/types'
import type { CreateFeature, Feature, Game } from './game'
import { cavern } from './cavern'
import { craft } from './craft'
import { cleanup } from './cleanup'
import { coldLife } from './coldLife'
import { crossings } from './crossings'
import { apnea } from './apnea'
import { body } from './body'
import { care } from './care'
import { buddy } from './buddy'
import { dive } from './dive'
import { lookout } from './lookout'
import { minds } from './minds'
import { people } from './people'
import { polar } from './polar'
import { progress } from './progress'
import { smallLife } from './smallLife'
import { sounds } from './sounds'
import { strokes } from './strokes'
import { surf } from './surf'
import { tides } from './tides'
import { tubing } from './tubing'

export function conditions(game: Game): Feature {
  return {
    name: 'weather',
    keep: () => game.stage.weather.keep(),
    resume(state) { game.stage.weather.resume(state) },
    tick() {
      const { stage, world } = game
      stage.weather.advance(TICK)
      stage.setTime(world.time, world.day.hour)
    },
  }
}

export const features: readonly CreateFeature[] = [conditions, shallows, progress, strokes, craft, surf, dive, apnea, care, buddy, cavern, body, polar, minds, lookout, crossings, smallLife, coldLife, people, tides, tubing, sounds, cleanup]
