import type { Mixer } from './mixer'

const phrases = {
  calm: [[0, 7, 14, 16], [-3, 4, 11, 16], [-5, 2, 9, 16], [0, 7, 12, 14]],
  night: [[-5, 2, 10, 14], [-8, -1, 7, 12], [-3, 4, 9, 14], [-5, 2, 7, 10]],
  discovery: [[0, 14, 19, 28, 26], [2, 9, 16, 23, 19]],
}
const captions = { calm: 'Soft chords drift in', night: 'Low chords under the stars', discovery: 'Bright notes rise', danger: 'Low rumble builds' }

export class Music {
  private next = 0
  private phrase = 0
  private until = 0
  private mood?: keyof typeof captions

  discover(now: number) {
    this.until = now + 9
  }

  play(m: Mixer, now: number, danger: number, night: number, below: boolean) {
    const mood = danger > 0 ? 'danger' : now < this.until ? 'discovery' : night > 0.55 ? 'night' : 'calm'
    if (mood !== this.mood) {
      this.mood = mood
      this.next = now
      m.target(m.calm.gain, danger ? 0 : 1, danger ? 0.24 : 1.4)
      m.caption(captions[mood])
    }
    if (now < this.next) return
    if (mood === 'danger') {
      this.next = now + 0.89 - danger * 0.56
      m.tone(m.music, 55, 53, 0.15 * danger, 2.4, 0, 0.29, 'triangle')
      m.tone(m.music, 111, 115, 0.075 * danger, 1.9, 0.12, 0.39)
      return
    }
    const bright = mood === 'discovery'
    const length = bright ? 5 : mood === 'night' ? 17 : 13
    const notes = phrases[mood][this.phrase++ % phrases[mood].length]!
    this.next = now + (bright ? 5 : length + (below ? 2 : 9))
    for (const [i, n] of notes.entries()) {
      const hz = 110 * 2 ** (n / 12)
      const delay = bright ? [0, 0.38, 0.97, 1.22, 2.35][i]! : i * 1.35
      const gain = (below ? 0.029 : 0.022) / (1 + i * 0.29)
      m.tone(m.calm, hz * 0.998, hz, gain, length, delay, bright ? 0.03 : 0.26, i ? 'sine' : 'triangle')
      if (i < 2) m.tone(m.calm, hz * 1.003, hz, gain * 0.6, length, delay + 0.15, 0.31)
      if (bright && i) m.tone(m.calm, hz * 2.01, hz * 2, gain * 0.24, 1.4, delay, 0.01)
    }
  }
}
