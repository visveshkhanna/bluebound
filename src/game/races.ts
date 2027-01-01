import { TICK, type Swimmer } from '../sim/types'
import { swimming } from './records'

export interface Mark { x: number; z: number }
export interface Course {
  id: string
  name: string
  from: string
  marks: Mark[]
  metres: number
}

export const distance = (a: Mark, b: Mark) => Math.hypot(a.x - b.x, a.z - b.z)

function courses(site: string, from: string, start: Mark, turn: Mark, point: string, far: Mark, rough: Mark[], via: Mark[] = []) {
  const route = (id: string, name: string, marks: Mark[]): Course => ({
    id: 'race/' + site + '/' + id, name, from, marks,
    metres: marks.slice(1).reduce((n, m, i) => n + distance(marks[i]!, m), 0),
  })
  const short = { x: start.x + (turn.x - start.x) / 4, z: start.z + (turn.z - start.z) / 4 }
  return [
    route('dash', '50 m warm-up', [start, short, start]),
    route('sprint', '200 m sprint', [start, turn, start]),
    route('point', point + ' and back', [start, ...via, far, ...via.toReversed(), start]),
    route('rough', 'Rough water circuit', [start, ...rough, start]),
  ]
}

export const races: Record<string, Course[]> = {
  'hanauma-bay': courses('hanauma-bay', 'Reef crest', { x: -215, z: -220 }, { x: -215, z: -120 },
    'Witches Brew', { x: -224, z: 45 }, [{ x: -130, z: -100 }, { x: 40, z: 40 }, { x: -193, z: 30 }]),
  'waimea-bay': courses('waimea-bay', 'River mouth', { x: 173, z: 260 }, { x: 73, z: 260 },
    'The Point', { x: -130, z: 70 }, [{ x: 90, z: 412 }, { x: -130, z: 70 }, { x: 110, z: 153 }]),
  'trunk-bay': courses('trunk-bay', 'Turtle grass', { x: -110, z: 196 }, { x: -110, z: 96 },
    'Outer shoulder', { x: -68, z: -104 }, [{ x: -64, z: -98 }, { x: -245, z: -115 }, { x: -390, z: 205 }]),
  'la-jolla': courses('la-jolla', 'The Cove', { x: -592, z: 224 }, { x: -592, z: 124 },
    'Point La Jolla', { x: -715, z: 109 }, [{ x: -730, z: -48 }, { x: -480, z: -210 }, { x: -431, z: 110 }], [{ x: -609, z: 97 }]),
}

/** How a race stands, for the display. */
export interface RaceReading {
  /** Whole seconds until the start, or 0 once under way. */
  countdown: number
  seconds: number
  /** The buoy to make for, as in "Buoy 2 of 3". */
  next: string
  /** Metres to it. */
  away: number
  /** Share of the course that is behind. */
  done: number
  /** Seconds ahead of the best time so far, negative when behind. */
  lead?: number | undefined
}

export class Race {
  readonly splits: number[] = []
  seconds = -3
  next = 1
  private passed = 0
  private last: Mark

  constructor(readonly course: Course, readonly best?: number) {
    this.last = { ...course.marks[0]! }
  }

  tick(s: Swimmer): 'cancel' | 'finish' | 'split' | undefined {
    const { marks } = this.course
    const p = s.position
    if (!swimming(s) || s.activity !== 'swim' || (this.seconds >= 0 && distance(this.last, p) > 0.5)) return 'cancel'
    this.last.x = p.x
    this.last.z = p.z
    this.seconds += TICK
    if (this.seconds < 0) {
      if (distance(p, marks[0]!) > 3) return 'cancel'
      return
    }
    const target = marks[this.next]!
    if (distance(p, target) > 2 || s.mode !== 'surface') return
    this.passed += distance(marks[this.next - 1]!, target)
    this.splits.push(this.seconds)
    return ++this.next === marks.length ? 'finish' : 'split'
  }

  reading(p: Mark): RaceReading {
    const { marks, metres } = this.course
    const to = marks[this.next]!
    const away = distance(p, to)
    const covered = this.passed + Math.max(0, distance(marks[this.next - 1]!, to) - away)
    const last = marks.length - 1
    return {
      countdown: Math.max(0, Math.ceil(-this.seconds)),
      seconds: Math.max(0, this.seconds),
      next: this.next === last ? 'Finish' : `Buoy ${this.next} of ${last - 1}`,
      away,
      done: covered / metres,
      lead: this.best && this.seconds > 0 ? this.best * covered / metres - this.seconds : undefined,
    }
  }
}

/** Minutes, seconds and tenths, as on a stopwatch. */
export function stopwatch(seconds: number): string {
  const tenths = Math.round(seconds * 10)
  return `${Math.floor(tenths / 600)}:${String(Math.floor(tenths / 10) % 60).padStart(2, '0')}.${tenths % 10}`
}
