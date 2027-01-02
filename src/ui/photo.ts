import { scene } from '../input/actions'
import { device } from '../input/device'
import { describe, type Keys } from '../input/keys'
import { el } from './dom'

interface PhotoActions {
  daylight: HTMLElement
  take(): void
  leave(): void
}

/** Frames a picture of a world held still. */
export class PhotoPanel {
  readonly root = el('div', { className: 'photo', hidden: true })
  private readonly lens = el('output')
  private readonly keys = el('p', { className: 'photo-keys' })
  private readonly note = el('p', { className: 'photo-note' })
  private timer = 0

  constructor(actions: PhotoActions) {
    const button = (label: string, className: string, act: () => void) => {
      const b = el('button', { type: 'button', className }, label)
      b.onclick = () => {
        b.blur()
        act()
      }
      return b
    }
    const light = el('details', {}, el('summary', {}, 'Light'), actions.daylight)
    this.note.setAttribute('role', 'status')
    this.root.append(
      el('div', { className: 'photo-grid' }),
      el('div', { className: 'photo-bar' }, button('Take photo', 'primary', actions.take), button('Done', '', actions.leave), this.lens, light, this.keys, this.note),
    )
    window.addEventListener('keydown', (e) => {
      if (this.root.hidden || e.code !== 'Enter' || e.repeat || (e.target instanceof HTMLElement && e.target.matches('button,input,select,summary'))) return
      e.preventDefault()
      actions.take()
    })
  }

  showKeys(mapping: Keys): void {
    const hints = [['Drag', 'look'], ['W A S D', 'move'], ['Space C', 'up / down'], ['Wheel', 'zoom'], ['Enter', 'take'], ['Esc', 'done']] as const
    // The one stick of one hand looks.
    const still = device.now === 'pad' && (scene.hands === 'left' || scene.hands === 'right')
    this.keys.replaceChildren(...hints.filter(([key]) => !still || (key !== 'W A S D' && key !== 'Wheel')).map(([key, does]) => el('span', {}, el('kbd', {}, describe(mapping, key, 'photo')), ` ${does}`)))
  }

  /** `fov` is the height of the picture in degrees, shown as the lens a photographer would know. */
  setLens(fov: number): void {
    const text = `${Math.round(12 / Math.tan((fov * Math.PI) / 360))} mm`
    if (this.lens.textContent !== text) this.lens.textContent = text
  }

  say(text: string): void {
    this.note.textContent = text
    this.root.classList.remove('taken')
    void this.root.offsetWidth
    this.root.classList.add('taken')
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => (this.note.textContent = ''), 3500)
  }
}
