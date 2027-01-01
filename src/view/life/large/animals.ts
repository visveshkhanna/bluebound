import { Group } from 'three/webgpu'
import type { Site } from '../../../site/site'
import type { Layer, Stage } from '../../stage'
import { cetaceans } from './cetaceans'
import { cove } from './cove'
import { ray } from './ray'
import { stingrays } from './stingrays'
import { turtles } from './turtles'

export async function largeAnimals(site: Site, seed: number, stage: Stage): Promise<Layer> {
  const object = new Group()
  const loads: (Layer | Promise<Layer>)[] = [turtles(site, seed)]
  if (site.info.stingrays) loads.push(stingrays(site.info.stingrays, site.terrain))
  if (site.info.eagleRay) loads.push(ray(site.info.eagleRay, seed))
  if (site.info.offshore) loads.push(cetaceans(site.info.offshore, site, stage))
  if (site.info.seaLions || site.info.leopardSharks) loads.push(cove(site, stage))
  const animals = await Promise.all(loads)
  for (const layer of animals) object.add(layer.object)
  return {
    object,
    update(frame) {
      for (const layer of animals) layer.update?.(frame)
    },
  }
}
