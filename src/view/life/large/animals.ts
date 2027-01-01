import { Group } from 'three/webgpu'
import { VISITORS } from '../../../life/traits'
import type { Herd } from '../../../life/minds/herd'
import type { Site } from '../../../site/site'
import type { Layer, Stage } from '../../stage'
import { dolphins, humpbacks } from './cetaceans'
import { leopardSharks, seaLions } from './cove'
import type { Body, Kin, LoadKin } from './kin'
import { eagleRays } from './ray'
import { caribbeanReefSharks, tigerSharks, whiteSharks } from './standin'
import { stingrays } from './stingrays'
import { greenTurtles, hawksbills } from './turtles'

const KIN: Readonly<Record<string, LoadKin>> = {
  'Green turtle': greenTurtles,
  'Hawksbill turtle': hawksbills,
  'Eagle ray': eagleRays,
  'Southern stingray': stingrays,
  'California sea lion': seaLions,
  'Leopard shark': leopardSharks,
  'Humpback whale': humpbacks,
  'Spinner dolphin': dolphins,
  'Tiger shark': tigerSharks,
  'White shark': whiteSharks,
  'Caribbean reef shark': caribbeanReefSharks,
}

/** Draws whoever is in the herd. Species that were not here at the start are fetched when the first one comes. */
export async function largeAnimals(site: Site, stage: Stage, herd: Herd): Promise<Layer> {
  const object = new Group()
  const kin = new Map<string, Kin | 'coming'>()
  const bodies = new Map<string, Body>()
  const load = async (species: string) => {
    kin.set(species, 'coming')
    const loaded = await KIN[species]!(site, stage)
    if (loaded.object) object.add(loaded.object)
    kin.set(species, loaded)
  }
  const dress = (id: string, species: string) => {
    const a = herd.seen(id)
    const loaded = kin.get(species)
    if (!a || !loaded || loaded === 'coming') return
    const body = loaded.body(a)
    bodies.set(id, body)
    return body
  }
  const due = new Set(herd.animals.map((a) => a.species))
  const visitor = VISITORS[site.info.id]
  if (visitor) due.add(visitor)
  await Promise.all([...due].map(load))
  for (const a of herd.animals) {
    const body = dress(a.id, a.species)
    if (body) object.add(body.object)
  }
  return {
    object,
    update(frame) {
      for (const [id, body] of bodies) {
        if (herd.find(id)) continue
        body.object.removeFromParent()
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
        if (made) void stage.prepare(made.object, frame.camera).then(() => bodies.get(a.id) === made && object.add(made.object))
      }
      for (const k of kin.values()) if (k !== 'coming') k.end?.()
    },
  }
}
