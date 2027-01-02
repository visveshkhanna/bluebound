import { FIGURES, type Figure } from './builds'
import { Chance } from './chance'
import type { Sex } from './manner'

type Colour = readonly [number, number, number]

/** One person's looks. Colours are linear. */
export interface Member {
  id: string
  /** Name of the head in the downloaded pack. */
  head: string
  sex: Sex
  height: number
  /** In their own clothes, so they stay dry. */
  dressed: boolean
  guard: boolean
  /** Brings a chair instead of a towel. */
  chair: boolean
  snorkel: boolean
  /** How much wider than the modelled athlete. */
  girth: { upper: number; waist: number; legs: number; neck: number }
  /** From slim, a little below 0, to heavy at 1. */
  full: number
  /** 0 in their twenties to 1 in their late sixties. */
  age: number
  /** 0 is dark brown eyes, 1 is blue. */
  iris: number
  /** 0 is an athlete's definition, 1 is smooth. */
  softness: number
  /** Hair colour and how much of the painted colour it replaces. */
  hair: readonly [number, number, number, number]
  /** What is worn at the waist: close-fitting trunks, longer ones, or loose board shorts. */
  trunks: 'short' | 'long' | 'loose'
  onePiece: boolean
  /** Metres of sleeve on a swim shirt, or 0 without one. */
  sleeve: number
  top: Colour
  topPattern: number
  bottom: Colour
  bottomPattern: number
  accent: Colour
  hat: 'straw' | 'cap' | 'beanie' | undefined
  glasses: boolean
  /** How far to recolour the clothes of someone dressed. */
  tint: number
  /** Dressed for ice: in a coat ashore, or in a dry suit for the water. */
  warm?: 'parka' | 'dry'
}

/** Whether someone keeps out of the water. */
export const staysDry = (m: Member) => m.dressed || m.warm === 'parka'

/** Heads of the downloaded people, and who comes as they were modelled, in clothes. */
const CLOTHED: readonly (readonly [string, Sex])[] = [['m026', 'man'], ['m002', 'man'], ['f022', 'woman'], ['f013', 'woman'], ['m019', 'man']]
const SWIMMERS: readonly (readonly [string, Sex])[] = [
  ['f002', 'woman'], ['m014', 'man'], ['f005', 'woman'], ['m007', 'man'], ['f014', 'woman'], ['m018', 'man'], ['f019', 'woman'], ['m300', 'man'],
  ['f001', 'woman'], ['m014', 'man'], ['f018', 'woman'], ['m006', 'man'], ['f008', 'woman'], ['m024', 'man'], ['f003', 'woman'], ['m012', 'man'],
  ['f006', 'woman'], ['m016', 'man'], ['f012', 'woman'], ['m017', 'man'],
  // Seen again with other hair and clothes.
  ['f013', 'woman'], ['m026', 'man'], ['m002', 'man'], ['m019', 'man'], ['f005', 'woman'], ['m012', 'man'], ['f001', 'woman'],
]

const CLOTHS: readonly Colour[] = [
  [0.02, 0.06, 0.16], [0.5, 0.06, 0.04], [0.015, 0.018, 0.022], [0.02, 0.2, 0.22], [0.62, 0.24, 0.06], [0.36, 0.05, 0.14], [0.05, 0.16, 0.06],
  [0.62, 0.55, 0.42], [0.1, 0.12, 0.16], [0.6, 0.38, 0.05], [0.16, 0.07, 0.24], [0.05, 0.28, 0.45], [0.42, 0.42, 0.44], [0.55, 0.2, 0.2],
]
const ACCENTS: readonly Colour[] = [[0.75, 0.72, 0.64], [0.02, 0.05, 0.12], [0.7, 0.45, 0.1], [0.08, 0.35, 0.36], [0.7, 0.2, 0.14]]
/** Heads whose hair reads as black, with dark eyes. */
const DARK = new Set(['f014', 'm007', 'm006', 'm016', 'm300', 'm002', 'f013', 'f022', 'm017'])
/** Heads that look old enough to go grey. */
const GREY = new Set(['m012', 'm018', 'm016', 'm024', 'f018', 'f008', 'f002', 'f006'])
const DYES: readonly (readonly [number, number, number])[] = [[0.045, 0.026, 0.016], [0.02, 0.013, 0.01], [0.12, 0.06, 0.03], [0.3, 0.19, 0.09], [0.2, 0.075, 0.03], [0.24, 0.23, 0.22]]

