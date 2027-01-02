import type { Texture } from 'three/webgpu'
import type { Site } from '../../site/site'
import type { Ground } from '../ground'
import type { Medium } from '../medium'
import type { Layer } from '../stage'
import type { Daylight } from '../water/sun'
import { Bergs } from './bergs'
import { Brash } from './brash'
import { Sheet } from './sheet'

/** Everything that only a place among the ice has to show. */
export function polar(site: Site, ground: Ground, medium: Medium, noise: Texture, light: Daylight, fallback: boolean): { layer: Layer; still: boolean }[] {
  const plan = site.info.polar!
  const shapes = site.ice!
  const ice = site.terrain.ice!
  return [
    { layer: new Bergs(plan, shapes, noise, light, fallback), still: false },
    { layer: new Brash(plan, shapes, ground, ice, medium, noise, light), still: false },
    { layer: new Sheet(ice, medium, noise, light), still: false },
  ]
}
