import { decodeHeights, HeightGrid, unpack, type Area, type Entry, type Region, type SiteInfo } from '../site/site'
import { isScene } from '../site/coast/scenes'
import { surveyScene } from '../site/coast/maker'
import type { Terrain } from '../sim/types'
import { el } from './dom'
import type { Units } from './units'
import { icy } from '../site/sealife'

const CONTOURS = [2, 5, 10, 20, 30]

type Rgb = [number, number, number]
/** Flat tints between the contours, shallow to deep, as charts are printed. */
const WATERS: readonly Rgb[] = [[176, 222, 216], [140, 203, 207], [99, 176, 193], [60, 139, 167], [33, 99, 132], [17, 66, 98]]
const LAND: Rgb = [226, 207, 161]
const SNOW: Rgb = [232, 238, 241]
const INK = '#07222d'

/** As much of a place as a chart needs, which loads long before the place itself. */
export interface Survey {
  info: SiteInfo
  terrain: Pick<Terrain, 'heightAt'>
}

const surveys = new Map<string, Promise<Survey>>()

export function survey(id: string, report?: (share: number, text: string) => void): Promise<Survey> {
  if (isScene(id)) return surveyScene(id, report)
  let coming = surveys.get(id)
  if (!coming) {
    const root = `${import.meta.env.BASE_URL}sites/${id}`
    const get = async (name: string) => {
      const response = await fetch(`${root}/${name}`)
      if (!response.ok) throw new Error(`Could not load ${name} (${response.status})`)
      return response
    }
    coming = Promise.all([get('site.json').then((r) => r.json() as Promise<SiteInfo>), get('height.dat').then((r) => r.arrayBuffer()).then(unpack)])
      .then(([info, heights]) => ({ info, terrain: new HeightGrid(info.grid, decodeHeights(heights, info.grid)) }))
    coming.catch(() => surveys.delete(id))
    surveys.set(id, coming)
  }
  return coming
}

const random = (i: number, j: number) => {
  const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5
  return v - Math.floor(v)
}

