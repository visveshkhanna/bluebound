import type { Texture } from 'three/webgpu'
import type { Site } from '../../site/site'
import type { Ground } from '../ground'
import type { Medium } from '../medium'
import type { Layer } from '../stage'
import type { Daylight } from '../water/sun'
import { Bergs } from './bergs'
import { Floor } from './floor'
import { Calving } from './glacier'
import { Puffs } from './puffs'
import { Station } from './station'
import { Brash } from './brash'
import { Nests } from './nests'
import { Sheet } from './sheet'

/** Everything that only a place among the ice has to show. */
export function polar(site: Site, ground: Ground, medium: Medium, noise: Texture, light: Daylight, fallback: boolean): { layers: { layer: Layer; still: boolean }[]; puffs: Puffs; floor: Floor } {
  const plan = site.info.polar!
  const shapes = site.ice!
  const ice = site.terrain.ice!
  const puffs = new Puffs(noise, light)
  const floor = new Floor(plan, ground, medium, noise)
  const layers = [
    { layer: new Bergs(plan, shapes, noise, light, fallback), still: false },
    { layer: new Brash(plan, shapes, ground, ice, medium, noise, light), still: false },
    { layer: new Sheet(ice, medium, noise, light), still: false },
    { layer: new Nests(plan, ground, noise), still: false },
    { layer: new Station(plan, ground, noise, light), still: true },
    { layer: new Calving(plan, shapes, ground, noise, light, puffs), still: false },
    { layer: puffs, still: false },
    { layer: floor, still: false },
  ]
  return { layers, puffs, floor }
}
