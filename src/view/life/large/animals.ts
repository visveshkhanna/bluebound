import { Group } from 'three/webgpu'
import type { Site } from '../../../site/site'
import type { Layer } from '../../stage'
import { ray } from './ray'
import { turtles } from './turtles'

export async function largeAnimals(site: Site, seed: number): Promise<Layer> {
  const object = new Group()
  const loads = [turtles(site, seed)]
  if (site.info.eagleRay) loads.push(ray(site.info.eagleRay, seed))
  const animals = await Promise.all(loads)
  for (const layer of animals) object.add(layer.object)
  return {
    object,
    update(frame) {
      for (const layer of animals) layer.update?.(frame)
    },
  }
}
