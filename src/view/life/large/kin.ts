import type { Object3D } from 'three/webgpu'
import type { Animal } from '../../../life/minds/animal'
import type { Site } from '../../../site/site'
import type { Frame, Stage } from '../../stage'

/** The picture of one animal. */
export interface Body {
  readonly object: Object3D
  update(a: Animal, frame: Frame): void
}

/** Draws every animal of a species. */
export interface Kin {
  body(a: Animal): Body
  /** Anything that they share, and what to do before and after all of them are posed. */
  readonly object?: Object3D
  begin?(): void
  end?(): void
}

export type LoadKin = (site: Site, stage: Stage) => Kin | Promise<Kin>
