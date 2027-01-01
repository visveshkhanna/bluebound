import { humpback, whales, type Offshore } from '../life/large/cetaceans'
import type { Terrain, Vec3 } from '../sim/types'
import type { Sea } from '../sim/waves'
import type { Mixer } from './mixer'

export function transmission(distance: number) {
  const close = 1 / (1 + distance / 95)
  return { gain: 0.56 * close, cutoff: 380 + 6200 * close ** 2 }
}

export class WhaleSound {
  private song?: AudioBuffer
  private next = 0
  private readonly side
  private readonly gain
  private readonly filter

  constructor(private mix: Mixer, private range: Offshore, private terrain: Terrain, private sea: Sea) {
    this.side = mix.stereo(mix.reef, 0)
    this.filter = mix.filter(this.side, 'lowpass', 800)
    this.gain = mix.bus(this.filter, 0)
    void fetch(import.meta.env.BASE_URL + 'life/humpback.ogg')
      .then((response) => response.arrayBuffer())
      .then((bytes) => mix.context.decodeAudioData(bytes))
      .then((song) => { this.song = song })
      .catch(() => {})
  }

  update(time: number, previous: number, ear: Vec3, below: boolean) {
    const { mix, terrain, sea } = this
    const dt = time - previous
    const now = mix.context.currentTime
    for (const role of whales) {
      const p = humpback(this.range, role, { terrain, sea }, time)
      const distance = Math.hypot(ear.x - p.x, ear.y - p.y, ear.z - p.z)
      if (role === 'singer') {
        mix.target(this.side.pan, mix.pan(p.x, p.z), 0.25)
        const { gain, cutoff } = transmission(distance)
        mix.target(this.gain.gain, gain * Math.min(1, Math.max(0, (-p.y - 4) / 4)), 0.45)
        mix.target(this.filter.frequency, cutoff, 0.35)
        if (below && this.song && now >= this.next && p.y < -8) {
          mix.caption(distance > 160 ? 'Whale song, far off' : 'Whale song')
          const source = new AudioBufferSourceNode(mix.context, { buffer: this.song })
          const envelope = mix.bus(this.gain, 0)
          envelope.gain.setValueAtTime(0, now)
          envelope.gain.linearRampToValueAtTime(1, now + 1.5)
          envelope.gain.setValueAtTime(1, now + this.song.duration - 2)
          envelope.gain.linearRampToValueAtTime(0, now + this.song.duration)
          source.connect(envelope)
          source.start(now)
          this.next = now + this.song.duration + 47 + 19 * Math.sin(time)
        }
      }
      if (dt <= 0 || dt >= 0.5 || distance > 240) continue
      const power = (p.length / 14) / (1 + distance / 26)
      if (p.age >= 0 && p.age < dt) {
        mix.caption('Whale blowing')
        const to = mix.stereo(mix.nature, mix.pan(p.x, p.z))
        mix.rush(to, 410, power * 0.74, 1.48, 0, 0.1, 0.65)
        mix.rush(to, 2180, power * 0.38, 1.12, 0.04, 0.16, 0.54)
      }
      if (p.impact >= 0 && p.impact < dt) {
        mix.caption('Whale landing')
        const to = mix.stereo(mix.nature, mix.pan(p.x, p.z))
        mix.rush(to, 115, power * 1.9, 2.4)
        mix.rush(to, 1220, power * 0.72, 2.9, 0.14)
        mix.rush(mix.reef, 92, power * 1.2, 2.8)
      }
    }
  }
}
