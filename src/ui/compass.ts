import { el } from './dom'
import { distanceIn, type Units } from './units'
import { Fading } from './vitals'

/** Something worth steering by. */
export interface Point {
  name: string
  kind: 'way' | 'water' | 'boat' | 'animal' | 'goal'
  /** Radians clockwise from north. */
  bearing: number
  away: number
  radius?: number
}

const NAMES = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
/** Radians that the strip spans. */
const SPAN = (130 * Math.PI) / 180
const TICK = Math.PI / 36

const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

export function aheadOf(points: readonly Point[], bearing: number): Point | undefined {
  let best: Point | undefined
  let nearest = 0.2
  for (const p of points) {
    const angle = Math.abs(turn(p.bearing - bearing))
    if (p.kind === 'goal') return p
    if (angle < nearest) {
      nearest = angle
      best = p
    }
  }
  return best
}

export function bearingLabel(point: Point, ahead: number, units: Units) {
  const distance = distanceIn(Math.max(0, point.away - (point.radius ?? 0)), units)
  if (point.kind !== 'goal') return point.name + ', ' + distance
  const degrees = Math.round(turn(point.bearing - ahead) * 180 / Math.PI)
  const target = point.name ? point.name + ' · ' + distance : distance
  if (point.away < 1 || Math.abs(degrees) < 4) return target + ' · Ahead'
  const cue = Math.abs(degrees) > 150 ? 'Turn around' : Math.abs(degrees) + '°'
  return degrees < 0 ? '← ' + cue + ' · ' + target : target + ' · ' + cue + ' →'
}

/** A strip of the compass ahead, with names where they lie. It rests while the view does. */
export class Compass {
  readonly root = el('div', { className: 'compass' })
  private readonly fading = new Fading(this.root)
  private readonly canvas = el('canvas')
  private readonly pen = this.canvas.getContext('2d')!
  private readonly label = el('p')
  goal: Point | undefined
  tacks: number[] | undefined
  private yaw = 0
  private moved = 0

  constructor() {
    this.canvas.setAttribute('aria-hidden', 'true')
    this.root.append(this.canvas, this.label)
  }

  /** `yaw` as a swimmer has it: 0 looks north, and positive turns left. */
  update(yaw: number, points: readonly Point[], units: Units, dt: number): void {
    const now = performance.now() / 1000
    this.moved += Math.abs(turn(yaw - this.yaw))
    this.yaw = yaw
    if (this.moved > 0.35) {
      this.moved = 0
      this.fading.show(now, 5)
    }
    this.moved = Math.max(0, this.moved - dt * 0.1)
    this.goal = points.find(p => p.kind === 'goal')
    if (this.goal) this.fading.show(now, 1)
    if (!this.fading.update(now)) return
    const ahead = -yaw
    const best = aheadOf(points, ahead)
    const text = best ? bearingLabel(best, ahead, units) : ''
    if (this.label.textContent !== text) this.label.textContent = text
    this.draw(ahead, points, best)
  }

  private draw(ahead: number, points: readonly Point[], best: Point | undefined): void {
    const { canvas, pen } = this
    const sharp = Math.min(2, window.devicePixelRatio)
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w) return
    if (canvas.width !== Math.round(w * sharp) || canvas.height !== Math.round(h * sharp)) {
      canvas.width = Math.round(w * sharp)
      canvas.height = Math.round(h * sharp)
      const style = getComputedStyle(this.root)
      this.ink = { foam: style.getPropertyValue('--foam'), land: style.getPropertyValue('--land'), breath: style.getPropertyValue('--breath'), dark: style.getPropertyValue('--ink'), font: style.fontFamily }
    }
    const { foam, land, breath, dark, font } = this.ink
    pen.setTransform(sharp, 0, 0, sharp, 0, 0)
    pen.clearRect(0, 0, w, h)
    const at = (bearing: number) => w / 2 + (turn(bearing - ahead) / SPAN) * w
    const fade = (x: number) => Math.min(1, Math.max(0, 1.5 - (Math.abs(x - w / 2) / (w / 2)) * 1.5))
    const line = h * 0.62
    // The black and white scale of a chart's edge, one field for every five degrees.
    for (let n = Math.ceil((ahead - SPAN / 2) / TICK) - 1; n * TICK < ahead + SPAN / 2; n++) {
      const x = w / 2 + ((n * TICK - ahead) / SPAN) * w
      const wide = (TICK / SPAN) * w
      pen.globalAlpha = fade(x + wide / 2)
      pen.fillStyle = dark
      pen.fillRect(x, line, wide, 6)
      if (n & 1) {
        pen.fillStyle = foam
        pen.fillRect(x, line + 1, wide, 4)
      }
    }
    pen.textAlign = 'center'
    pen.textBaseline = 'alphabetic'
    pen.lineJoin = 'round'
    pen.strokeStyle = dark
    pen.lineWidth = 4
    NAMES.forEach((name, i) => {
      const x = at((i * Math.PI) / 4)
      if (x < 0 || x > w) return
      pen.globalAlpha = fade(x)
      pen.font = `${i % 2 ? 500 : 700} ${h * (i % 2 ? 0.26 : 0.36)}px ${font}`
      pen.strokeText(name, x, line - 7)
      pen.fillStyle = foam
      pen.fillText(name, x, line - 7)
    })
    for (const p of points) {
      // Where to go stays at the edge while it lies behind.
      const goal = p.kind === 'goal'
      const x = goal ? Math.min(w - 8, Math.max(8, at(p.bearing))) : at(p.bearing)
      if (x < 4 || x > w - 4) continue
      pen.globalAlpha = goal ? 1 : Math.max(0.35, fade(x))
      pen.fillStyle = goal ? breath : p.kind === 'water' ? foam : land
      pen.beginPath()
      const r = p === best || goal ? 6 : 4.5
      const y = line + 15
      if (p.radius) {
        const width = Math.min(w / 4, Math.max(12, w * Math.atan2(p.radius, p.away) / SPAN))
        const glow = pen.createLinearGradient(x - width, y, x + width, y)
        glow.addColorStop(0, 'transparent')
        glow.addColorStop(0.5, breath)
        glow.addColorStop(1, 'transparent')
        pen.fillStyle = glow
        pen.fillRect(x - width, y - 5, 2 * width, 10)
        continue
      }
      if (p.kind === 'animal' || goal) pen.arc(x, y, r, 0, 7)
      else if (p.kind === 'water') pen.rect(x - 1.5, y - r, 3, r * 2)
      else {
        pen.moveTo(x, y - r)
        pen.lineTo(x + r, y + r * 0.8)
        pen.lineTo(x - r, y + r * 0.8)
        pen.closePath()
      }
      pen.stroke()
      pen.fill()
    }
    pen.globalAlpha = 1
    this.tacks?.forEach((heading, i) => {
      const x = Math.min(w - 7, Math.max(7, at(heading)))
      pen.fillStyle = i ? 'white' : '#ffcd52'
      pen.strokeStyle = dark
      pen.beginPath()
      pen.moveTo(x, h - 13)
      pen.lineTo(x - 6, h - 1)
      pen.lineTo(x + 6, h - 1)
      pen.closePath()
      pen.stroke()
      pen.fill()
    })
  }

  private ink = { foam: '#fff', land: '#fff', breath: '#fff', dark: '#000', font: 'sans-serif' }
}
