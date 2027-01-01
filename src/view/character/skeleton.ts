/**
 * The skeleton every person shares. Rotations are stored as the turn away from the modelled pose, in
 * model axes, so one pose fits any body. Right is +X and forward is -Z.
 *
 * `cap`, `twist` and `hip` only spread the roll of a limb along its skin.
 */
export const BONES = [
  ['hips', -1], ['spine', 0], ['ribs', 1], ['chest', 2], ['neck', 3], ['head', 4],
  ['lids', 5], ['eyeR', 5], ['eyeL', 5], ['jaw', 5],
  ['clavR', 3], ['capR', 10], ['armR', 10], ['foreR', 12], ['twistR', 13], ['handR', 13], ['thumbR', 15], ['fingersR', 15], ['tipsR', 17],
  ['clavL', 3], ['capL', 19], ['armL', 19], ['foreL', 21], ['twistL', 22], ['handL', 22], ['thumbL', 24], ['fingersL', 24], ['tipsL', 26],
  ['hipR', 0], ['thighR', 0], ['shinR', 29], ['footR', 30], ['toesR', 31],
  ['hipL', 0], ['thighL', 0], ['shinL', 34], ['footL', 35], ['toesL', 36],
] as const

export type BoneName = (typeof BONES)[number][0]
export const BONE_COUNT = BONES.length
export const PARENT: readonly number[] = BONES.map((b) => b[1])
export const BONE = Object.fromEntries(BONES.map((b, i) => [b[0], i])) as Record<BoneName, number>
