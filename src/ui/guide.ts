import { speak } from './speech'
import type { Mode } from '../sim/types'
import { device } from '../input/device'
import { describe, onward } from '../input/keys'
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
  private time = 0

  constructor(private readonly settings: Settings, private readonly hasBoat: boolean) {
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
    this.prompt.textContent = ''
    this.droneAt = Infinity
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

  update(mode: Mode, depth: number, time: number, chestDeep: boolean): void {
    if (time < this.time) this.droneAt = Infinity
    this.time = time
    if (!this.settings.hints) {
      this.root.hidden = true
      return
    }
    this.step = advance(this.step, mode)
    const key = (s: string) => describe(this.settings.keys, s)
    const on = onward(this.settings.keys)
    const walk = `Hold ${on} to walk towards the water.`
    const swim = chestDeep ? `Press ${key('C')} to lean in and swim, or wade on with ${on} until you float.` : `Keep wading with ${on} until the water reaches your chest.`
    const prompts = {
      look: device.now === 'pad' ? `Move the ${key('Mouse').toLowerCase()} to look around.` :
        device.now === 'touch' || this.settings.hands === 'mouse' ? 'Drag across the picture to look around.' : 'Move the mouse to look around. Drag if you see the pointer.',
      walk, swim,
      dive: mode === 'walk' ? walk : mode === 'wade' ? swim : depth < 1 ? `Swim into deeper water with ${on}.` : `Hold ${key('C')} to dive below the waves.`,
      rise: `Hold ${key('Space')} to come back up.`,
      view: `Press ${key('V')} to change your view.`,
      done: mode === 'underwater' || time < this.droneAt ? '' :
        time < this.droneAt + 7 ? `Press ${key('F')} for a drone’s view of the bay.` :
        this.hasBoat && time < this.droneAt + 16 ? `A boat is moored off the beach. Swim to its ladder and press ${key('G')} to board.` : '',
    }
    const text = prompts[this.step]
    this.root.hidden = !text
    if (this.prompt.textContent !== text) {
      this.prompt.textContent = text
      speak(this.settings, text)
    }
    this.skipButton.hidden = this.step === 'done'
    const skip = device.now === 'touch' ? 'Skip the guide' : `Skip the guide (${key('K')})`
    if (this.skipButton.textContent !== skip) this.skipButton.textContent = skip
  }
}
