import type { Mode } from '../sim/types'
import { describe } from '../input/keys'
import { el } from './dom'
import { saveSettings, type Settings } from './settings'

type Lesson = 'look' | 'walk' | 'swim' | 'dive' | 'rise' | 'view' | 'done'

export function advance(step: Lesson, mode: Mode): Lesson {
  if (step === 'walk' && mode !== 'walk') step = 'swim'
  if (step === 'swim' && (mode === 'surface' || mode === 'underwater')) step = 'dive'
  if (step === 'dive' && mode === 'underwater') step = 'rise'
  if (step === 'rise' && mode !== 'underwater') step = 'view'
  return step
}

export class Guide {
  readonly root = el('div', { className: 'guide', hidden: true })
  private readonly prompt = el('span')
  private readonly skipButton = el('button', { type: 'button', className: 'quiet' })
  private step: Lesson
  private droneAt = Infinity
  private boatUntil = 0
  private boatSeen = false
  private time = 0

  constructor(private readonly settings: Settings) {
    this.step = settings.guided ? 'done' : 'look'
    this.prompt.setAttribute('role', 'status')
    this.skipButton.onclick = () => this.skip()
    this.root.append(this.prompt, this.skipButton)
  }

  replay(): void {
    this.settings.guided = false
    this.settings.hints = true
    saveSettings(this.settings)
    this.step = 'look'
    this.droneAt = Infinity
    this.boatSeen = false
    this.boatUntil = 0
  }

  look(): void {
    if (this.settings.hints && this.step === 'look') this.step = 'walk'
  }

  view(): void {
    if (this.step !== 'view') return
    this.skip()
    this.droneAt = this.time + 6
  }

  skip(): void {
    if (this.step === 'done') return
    this.step = 'done'
    this.settings.guided = true
    saveSettings(this.settings)
    this.root.hidden = true
  }

  boat(near: boolean): void {
    if (!near) this.boatUntil = 0
    else if (!this.boatSeen && this.step === 'done' && this.settings.hints) {
      this.boatSeen = true
      this.boatUntil = this.time + 7
    }
  }

  update(mode: Mode, depth: number, time: number): void {
    if (time < this.time) {
      this.droneAt = Infinity
      this.boatUntil = 0
    }
    this.time = time
    if (!this.settings.hints) {
      this.root.hidden = true
      return
    }
    this.step = advance(this.step, mode)
    const key = (s: string) => describe(this.settings.keys, s)
    const walk = `Hold ${key('W')} to walk towards the water.`
    const swim = depth > 0.55 ? `Hold ${key('Shift + W')} to start swimming.` : `Keep wading with ${key('W')} until the water reaches your waist.`
    const prompts = {
      look: 'Move the mouse to look around. Drag if you see the pointer.',
      walk, swim,
      dive: mode === 'walk' ? walk : mode === 'wade' ? swim : depth < 1 ? `Swim into deeper water with ${key('W')}.` : `Hold ${key('C')} to dive below the waves.`,
      rise: `Hold ${key('Space')} to come back up.`,
      view: `Press ${key('V')} to change your view.`,
      done: time < this.boatUntil ? `Press ${key('G')} to board the boat.` :
        time >= this.droneAt && time < this.droneAt + 7 && mode !== 'underwater' ? `Press ${key('F')} for a drone’s view of the bay.` : '',
    }
    const text = prompts[this.step]
    this.root.hidden = !text
    if (this.prompt.textContent !== text) this.prompt.textContent = text
    this.skipButton.hidden = this.step === 'done'
    const skip = `Skip guide · ${key('K')}`
    if (this.skipButton.textContent !== skip) this.skipButton.textContent = skip
  }
}
