/** Decides which words stay at the foot of the screen. Passing remarks wait their turn while a warning stands. */
export class Floor {
  private held = -Infinity

  /** Whether something may be said `now`, in seconds. A warning holds the floor for as long as it shows. */
  take(now: number, seconds: number, pressing: boolean): boolean {
    if (!pressing && now < this.held) return false
    this.held = pressing ? now + seconds : -Infinity
    return true
  }

  clear(): void {
    this.held = -Infinity
  }
}
