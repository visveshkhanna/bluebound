import { TICK } from '../sim/types'
import type { CreateFeature, Feature, Game } from './game'
import { crossings } from './crossings'
import { body } from './body'
import { dive } from './dive'
import { lookout } from './lookout'
import { minds } from './minds'
import { people } from './people'
import { progress } from './progress'
import { smallLife } from './smallLife'
import { sounds } from './sounds'
import { surf } from './surf'

export function conditions(game: Game): Feature {
  return {
    tick() {
      const { stage, world } = game
      stage.weather.advance(TICK)
      stage.setTime(world.time, world.day.hour)
    },
  }
}

export const features: readonly CreateFeature[] = [conditions, progress, surf, dive, body, minds, lookout, crossings, smallLife, people, sounds]
