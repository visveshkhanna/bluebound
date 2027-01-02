import { Baskers, trunks } from '../life/baskers'
import { mannerOf, perch, WAYS, type Perch } from '../life/birds'
import { SMALL } from '../life/catalogue'
import { Colony, type Crayfish } from '../life/crayfish'
import { lieOf, STONE, topAt, type Lie } from '../site/stones'
import { Crayfishes } from '../view/lake/crayfish'
import { Logs, Sunners } from '../view/river/logs'
import { NOWHERE } from '../view/life/large/sights'
import type { Feature, Game } from './game'

const CELL = 8

/** Whether a spot is clear of every boulder. */
function open(lies: readonly Lie[]) {
  const cells = new Map<number, Lie[]>()
  const key = (i: number, j: number) => i * 4096 + j
  for (const l of lies) {
    const reach = l.r * 1.3
    for (let i = Math.floor((l.x - reach) / CELL); i <= Math.floor((l.x + reach) / CELL); i++) {
      for (let j = Math.floor((l.z - reach) / CELL); j <= Math.floor((l.z + reach) / CELL); j++) {
        const list = cells.get(key(i, j))
        if (list) list.push(l)
        else cells.set(key(i, j), [l])
      }
    }
  }
  return (x: number, z: number) => {
    const list = cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)))
    if (list) for (const l of list) if (topAt(l, x, z) > -Infinity) return false
    return true
  }
}

/** Crayfish, turtles on logs, and the birds that have a page in the notebook. */
export function smallLife(game: Game): Feature {
  const { site: { info, terrain, stones, sea }, sights, notebook, stage } = game
  const pages = new Set<string>()
  const present = (name: string) => game.herd.season?.present(name, 0) ?? true
  if (stage.birds) stage.birds.present = present
  for (const flight of info.birds ?? []) {
    const { name, size } = WAYS[flight.kind]
    if (!name || (flight.ashore && pages.has(name))) continue
    pages.add(name)
    const at: Perch = { x: 0, y: 0, z: 0, yaw: 0, bank: 0 }
    sights.push({ name, size, where() {
      if (stage.light.night.value >= 0.5 || !present(name)) return NOWHERE
      perch(flight, 0, game.world.time, at)
      if (mannerOf(flight) === 'walk') at.y = stage.groundAt(at.x, at.z) + 0.2
      return at
    } })
  }
  let colony: Colony | undefined
  if (info.crayfish && stones) {
    const lies = Array.from({ length: stones.length / STONE }, (_, n) => lieOf(stones, n, {} as Lie))
    const shoal = (colony = new Colony(game.seed + 211, lies, (x, z) => terrain.heightAt(x, z), open(lies)))
    stage.add(new Crayfishes(shoal.near, stage.groundAt))
    pages.add('Signal crayfish')
    sights.push({
      name: 'Signal crayfish', size: 0.13,
      where() {
        const eye = game.cameras.camera.position
        let best: Crayfish | undefined, gap = Infinity
        for (const c of shoal.near) {
          const d = Math.hypot(c.x - eye.x, c.z - eye.z)
          if (c.out > 0.8 && d < gap) { best = c; gap = d }
        }
        return best ? { x: best.x, y: terrain.heightAt(best.x, best.z) + 0.03, z: best.z } : NOWHERE
      },
    })
  }
  const baskers = info.river && sunny(game, trunks(info.river, terrain.heightAt.bind(terrain)), (x, z) => sea.level - terrain.heightAt(x, z))
  notebook.include([...pages].map((id) => ({ id, ...SMALL[id]! })))
  return {
    tick() {
      baskers?.()
      colony?.tick(game.flying ? game.cameras.camera.position : game.swimmer.position, stage.light.night.value, game.fish?.shoals.people ?? [])
    },
  }
}

/** Turtles that warm themselves on the fallen trees of a river. Returns what to do each tick. */
function sunny(game: Game, logs: ReturnType<typeof trunks>, depthAt: (x: number, z: number) => number) {
  const { stage } = game
  stage.add(new Logs(logs))
  const baskers = new Baskers(game.seed + 71, logs, depthAt)
  stage.add(new Sunners(baskers.all))
  const people: { x: number; y: number; z: number; speed: number }[] = []
  game.sights.push({
    name: 'Suwannee cooter', size: 0.35, about: 'Warming itself on a log. Drift by quietly and it stays.',
    where() {
      const eye = game.cameras.camera.position
      let best: Baskers['all'][number] | undefined, gap = Infinity
      for (const b of baskers.all) {
        const d = Math.hypot(b.x - eye.x, b.z - eye.z)
        if (b.up === 1 && d < gap) { best = b; gap = d }
      }
      return best ?? NOWHERE
    },
  })
  return () => {
    let n = 0
    const { world } = game
    for (const id in world.swimmers) {
      const { position: { x, y, z }, velocity: v } = world.swimmers[id]!
      const p = (people[n++] ??= { x: 0, y: 0, z: 0, speed: 0 })
      p.x = x
      p.y = y
      p.z = z
      // Whoever drifts along with the water does not look like a hunter.
      p.speed = world.swimmers[id]!.tube ? world.swimmers[id]!.effort : Math.hypot(v.x, v.z)
    }
    people.length = n
    baskers.tick(world.time, stage.light.night.value, people, (b) => {
      const x = b.x + Math.sin(b.yaw) * 0.6, z = b.z + Math.cos(b.yaw) * 0.6
      stage.wakes.touch(x, z, 0.22, 1.4, 0.35)
      game.sound.splash(0.4)
    })
  }
}
