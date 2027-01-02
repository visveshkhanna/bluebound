export interface Mark {
  /** From the middle of the animal, as parts of its length: along it, or across a shell or a ray, and upwards or forwards. */
  at: number
  up: number
  long: number
  wide: number
  turn: number
}

const words = ['No', 'One', 'Two', 'Three', 'Four', 'Five']

/** What one animal can be told from another by. The same for an id on every visit. */
export function markings(id: string) {
  let seed = 17
  for (const c of id) seed = (Math.imul(seed, 31) + c.charCodeAt(0)) >>> 0
  const random = () => {
    seed = (seed + 0x6d2b79f5) >>> 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const back = id.includes('turtle') || id.includes('ray')
  const pale = random() < (back ? 0.4 : 0.8)
  const count = 2 + Math.floor(random() * 3)
  const spot = Math.floor(random() * 3) - 1
  const lean = (random() - 0.5) * 1.1
  const list = Array.from({ length: count }, (_, i): Mark => {
    if (back) {
      const long = 0.022 + 0.034 * random()
      return { at: spot * 0.09 + (random() - 0.5) * 0.15, up: (random() - 0.5) * 0.2, long, wide: long * (0.5 + 0.4 * random()), turn: random() * 3 }
    }
    // Teeth and rope leave lines that lie side by side.
    return { at: spot * 0.13 + 0.02 * i + (random() - 0.5) * 0.03, up: 0.014 * (i - count / 2) + (random() - 0.5) * 0.012,
      long: 0.03 + 0.05 * random(), wide: 0.0045 + 0.004 * random(), turn: lean + (random() - 0.5) * 0.22 }
  })
  const where = back ? ['on the left', 'in the middle', 'on the right'] : ['towards the tail', 'on the flank', 'towards the head']
  return { list, pale, description: `${words[count]} ${pale ? 'pale' : 'dark'} ${back ? 'blotches' : 'scars'} ${where[spot + 1]}` }
}
