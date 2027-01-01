import type { Object3D, Vector3 } from 'three/webgpu'
import type { Swimmer } from '../../sim/types'

/** What a character needs to know about the world around it to be posed. */
export interface Surroundings {
  /** Seconds since the last drawn frame. */
  dt: number
  time: number
  groundAt(x: number, z: number): number
  /** Underside of the rock overhead, infinite under the open sky. */
  roofAt?(x: number, z: number): number
  /** Top of a building within `room` metres, if there is one. */
  topAt?(x: number, z: number, room: number): number
  waterAt(x: number, z: number): number
}

/** Anything that can play a swimmer. The code-built body is the first; a rigged model can follow. */
export interface Character {
  readonly object: Object3D
  pose(swimmer: Readonly<Swimmer>, around: Surroundings): void
  /** Centre of the torso in world space, steady enough to hang a camera on. */
  readonly centre: Vector3
  /** Eye point in world space, without the sway of the stroke. */
  readonly eye: Vector3
  /** Hides what would block the view from the eyes. */
  setFirstPerson(on: boolean, yaw?: number): void
  /** Forgets motion history after a teleport. */
  reset(): void
}
