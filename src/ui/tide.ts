const SVG = 'http://www.w3.org/2000/svg'

/** Room between each depth line and the one before, in shares of the window's width. */
const GAPS = [0, 0.03, 0.04, 0.056] as const

/** Like the lines of a shelving bottom: closer where it is steep, wider where it is flat, and never crossing. */
function edge(y: number, line: number): number {
  let x = 0.016 * (Math.sin(y * 4.4) + 0.42 * Math.sin(y * 9.8 + 1.3) + 0.14 * Math.sin(y * 23))
  for (let i = 1; i <= line; i++) {
    const steep = 0.55 * Math.sin(y * 4.6 + i * 0.75) + 0.24 * Math.sin(y * 10.7 + i * 1.7) + 0.08 * Math.sin(y * 21 + i * 2.6)
    x += GAPS[i]! * (1 + steep)
  }
  return x
}

/**
 * Dark water with depth contours for an edge. It comes in over the picture behind a screen, as far as
 * the screen needs, and goes out again for play.
 */
export class Tide {
  readonly root = document.createElement('div')
  private timer = 0

  constructor() {
    const { root } = this
    root.className = 'tide'
    root.setAttribute('aria-hidden', 'true')
    for (let i = GAPS.length - 1; i >= 0; i--) {
      const points = Array.from({ length: 49 }, (_, n) => {
        const y = -0.02 + (n / 48) * 1.04
        return `${edge(y, i).toFixed(4)},${y.toFixed(4)}`
      })
      // Each is a layer of its own, so that the graphics card can slide it without drawing it again.
      const band = document.createElementNS(SVG, 'svg')
      band.setAttribute('class', `band band-${i}`)
      band.setAttribute('viewBox', '-1.2 0 1.4 1')
      band.setAttribute('preserveAspectRatio', 'none')
      const path = document.createElementNS(SVG, 'path')
      path.setAttribute('d', `M-1.6,-0.02 L${points.join(' ')} L-1.6,1.02 Z`)
      band.append(path)
      root.append(band)
    }
    this.reach(0)
  }

  /** `share` of the window's width, 0 for none. */
  reach(share: number): void {
    const { root } = this
    clearTimeout(this.timer)
    root.style.setProperty('--reach', String(share || -0.25))
    if (share) root.style.visibility = ''
    else this.timer = window.setTimeout(() => (root.style.visibility = 'hidden'), 900)
  }
}
