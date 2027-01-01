import type { Entry } from '../life/catalogue'
import { el } from './dom'

export interface Page extends Entry {
  id: string
}

interface Sighting {
  /** A small picture from the moment it was seen. */
  photo: string
  /** How large it was in view, so that only a better look replaces the picture. */
  width: number
}

const BETTER = 1.2

/** The animals of a place, and the ones met so far. It lasts until the browser tab is closed. */
export class Notebook {
  readonly root = el('dialog', { className: 'panel notebook' })
  onClose = () => {}
  /** The key that opened it also closes it. */
  key = ''
  private readonly found: Record<string, Sighting> = {}
  private readonly store: string
  private readonly pages: Page[] = []

  constructor(site: string, private readonly place: string) {
    this.store = `bluebound.notebook.${site}`
    try {
      Object.assign(this.found, JSON.parse(sessionStorage.getItem(this.store) ?? '{}'))
    } catch {
      // A notebook that cannot be read starts empty.
    }
    this.root.setAttribute('aria-label', 'Notebook')
    this.root.addEventListener('cancel', (e) => {
      e.preventDefault()
      this.close()
    })
    this.root.addEventListener('keydown', (e) => {
      if (e.code !== this.key || e.repeat) return
      e.preventDefault()
      // Or the same press would open it again.
      e.stopPropagation()
      this.close()
    })
  }

  include(pages: Iterable<Page>): void {
    this.pages.push(...pages)
  }

  /** Whether a picture of this animal, so wide in view, is worth taking. */
  wants(id: string, width: number): boolean {
    const had = this.found[id]
    return this.pages.some((p) => p.id === id) && (!had || width > had.width * BETTER)
  }

  /** Returns the page if this is the first time the animal has been seen. */
  add(id: string, photo: string, width: number): Page | undefined {
    const first = !this.found[id]
    this.found[id] = { photo, width }
    try {
      sessionStorage.setItem(this.store, JSON.stringify(this.found))
    } catch {
      // It then lasts only until the page is left.
    }
    return first ? this.pages.find((p) => p.id === id) : undefined
  }

  show(): void {
    const close = el('button', { type: 'button', className: 'primary' }, 'Close')
    close.onclick = () => this.close()
    const met = this.pages.filter((p) => this.found[p.id])
    const unmet = this.pages.filter((p) => !this.found[p.id])
    const list = (pages: Page[]) =>
      el('ul', {}, ...pages.map((page) => {
        const sighting = this.found[page.id]
        const text = el('div', {}, el('h3', {}, page.name), el('p', { className: 'latin' }, page.latin), el('p', {}, sighting ? page.note : page.where ?? ''))
        return el('li', { className: sighting ? '' : 'unmet' }, sighting ? el('img', { src: sighting.photo, alt: '' }) : el('span', { className: 'blank' }), text)
      }))
    this.root.replaceChildren(
      el('header', {}, el('h2', {}, 'Notebook'), close),
      el('p', {}, met.length === this.pages.length ? `You have met every animal listed at ${this.place}.` : `${met.length} of ${this.pages.length} animals met at ${this.place}. Swim close and look at one for a moment to add it.`),
      ...(met.length ? [list(met)] : []),
      ...(unmet.length ? [el('h2', { className: 'later' }, met.length ? 'Still to find' : 'Who lives here'), list(unmet)] : []),
    )
    this.root.showModal()
    this.root.scrollTop = 0
  }

  private close(): void {
    this.root.close()
    this.onClose()
  }
}
