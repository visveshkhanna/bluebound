export interface Day {
  /** Local hours since midnight. */
  hour: number
  /** Seconds on the clock per second in the world. Zero holds the light. */
  speed: number
}

export function shift(day: Day, hours: number): void {
  day.hour = (day.hour + hours) % 24
  if (day.hour < 0) day.hour += 24
}
