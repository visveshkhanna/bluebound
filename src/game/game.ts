import type { Action, Controls } from '../input/controls'
import type { Company } from '../people/company'
import type { Herd } from '../life/minds/herd'
import type { Site } from '../site/site'
import type { Craft } from '../sim/craft'
import type { Environment, Intent, Swimmer, Vec3, World } from '../sim/types'
import type { BaySound } from '../sound/bay'
import type { Sight } from '../ui/atlas'
import type { Hud } from '../ui/hud'
import type { Choices } from '../ui/menus'
import type { Notebook } from '../ui/notebook'
import type { Screen } from '../ui/screens'
import type { Settings } from '../ui/settings'
import type { CameraRig } from '../view/cameras'
import type { Avatar } from '../view/character/avatar'
import type { Fish } from '../view/life/fish/fish'
import type { Stage } from '../view/stage'
import type { Events } from './events'
import type { Profile } from './profile'

/** What a feature may reach. Getters change as play goes on, so read them when needed. */
export interface Outing {
  id: string
  name: string
  state(): string
  story(): string
  go(): void
  /** Listed under Freediving. */
  dives?: true
}

export interface Game {
  outings?: Outing[]
  guidance?: { name: string; progress: number; at?: { x: number; z: number } }
  errand?: { name: string; at: Vec3 } | undefined
  liftingNet?: boolean
  tourSuit?: boolean
  rescueCall?(): { call: string; reported: boolean }
  startRescue?(species?: string, reported?: boolean): boolean
  /** Has the buddy, if there is one, swim ahead to a place. Without one, they follow again. */
  ahead?(at?: Vec3): void
  /** A guide is bringing the swimmer out of a cave, at a pace that is safe. */
  led?: boolean
  /** Starts out where the waves break, on a board. False on a flat day. */
  rideOut?(): boolean
  /** Starts at the top of the river, in a tube. */
  floatOff?(): boolean
  /** Writes the progress down at once. */
  keepNow?(): Promise<void>
  /** Stops keeping progress, or takes up again what was kept. */
  settingsOnly?(on: boolean): Promise<void>
  /** Has someone led out of the cave they are in. False when they are in none. */
  leadOut?(): boolean
  readonly site: Site
  readonly stage: Stage
  readonly environment: Environment
  readonly settings: Settings
  readonly controls: Controls
  readonly cameras: CameraRig
  readonly hud: Hud
  readonly sound: BaySound
  readonly notebook: Notebook
  readonly events: Events
  /** One object for the whole visit. Loading a save fills it in place. */
  readonly profile: Profile
  /** Id of the player's swimmer. */
  readonly me: string
  readonly seed: number
  /** Animals the drone can find and the notebook can recognise. */
  readonly sights: Sight[]
  readonly world: World
  /** Kayaks, boards and dinghies as drawn this frame. */
  readonly flotilla: readonly Craft[]
  readonly swimmer: Swimmer
  /** The player as drawn this frame, between two steps. */
  readonly drawn: Readonly<Swimmer>
  readonly human: Avatar
  readonly company: Company | undefined
  readonly fish: Fish | undefined
  /** The large animals. `herd.drawn` is how they look this frame. */
  readonly herd: Herd
  readonly mode: 'menu' | 'play' | 'pause' | 'photo'
  readonly flying: boolean
  readonly choices: Choices
  /** Metres at which something small disappears in this water. */
  readonly murk: number
  /** Whether nothing solid lies between the eye and a place. */
  sees(at: Vec3): boolean
  attach(...roots: HTMLElement[]): void
  /** Moves the player. Without `y`, onto the ground or the surface. */
  drop(x: number, z: number, y?: number): void
  /** Starts again at the chosen entry. */
  arrive(): void
  /** Holds the world still while a dialog is open. */
  halt(on: boolean): void
  /** Shows a full screen over the game, which waits meanwhile. */
  open(screen: Screen): void
  /** Leaves the screen in front, for the one behind it or for the game. */
  back(): void
  /** Goes into the water, or back into it, from any screen. */
  play(): void
  /** Writes the profile down before long. Whatever keeps it fills this in. */
  save(): void
}

/** A part of the game that plugs into the loop. Every method is optional. */
export interface Feature {
  /** Once per fixed step, after people and boats have moved. */
  tick?(): void
  /** May change what the player is trying to do before a step. */
  intent?(mine: Intent): Intent
  /** Once per drawn frame. `dt` is 0 while the world is held still. */
  frame?(dt: number, time: number): void
  /** Right after the picture is drawn, while it can still be copied from the canvas. */
  drawn?(): void
  /** A key was pressed during play. Return true to keep it from everything else. */
  action?(action: Action): boolean
  /** The world was made anew. */
  arrive?(): void
  /** What it keeps is written down under this name. */
  readonly name?: string
  /** What it takes to carry on from this moment later, as plain data. Times are best kept as seconds from now. */
  keep?(): unknown
  /** Takes up what `keep` returned, after `arrive`. May be from another version. Returns what the player should be told. */
  resume?(kept: unknown): string | void
}

export type CreateFeature = (game: Game) => Feature | Promise<Feature>
