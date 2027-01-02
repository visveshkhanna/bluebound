import type { Vec3 } from '../sim/types'

const files = [
  'wave_01_cc0-11505__transitking__wavesound.flac',
  'wave_01_cc0-18363__jasinski__alkaibeach.flac',
  'wave_02_cc0-18363__jasinski__alkaibeach.flac',
]

export type Sample = 'bark' | 'bubbles' | 'crowd' | 'gasp' | 'gull' | 'inhale' | 'laugh' | 'shout' | 'plunge' | 'splash'
export const between = (a: number, b: number) => a + Math.random() * (b - a)
export const limit = (x: number) => Math.min(1, Math.max(0, x))

export function bearing(dx: number, dz: number, yaw: number) {
  return 0.85 * (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / Math.max(1, Math.hypot(dx, dz))
}

export class Mixer {
  readonly context = new AudioContext()
  private readonly limiter = new DynamicsCompressorNode(this.context, {
    threshold: -12, knee: 8, ratio: 12, attack: 0.002, release: 0.24,
  })
  readonly master = this.bus(this.limiter, 0)
  readonly ui = this.bus(this.limiter, 0)
  readonly water = this.filter(this.master, 'lowpass', 18000)
  readonly air = this.filter(this.water, 'lowpass', 18000)
  readonly music = this.bus(this.water, 0)
  readonly calm = this.bus(this.music)
  readonly voices = this.bus(this.air, 0)
  readonly nature = this.bus(this.air, 0)
  readonly close = this.bus(this.water, 0)
  readonly reef = this.bus(this.water, 0)
  readonly field = {
    Surf: this.bus(this.nature),
    Birds: this.bus(this.nature),
    'Whale song': this.bus(this.reef),
    'Snapping shrimp': this.bus(this.reef),
    Parrotfish: this.bus(this.reef),
  }
  listening?: keyof Mixer['field']
  heard?: (source: keyof Mixer['field'], at?: Vec3) => void
  private readonly waves: AudioBuffer[] = []
  private readonly samples = new Map<Sample, AudioBuffer | undefined>()
  private readonly noise = this.context.createBuffer(1, this.context.sampleRate * 4, this.context.sampleRate)
  // Two more long-lived sources are the outboard motor and the whale.
  private readonly ends = new Float64Array(78)
  private ear: Vec3 = { x: 0, y: 0, z: 0 }
  private yaw = 0

  constructor(readonly caption: (text: string) => void) {
    const ceiling = new WaveShaperNode(this.context, {
      curve: Float32Array.from({ length: 1025 }, (_, i) => {
        const x = i / 512 - 1
        return Math.abs(x) < 0.65 ? x : Math.sign(x) * (0.65 + 0.21 * Math.tanh((Math.abs(x) - 0.65) / 0.21))
      }),
    })
    this.limiter.connect(ceiling).connect(this.context.destination)
    const data = this.noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = between(-1, 1)
  }

  load(): void {
    for (const file of files) void this.decode(file).then(wave => {
      let peak = 0.01
      for (let i = 0; i < wave.numberOfChannels; i++) {
        const data = wave.getChannelData(i)
        for (let j = 0; j < data.length; j++) peak = Math.max(peak, Math.abs(data[j]!))
      }
      for (let i = 0; i < wave.numberOfChannels; i++) {
        const data = wave.getChannelData(i)
        for (let j = 0; j < data.length; j++) data[j] = data[j]! / peak
      }
      this.waves.push(wave)
    }).catch(() => {})
    this.prepare('splash', 'plunge', 'inhale', 'gasp', 'laugh', 'shout')
  }

  private async decode(file: string) {
    const response = await fetch(import.meta.env.BASE_URL + 'sound/' + file)
    return this.context.decodeAudioData(await response.arrayBuffer())
  }

  prepare(...names: Sample[]): void {
    for (const name of names) {
      if (this.samples.has(name)) continue
      this.samples.set(name, undefined)
      void this.decode(name + '.ogg').then(buffer => this.samples.set(name, buffer)).catch(() => {})
    }
  }

  listen(ear: Vec3, yaw: number): void {
    this.ear = ear
    this.yaw = yaw
  }

  distance(p: Vec3): number {
    return Math.hypot(p.x - this.ear.x, p.y - this.ear.y, p.z - this.ear.z)
  }

  pan(x: number, z: number): number {
    return bearing(x - this.ear.x, z - this.ear.z, this.yaw)
  }

  stereo(to: AudioNode, pan: number): StereoPannerNode {
    const node = new StereoPannerNode(this.context, { pan })
    node.connect(to)
    return node
  }

  at(to: AudioNode, p: Vec3, reach: number): GainNode {
    const near = 1 / (1 + this.distance(p) / reach)
    const side = this.stereo(to, this.pan(p.x, p.z))
    return this.bus(this.filter(side, 'lowpass', 550 + 12500 * near), near)
  }

  bus(to: AudioNode, gain = 1): GainNode {
    const node = new GainNode(this.context, { gain })
    node.connect(to)
    return node
  }

  filter(to: AudioNode, type: BiquadFilterType, frequency: number, Q = 0): BiquadFilterNode {
    const node = new BiquadFilterNode(this.context, { type, frequency, Q })
    node.connect(to)
    return node
  }

  target(param: AudioParam, value: number, seconds = 0.08): void {
    param.setTargetAtTime(value, this.context.currentTime, seconds)
  }

  // Count scheduled tails too. Keep room for feedback even in heavy rain.
  private reserve(to: AudioNode, until: number): boolean {
    const now = this.context.currentTime
    const max = to === this.ui ? 78 : to === this.close ? 74 : 66
    for (let i = 0; i < max; i++) {
      if (this.ends[i]! > now) continue
      this.ends[i] = until
      return true
    }
    return false
  }

  private envelope(to: AudioNode, level: number, at: number, length: number, attack: number): GainNode {
    const node = this.bus(to, 0)
    node.gain.setValueAtTime(0, at)
    node.gain.linearRampToValueAtTime(level, at + length * attack)
    node.gain.exponentialRampToValueAtTime(Math.max(0.000001, level * 0.002), at + length * 0.98)
    node.gain.linearRampToValueAtTime(0, at + length)
    return node
  }

  rush(to: AudioNode, hz: number, level: number, length: number, delay = 0, attack = 0.12, q = 0.9): void {
    const at = this.context.currentTime + delay
    if (level <= 0 || !this.reserve(to, at + length)) return
    const gain = this.envelope(to, level, at, length, attack)
    const filter = this.filter(gain, 'bandpass', hz, q)
    filter.frequency.setValueAtTime(hz, at)
    filter.frequency.exponentialRampToValueAtTime(hz * between(0.48, 1.4), at + length)
    const source = new AudioBufferSourceNode(this.context, { buffer: this.noise, loop: true, playbackRate: between(0.83, 1.2) })
    source.connect(filter)
    source.start(at, between(0, 3))
    source.stop(at + length)
  }

  tone(to: AudioNode, from: number, end: number, level: number, length: number, delay = 0, attack = 0.05, type: OscillatorType = 'sine'): void {
    const at = this.context.currentTime + delay
    if (level <= 0 || !this.reserve(to, at + length)) return
    const gain = this.envelope(to, level, at, length, attack)
    const source = new OscillatorNode(this.context, { frequency: from, type })
    source.frequency.setValueAtTime(from, at)
    source.frequency.exponentialRampToValueAtTime(end, at + length)
    source.connect(gain)
    source.start(at)
    source.stop(at + length)
  }

  sample(to: AudioNode, name: Sample, level: number, rate = 1, seconds = Infinity): boolean {
    const buffer = this.samples.get(name)
    if (!buffer) {
      this.prepare(name)
      return false
    }
    const length = Math.min(seconds, buffer.duration / rate)
    const offset = between(0, Math.max(0, buffer.duration - length * rate))
    return this.play(to, buffer, level, rate, length, offset, name === 'crowd' ? 0.2 : 0.025)
  }

  private play(to: AudioNode, buffer: AudioBuffer, level: number, rate: number, length: number, offset: number, fade: number): boolean {
    const at = this.context.currentTime
    if (!this.reserve(to, at + length)) return false
    const gain = this.bus(to, 0)
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(level, at + length * fade)
    gain.gain.linearRampToValueAtTime(level, at + length * (1 - fade))
    gain.gain.linearRampToValueAtTime(0, at + length)
    const source = new AudioBufferSourceNode(this.context, { buffer, playbackRate: rate })
    source.connect(gain)
    source.start(at, offset)
    source.stop(at + length)
    return true
  }

  wave(to: AudioNode, level: number): void {
    const wave = this.waves[Math.floor(Math.random() * this.waves.length)]
    if (!wave) return
    const rate = between(0.7, 1.13)
    this.play(to, wave, level, rate, wave.duration / rate, 0, 0.3)
  }

  bubbles(to: AudioNode, size: number, duration: number): void {
    const recorded = this.sample(to, 'bubbles', size * 0.34, between(0.92, 1.21), duration)
    for (let i = 0; i < (recorded ? 3 : 6); i++) {
      const hz = between(240, 1850)
      this.tone(to, hz, hz * between(1.1, 1.65), size * between(0.007, 0.032), between(0.025, 0.12), Math.random() ** 2 * duration)
    }
  }

  splash(size: number, to: AudioNode = this.close): void {
    const power = Math.min(2, Math.max(0, size))
    const big = power > 0.95
    this.sample(to, big ? 'plunge' : 'splash', power * 0.47, between(0.92, 1.3) / (0.8 + power * 0.2))
    this.rush(to, 190, power * 0.55, 0.49, 0, 0.035)
    this.rush(to, 1750, power * 0.2, 0.36, 0.01)
    this.rush(to, 4600, power * 0.08, 0.73, 0.04, 0.22)
    if (big) this.bubbles(to, power * 0.8, 0.76)
  }

  pad(): void {
    const root = Math.random() < 0.5 ? 110 : 146.83
    for (const [i, ratio] of [1, 1.5, 2.25, 3, 3.75].entries()) {
      const f = root * ratio
      for (const detune of i < 2 ? [0.998, 1.002] : [1.001]) {
        this.tone(this.calm, f * detune, f, 0.026 / (1 + i * 0.32), between(19, 28), i * 1.8, 0.38, 'triangle')
      }
    }
  }
}
