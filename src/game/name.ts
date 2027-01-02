export const LONGEST = 24

/** A name as it is kept: one line, without spaces at its ends. Empty for someone who gave none. */
export const clean = (text: string): string => text.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, LONGEST).trim()
