import { LARGE } from '../life/catalogue'
import type { Visitor } from '../life/fish/shoals'
import type { Animal } from '../life/minds/animal'
import { NOWHERE } from '../view/life/large/sights'
import type { Feature, Game } from './game'

interface Near {
  x: number
  z: number
  yaw: number
}

let call: ((species: string, near?: Near) => Animal | undefined) | undefined

/** Brings any large animal to the player or another spot, for trying things out. Returns nothing where there is no water for it. */
export const summon = (species: string, near?: Near): Animal | undefined => call?.(species, near)

/** Lets the animals live, and passes on what they do to the player. */
export function minds(game: Game): Feature {
  const { herd, events, me } = game
  const threats: { x: number; y: number; z: number; r: number }[] = []
  const visitors: Visitor[] = []
  const player = { id: me, yaw: 0, pitch: 0 }
  const gaze = () => {
    player.yaw = game.controls.yaw
    player.pitch = game.controls.pitch
    return player
  }

  call = (species, near) => {
    const { x, z } = game.swimmer.position
    const a = herd.summon(game.world, species, near ?? { x, z, yaw: game.controls.yaw })
    if (a && !game.sights.some((s) => (s.species ?? s.name) === species)) {
      game.sights.push({ name: species, size: a.length, where: () => herd.seen(a.id)?.position ?? NOWHERE })
      const entry = LARGE[species]
      if (entry) game.notebook.include([{ id: species, ...entry }])
    }
    return a
  }

  return {
    arrive() {
      game.fish?.reset()
    },
    tick() {
      const { world } = game
      // Nobody is there to be hunted while the player looks on from above.
      herd.tick(world, { demand: game.settings.demand, player: game.mode === 'play' && !game.flying ? gaze() : undefined })
      for (const { kind, animal, mood, swimmer, harm } of herd.news) {
        const { id, species, position } = animal
        if (kind === 'noticed' && mood && swimmer === me) events.send('noticed', { creature: id, species, mood })
        if (kind === 'defended') events.send('defended', { creature: id, species })
        if (kind !== 'struck' || !swimmer) continue
        events.send('struck', { swimmer, creature: id, by: species, harm: harm!, at: { ...position } })
      }
      herd.news.length = 0
      if (!game.fish) return
      herd.threats(threats)
      game.fish.shoals.threats = threats
      herd.visitors(world, visitors)
      game.fish.shoals.people = visitors
    },
    action(action) {
      if (action !== 'defend') return false
      return !!herd.push(game.world, gaze())
    },
  }
}
