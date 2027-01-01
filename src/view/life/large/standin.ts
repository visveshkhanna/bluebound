import type { Site } from '../../../site/site'
import type { Stage } from '../../stage'
import { shark, sharkModel, type Cut } from './cove'
import type { Kin, LoadKin } from './kin'

/** The large hunters, drawn for now with the leopard shark's skin. Their own models replace this file. */
const borrowed = (cut: Cut): LoadKin => async (_: Site, stage: Stage): Promise<Kin> => {
  const skin = await sharkModel(stage)
  return { body: (a) => shark(skin, a, cut) }
}

export const tigerSharks = borrowed({ stout: 1.3, tall: 1.25, tint: [0.62, 0.66, 0.62], far: 60 })
export const whiteSharks = borrowed({ stout: 1.5, tall: 1.4, tint: [0.5, 0.54, 0.6], far: 60 })
export const caribbeanReefSharks = borrowed({ stout: 1.15, tall: 1.25, tint: [0.72, 0.68, 0.6], far: 60 })
