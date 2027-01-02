import { bare } from '../sim/pools'
import { trend, turnsAfter } from '../sim/tide'
import { clockFace } from '../ui/daylight'
import type { Feature, Game } from './game'

/** Metres between the sea and the roof of a cave below which it is time to leave. */
const LOW_ROOF = 1.1

/** Says what the tide has closed or laid open, where the player can see it. */
export function tides(game: Game): Feature {
  const { site: { info, terrain, sea }, environment } = game
  const { tide } = environment
  const place = info.regions.find((r) => r.name === 'Tide pools')
  const said = new Map<string, number>()
  const say = (what: string, text: string, pressing = false, again = 240) => {
    const { time } = game.world
    if (time - (said.get(what) ?? -Infinity) < again) return
    said.set(what, time)
    game.hud.say(text, 5, pressing)
  }

  return {
    arrive: () => said.clear(),
    tick() {
      const { world, swimmer: s, settings } = game
      if (!tide || world.tick % 30 || game.mode !== 'play' || game.flying || !settings.hints || s.passage) return
      const { x, z } = s.position
      const roof = terrain.roofAt(x, z)
      if (roof < Infinity && !terrain.ice) {
        const floor = terrain.heightAt(x, z)
        if (sea.level > floor && roof - sea.level < LOW_ROOF) {
          if (trend(tide, world.day) > 0) say('cave', 'The tide is filling this cave. Swim out.', true, 40)
          else say('roof', 'Little room is left under the roof. At low tide there is more.')
        }
        return
      }
      if (!place || !sea.pools || Math.hypot(x - place.x, z - place.z) > place.radius + 6) return
      if (sea.pools.some((p) => bare(p, sea.level))) return say('pools', 'The tide is out. Look into the pools.')
      const low = turnsAfter(tide, world.day).find((t) => !t.high)
      if (low) say('covered', `The sea covers the tide pools now. Low tide at ${clockFace(low.hour)}.`)
    },
  }
}
