const { sin, exp, min, max, abs } = Math

/**
 * The small things a face does by itself. Eyes rest on one thing and jump to the next, lids blink at
 * uneven times and when the eyes jump far, and a faint smile comes and goes.
 */
export class Expression {
  /** Radians the eyes turn from straight ahead: to the left, and up. */
  yaw = 0
  pitch = 0
  /** Radians the head adds to that. */
  headYaw = 0
  headPitch = 0
  /** 0 open to 1 shut. */
  blink = 0
  /** 0 at rest to 1. */
  smile = 0
  private goalYaw = 0
  private goalPitch = 0
  private turnTo = 0
  private smileTo = 0.1
  private nextLook = 0
  private nextBlink = 1
  private nextMood = 0
  private blinking = 1
  private state: number

  constructor(seed: number) {
    this.state = Math.floor(seed * 1e6) + 77
    this.nextBlink = 0.5 + 3 * this.chance()
  }

  private chance(): number {
    this.state = (Math.imul(this.state, 1664525) + 1013904223) >>> 0
    return this.state / 2 ** 32
  }

  /** `busy` from 0 to 1 keeps the eyes ahead, as when swimming. `held` is how much they already follow someone. */
  update(dt: number, time: number, busy: number, held: number): void {
    const free = (1 - busy) * (1 - 0.7 * held)
    this.nextLook -= dt
    if (this.nextLook <= 0) {
      const far = this.chance() < 0.22 * free
      const before = this.goalYaw
      this.goalYaw = (this.chance() - 0.5) * (far ? 0.75 : 0.2) * (0.3 + 0.7 * free)
      this.goalPitch = (this.chance() - 0.55) * (far ? 0.2 : 0.1)
      if (far || this.chance() < 0.3) this.turnTo = this.goalYaw * (far ? 0.7 : 0.3)
      this.nextLook = 0.35 + 2.4 * this.chance() ** 1.6 + (far ? 0.8 : 0)
      if (abs(this.goalYaw - before) > 0.22) this.nextBlink = min(this.nextBlink, 0.02)
    }
    const jump = 1 - exp(-28 * dt)
    const ease = 1 - exp(-3.2 * dt)
    this.headYaw += (this.turnTo * free - this.headYaw) * ease
    this.headPitch += (this.goalPitch * 0.35 * free - this.headPitch) * ease
    this.yaw += (max(-0.4, min(0.4, this.goalYaw - this.headYaw)) - this.yaw) * jump
    this.pitch += (this.goalPitch - this.pitch) * jump

    this.nextBlink -= dt
    if (this.nextBlink <= 0 && this.blinking >= 1) {
      this.blinking = 0
      this.nextBlink = this.chance() < 0.12 ? 0.25 : 1.6 + 4.2 * this.chance()
    }
    this.blinking = min(1, this.blinking + dt / 0.2)
    // Lids fall faster than they lift.
    const b = this.blinking
    this.blink = b < 0.35 ? b / 0.35 : max(0, 1 - (b - 0.35) / 0.65) ** 1.4

    this.nextMood -= dt
    if (this.nextMood <= 0) {
      this.smileTo = this.chance() < 0.45 ? 0.35 + 0.4 * this.chance() : 0.08 + 0.2 * this.chance()
      this.nextMood = 3 + 5 * this.chance()
    }
    this.smile += (this.smileTo * (1 - 0.85 * busy) - this.smile) * (1 - exp(-1.6 * dt))
    this.headYaw += 0.0006 * sin(time * 0.7)
  }
}
