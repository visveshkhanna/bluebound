import { markSkin } from './marks'
import { Group } from 'three/webgpu'
import type { Herd } from '../../../life/minds/herd'
import type { Creature } from '../../../sim/types'
import type { Site } from '../../../site/site'
import type { Layer, Stage } from '../../stage'
import { dolphins, humpbacks, grayWhales, minkeWhales } from './cetaceans'
import { seaLions } from './cove'
import { looms, release, type Body, type Kin, type LoadKin } from './kin'
import { gentoos } from './penguins'
import { eagleRays } from './ray'
import { belugas, orcas, porpoises } from './pods'
import { crabeaters, harbours, leopards, ringed, weddells } from './seals'
import { sharks } from './sharks'
import { stingrays } from './stingrays'
import { cooters } from './cooters'
import { manatees } from './manatees'
import { greenTurtles, hawksbills } from './turtles'

const KIN: Readonly<Record<string, LoadKin>> = {
  'Green turtle': greenTurtles,
  'Hawksbill turtle': hawksbills,
  Manatee: manatees,
  'Suwannee cooter': cooters,
  'Eagle ray': eagleRays,
  'Southern stingray': stingrays,
  'California sea lion': seaLions,
  'Gray whale': grayWhales,
  'Humpback whale': humpbacks,
  'Antarctic minke whale': minkeWhales,
  'Spinner dolphin': dolphins,
  'Gentoo penguin': gentoos,
  'Weddell seal': weddells,
  'Crabeater seal': crabeaters,
  'Leopard seal': leopards,
  'Harbour seal': harbours,
  'Ringed seal': ringed,
  'Brown fur seal': seaLions,
  'Harbour porpoise': porpoises,
  'Killer whale': orcas,
  Beluga: belugas,
}

/** Draws whoever is in the herd. Species that were not here at the start are fetched when the first one comes. */
export async function largeAnimals(site: Site, stage: Stage, herd: Herd): Promise<Layer> {
  const object = new Group()
  const kin = new Map<string, Kin | 'coming'>()
  const bodies = new Map<string, Body>()
  const load = async (species: string) => {
    kin.set(species, 'coming')
    const loaded = await KIN[species]?.(site, stage)
    if (!loaded) return
    if (loaded.object) object.add(loaded.object)
    kin.set(species, loaded)
  }
  const dress = (id: string, species: string) => {
    const a = herd.seen(id)
    const loaded = kin.get(species)
    if (!a || !loaded || loaded === 'coming') return
    const body = loaded.body(a)
    if (species !== 'Suwannee cooter') markSkin(body.object, id)
    looms(body.object, a.length)
    bodies.set(id, body)
    return body
  }
  // The place's hunter is loaded with the rest, by one that stays out of sight, so that nothing stalls when it comes.
  const visitor = site.info.hunter
  const cast: Creature[] = []
  const reserve: Creature | undefined = visitor && {
    id: 'reserve', species: visitor, length: 1, position: { x: 0, y: -1e4, z: 0 }, velocity: { x: 0, y: 0, z: 0 },
    yaw: 0, pitch: 0, roll: 0, jaw: 0, beat: 0, mood: 'cruise', since: 0, health: 1, stamina: 1,
  }
  const swimmers = await sharks(stage, () => {
    cast.length = 0
    if (reserve) cast.push(reserve)
    for (const a of herd.animals) if (!KIN[a.species]) cast.push(a)
    return cast
  })
  object.add(swimmers.object)
  await Promise.all([...new Set(herd.animals.map((a) => a.species))].map(load))
  for (const a of herd.animals) {
    const body = dress(a.id, a.species)
    if (body) object.add(body.object)
  }
  return {
    object,
    update(frame) {
      swimmers.update!(frame)
      for (const a of herd.drawn) {
        if (a.kind !== 'hunter') continue
        const { x, y, z } = a.position
        // The fin draws a line on the water.
        if (stage.waterAt(x, z) - y < a.length * 0.12) stage.wakes.touch(x, z, 0.16, frame.dt * 0.5, frame.dt * 0.4)
      }
      for (const [id, body] of bodies) {
        if (herd.find(id)) continue
        if (body.object.parent) release(body)
        bodies.delete(id)
      }
      for (const k of kin.values()) if (k !== 'coming') k.begin?.()
      for (const a of herd.drawn) {
        const body = bodies.get(a.id)
        if (body) {
          body.update(a, frame)
          continue
        }
        if (!kin.has(a.species)) void load(a.species).catch((error: unknown) => console.error(`The ${a.species} could not be loaded.`, error))
        const made = dress(a.id, a.species)
        // Its shaders are built before it shows, or the picture would stall.
        if (made) void stage.prepare(made.object, frame.camera).then(() => {
          if (bodies.get(a.id) === made) object.add(made.object)
          else release(made)
        }, (error: unknown) => {
          release(made)
          console.error(`The ${a.species} could not be drawn.`, error)
        })
      }
      for (const k of kin.values()) if (k !== 'coming') k.end?.()
    },
  }
}
