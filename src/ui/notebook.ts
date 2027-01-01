import { activities } from '../game/activities'
import type { Game } from '../game/game'
import { duration } from '../game/records'
import { portrait, Store, unpack, type Photo } from '../game/store'
import { FISH, LARGE, placeOf, type Entry } from '../life/catalogue'
import type { Glimpse } from '../life/notice'
import type { FishInfo } from '../life/fish/species'
import { PLACES } from '../site/places'
import type { SiteInfo } from '../site/site'
import { el } from './dom'
import { button, tabs } from './goals'

export interface Page extends Entry {
  id: string
}

const species = (id: string) => LARGE[id] ?? FISH[id as keyof typeof FISH]
const place = (site: string) => PLACES.find(p => p.id === site)?.name ?? site
const activity = (id: string) => activities.find(a => a.id === id)?.name ?? id
const date = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

async function residents(site: string): Promise<Page[]> {
  const read = async (name: string) => (await fetch(import.meta.env.BASE_URL + 'sites/' + site + '/' + name + '.json')).json()
  const [info, fish]: [SiteInfo, FishInfo] = await Promise.all([read('site'), read('fish')])
  const large = new Set<string>()
  for (const home of info.honu ?? []) large.add(home.species === 'hawksbill' ? 'Hawksbill turtle' : 'Green turtle')
  if (info.eagleRay) large.add('Eagle ray')
  if (info.stingrays?.length) large.add('Southern stingray')
  if (info.seaLions?.length) large.add('California sea lion')
  if (info.leopardSharks?.length) large.add('Leopard shark')
  if (info.offshore) large.add('Spinner dolphin').add('Humpback whale')
  return [...Array.from(large, id => ({ id, ...LARGE[id]! })), ...fish.species.map(r => ({ id: r.id, ...FISH[r.id], where: placeOf(r) }))]
}

function jpeg(data: string) {
  if (!data.startsWith('data:image/jpeg;base64,')) throw new Error('Invalid sighting')
  const bytes = Uint8Array.from(atob(data.slice(23)), c => c.charCodeAt(0))
  return new Blob([bytes], { type: 'image/jpeg' })
}

function download(blob: Blob, name: string) {
  const link = el('a', { href: URL.createObjectURL(blob), download: name })
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}

export class Notebook {
  readonly root = el('dialog', { className: 'panel logbook' })
  onClose = () => {}
  key = ''
  private store!: Store
  private game!: Game
  private readonly pages = new Map<string, Page[]>()
  private readonly urls: string[] = []
  private readonly body = el('section', { className: 'log-body' })
  private readonly sections = ['Wildlife', 'Photos', 'Dive log', 'Save']
  private selected: string

  constructor(private site: string, private name: string) {
    this.pages.set(site, [])
    this.selected = site
    this.root.setAttribute('aria-label', 'Field notebook')
    this.root.oncancel = e => { e.preventDefault(); this.close() }
    this.root.onkeydown = e => {
      if (e.code !== this.key || e.repeat || e.target instanceof HTMLInputElement) return
      e.preventDefault()
      e.stopPropagation()
      this.close()
    }
  }

  connect(game: Game, store: Store) {
    this.game = game
    this.store = store
    for (const { id: site } of PLACES) {
      const key = 'bluebound.notebook.' + site
      try {
        const data = sessionStorage.getItem(key)
        if (!data) continue
        for (const [id, old] of Object.entries<{ width: number; photo: string }>(JSON.parse(data))) {
          if (!species(id) || !Number.isFinite(old?.width) || store.photos.has(portrait(site, id))) continue
          const at = Date.now()
          store.put({ id: portrait(site, id), site, blob: jpeg(old.photo), width: old.width, species: [id], depth: 0, activity: 'swim', at, caption: '' })
          game.profile.met[id] ??= { first: at, site, times: 1, photo: portrait(site, id) }
        }
        void store.flush().then(() => { if (store.persistent) sessionStorage.removeItem(key) }).catch(() => {})
      } catch {
        // A damaged old tab must not prevent a new visit.
      }
    }
  }

