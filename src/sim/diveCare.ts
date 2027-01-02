import { TICK, type Intent, type Swimmer } from './types'

export class DiveCare {
  private balanced = 0
  private holding = false
  private assisted = false
  private wet = 0
  private leak = 0
  private quiet = 0
  private snagged = 0
  private freeAt = 0
  private moving = false
  snag = ''
  tight = 0
  ears = 0
  depth = 0
  blocked = false

  /** What stays true from one visit to the next. */
  get kept() {
    const { ears, balanced, depth, blocked, assisted, wet, leak } = this
    return { ears, balanced, depth, blocked, assisted, wet, leak }
  }

  move(input: Intent, fog: number): Intent {
    this.holding = !!input.care
    this.moving = !!(input.forward || input.strafe || input.vertical)
    if (this.snag) return { ...input, forward: 0, strafe: 0, vertical: 0, fast: false, dive: false }
    if (!fog && !this.blocked) return input
    return { ...input, forward: input.forward * (1 - 0.5 * fog), strafe: input.strafe * (1 - 0.5 * fog),
      fast: input.fast && (!fog || input.vertical > 0), vertical: this.blocked ? Math.max(0, input.vertical) : input.vertical,
      pitch: this.blocked && input.forward ? (input.forward > 0 ? Math.max(0, input.pitch) : Math.min(0, input.pitch)) : input.pitch }
  }

  clear(s: Swimmer, time: number) {
    const v = s.vitals!
    if (this.snag) {
      if (!s.gear?.knife && this.quiet < 0.35 + this.tight) return 'Hold still, then try again'
      this.release(time)
      return s.gear?.knife ? 'Cut free' : 'Slipped free'
    }
    if (v.flooded) {
      const what = v.flooded
      delete v.flooded
      return what === 'tube' ? 'Snorkel clear' : 'Mask clear'
    }
    if (s.mode === 'underwater' || s.mode === 'surface') {
      this.assisted = true
      this.balanced = this.depth
      this.ears = v.ears = 0
      this.blocked = this.depth >= 40 && s.activity === 'scuba'
      return 'Equalised'
    }
    return 'Ears clear'
  }

  private release(time: number) {
    this.snag = ''
    this.quiet = this.tight = this.snagged = 0
    this.freeAt = time + 35
  }

  step(s: Swimmer, water: number, demand: number, skill: number, time: number, hazard: string, flood: boolean) {
    const v = s.vitals!
    const under = s.mode === 'underwater' && !s.passage
    const manual = demand >= 3
    if (!under && this.depth > 0) this.assisted = false
    this.depth = under ? Math.max(0, water - s.position.y) : 0
    if (!manual || (!under && s.mode !== 'surface')) this.assisted = false
    if (this.holding && manual) this.assisted = true
    this.balanced = manual && s.ride?.phase !== 'wipeout' && !this.holding ? Math.min(this.depth, this.balanced) : this.depth
    const base = demand === 5 ? 1.6 : demand === 4 ? 2.8 : 4.2
    const interval = base * (1 + skill * 0.85) * (1 + this.balanced / 14) * (this.assisted ? 1.35 : 1)
    this.ears = v.ears = Math.min(1, (this.depth - this.balanced) / interval)
    this.blocked = this.ears >= 1 || (demand > 1 && this.depth >= 40 && s.activity === 'scuba')
    if (this.blocked) {
      s.velocity.y = Math.max(0, s.velocity.y)
      if (s.jacket) s.jacket = Math.max(0, s.jacket)
    }
    if (!manual || (!under && s.mode !== 'surface')) delete v.flooded
    if (s.gear?.mask !== 'snorkel' && v.flooded === 'tube') delete v.flooded
    if (s.activity !== 'scuba' && v.flooded === 'mask') delete v.flooded
    if (manual && s.gear?.mask === 'snorkel' && under) this.wet += TICK
    else {
      if (manual && s.mode === 'surface' && this.wet > 0.45 && s.gear?.mask === 'snorkel') v.flooded = 'tube'
      this.wet = 0
    }
    if (manual && under && s.activity === 'scuba' && !v.flooded) {
      this.leak += TICK * (s.effort + Math.abs(s.velocity.y) + 0.05)
      if (flood || this.leak > (6 - demand) * 35 * (1 + skill)) {
        v.flooded = 'mask'
        this.leak = 0
      }
    }
    const safe = !manual || !under || v.out || (!v.tank && v.air < 10 + this.depth * 1.4)
    if (this.snag) {
      this.snagged += TICK
      this.tight = Math.max(0, Math.min(1, this.tight + (this.moving ? 0.6 : -0.4) * TICK))
      this.quiet = this.moving ? 0 : this.quiet + TICK
      if (safe || this.snagged >= demand + 2 || this.quiet > 2.5) this.release(time)
    } else if (!safe && hazard && time > this.freeAt) this.snag = hazard
  }
}
