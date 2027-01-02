/** What of a player's doings outlasts the page: all of it, the settings only, or nothing of a guest. */
export type Keeping = 'all' | 'settings' | 'guest'

const FLAG = 'bluebound.guest'
const GUEST = 'bluebound.guest.'
const SHORT = 'bluebound.session.'

const session = (): Storage | undefined => {
  try {
    return globalThis.sessionStorage
  } catch {
    return undefined
  }
}
const flagged = () => {
  try {
    return session()?.getItem(FLAG) === '1'
  } catch {
    return false
  }
}

/** Somebody else plays in this tab for a while. It stays so for as long as the page does. */
export const guest = flagged()
let only = false
/** The outing has ended, and the page is about to go. */
let over = false

export const keeping = (): Keeping => (guest ? 'guest' : only ? 'settings' : 'all')
export const keepSettingsOnly = (on: boolean) => (only = on)

/** Notes that end with this tab, and never touch what is kept for good. */
export const brief = {
  read(key: string): string | null {
    try {
      return session()?.getItem((guest ? GUEST : SHORT) + key) ?? null
    } catch {
      return null
    }
  },
  write(key: string, text: string): void {
    brief.tryWrite(key, text)
  },
  tryWrite(key: string, text: string): boolean {
    if (over) return false
    try {
      const storage = session()
      if (!storage) return false
      storage.setItem((guest ? GUEST : SHORT) + key, text)
      return true
    } catch {
      return false
    }
  },
  remove(key: string): void {
    try {
      session()?.removeItem((guest ? GUEST : SHORT) + key)
    } catch {
      // Nothing was there either.
    }
  },
}

function sweep(storage: Storage) {
  for (const key of Object.keys(storage)) if (key.startsWith(GUEST)) storage.removeItem(key)
}

/** The next page is a guest's. False where the browser keeps nothing at all. */
export function inviteGuest(settings: object): boolean {
  try {
    const storage = session()!
    sweep(storage)
    storage.setItem(GUEST + 'settings', JSON.stringify(settings))
    storage.setItem(FLAG, '1')
    return true
  } catch {
    return false
  }
}

/** Wipes what the guest did. The next page is the owner's again. */
export function seeGuestOff(): void {
  over = true
  try {
    const storage = session()!
    storage.removeItem(FLAG)
    sweep(storage)
  } catch {
    // Then there was no guest.
  }
}
