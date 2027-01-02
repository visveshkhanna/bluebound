import { frightening } from '../life/calm'
import { Vector3, type PerspectiveCamera } from 'three/webgpu'
import type { Region } from '../site/site'
import { el } from './dom'

export interface Spot {
  x: number
  y: number
  z: number
}

/** Something that moves about and is worth finding. */
export interface Sight {
  name: string
  /** Its page in the notebook, when that has another name. */
  species?: string
  about?: string
  /** Metres away from which it fills the view. */
  size?: number
  where(): Spot
  /** Where to join it, when that is not simply beside it. */
  land?(): Spot
}

interface AtlasActions {
  calm?(): boolean
  groundAt(x: number, z: number): number
  /** Height of still water. */
  level(): number
  /** Whether a spot on the water is part of the place. */
  inside(x: number, z: number): boolean
  /** Flies the drone to where a spot can be seen. */
  fly(at: Spot, far: number): void
  /** Puts the swimmer there. */
  swim(at: Spot): void
}

interface Mark {
  tag: HTMLButtonElement
  where(): Spot
  /** Metres from the camera past which it is left out. */
  reach: number
  /** Where its name may go, in its own heights down from the place, best first. */
  shifts: readonly number[]
}

const SIDES = 56
const SHIFTS = [0, 1, -1, 2, -2, 3, -3]
/** Most a press may move, in pixels, and still count as a click and not a drag. */
const STILL = 5
const p = new Vector3()

/** Names and outlines laid over the drone's view, and a card about whatever was picked. */
export class Atlas {
  readonly root = el('div', { className: 'atlas', hidden: true })
  private readonly canvas = el('canvas')
  private readonly pen = this.canvas.getContext('2d')!
  private readonly card = el('section', { className: 'atlas-card', hidden: true })
  private readonly marks: Mark[] = []
  private readonly sights: Sight[] = []
  private readonly pin = el('span', { className: 'atlas-pin', hidden: true })
  private pinned: Spot | undefined
  private chosen: Region | undefined
  private press: { x: number; y: number } | undefined

  constructor(
    surface: HTMLElement,
    private readonly regions: readonly Region[],
    private readonly actions: AtlasActions,
  ) {
    this.card.setAttribute('aria-live', 'polite')
    for (const region of regions) {
      const at = { x: region.x, y: 0, z: region.z }
      const tag = this.tag(region.name, 'atlas-region', () => this.pickRegion(region))
      this.marks.push({ tag, where: () => ((at.y = actions.level()), at), reach: Infinity, shifts: SHIFTS })
    }
    this.root.append(this.canvas, ...this.marks.map((m) => m.tag), this.pin, this.card)

    surface.addEventListener('pointerdown', (e) => (this.press = { x: e.clientX, y: e.clientY }))
    surface.addEventListener('pointerup', (e) => {
      const from = this.press
      this.press = undefined
      if (this.root.hidden || !from || Math.hypot(e.clientX - from.x, e.clientY - from.y) > STILL) return
      this.pickPoint((e.clientX / window.innerWidth) * 2 - 1, 1 - (e.clientY / window.innerHeight) * 2)
    })
  }

  add(sight: Sight): void {
    const tag = this.tag(sight.name, 'atlas-sight', () => this.pickSight(sight))
    this.sights.push(sight)
    this.marks.push({ tag, where: () => sight.where(), reach: sight.land ? Infinity : 320, shifts: sight.land ? SHIFTS : [0] })
    this.pin.before(tag)
  }

  private camera: PerspectiveCamera | undefined

  show(on: boolean): void {
    this.root.hidden = !on
    if (!on) this.close()
  }

  update(camera: PerspectiveCamera): void {
    this.camera = camera
    const { canvas, pen, root } = this
    const w = window.innerWidth
    const h = window.innerHeight
    const sharp = Math.min(2, window.devicePixelRatio)
    if (canvas.width !== Math.round(w * sharp) || canvas.height !== Math.round(h * sharp)) {
      canvas.width = Math.round(w * sharp)
      canvas.height = Math.round(h * sharp)
    }
    pen.setTransform(sharp, 0, 0, sharp, 0, 0)
    pen.clearRect(0, 0, w, h)
    if (root.hidden) return
    if (camera.position.y > 1) for (const region of this.regions) this.outline(region, camera, w, h)

    const taken: { x: number; y: number; w: number }[] = []
    for (const { tag, where, reach, shifts } of this.marks) {
      const at = where()
      const away = Math.hypot(at.x - camera.position.x, at.y - camera.position.y, at.z - camera.position.z)
      const seen = away < reach && this.project(at, camera, w, h)
      const tall = tag.offsetHeight + 1
      const shift = seen ? shifts.find((d) => !taken.some((o) => Math.abs(o.x - p.x) < (o.w + tag.offsetWidth) / 2 + 4 && Math.abs(o.y - p.y - d * tall) < tall)) : undefined
      // Kept in the layout while hidden, so that its width is known when it comes back.
      tag.style.visibility = shift === undefined ? 'hidden' : ''
      if (shift === undefined) continue
      p.y += shift * tall
      taken.push({ x: p.x, y: p.y, w: tag.offsetWidth })
      tag.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -50%)`
    }
    this.pin.hidden = !this.pinned || !this.project(this.pinned, camera, w, h)
    if (!this.pin.hidden) this.pin.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -50%)`
  }

  /** Leaves the place on screen in `p`. False when it is out of view. */
  private project(at: Spot, camera: PerspectiveCamera, w: number, h: number): boolean {
    p.set(at.x, at.y, at.z).applyMatrix4(camera.matrixWorldInverse)
    if (p.z > -0.5) return false
    p.applyMatrix4(camera.projectionMatrix)
    p.set((p.x * 0.5 + 0.5) * w, (0.5 - p.y * 0.5) * h, 0)
    return p.x > -40 && p.y > -20 && p.x < w + 40 && p.y < h + 20
  }

