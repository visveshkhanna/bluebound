import { SMALL } from '../life/catalogue'
import { Crabs } from '../life/crabs'
import { Drifters } from '../life/drifters'
import { Rafts } from '../life/rafts'
import type { Vec3 } from '../sim/types'
import { injure } from '../sim/vitals'
import { CrabView } from '../view/life/small/crabs'
import { Dwellers } from '../view/life/small/dwellers'
import { Jellies } from '../view/life/small/jellies'
import { RaftView } from '../view/life/small/rafts'
import { NOWHERE } from '../view/life/large/sights'
import type { Feature, Game } from './game'

const { hypot } = Math

/** Jellyfish, crabs, sea birds afloat and what sits on the floor of a cold or temperate sea. */
export function coldLife(game: Game): Feature {
  const { site: { info: { small, latitude }, terrain, sea }, sights, notebook, stage, hud } = game
  if (!small) return {}
  const pages: string[] = []
  const level = () => sea.level
  const ground = (x: number, z: number) => terrain.heightAt(x, z)
  const nearest = <T extends Vec3>(list: readonly T[], fits: (one: T) => boolean) => {
    const eye = game.cameras.camera.position
    let best: T | undefined, gap = Infinity
    for (const one of list) {
      const d = hypot(one.x - eye.x, one.y - eye.y, one.z - eye.z)
      if (d < gap && fits(one)) { best = one; gap = d }
    }
    return best ?? NOWHERE
  }
  const page = (name: string, size: number, where: () => Vec3) => {
    pages.push(name)
    sights.push({ name, size, where })
  }

  const drifters = small.jellies && new Drifters(game.seed + 307, small.jellies, ground, level)
  const jellies = drifters && new Jellies(drifters, stage.medium)
  if (drifters && jellies) {
    stage.add(jellies)
    const MANE = 'Lion’s mane jellyfish'
    if (drifters.all.some((j) => j.kind === 'moon')) page('Moon jellyfish', 0.3, () => nearest(drifters.all, (j) => j.kind === 'moon'))
    if (drifters.all.some((j) => j.kind === 'mane')) page(MANE, 1.2, () => (jellies.stings ? nearest(drifters.all, (j) => j.kind === 'mane') : NOWHERE))
  }
  const crabs = small.crab && new Crabs(game.seed + 401, small.crab === 'shore' ? [0.045, 0.085] : [0.13, 0.2], small.crab === 'shore' ? [0.3, 9] : [1.5, 24], ground)
  if (crabs) {
    stage.add(new CrabView(small.crab!, crabs.near, stage.groundAt))
    const at = { x: 0, y: 0, z: 0 }
    page(small.crab === 'shore' ? 'Shore crab' : 'Dungeness crab', small.crab === 'shore' ? 0.14 : 0.3, () => {
      const eye = game.cameras.camera.position
      let gap = Infinity
      for (const c of crabs.near) {
        const d = hypot(c.x - eye.x, c.z - eye.z)
        if (d > gap || c.dug > 0.5) continue
        gap = d
        at.x = c.x
        at.z = c.z
      }
      if (gap === Infinity) return NOWHERE
      at.y = ground(at.x, at.z) + 0.03
      return at
    })
  }
  const rafts = small.rafts && new Rafts(game.seed + 503, small.rafts, ground, level)
  const birds = rafts && new RaftView(rafts, stage.waterAt)
  if (rafts && birds) {
    stage.add(birds)
    if (rafts.all.some((b) => b.kind === 'puffin')) page('Atlantic puffin', 0.32, () => (birds.visitors ? nearest(rafts.all, (b) => b.kind === 'puffin') : NOWHERE))
    if (rafts.all.some((b) => b.kind === 'eider')) page('Common eider', 0.6, () => nearest(rafts.all, (b) => b.kind === 'eider'))
  }
  const floor = small.floor && new Dwellers(small.floor, stage.ground, stage.medium, stage.noise)
  if (floor) {
    stage.add(floor)
    for (const [name, near] of floor.nearest) page(name, near.size, () => (near.away < 30 ? near : NOWHERE))
  }
  notebook.include(pages.map((id) => ({ id, ...SMALL[id]! })))

  const people: Vec3[] = []
  let stung = -99, told = false
  return {
    name: 'coldLife',
    tick() {
      const { world, herd, settings, swimmer: s } = game
      let n = 0
      for (const id in world.swimmers) people[n++] = world.swimmers[id]!.position
      people.length = n
      drifters?.tick(world.time, people)
      crabs?.tick(game.flying ? game.cameras.camera.position : s.position, people)
      rafts?.tick(people)
      if (birds) birds.visitors = herd.season?.present('Atlantic puffin', 0) ?? true
      const { season } = herd
      if (!told && season && game.mode === 'play' && world.time > 25) {
        told = true
        // The sun hardly clears the hills, or not at all.
        if (90 - Math.abs(latitude - (season.tilt * 180) / Math.PI) < 8) hud.say('The days are short and dim here at this time of year. Choose a month with more sun under Explore.', 8)
      }
      if (!jellies) return
      jellies.stings = !settings.calmAnimals && (herd.season?.present('Lion’s mane jellyfish', 0) ?? true)
      if (!jellies.stings || game.mode !== 'play' || game.flying || s.passage || s.mode === 'walk' || world.time < stung + 14 || !drifters!.stinging(s.position)) return
      stung = world.time
      if (s.vitals) injure(s.vitals, 0.07, 'jellyfish', world.time, settings.demand)
      hud.say('A lion’s mane has stung you. Its tentacles trail far behind the bell: swim away sideways, not below it.', 6, true)
    },
  }
}
