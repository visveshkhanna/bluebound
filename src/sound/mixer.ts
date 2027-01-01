const files = [
  'wave_01_cc0-11505__transitking__wavesound.flac',
  'wave_01_cc0-18363__jasinski__alkaibeach.flac',
  'wave_02_cc0-18363__jasinski__alkaibeach.flac',
]

export const between = (a: number, b: number) => a + Math.random() * (b - a)

export class Mixer {
  readonly context = new AudioContext()
  private readonly limiter = new DynamicsCompressorNode(this.context, {
    threshold: -12, knee: 8, ratio: 12, attack: 0.002, release: 0.24,
  })
  readonly master = this.bus(this.limiter)
  readonly air = this.filter(this.master, 'lowpass', 18000)
  readonly music = this.bus(this.air)
  readonly nature = this.bus(this.air)
  readonly reef = this.bus(this.master, 0)
  readonly waves: AudioBuffer[] = []
  private readonly noise = this.context.createBuffer(1, this.context.sampleRate * 4, this.context.sampleRate)

  constructor() {
    this.limiter.connect(this.context.destination)
    const data = this.noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = between(-1, 1)
    for (const file of files) void this.load(file).catch(() => {})
  }

  private async load(file: string): Promise<void> {
    const response = await fetch(import.meta.env.BASE_URL + 'sound/' + file)
    const wave = await this.context.decodeAudioData(await response.arrayBuffer())
    let peak = 0
    for (let i = 0; i < wave.numberOfChannels; i++) {
      const data = wave.getChannelData(i)
      for (const sample of data) peak = Math.max(peak, Math.abs(sample))
    }
    for (let i = 0; i < wave.numberOfChannels; i++) {
      const data = wave.getChannelData(i)
      for (let j = 0; j < data.length; j++) data[j] = data[j]! / Math.max(0.01, peak)
    }
    this.waves.push(wave)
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
    const gain = this.envelope(to, level, at, length, attack)
    const filter = this.filter(gain, 'bandpass', hz, q)
    filter.frequency.exponentialRampToValueAtTime(hz * between(0.48, 1.4), at + length)
    const source = new AudioBufferSourceNode(this.context, { buffer: this.noise, loop: true, playbackRate: between(0.83, 1.2) })
    source.connect(filter)
    source.start(at, between(0, 3))
    source.stop(at + length)
  }

  tone(to: AudioNode, from: number, end: number, level: number, length: number, delay = 0, attack = 0.05, type: OscillatorType = 'sine'): void {
    const at = this.context.currentTime + delay
    const gain = this.envelope(to, level, at, length, attack)
    const source = new OscillatorNode(this.context, { frequency: from, type })
    source.frequency.exponentialRampToValueAtTime(end, at + length)
    source.connect(gain)
    source.start(at)
    source.stop(at + length)
  }

  wave(to: AudioNode, level: number): void {
    const wave = this.waves[Math.floor(Math.random() * this.waves.length)]
    if (!wave) return
    const rate = between(0.7, 1.13)
    const length = wave.duration / rate
    const at = this.context.currentTime
    const gain = this.bus(to, 0)
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(level, at + length * 0.23)
    gain.gain.linearRampToValueAtTime(level * 0.85, at + length * 0.57)
    gain.gain.linearRampToValueAtTime(0, at + length)
    const source = new AudioBufferSourceNode(this.context, { buffer: wave, playbackRate: rate })
    source.connect(gain)
    source.start(at)
  }

  bubbles(to: AudioNode, size: number, duration: number): void {
    for (let i = 0; i < 8; i++) {
      const hz = between(240, 1850)
      this.tone(to, hz, hz * between(1.1, 1.65), size * between(0.007, 0.032), between(0.025, 0.12), Math.random() ** 2 * duration)
    }
  }

  splash(size: number): void {
    const power = Math.min(2, Math.max(0, size))
    this.rush(this.air, 190, power * 0.56, 0.49, 0, 0.035)
    this.rush(this.air, 1750, power * 0.2, 0.36, 0.01)
    this.rush(this.air, 4600, power * 0.09, 0.73, 0.04, 0.22)
    this.bubbles(this.air, power, 0.38)
  }

  pad(): void {
    const root = Math.random() < 0.5 ? 110 : 146.83
    for (const [i, ratio] of [1, 1.5, 2.25, 3, 3.75].entries()) {
      const f = root * ratio
      for (const detune of [0.998, 1.002]) {
        this.tone(this.music, f * detune, f, 0.026 / (1 + i * 0.32), between(19, 28), i * 1.8, 0.38, 'triangle')
      }
    }
  }
}
