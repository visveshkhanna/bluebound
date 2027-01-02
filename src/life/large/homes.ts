interface Spot {
  x: number
  z: number
  /** Radians from +z towards +x. */
  heading: number
}

/** Where a turtle rests. */
export interface HonuHome extends Spot {
  species?: 'hawksbill'
  /** Height of the feeding shelf above the surveyed bed. */
  ledge: number
  /** Extra clearance for the shell and paddles on sloping ground. */
  rest: number
  radius: number
  length: number
  tone: number
  offset: number
  depth: number
}

/** Where a manatee or a river turtle feeds and rests. */
export interface Grazer extends Spot {
  species: 'Manatee' | 'Suwannee cooter'
  radius: number
  length: number
  tone: number
  depth: number
}

export interface StingrayHome {
  x: number
  z: number
  radius: number
  width: number
  offset: number
}

export interface RayRange {
  x: number
  z: number
  radius: number
  depth: number
}

export type SeaLion = Spot & { length: number; offset: number; species?: 'Brown fur seal' } & ({ pose: 'sit' | 'lie' } | { pose: 'swim'; radius: number })

export interface Gathering extends Spot {
  radius: number
  count: number
}

interface Range extends Spot {
  /** Metres below mean sea level. */
  depth: number
}

/** Two straight runs joined by half circles. x and z are the centre of the circuit. */
interface Passage extends Range {
  run: number
  radius: number
}

export interface Offshore {
  nursery?: Range
  singer?: Range
  traveller?: Passage
  spinners?: Passage
}
