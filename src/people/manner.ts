export type Sex = 'man' | 'woman'

/** Ways to be on the sand. */
export type Ground = 'knees' | 'back' | 'cross' | 'supine' | 'prone'

/** Something to do other than moving about. */
export type Act = Ground | 'stand' | 'talk' | 'listen' | 'laugh' | 'wave' | 'fidget' | 'chair' | 'snorkel' | 'float'

/** What the swimmer state does not say: what else a person is doing, and where they look. */
export interface Manner {
  act: Act
  /** 0 to 1, fixed per person, so that no two move in step. */
  seed: number
  gaze?: { x: number; y: number; z: number } | undefined
}

export const ON_SAND: ReadonlySet<Act> = new Set<Act>(['knees', 'back', 'cross', 'supine', 'prone'])
