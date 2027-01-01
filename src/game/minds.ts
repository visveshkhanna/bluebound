import { LARGE } from '../life/catalogue'
import type { Animal } from '../life/minds/animal'
import { NOWHERE } from '../view/life/large/sights'
import type { Feature, Game } from './game'

let call: ((species: string) => Animal | undefined) | undefined

/** Brings any large animal to the player, for trying things out. Returns nothing where there is no water for it. */
export const summon = (species: string): Animal | undefined => call?.(species)

/** Lets the animals live, and passes on what they do to the player. */
export function minds(game: Game): Feature {
  const { herd, events, me } = game
  const threats: { x: number; y: number; z: number; r: number }[] = []
  const player = { id: me, yaw: 0, pitch: 0 }
  const gaze = () => {
    player.yaw = game.controls.yaw
    player.pitch = game.controls.pitch
    return player
  }

  call = (species) => {
    const { x, z } = game.swimmer.position
    const a = herd.summon(game.world, species, { x, z, yaw: game.controls.yaw })
    if (a && !game.sights.some((s) => (s.species ?? s.name) === species)) {
      game.sights.push({ name: species, size: a.length, where: () => herd.seen(a.id)?.position ?? NOWHERE })
      const entry = LARGE[species]
      if (entry) game.notebook.include([{ id: species, ...entry }])
    }
    return a
  }

  return {
    tick() {
      const { world } = game
      // Nobody is there to be hunted while the player looks on from above.
      herd.tick(world, { demand: game.settings.demand, player: game.mode === 'play' && !game.flying ? gaze() : undefined })
      for (const { kind, animal, mood, swimmer, harm } of herd.news) {
        const { id, species, position } = animal
        if (kind === 'noticed' && mood && swimmer === me) events.send('noticed', { creature: id, species, mood })
        if (kind === 'defended') events.send('defended', { creature: id, species })
        if (kind !== 'struck' || !swimmer) continue
        const vitals = world.swimmers[swimmer]?.vitals
        if (vitals) {
          vitals.health = Math.max(0, vitals.health - harm!)
          vitals.hurt = { at: world.time, by: species }
        }
        events.send('struck', { swimmer, creature: id, by: species, harm: harm!, at: { ...position } })
      }
      herd.news.length = 0
      if (!game.fish) return
      herd.threats(threats)
      game.fish.shoals.threats = threats
    },
    action(action) {
      if (action !== 'defend') return false
      return !!herd.push(game.world, gaze())
    },
  }
}