  private outline(region: Region, camera: PerspectiveCamera, w: number, h: number): void {
    const { pen } = this
    const path = new Path2D()
    for (let i = 0; i < SIDES; i++) {
      const a = (i / SIDES) * 2 * Math.PI
      const x = region.x + region.radius * Math.cos(a)
      const z = region.z + region.radius * Math.sin(a)
      p.set(x, 0, z).applyMatrix4(camera.matrixWorldInverse)
      if (p.z > -0.5) return
      p.applyMatrix4(camera.projectionMatrix)
      path.lineTo((p.x * 0.5 + 0.5) * w, (0.5 - p.y * 0.5) * h)
    }
    path.closePath()
    const chosen = region === this.chosen
    pen.fillStyle = chosen ? 'rgb(236 217 174 / 0.2)' : 'rgb(150 214 205 / 0.08)'
    pen.strokeStyle = chosen ? 'rgb(236 217 174)' : 'rgb(238 246 242 / 0.6)'
    pen.lineWidth = chosen ? 2 : 1.25
    pen.fill(path)
    pen.stroke(path)
  }

  private tag(name: string, className: string, pick: () => void): HTMLButtonElement {
    const button = el('button', { type: 'button', className }, name)
    button.addEventListener('click', () => {
      button.blur()
      pick()
    })
    return button
  }

  private pickRegion(region: Region): void {
    this.chosen = region
    this.pinned = undefined
    const counts = new Map<string, number>()
    for (const sight of this.sights) {
      const { x, z } = sight.where()
      if (Math.hypot(x - region.x, z - region.z) < region.radius) counts.set(sight.name, (counts.get(sight.name) ?? 0) + 1)
    }
    const here = [...counts].map(([name, n]) => (n > 1 ? `${name} ×${n}` : name))
    const calm = this.actions.calm?.()
    this.fill(region.name, calm && frightening(region.about) ? '' : region.about, [
      ['Depth', this.depth(region)],
      ['Lives here', region.life.filter(a => !calm || !frightening(a)).join(', ')],
      ...(here.length ? ([['Here now', here.join(', ')]] as [string, string][]) : []),
    ], { x: region.x, y: this.actions.level(), z: region.z }, region.radius)
  }

  private pickSight(sight: Sight): void {
    this.chosen = this.pinned = undefined
    const down = this.actions.level() - sight.where().y
    this.fill(sight.name, sight.about ?? '', down > 0.2 ? [['Depth', `${down.toFixed(1)} m down`]] : [], sight, sight.size ?? 3)
  }

  private pickPoint(u: number, v: number): void {
    const { camera } = this
    if (!camera) return
    const from = camera.position
    p.set(u, v, 0.5).unproject(camera).sub(from).normalize()
    // Walks along the line of sight to the water or the ground, whichever comes first.
    const level = this.actions.level()
    let t = 0
    for (let i = 0; i < 400; i++) {
      const y = from.y + p.y * t
      const top = Math.max(level, this.actions.groundAt(from.x + p.x * t, from.z + p.z * t))
      if (y <= top + 0.05) break
      t += Math.max(0.2, (y - top) * 0.4)
      if (t > 4000) return this.close()
    }
    const at = { x: from.x + p.x * t, y: level, z: from.z + p.z * t }
    const ground = this.actions.groundAt(at.x, at.z) - level
    if (from.y < level + 0.5 || ground > 4) return this.close()
    this.chosen = undefined
    this.pinned = at
    const out = ground < 0 && !this.actions.inside(at.x, at.z)
    this.fill(out ? 'Open sea' : ground < 0 ? 'This spot' : 'On the sand', out ? 'Too far out. You start at the nearest place where you can swim.' : '', ground < 0 ? [['Depth', `${(-ground).toFixed(1)} m`]] : [], at, 20)
  }

  private depth({ x, z, radius }: Region): string {
    const all: number[] = []
    for (let i = 0; i < 60; i++) {
      const r = radius * 0.9 * Math.sqrt(i / 60)
      const d = this.actions.level() - this.actions.groundAt(x + r * Math.cos(i * 2.4), z + r * Math.sin(i * 2.4))
      if (d > 0) all.push(d)
    }
    all.sort((a, b) => a - b)
    const at = (share: number) => (all[Math.floor(share * (all.length - 1))] ?? 0).toFixed(1)
    return `${at(0.1)} to ${at(0.9)} m`
  }

  private fill(name: string, about: string, facts: [string, string][], target: Spot | Sight, far: number): void {
    const where = () => ('where' in target ? target.where() : target)
    const swim = el('button', { type: 'button', className: 'primary' }, 'Swim here')
    swim.addEventListener('click', () => this.actions.swim(('land' in target && target.land?.()) || where()))
    const fly = el('button', { type: 'button' }, 'Fly closer')
    fly.addEventListener('click', () => {
      fly.blur()
      this.actions.fly(where(), far)
    })
    const close = el('button', { type: 'button', className: 'quiet' }, 'Close')
    close.addEventListener('click', () => this.close())
    const list = el('dl')
    for (const [term, text] of facts) list.append(el('dt', {}, term), el('dd', {}, text))
    this.card.replaceChildren(el('h2', {}, name), ...(about ? [el('p', {}, about)] : []), list, el('div', { className: 'actions' }, swim, fly, close))
    this.card.hidden = false
  }

  private close(): void {
    this.card.hidden = true
    this.chosen = this.pinned = undefined
  }
}
