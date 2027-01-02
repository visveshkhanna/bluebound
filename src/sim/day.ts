export interface Day {
  /** Local hours since midnight. */
  hour: number
  /** Seconds on the clock per second in the world. Zero holds the light. */
  speed: number
  /** Days since the start of 1970. The moon, and so the tide, goes by it. */
  date?: number
}

/** 2 January 2027, for worlds that were not given a date. */
export const SOME_DAY = 20820

export function shift(day: Day, hours: number): void {
  const hour = day.hour + hours
  const days = Math.floor(hour / 24)
  day.hour = hour - days * 24
  if (days) day.date = (day.date ?? SOME_DAY) + days
}

/** The date where the player is, for `Day.date`. */
export function today(now = new Date()): number {
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000
}