  include(pages: Iterable<Page>): void {
    this.pages.get(this.site)!.push(...pages)
  }

  private visible = new Set<string>()
  observe(glimpses: Glimpse[]) {
    const visible = new Set<string>()
    for (const { id, away } of glimpses) {
      if (!this.visible.has(id)) this.game.events.send('seen', { species: id, first: !this.game.profile.met[id], away })
      visible.add(id)
    }
    this.visible = visible
  }

  wants(id: string, width: number): boolean {
    if (!this.store) return false
    const had = this.store.photos.get(portrait(this.site, id))
    return this.pages.get(this.site)!.some(p => p.id === id) && (!had || width > (had.width ?? 0) * 1.2)
  }

  add(id: string, photo: string, width: number): Page | undefined {
    const { profile, swimmer, stage } = this.game
    const key = portrait(this.site, id)
    const first = !this.store.photos.has(key)
    const { x, y, z } = swimmer.position
    const at = Date.now()
    this.store.put({ id: key, blob: jpeg(photo), site: this.site, at, species: [id], width, caption: '',
      activity: swimmer.activity, depth: Math.max(0, stage.waterAt(x, z) - y) })
    const met = profile.met[id] ??= { first: at, site: this.site, times: 0 }
    met.photo = key
    met.times++
    return first ? this.pages.get(this.site)!.find(p => p.id === id) : undefined
  }

  show(): void {
    this.tab('Wildlife')
    this.root.showModal()
    this.root.scrollTop = 0
  }

  private tab(name: string) {
    this.clear()
    this.root.replaceChildren(
      el('header', {}, el('h2', {}, 'Field notebook'), button('Close', () => this.close())),
      tabs(this.sections, name, tab => this.tab(tab)), this.body,
    )
    if (name === 'Wildlife') void this.wildlife(this.selected)
    if (name === 'Photos') this.journal()
    if (name === 'Dive log') this.log()
    if (name === 'Save') this.saves()
  }

  private image(p: Photo, alt: string) {
    const src = URL.createObjectURL(p.blob)
    this.urls.push(src)
    return el('img', { src, alt, loading: 'lazy' })
  }

  private async wildlife(site: string) {
    this.selected = site
    this.clear()
    const select = el('select', { ariaLabel: 'Place' }, ...PLACES.map(p => el('option', { value: p.id, selected: p.id === site }, p.name)))
    select.onchange = () => void this.wildlife(select.value)
    const count = el('p', {}, 'Reading the checklist…')
    this.body.append(select, count)
    let pages = this.pages.get(site)
    if (!pages) {
      try {
        pages = await residents(site)
        this.pages.set(site, pages)
      } catch {
        count.textContent = 'Could not open this checklist. Try choosing the place again.'
        return
      }
    }
    if (!this.body.contains(count)) return
    const seen = el('ul', { className: 'sightings' }), missing = el('ul', { className: 'sightings' })
    for (const page of pages) {
      const p = this.store.photos.get(portrait(site, page.id))
      const item = el('li', {}, el('div', {}, el('h3', {}, page.name), el('em', {}, page.latin), el('p', {}, p ? page.note : page.where ?? '')))
      if (p) item.prepend(this.image(p, page.name))
      if (p) seen.append(item)
      else missing.append(item)
    }
    count.textContent = seen.childElementCount + ' of ' + pages.length + ' met at ' + (site === this.site ? this.name : place(site)) + '. Watch quietly to record a sighting.'
    if (seen.childElementCount) this.body.append(seen)
    if (missing.childElementCount) this.body.append(el('h3', {}, 'Still to find'), missing)
  }

