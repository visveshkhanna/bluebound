/** Towers of a city too far off for its own streets, eight numbers each: x, z, width, depth, height, ground, turn, and a number for its looks. */
export interface City {
  name: string
  towers: number[]
}
export const TOWER = 8
