import type { Entry, Site } from '../site/site'
import { el } from './dom'

/** Dots across the chart. */
const DOTS = 560
const CONTOURS = [2, 5, 10, 20, 30]

type Rgb = [number, number, number]
const SHALLOW: Rgb = [150, 214, 205]
const DEEP: Rgb = [14, 62, 92]
const LAND: Rgb = [214, 196, 154]

/** A depth chart drawn from the survey, with a radio button on each place to enter. */
export function createChart(site: Site, selected: string, onChange: (id: string) => void): HTMLFieldSetElement {
  const { terrain, info } = site
  const { west, east, north, south } = info.chart
  const step = (east - west) / DOTS
  const width = DOTS
  const height = Math.round((south - north) / step)
  const canvas = el('canvas', { width, height })
  canvas.setAttribute('aria-hidden', 'true')
  canvas.style.aspectRatio = `${width} / ${height}`
  const context = canvas.getContext('2d')!
  const image = context.createImageData(width, height)
  const at = (i: number, j: number) => terrain.heightAt(west + i * step, north + j * step)
  const band = (h: number) => (h > 0 ? -1 : CONTOURS.filter((c) => -h > c).length)
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const h = at(i, j)
      const right = at(i + 1, j)
      const below = at(i, j + 1)
      const line = band(h) !== band(right) || band(h) !== band(below)
      const light = Math.max(-1, Math.min(1, ((h - right + h - below) * (h > 0 ? 0.24 : 0.1)) / step))
      const t = Math.min(1, Math.sqrt(Math.max(0, -h) / 32))
      for (let c = 0; c < 3; c++) {
        const base = h > 0 ? LAND[c]! : SHALLOW[c]! + (DEEP[c]! - SHALLOW[c]!) * t
        image.data[(j * width + i) * 4 + c] = base * (1 - 0.3 * light) * (line ? (h > 0 ? 0.55 : 0.8) : 1)
      }
      image.data[(j * width + i) * 4 + 3] = 255
    }
  }
  context.putImageData(image, 0, 0)

  const marker = (entry: Entry) => {
    const input = el('input', { type: 'radio', name: 'entry', value: entry.id, checked: entry.id === selected })
    input.addEventListener('change', () => input.checked && onChange(entry.id))
    const label = el('label', { className: 'mark' }, input, el('span', {}, entry.name))
    label.style.left = `${((entry.x - west) / (east - west)) * 100}%`
    label.style.top = `${((entry.z - north) / (south - north)) * 100}%`
    if (entry.labelLeft) {
      label.style.flexDirection = 'row-reverse'
      label.style.transform = 'translateX(calc(1.5rem - 100%))'
    }
    return label
  }
  return el(
    'fieldset',
    { className: 'chart' },
    el('legend', {}, 'Where to walk in'),
    el('div', { className: 'sheet' }, canvas, ...info.entries.map(marker)),
  )
}
