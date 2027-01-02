import { months } from '../site/seasons'
import type { Day } from '../sim/day'
import { skies, skyName, type Weather } from '../view/weather'
import { el } from './dom'
import { TideTable } from './tidetable'
import type { Tide } from '../sim/tide'
import type { Units } from './units'

export interface Calendar { read(): number; change(month: number): void }

const presets = [['Morning', 6.5], ['Midday', 12], ['Evening', 16.25], ['Night', 19.5]] as const

const minuteOfDay = (hour: number) => Math.floor(hour * 60 + 1e-8) % 1440

export function clockFace(hour: number): string {
  const minutes = minuteOfDay(hour)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`
}

export class DaylightControls {
  readonly root = el('div', { className: 'daylight' })
  private readonly slider = el('input', { type: 'range', min: '0', max: '1439', step: '1' })
  private readonly time = el('output')
  private readonly speed = el('select')
  private readonly sky = el('select')
  private readonly table: TideTable | undefined
  private shown = -1

  constructor(private readonly read: () => Day, private readonly weather: Weather, private readonly calendar?: Calendar, private readonly sea?: { tide: Tide | undefined; units(): Units }, cold = false) {
    const { slider, time, speed } = this
    this.table = sea && new TideTable(sea.units)
    const set = (hour: number) => {
      read().hour = hour
      this.refresh()
    }
    slider.oninput = () => set(slider.valueAsNumber / 60)
    const buttons = presets.map(([label, hour]) => {
      const b = el('button', { type: 'button' }, label)
      b.onclick = () => {
        set(hour)
        b.blur()
      }
      return b
    })
    for (const [label, value] of [['Hold', 0], ['Real time', 1], ['1 hour / minute', 60], ['1 day / 4 min', 360]] as const) {
      speed.append(el('option', { value: String(value) }, label))
    }
    speed.onchange = () => {
      read().speed = Number(speed.value)
      speed.blur()
    }
    for (const sky of skies) this.sky.append(el('option', { value: sky }, skyName(sky, cold)))
    this.sky.onchange = () => {
      weather.choice = skies[this.sky.selectedIndex]!
      this.sky.blur()
    }
    this.root.append(
      el('label', { className: 'row' }, el('span', {}, 'Time of day'), slider, time),
      el('div', { className: 'presets' }, ...buttons),
      ...(this.table ? [this.table.root] : []),
      el('label', { className: 'row' }, el('span', {}, 'Clock'), speed),
      el('label', { className: 'row' }, el('span', {}, 'Weather'), this.sky),
    )
    if (calendar) {
      months.forEach((label, i) => this.month.append(el('option', { value: String(i) }, label)))
      this.month.onchange = () => calendar.change(this.month.selectedIndex)
      this.root.append(el('label', { className: 'row' }, el('span', {}, 'Month'), this.month))
    }
    this.refresh()
  }

  private readonly month = el('select')
  refresh(): void {
    if (this.calendar) this.month.selectedIndex = this.calendar.read()
    if (this.sky.value !== this.weather.choice) this.sky.value = this.weather.choice
    const { hour, speed } = this.read()
    this.table?.show(this.sea!.tide, this.read())
    const minutes = minuteOfDay(hour)
    if (this.shown !== minutes) {
      this.shown = minutes
      this.slider.valueAsNumber = minutes
      this.time.value = clockFace(hour)
      this.slider.setAttribute('aria-valuetext', this.time.value)
    }
    if (this.speed.value !== String(speed)) this.speed.value = String(speed)
  }
}
