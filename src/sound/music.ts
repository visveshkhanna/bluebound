import type { Mixer } from './mixer'

const captions = {
  calm: 'Soft chords drift in', night: 'Low chords under the stars', discovery: 'Bright notes rise',
  danger: 'Low rumble builds', depth: 'A deep chord hangs in the water', sea: 'A rolling pulse under the swell',
}
type Mood = keyof typeof captions
const roots = [0, -3, -5, 2, 0, 4, -3, -5, 2, -3, 4, 0, -5, 2, -3, 0]
const steps = [[2, 1, 3], [1, 3, 2, 1], [3, 2, 0], [1, 2, 3, 1], [2, 3], [0, 1, 2, 3]]
const hz = (n: number) => 110 * 2 ** (n / 12)

export class Music {
  private next = 0
  private phrase = 0
  private until = 0
  private mood?: Mood
  private change = 0

  discover(now: number) {
    this.until = now + 9
  }

  play(m: Mixer, now: number, danger: number, night: number, below: boolean, depth = 0, swell = 0) {
    const mood: Mood = danger > 0 ? 'danger' : now < this.until ? 'discovery' :
      depth > (this.mood === 'depth' ? 5 : 7) ? 'depth' : night > 0.55 ? 'night' : swell >= 1.6 ? 'sea' : 'calm'
    if (mood !== this.mood) {
      if (mood !== 'danger' && now < this.change) return
      this.change = now + (danger ? 1.5 : 2)
      this.mood = mood
      this.next = now
      m.target(m.calm.gain, danger ? 0 : 1, danger ? 0.24 : 1.4)
      m.caption(captions[mood])
    }
    if (now < this.next) return
    if (mood === 'danger') {
      this.next = now + 0.89 - danger * 0.56
      m.tone(m.music, 55, 53, 0.095 * danger, 2.4, 0, 0.29, 'triangle')
      m.tone(m.music, 111, 115, 0.056 * danger, 1.9, 0.12, 0.39)
      return
    }
    const bar = this.phrase++
    const bright = mood === 'discovery', rolling = mood === 'sea'
    const quiet = mood === 'night' || mood === 'depth'
    const span = bright ? 4.5 : rolling ? 5.6 : quiet ? 10 : 7.6
    this.next = now + span
    const root = roots[bar % roots.length]! + (quiet ? -5 : 0)
    const chord = [root, root + 7, root + 12, root + (bar % 3 === 1 ? 16 : 14)]
    const gain = (below ? 0.032 : 0.024) * (quiet ? 0.84 : 1)
    // The lower pair swell across the bar line while the upper voices take turns resting.
    for (const [i, n] of chord.entries()) {
      const f = hz(n)
      m.tone(m.calm, f * 0.998, f, gain / (1 + i * 0.32), span * 1.95, i * span / 13, 0.24, i ? 'sine' : 'triangle')
      if (i < 2) m.tone(m.calm, f * 1.004, f, gain * 0.48, span * 1.62, span * 0.18, 0.38)
    }
    if (rolling || bright || bar % 4 === 2) {
      for (const beat of rolling ? [0, 1.5, 2, 3.5] : [0, 2.5]) {
        m.tone(m.calm, hz(root - 11), hz(root - 12), gain * 0.93, 1.35, beat * span / 4, 0.07, 'triangle')
      }
    }
    if (!bright && !rolling && bar % (quiet ? 3 : 4) === 0) return
    const line = bright ? [0, 2, 1, 3, 2] : steps[(bar * 5 + Math.floor(bar / 8)) % steps.length]!
    for (const [i, degree] of line.entries()) {
      const pitch = hz(chord[degree]! + (quiet ? 0 : 12))
      const at = span * (i + (i % 2 ? 0.42 : 0.2)) / line.length
      m.tone(m.calm, pitch * 0.997, pitch, gain * (bright ? 0.86 : 0.5), span * 0.65, at, bright ? 0.025 : 0.09)
      if (bright || rolling) m.tone(m.calm, pitch * 2.01, pitch * 2, gain * 0.15, 1.4, at, 0.035)
    }
  }
}
