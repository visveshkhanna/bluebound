import type { Visit } from '../game/profile'

const KEY = 'bluebound.trip'

/** Hands a plan on to the page of another place, which then goes straight in. */
export function leaveFor(visit: Visit): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(visit))
  } catch {
    // It then opens at the menu, as on a first visit.
  }
}

/** The plan this page was opened with, once. */
export function takeTrip(): Visit | undefined {
  try {
    const plan = sessionStorage.getItem(KEY)
    sessionStorage.removeItem(KEY)
    return plan ? (JSON.parse(plan) as Visit) : undefined
  } catch {
    return undefined
  }
}
