import { Mesh, SkinnedMesh, type Object3D, type Skeleton } from 'three/webgpu'
import type { Animal } from '../../../life/minds/animal'
import type { Site } from '../../../site/site'
import { makeBulky } from '../../medium'
import type { Frame, Stage } from '../../stage'

/** The picture of one animal. */
export interface Body {
  readonly object: Object3D
  readonly sharedMaterials?: boolean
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

/** Lets the whole of an animal be made out as far off as one its size would be. */
export function looms(object: Object3D, length: number) {
  object.traverse((o) => {
    if (o instanceof Mesh && o.material.fog !== false) makeBulky(o.material, length)
  })
}

export function release(body: Body) {
  const rigs = new Set<Skeleton>()
  body.object.removeFromParent()
  body.object.traverse(o => {
    o.dispose()
    if (o instanceof SkinnedMesh) rigs.add(o.skeleton)
    if (o instanceof Mesh && !body.sharedMaterials) o.material.dispose()
  })
  for (const rig of rigs) rig.dispose()
}
