import type { Settings } from './settings'

export type Units = Settings['units']

const FOOT = 0.3048

export function lengthIn(metres: number, units: Units, digits = metres < 10 ? 1 : 0): string {
  if (units === 'metric') return `${metres.toFixed(digits)} m`
  const feet = metres / FOOT
  return `${feet.toFixed(feet < 10 ? digits : 0)} ft`
}

/** Distances over the ground, where small steps do not matter. */
export function distanceIn(metres: number, units: Units): string {
  if (units === 'metric') return metres < 1000 ? `${Math.round(metres)} m` : `${(metres / 1000).toFixed(1)} km`
  const miles = metres / 1609.34
  return miles < 0.2 ? `${Math.round(metres / FOOT / 10) * 10} ft` : `${miles.toFixed(1)} mi`
}

export function weightIn(kilograms: number, units: Units): string {
  const n = units === 'metric' ? kilograms : kilograms * 2.20462
  const [value, unit] = units === 'metric'
    ? n < 1 ? [n * 1000, 'g'] : n < 2000 ? [n, 'kg'] : [n / 1000, 't']
    : n < 1 ? [n * 16, 'oz'] : n < 4000 ? [n, 'lb'] : [n / 2000, 'tons']
  const round = value < 10 ? Math.round(value * 10) / 10 : value < 100 ? Math.round(value) : Math.round(value / 10) * 10
  return `${round} ${unit}`
}

export function speedIn(metresPerSecond: number, units: Units): string {
  return units === 'metric' ? `${(metresPerSecond * 3.6).toFixed(1)} km/h` : `${(metresPerSecond * 2.23694).toFixed(1)} mph`
}

export function warmthIn(celsius: number, units: Units): string {
  return units === 'metric' ? `${Math.round(celsius)} °C` : `${Math.round(celsius * 1.8 + 32)} °F`
}