/** A depth chart drawn from the survey: tinted water, contours, and depths written where there is room. */
export function drawChart({ info, terrain }: Survey, area: Area, across: number, options: { soundings?: Units; waters?: readonly Region[]; letter?: number } = {}): HTMLCanvasElement {
  const { west, east, north, south } = area
  const step = (east - west) / across
  const width = across
  const height = Math.round((south - north) / step)
  const canvas = el('canvas', { width, height })
  canvas.setAttribute('aria-hidden', 'true')
  const context = canvas.getContext('2d')!
  const image = context.createImageData(width, height)
  const heights = new Float32Array((width + 1) * (height + 1))
  for (let j = 0; j <= height; j++) for (let i = 0; i <= width; i++) heights[j * (width + 1) + i] = terrain.heightAt(west + i * step, north + j * step)
  const band = (h: number) => {
    if (h > 0) return -1
    let n = 0
    while (n < CONTOURS.length && -h > CONTOURS[n]!) n++
    return n
  }
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const a = j * (width + 1) + i
      const h = heights[a]!, right = heights[a + 1]!, below = heights[a + width + 1]!
      const at = band(h)
      const line = at !== band(right) || at !== band(below)
      const shore = line && (h > 0 || right > 0 || below > 0)
      const light = Math.max(-1, Math.min(1, ((h - right + h - below) * (h > 0 ? 0.24 : 0.07)) / step))
      const base = h > 0 ? (icy(info) ? SNOW : LAND) : WATERS[at]!
      const o = (j * width + i) * 4
      for (let c = 0; c < 3; c++) image.data[o + c] = base[c]! * (1 - (h > 0 ? 0.3 : 0.16) * light) * (shore ? 0.35 : line ? 0.82 : 1)
      image.data[o + 3] = 255
    }
  }
  context.putImageData(image, 0, 0)

  // `letter` is the size of ordinary text in pixels of the chart.
  const u = (options.letter ?? across * 0.017) / 17
  const label = (text: string, x: number, y: number, colour: string, halo: string) => {
    context.lineWidth = 4 * u
    context.lineJoin = 'round'
    context.strokeStyle = halo
    context.strokeText(text, x, y)
    context.fillStyle = colour
    context.fillText(text, x, y)
  }
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  const taken: [number, number, number][] = []
  for (const region of options.waters ?? []) {
    const x = (region.x - west) / step, top = (region.z - north) / step
    if (x < 0 || top < 0 || x > width || top > height) continue
    context.font = `italic ${23 * u}px ${getComputedStyle(document.documentElement).getPropertyValue('--water-type')}`
    const half = context.measureText(region.name).width / 2
    const depth = -terrain.heightAt(region.x, region.z)
    const dark = depth < 10
    const inside = Math.min(width - half - 10 * u, Math.max(half + 10 * u, x))
    // Names that would lie on one another move apart, or are left out on a small chart.
    const clashes = (at: number) => taken.some(([a, b]) => Math.abs(a - inside) < half + 12 * u && Math.abs(b - at) < 22 * u)
    const level = [0, 1, -1, 2, -2].map((n) => top + n * 24 * u).find((at) => !clashes(at))
    if (level === undefined) continue
    label(region.name, inside, level, dark ? INK : '#f2f8f4', dark ? 'rgb(214 238 232 / 0.85)' : 'rgb(8 44 66 / 0.85)')
    for (let d = -half; d <= half; d += 24 * u) taken.push([inside + d, level, 30 * u])
  }
  if (options.soundings) {
    const feet = options.soundings === 'imperial'
    const gap = 46 * u
    context.font = `${15 * u}px "Avenir Next", "Segoe UI", system-ui, sans-serif`
    for (let j = 0; j * gap < height; j++) {
      for (let i = 0; i * gap < width; i++) {
        const x = (i + 0.2 + 0.6 * random(i, j)) * gap, y = (j + 0.2 + 0.6 * random(j, i + 9)) * gap
        if (x < 14 * u || y < 14 * u || x > width - 14 * u || y > height - 14 * u) continue
        const depth = -terrain.heightAt(west + x * step, north + y * step)
        if (depth < 0.8 || taken.some(([a, b, r]) => Math.hypot(a - x, b - y) < r)) continue
        context.fillStyle = depth > 10 ? 'rgb(226 242 240 / 0.78)' : 'rgb(7 34 45 / 0.72)'
        context.fillText(String(Math.round(feet ? depth / 0.3048 : depth)), x, y)
      }
    }
  }
  return canvas
}

/** Where a place lies on a chart, in percent. */
export function onChart(area: Area, x: number, z: number): { left: number; top: number } {
  return { left: ((x - area.west) / (area.east - area.west)) * 100, top: ((z - area.north) / (area.south - area.north)) * 100 }
}

export function put(node: HTMLElement | SVGElement, area: Area, x: number, z: number): void {
  const { left, top } = onChart(area, x, z)
  node.style.left = `${left}%`
  node.style.top = `${top}%`
}

/** A framed sheet with the chart on it. The frame is the black and white scale that real charts have. */
export function sheet(chart: HTMLCanvasElement, ...marks: HTMLElement[]): HTMLDivElement {
  const face = el('div', { className: 'sheet-face' }, chart, ...marks)
  const root = el('div', { className: 'sheet' }, face)
  root.style.setProperty('--ratio', String(chart.width / chart.height))
  return root
}

/** The chart of a place with a button on each place to walk in. */
export function entryChart(place: Survey, chosen: string, choose: (id: string) => void): HTMLDivElement {
  const { info } = place
  const buttons = new Map<string, HTMLButtonElement>()
  const mark = (entry: Entry) => {
    const button = el('button', { type: 'button', className: entry.labelLeft ? 'entry left' : 'entry' }, entry.name)
    const select = () => {
      for (const [id, b] of buttons) b.setAttribute('aria-pressed', String(id === entry.id))
      choose(entry.id)
    }
    button.onclick = select
    button.setAttribute('aria-pressed', String(entry.id === chosen))
    button.dataset.item = ''
    put(button, info.chart, entry.x, entry.z)
    buttons.set(entry.id, button)
    return button
  }
  return sheet(drawChart(place, info.chart, 900), ...info.entries.map(mark))
}
