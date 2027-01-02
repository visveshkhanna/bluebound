export interface Signal {
  name: string
  send(): void
}

/** The same choices can be sent by number, controller or touch. */
export class Signals {
  choices: readonly Signal[] = []
  /** The choice that is lit, for hands without number keys. */
  at = 0
  private since = 0
  private held = false

  get open() {
    return this.choices.length > 0
  }

  show(choices: readonly Signal[], now: number) {
    this.choices = choices
    this.since = now
    this.held = true
    this.at = 0
  }

  /** Keeps the choices up without a button being held. */
  stay() {
    this.held = false
  }

  step(by: number) {
    this.at = (this.at + by + this.choices.length) % this.choices.length
  }

  get visible() {
    return this.open && (!this.held || performance.now() - this.since >= 240)
  }

  release(now: number) {
    if (!this.held) return
    this.held = false
    if (now - this.since < 240) this.pick(0)
  }

  pick(index: number) {
    const item = this.choices[index]
    if (!item) return
    this.close()
    item.send()
  }

  close() {
    this.held = false
    if (this.open) this.choices = []
  }
}
