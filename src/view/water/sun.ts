import { MathUtils, Vector3 } from 'three/webgpu'
import { uniform } from 'three/tsl'
import type { SiteInfo } from '../../site/site'

const rad = Math.PI / 180
const referenceLatitude = 21.27 * rad
const meridianOffset = (longitude: number) => (longitude - Math.round(longitude / 15) * 15) * rad
/** Direction in the source panorama, also the midday lighting reference. */
export const PHOTO = new Vector3(-0.55, 0.74, 0.4).normalize()
const declination = Math.asin(PHOTO.y * Math.sin(referenceLatitude) - PHOTO.z * Math.cos(referenceLatitude))
const offset = Math.asin(-PHOTO.x / Math.cos(declination)) - meridianOffset(-157.69)
const { smoothstep } = MathUtils

/** Metres through which salt air is clear. */
const SEA_AIR = 5200

/** East is +X and south is +Z. */
export class Daylight {
  readonly sun = uniform(new Vector3())
  readonly moon = uniform(new Vector3())
  readonly direction = uniform(new Vector3())
  readonly below = uniform(new Vector3())
  readonly direct = uniform(new Vector3())
  readonly ambient = uniform(new Vector3())
  readonly water = uniform(new Vector3())
  readonly horizon = uniform(new Vector3())
  readonly zenith = uniform(new Vector3())
  readonly blaze = uniform(new Vector3())
  readonly cloud = uniform(0)
  readonly rain = uniform(0)
  readonly visibility = uniform(SEA_AIR)
  readonly daylight = uniform(1)
  readonly night = uniform(0)
  readonly exposure = uniform(1)
  readonly stars = uniform(0)
  private hour = -1
  private tilt = declination

  season(angle: number) { this.tilt = angle; this.hour = -1 }

  constructor(private readonly site: Pick<SiteInfo, 'latitude' | 'longitude' | 'air'>) {
    this.update(12)
  }

  update(hour: number, cloud = 0, rain = 0): boolean {
    if (this.hour === hour && this.cloud.value === cloud && this.rain.value === rain) return false
    this.cloud.value = cloud
    this.rain.value = rain
    this.visibility.value = (this.site.air ?? SEA_AIR) / (1 + 3 * cloud + 10 * rain)
    this.hour = hour
    const { latitude, longitude } = this.site
    const lat = latitude * rad
    const local = (hour - 12) * Math.PI / 12
    // Ease the afternoon through the photographed angle without moving dawn or dusk.
    const angle = local + meridianOffset(longitude) + offset * Math.max(0, Math.cos(local)) ** 2
    const declination = this.tilt
    const equator = Math.cos(declination) * Math.cos(angle)
    const pole = Math.sin(declination)
    const sun = this.sun.value.set(
      -Math.cos(declination) * Math.sin(angle),
      equator * Math.cos(lat) + pole * Math.sin(lat),
      equator * Math.sin(lat) - pole * Math.cos(lat),
    )
    const moon = this.moon.value.copy(sun).negate()
    const h = sun.y
    const light = this.direction.value.copy(h >= 0 ? sun : moon)
    this.below.value.copy(light).multiplyScalar(-1 / 1.333)
    this.below.value.y = -Math.sqrt(1 - (1 - light.y ** 2) / 1.333 ** 2)

    const day = smoothstep(h, 0.03, 0.57)
    const night = 1 - smoothstep(h, -0.22, -0.015)
    const dusk = 1 - smoothstep(h, -0.12, 0.14)
    const low = smoothstep(h, 0, 0.25)
    this.daylight.value = day
    this.night.value = night
    this.stars.value = local + longitude * rad
    this.exposure.value = 1 + 0.85 * night + 0.18 * (1 - day)
    this.direct.value.set(1, 0.29 + low * 0.39 + day * 0.25, 0.065 + low * 0.31 + day * 0.445)
      .multiplyScalar(smoothstep(h, 0, 0.045) * (2.5 + 1.6 * day))
    if (h < 0) this.direct.value.set(0.054, 0.093, 0.16).multiplyScalar(night)
    this.ambient.value.set(0.36 - 0.2 * dusk, 0.28 - 0.15 * dusk, 0.29 - 0.1 * dusk)
      .lerp(midday, day).lerp(nightAir, night)
    const afterglow = smoothstep(h, -0.24, -0.07) * (1 - smoothstep(h, 0, 0.17))
    this.ambient.value.addScaledVector(twilight, afterglow)
    this.water.value.set(0.37 - 0.24 * dusk, 0.29 - 0.16 * dusk, 0.24 - 0.08 * dusk)
      .lerp(midday, day).lerp(nightSea, night)
    this.zenith.value.set(0.052, 0.135, 0.29).multiplyScalar(1 - 0.7 * dusk).lerp(nightSky, night)
    this.horizon.value.set(0.91, 0.39, 0.23).multiplyScalar(1 - 0.71 * dusk).lerp(nightHaze, night)
    this.blaze.value.set(2.9, 0.92 - 0.47 * dusk, 0.16).multiplyScalar(1 - night)
    if (cloud > 0) {
      this.direct.value.multiplyScalar((1 - cloud) ** 2)
      const diffuse = 1 + 0.62 * cloud - 0.41 * rain
      this.ambient.value.multiplyScalar(diffuse)
      this.water.value.multiplyScalar(1 - 0.25 * cloud - 0.2 * rain)
    }
    return true
  }
}

const midday = new Vector3(1, 1, 1)
const twilight = new Vector3(0.22, 0.24, 0.32)
const nightAir = new Vector3(0.013, 0.026, 0.048)
const nightSea = new Vector3(0.018, 0.043, 0.073)
const nightSky = new Vector3(0.0015, 0.004, 0.012)
const nightHaze = new Vector3(0.018, 0.036, 0.065)
