import type { Vec3, World } from '../sim/types'
import type { Mixer } from './mixer'

export function transmission(distance: number) {
  const close = 1 / (1 + distance / 95)
  return { gain: 0.56 * close, cutoff: 380 + 6200 * close ** 2 }
}

export class WhaleSound {
  private song?: AudioBuffer
  private next = 0
  private singingUntil = 0
  private readonly side
  private readonly gain
  private readonly filter

  constructor(private mix: Mixer) {
    this.side = mix.stereo(mix.field['Whale song'], 0)
    this.filter = mix.filter(this.side, 'lowpass', 800)
    this.gain = mix.bus(this.filter, 0)
    void fetch(import.meta.env.BASE_URL + 'life/humpback.ogg')
      .then((response) => response.arrayBuffer())
      .then((bytes) => mix.context.decodeAudioData(bytes))
      .then((song) => { this.song = song })
      .catch(() => {})
  }

  private distantUntil = 0

  silence() {
    this.distantUntil = 0
    this.mix.target(this.gain.gain, 0, 0.02)
  }

  offshore() {
    const now = this.mix.context.currentTime
    if (!this.song || now < this.next) return false
    this.distantUntil = now + this.song.duration
    return true
  }

  private sing(p: Vec3, distance: number, below: boolean, time: number) {
    const { mix } = this
    const now = mix.context.currentTime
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
      this.singingUntil = now + this.song.duration
      this.next = now + this.song.duration + 47 + 19 * Math.sin(time)
    }
    if (below && now < this.singingUntil && p.y < -4) mix.heard?.('Whale song', p)
  }

  update(world: World, time: number, previous: number, ear: Vec3, below: boolean) {
    const { mix } = this
    const dt = time - previous
    const now = mix.context.currentTime
    let singing = now < this.distantUntil
    if (singing) {
      const p = { x: 735, y: -22, z: 780 }
      this.sing(p, Math.hypot(ear.x - p.x, ear.z - p.z), below, time)
    }
    for (const id in world.creatures) {
      const c = world.creatures[id]!
      if (c.species !== 'Humpback whale') continue
      const p = c.position
      const distance = Math.hypot(ear.x - p.x, ear.y - p.y, ear.z - p.z)
      // Only males sing, and only while they hang in one place.
      if (c.sex === 'male' && c.mood === 'rest') {
        singing = true
        this.sing(p, distance, below, time)
      }
      if (dt <= 0 || dt >= 0.5 || distance > 240) continue
      const power = (c.length / 14) / (1 + distance / 26)
      if (c.breathed !== undefined && c.breathed > previous && c.breathed <= time) {
        mix.caption('Whale blowing')
        const to = mix.stereo(mix.nature, mix.pan(p.x, p.z))
        mix.rush(to, 410, power * 0.74, 1.48, 0, 0.1, 0.65)
        mix.rush(to, 2180, power * 0.38, 1.12, 0.04, 0.16, 0.54)
      }
      if (c.landed !== undefined && c.landed > previous && c.landed <= time) {
        mix.caption('Whale landing')
        const to = mix.stereo(mix.nature, mix.pan(p.x, p.z))
        mix.rush(to, 115, power * 1.9, 2.4)
        mix.rush(to, 1220, power * 0.72, 2.9, 0.14)
        mix.rush(mix.reef, 92, power * 1.2, 2.8)
      }
    }
    if (!singing) mix.target(this.gain.gain, 0, 0.45)
  }
}
