/** Which Rocketbox adults are used, by their folder and texture prefix. No children. */
export const MEN = {
  Male_Adult_01: 'm002', Male_Adult_03: 'm004', Male_Adult_04: 'm006', Male_Adult_12: 'm007', Male_Adult_14: 'm012',
  Male_Adult_08: 'm014', Business_Male_05: 'm016', Male_Adult_09: 'm017', Business_Male_07: 'm018', Male_Adult_16: 'm019',
  Male_Adult_10: 'm024', Sports_Male_04: 'm026', Sports_Male_03: 'm300',
}
export const WOMEN = {
  Female_Adult_01: 'f001', Female_Adult_02: 'f002', Female_Adult_03: 'f003', Female_Adult_05: 'f005', Female_Adult_17: 'f006',
  Female_Adult_08: 'f008', Female_Adult_12: 'f012', Sports_Female_02: 'f013', Business_Female_01: 'f014',
  Female_Adult_15: 'f018', Female_Adult_13: 'f019', Female_Party_02: 'f022',
}
export const SWIM = { man: ['Sports_Male_01', 'm021'], woman: ['Sports_Female_01', 'f021'] }
/** Kept whole, in their own clothes. */
export const DRESSED = { Male_Adult_01: 'm002', Sports_Male_04: 'm026', Female_Party_02: 'f022', Sports_Female_02: 'f013', Male_Adult_16: 'm019' }
/** Motion capture from the same library: our name, source file, seconds used, kind. */
export const MOTIONS = [
  ['idle1M', 'm_idle_neutral_01', 8], ['idle2M', 'm_idle_look_around_03', 6], ['idle1F', 'f_idle_neutral_02', 8], ['idle2F', 'f_idle_neutral_01', 8],
  ['talk1M', 'm_gestic_talk_neutral_01', 12], ['talk2M', 'm_gestic_talk_relaxed_01', 12], ['talk1F', 'f_gestic_talk_relaxed_01', 12], ['talk2F', 'f_gestic_talk_excited_01', 12],
  ['listen1M', 'm_gestic_listen_relaxed_01', 12], ['listen1F', 'f_gestic_listen_relaxed_01', 12], ['laughM', 'm_gestic_laugh_low', 5], ['laughF', 'f_gestic_laugh_low', 5],
  ['hairF', 'f_idle_touch_hair_01', 5], ['stretchM', 'm_idle_stretch_arms_01', 6], ['waveM', 'm_wave_01', 4], ['waveF', 'f_wave_01', 4],
  ['sitM', 'm_sit_chair_idle_relaxed_01', 10], ['sitF', 'f_sit_chair_idle_relaxed_01', 10],
  ['strollM', 'm_walk_stroll_01', 0], ['walkM', 'm_walk_neutral_01', 0], ['strollF', 'f_walk_stroll_01', 0], ['walkF', 'f_walk_neutral_01', 0], ['runM', 'm_run_neutral_01', 0],
  ['idle3M', 'm_idle_neutral_06', 8], ['idle3F', 'f_idle_neutral_05', 8], ['lookM', 'm_idle_look_around_01', 8], ['lookF', 'f_idle_look_around_01', 8],
  ['talk3M', 'm_gestic_talk_neutral_02', 12], ['talk3F', 'f_gestic_talk_neutral_02', 12], ['listen2M', 'm_gestic_listen_accept_01', 8], ['listen2F', 'f_gestic_listen_accept_01', 8],
  ['runF', 'f_run_neutral_01', 0], ['jogM', 'm_run_slow_01', 0], ['jogF', 'f_run_slow_01', 0], ['sprintM', 'm_run_fast_01', 0], ['sprintF', 'f_run_fast_01', 0],
]
