import { windOf } from '../sim/wind'
import type { SiteInfo } from '../site/site'

export const skies = ['Clear', 'Cloudy', 'Rain', 'Changing'] as const
/** What a sky is called where it snows instead. */
export const skyName = (sky: (typeof skies)[number], cold = false) => (cold && sky === 'Rain' ? 'Snow' : sky)
type Sky = typeof skies[number]
type Coast = Pick<SiteInfo, 'latitude' | 'longitude' | 'id' | 'polar'>

const SECONDS = 8
const clamp = (n: number) => Math.max(0, Math.min(1, n))
const smooth = (n: number) => clamp(n) ** 2 * (3 - 2 * clamp(n))

/** A moving cloud bank with a narrower, wetter core. Times are seconds of play. */
export function fronts(site: Coast, month: number) {
  const { latitude, longitude } = site
  const winter = Math.cos((month - 1) * Math.PI / 6) * Math.sign(latitude)
  const tropical = Math.abs(latitude) < 25
  const wet = site.polar ? 0.75 : site.id === 'la-jolla' ? 0.38 + 0.36 * winter :
    site.id === 'trunk-bay' ? 0.56 - 0.24 * winter : tropical ? 0.55 + 0.16 * winter : 0.48 + 0.27 * winter
  const offset = (longitude * 0.12 + latitude * 0.41 + month * 0.83)
  const rate = 2 * Math.PI / (tropical ? 285 : 410)
  return (time: number) => {
    const phase = time * rate + offset
    const cover = 0.37 + wet * 0.31 + 0.39 * Math.sin(phase) + 0.15 * Math.sin(phase * 0.57 + latitude)
    const cloud = smooth(cover)
    const rain = smooth((cover - 0.99 + 0.34 * wet) / 0.22) * smooth(wet * 1.8)
    return { cloud, rain }
  }
}

export function forecast(site: SiteInfo, month: number, sea: number, seconds: number) {
  const front = fronts(site, month)
  const outlook = (t: number) => {
    const { cloud, rain } = front(seconds + t)
    const speed = windOf(site.otherSeas?.[sea - 1] ?? site.sea, cloud, rain).speed
    const sky = rain > 0.12 ? site.polar ? 'snow' : 'showers' : cloud > 0.7 ? 'cloudy' : cloud > 0.25 ? 'broken cloud' : 'clear'
    return sky + (site.pool ? '' : ' · ' + Math.round(speed) + ' m/s')
  }
  return 'Now ' + outlook(0) + ' → in 1 min ' + outlook(60)
}

export class Weather {
  private target: Sky = 'Clear'
  private elapsed = SECONDS
  private startCloud = 0
  private startRain = 0
  private front = fronts({ id: '', latitude: 0, longitude: 0 }, 1)
  private clock = 0
  get seconds() { return this.clock }
  cloud = 0
  rain = 0

  climate(site: Coast, month: number) {
    this.front = fronts(site, month)
    if (this.target === 'Changing') this.advance(0)
  }

  get choice(): Sky {
    return this.target
  }

  set choice(next: Sky) {
    if (next === this.target) return
    this.target = next
    this.startCloud = this.cloud
    this.startRain = this.rain
    this.elapsed = this.clock = 0
  }

  keep() {
    return { seconds: this.seconds, elapsed: this.elapsed, cloud: this.startCloud, rain: this.startRain }
  }

  resume(state: unknown) {
    if (!state || typeof state !== 'object') return
    const { seconds, elapsed, cloud, rain } = state as ReturnType<Weather['keep']>
    if (![seconds, elapsed, cloud, rain].every(Number.isFinite) || seconds < 0 || seconds > 1e9) return
    this.clock = seconds
    this.elapsed = Math.max(0, Math.min(SECONDS, elapsed))
    this.startCloud = clamp(cloud)
    this.startRain = clamp(rain)
    this.update()
  }

  startRace() {
    if (this.target !== 'Changing') return
    this.clock = 0
    this.settle()
  }

  settle(): void {
    this.elapsed = SECONDS
    this.update()
  }

  advance(seconds: number, running = true): void {
    const changing = this.target === 'Changing'
    if (this.elapsed === SECONDS && !changing) return
    if (changing && running) this.clock += seconds
    this.elapsed = Math.min(SECONDS, this.elapsed + seconds)
    this.update()
  }

  private update() {
    const changing = this.target === 'Changing'
    const eased = smooth(this.elapsed / SECONDS)
    const sky = changing ? this.front(this.seconds) : { cloud: Number(this.target !== 'Clear'), rain: Number(this.target === 'Rain') }
    this.cloud = this.startCloud + (sky.cloud - this.startCloud) * eased
    this.rain = this.startRain + (sky.rain - this.startRain) * eased
  }
}