  private journal() {
    this.clear()
    const list = el('div', { className: 'prints' })
    const photos = [...this.store.photos.values()].filter(p => p.width === undefined).sort((a, b) => b.at - a.at)
    for (const p of photos) {
      const show = button(p.caption || place(p.site), () => this.large(p))
      show.prepend(this.image(p, ''))
      list.append(show)
    }
    this.body.append(photos.length ? list : el('p', {}, 'Take a photo in photo mode to keep it here.'))
  }

  private large(p: Photo) {
    this.clear()
    const caption = el('input', { type: 'text', maxLength: 240, value: p.caption, placeholder: 'Write a caption', ariaLabel: 'Photo caption' })
    caption.oninput = () => this.store.put({ ...p, caption: caption.value })
    const meta = [place(p.site), date(p.at), p.depth.toFixed(1) + ' m', activity(p.activity), ...p.species.map(id => species(id)?.name ?? id)]
    this.body.append(this.image(p, p.caption || place(p.site)), el('p', {}, meta.join(' · ')), caption,
      el('nav', {}, button('Back to photos', () => this.journal()), button('Download', () => download(p.blob, 'Bluebound ' + p.at + '.jpg')),
        button('Delete', () => {
          if (!confirm('Delete this photo from your journal?')) return
          this.store.delete(p.id)
          this.journal()
        })))
  }

  private log() {
    const { records, totals, dives } = this.store.profile
    const seconds = (key: string) => duration(records[key]?.value ?? 0)
    const metres = (key: string) => (records[key]?.value ?? 0).toFixed(1) + ' m'
    const stats = [
      ['Time in the water', duration(totals.water ?? 0)], ['Distance swum', (totals.metres ?? 0).toFixed(1) + ' m'],
      ['Longest continuous swim', metres('swim')], ['Dives', String(totals.dives ?? 0)], ['Deepest dive', metres('depth')],
      ['Deepest freedive', metres('freedive')], ['Longest dive', seconds('duration')], ['On one breath', seconds('breath')],
      ['Rides', String(totals.rides ?? 0)], ['Longest ride', seconds('ride')], ['Farthest ride', metres('rideMetres')],
    ] as const
    this.body.append(el('dl', {}, ...stats.map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd', {}, v)))), el('h3', {}, 'Recent dives'))
    if (!dives?.length) this.body.append(el('p', {}, 'Surface after a dive to log it here.'))
    for (const d of dives ?? []) this.body.append(el('p', {}, [date(d.at), place(d.site), activity(d.activity), d.depth.toFixed(1) + ' m', duration(d.seconds)].join(' · ')))
  }

  private saves() {
    const note = el('output')
    const file = el('input', { type: 'file', hidden: true, accept: '.bluebound' })
    file.onchange = async () => {
      const chosen = file.files?.[0]
      if (!chosen) return
      file.value = ''
      try {
        const save = await unpack(chosen)
        if (!confirm('Replace your progress and photos with this save?')) return
        await this.store.replace(save)
        note.textContent = 'Save restored.'
      } catch {
        note.textContent = 'Could not restore that file. Your current save is unchanged.'
      }
    }
    const text = this.store.persistent ? 'Progress and photos stay in this browser. Export a copy before clearing site data.'
      : 'Storage is unavailable. Export your progress before leaving this tab.'
    this.body.append(el('p', {}, text), file,
      el('nav', {}, button('Export save', async () => download(await this.store.export(), 'Bluebound.bluebound')),
        button('Import save', () => file.click()), button('Erase save', async () => {
          if (!confirm('Erase all progress, records and photos for every place on this device?')) return
          try {
            await this.store.replace()
            note.textContent = 'Progress and photos erased.'
          } catch {
            note.textContent = 'Could not erase your save. Try again.'
          }
        })), note)
  }

  private clear() {
    this.body.replaceChildren()
    for (const url of this.urls) URL.revokeObjectURL(url)
    this.urls.length = 0
  }

  private close(): void {
    this.clear()
    this.root.close()
    this.onClose()
  }
}
