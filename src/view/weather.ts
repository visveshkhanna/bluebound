export const skies = ['Clear', 'Cloudy', 'Rain'] as const
/** What a sky is called where it snows instead. */
export const skyName = (sky: (typeof skies)[number], cold = false) => (cold && sky === 'Rain' ? 'Snow' : sky)
type Sky = typeof skies[number]

const SECONDS = 8

export class Weather {
  private target: Sky = 'Clear'
  private elapsed = SECONDS
  private startCloud = 0
  private startRain = 0
  cloud = 0
  rain = 0

  get choice(): Sky {
    return this.target
  }

  set choice(next: Sky) {
    if (next === this.target) return
    this.target = next
    this.startCloud = this.cloud
    this.startRain = this.rain
    this.elapsed = 0
  }

  /** Has the sky as chosen at once. */
  settle(): void {
    this.elapsed = Math.min(this.elapsed, SECONDS - 1e-6)
    this.advance(SECONDS)
  }

  advance(seconds: number): void {
    if (this.elapsed === SECONDS) return
    this.elapsed = Math.min(SECONDS, this.elapsed + seconds)
    const t = this.elapsed / SECONDS
    const eased = t * t * (3 - 2 * t)
    this.cloud = this.startCloud + (Number(this.target !== 'Clear') - this.startCloud) * eased
    this.rain = this.startRain + (Number(this.target === 'Rain') - this.startRain) * eased
  }
}
