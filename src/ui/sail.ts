import { el } from './dom'
import { speedIn, type Units } from './units'

export interface SailReading {
  /** Metres per second. */
  speed: number
  /** Only where there is a sail. */
  wind?: {
    /** Radians from the bow that it comes from, positive from the right, and metres per second. */
    from: number
    speed: number
    name: string
    /** Radians of the boom from the middle line, positive to the left, and whether the sail draws. */
    boom: number
    draws: boolean
  } | undefined
  anchored: boolean
}

const SVG = 'http://www.w3.org/2000/svg'
const DEGREES = 180 / Math.PI
/** Degrees each side of the wind in which no sail can draw. */
const DEAD = 38

function shape(parent: Element, d: string, name: string): SVGPathElement {
  const path = document.createElementNS(SVG, 'path')
  path.setAttribute('d', d)
  path.setAttribute('class', name)
  parent.append(path)
  return path
}

/** The speed of a small craft and, under sail, the wind round it as seen from above with the bow up. */
export class SailDial {
  readonly root = el('div', { className: 'sail-dial', hidden: true })
  private readonly dial = document.createElementNS(SVG, 'svg')
  private readonly wind: SVGGElement
  private readonly boom: SVGPathElement
  private readonly words = el('span')
  private readonly pace = el('strong')
  private readonly breeze = el('span')

  constructor() {
    this.dial.setAttribute('viewBox', '-50 -50 100 100')
    this.dial.setAttribute('aria-hidden', 'true')
    this.wind = document.createElementNS(SVG, 'g')
    const x = 44 * Math.sin(DEAD / DEGREES), y = -44 * Math.cos(DEAD / DEGREES)
    shape(this.wind, `M0,0 L${-x},${y} A44,44 0 0 1 ${x},${y} Z`, 'dead')
    shape(this.wind, 'M0,-27 L-6,-44 L0,-40 L6,-44 Z', 'arrow')
    const ring = document.createElementNS(SVG, 'circle')
    ring.setAttribute('r', '44')
    this.dial.append(ring, this.wind)
    shape(this.dial, 'M0,-24 C9,-12 10,6 7,19 L-7,19 C-10,6 -9,-12 0,-24 Z', 'hull')
    this.boom = shape(this.dial, 'M0,-9 L0,20', 'boom')
    this.root.append(this.dial, el('p', {}, this.pace, this.words, this.breeze))
  }

  show(r: SailReading | undefined, units: Units): void {
    this.root.hidden = !r
    if (!r) return
    const say = (node: HTMLElement, text: string) => node.textContent !== text && (node.textContent = text)
    say(this.pace, r.anchored ? 'At anchor' : speedIn(r.speed, units))
    this.dial.style.display = r.wind ? '' : 'none'
    say(this.words, r.wind?.name ?? '')
    say(this.breeze, r.wind ? `Wind ${speedIn(r.wind.speed, units)}` : '')
    if (!r.wind) return
    this.wind.style.transform = `rotate(${r.wind.from * DEGREES}deg)`
    this.boom.style.transform = `rotate(${r.wind.boom * DEGREES}deg)`
    this.boom.classList.toggle('slack', !r.wind.draws)
  }
}