const COMMON: Record<string, number> = { usual: 3, slim: 3, strong: 2, soft: 3, full: 2 }
const figure = (chance: Chance, id = chance.weigh(COMMON)): Figure => FIGURES.find((f) => f.id === id)!
/** Part of the weight of a heavy build is in the shape that the crowd's bodies turn into. */
function worn({ girth, full }: Figure, sex: Sex): Member['girth'] {
  const share = full > 0.2 ? 0.45 : 1
  const g = girth[sex]
  return { upper: 1 + (g.upper - 1) * share, waist: 1 + (g.waist - 1) * share, legs: 1 + (g.legs - 1) * share, neck: 1 + (g.neck - 1) * share }
}

/** The same people for the same seed. */
export function createCast(seed: number, count = 32): Member[] {
  const chance = new Chance(seed ^ 0x51ed27)
  const looks = new Chance(seed ^ 0x2c9a41)
  const bodies = new Chance(seed ^ 0x1b873d)
  const shuffled = <T>(list: readonly T[]) => {
    const out = [...list]
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(chance.next() * (i + 1))
      ;[out[i], out[j]] = [out[j]!, out[i]!]
    }
    return out
  }
  const swimmers = SWIMMERS.slice(0, count - CLOTHED.length)
  const first = shuffled(swimmers.slice(0, 20))
  const again = shuffled(swimmers.slice(20))
  const people = [CLOTHED[0]!, ...shuffled([...CLOTHED.slice(1), ...first]), ...again]
  let cloths: Colour[] = []
  const cloth = () => {
    if (!cloths.length) cloths = shuffled(CLOTHS)
    return cloths.pop()!
  }
  const seen = new Set<string>()
  return people.map(([head, sex], i) => {
    const guard = i === 0
    const dressed = CLOTHED.some(([h]) => h === head) && !seen.has(head)
    const twin = seen.has(head) || (!dressed && CLOTHED.some(([h]) => h === head))
    seen.add(head)
    const man = sex === 'man'
    chance.next()
    const top = cloth()
    const matching = chance.next() < 0.6
    const light = DARK.has(head)
    const age = dressed || guard ? 0.2 * looks.next() : GREY.has(head) ? looks.between(0.25, 1) : looks.next() * 0.35
    const build = figure(bodies, guard ? 'strong' : undefined)
    const full = dressed || guard ? 0 : Math.min(1, Math.max(-0.3, build.full + bodies.between(-0.12, 0.12) + 0.15 * age))
    const grey = age > 0.5
    const patterns = { 0: 5, 1: 1, 2: 1, 3: 1, 4: 1 }
    const onePiece = !man && looks.next() < 0.5
    const topPattern = Number(looks.weigh(patterns))
    return {
      id: `p${i}`,
      head,
      sex,
      height: (man ? chance.between(1.66, 1.93) : chance.between(1.55, 1.81)),
      dressed,
      guard,
      chair: !guard && chance.next() < (dressed ? 0.5 : 0.1),
      snorkel: !dressed && chance.next() < 0.34,
      girth: dressed
        ? { upper: chance.between(0.97, 1.05), waist: chance.between(0.97, 1.08), legs: 1, neck: 1 }
        : worn(build, sex),
      full,
      age,
      iris: light ? 0 : looks.next() ** 1.5,
      softness: dressed ? 0 : Math.min(1, 0.15 + build.soft * 0.8 + chance.between(0, 0.3)),
      hair: grey ? [0.27, 0.265, 0.26, 0.55 + 0.4 * age] : twin ? [...chance.pick(DYES), 0.85] : [...chance.pick(light ? DYES.slice(0, 2) : DYES), chance.next() < 0.3 ? 0.6 : 0],
      trunks: man ? chance.weigh({ loose: 6, long: 2, short: 1.5 }) : 'short',
      onePiece,
      sleeve: looks.next() < (guard ? 0 : man ? 0.3 : 0.16) ? looks.pick([0.17, 0.2, 0.47]) : 0,
      top,
      topPattern,
      bottom: man || !(matching || onePiece) ? cloth() : top,
      bottomPattern: onePiece ? topPattern : Number(chance.weigh({ 0: 4, 1: 1, 2: man ? 3 : 1, 3: 1, 4: 1 })),
      accent: chance.pick(ACCENTS),
      hat: guard ? 'cap' : chance.next() < 0.3 ? (man && chance.next() < 0.7 ? 'cap' : 'straw') : undefined,
      glasses: guard || twin || chance.next() < 0.3,
      tint: dressed && man && !guard ? chance.pick([0, 0.9]) : 0,
    }
  })
}
