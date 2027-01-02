import { device } from '../input/device'
import { spell } from './spell'
import { markings } from '../life/marks'
import type { Creature } from '../sim/types'
import { labels } from '../game/finds'
import { frightening } from '../life/calm'
import { quiet, speak } from './speech'
import { Habitat } from '../game/habitat'
import { activities, rideable } from '../game/activities'
import type { Game } from '../game/game'
import { duration } from '../game/records'
import { createProfile } from '../game/profile'
import { guest, keeping } from '../game/keeping'
import { pack, portrait, Store, unpack, type Photo } from '../game/store'
import { FISH, LARGE, placeOf, SMALL, type Entry } from '../life/catalogue'
import { WAYS } from '../life/birds'
import type { Glimpse } from '../life/notice'
import type { FishInfo } from '../life/fish/species'
import { nameOf } from '../input/keys'
import { everywhere, placeBy } from '../site/coast/scenes'
import { survey } from './chart'
import { pagesOf } from '../site/sealife'
import type { SiteInfo } from '../site/site'
import { el } from './dom'
import { act, explain, pick, type Row } from './rows'
import { foot, type Screen } from './screens'
import { factsOf, known, labelOf, recognitionRange, type Fact } from './study'
import { Tabs } from './tabs'
import { entryOf, pageOf } from './traits'
import { distanceIn, lengthIn, speedIn } from './units'

export interface Page extends Entry {
  id: string
}

const place = (site: string) => placeBy(site)?.name ?? site
const activity = (id: string) => activities.find(a => a.id === id)?.name ?? id
const date = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

async function residents(site: string): Promise<Page[]> {
  const read = async (name: string) => (await fetch(import.meta.env.BASE_URL + 'sites/' + site + '/' + name + '.json')).json()
  const [info, fish]: [SiteInfo, FishInfo] = placeBy(site)?.approximate
    ? await survey(site).then(({ info }) => [info, info.fish!])
    : await Promise.all([read('site'), read('fish')])
  const large = new Set<string>()
  if (info.hunter) large.add(info.hunter)
  for (const home of info.honu ?? []) large.add(home.species === 'hawksbill' ? 'Hawksbill turtle' : 'Green turtle')
  for (const { species } of info.grazers ?? []) large.add(species)
  if (info.eagleRay) large.add('Eagle ray')
  if (info.stingrays?.length) large.add('Southern stingray')
  for (const { species } of info.seaLions ?? []) large.add(species ?? 'California sea lion')
  for (const { species } of [...(info.seals ?? []), ...(info.pods ?? [])]) large.add(species)
  if (info.frost?.colony) large.add('Gentoo penguin')
  if (info.leopardSharks?.length) large.add('Leopard shark')
  if (info.grayWhale) large.add('Gray whale')
  if (info.offshore?.spinners) large.add('Spinner dolphin')
  if (info.offshore?.singer || info.offshore?.traveller) large.add('Humpback whale')
  if (info.polar) for (const a of ['Gentoo penguin', ...info.polar.seals.map(s => s.species), ...(info.polar.whales ?? []).map(w => w.species ?? 'Humpback whale')]) large.add(a)
  const small = [...(info.polar ? ['Antarctic krill', 'Red sea star', 'Antarctic sea urchin'] : []), ...(info.birds ?? []).flatMap(b => WAYS[b.kind].name ?? []), ...pagesOf(info.small), ...(info.crayfish ? ['Signal crayfish'] : [])]
  return [...Array.from(large, id => ({ id, ...LARGE[id]! })), ...small.map(id => ({ id, ...SMALL[id]! })), ...fish.species.map(r => ({ id: r.id, ...FISH[r.id], where: placeOf(r, info.waters?.body) }))].map(page => ({ ...page, ...info.notes?.[page.id] }))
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

/** What is kept of every visit: the animals, photographs, dives, and the save itself. */
export class Notebook implements Screen {
  readonly root = el('section', { className: 'notebook' })
  readonly reach = 0.78
  readonly scenery = true
  readonly binding = 'notebook'
  back = () => {}
  private store?: Store
  habitat!: Habitat
  private game!: Game
  private readonly pages = new Map<string, Page[]>()
  private readonly urls = new Map<Blob, string>()
  private readonly body = el('div', { className: 'book-body' })
  private readonly tabs = new Tabs(['Animals', 'Photographs', 'Dives', 'Finds', 'Save', 'Known'], (to, byHand) => this.turn(to, byHand))
  private selected: string
  /** The photograph that is open. */
  private opened: Photo | undefined

  constructor(private site: string, private readonly notes?: SiteInfo['notes']) {
    this.pages.set(site, [])
    this.selected = site
    this.root.setAttribute('role', 'dialog')
    this.root.setAttribute('aria-label', 'Notebook')
    this.root.append(
      el('header', {}, el('h2', {}, 'Notebook'), this.tabs.root),
      this.body,
      foot([['↑ ↓ ← →', 'Move'], ['Enter', 'Open'], ['Q E', 'Tab']], { label: 'Back', go: () => this.opened ? this.escape() : this.back() }),
    )
  }

  connect(game: Game, store: Store) {
    this.game = game
    this.habitat = new Habitat(game)
    this.store = store
    for (const { id: site } of everywhere()) {
      const key = 'bluebound.notebook.' + site
      try {
        const data = sessionStorage.getItem(key)
        if (!data) continue
        for (const [id, old] of Object.entries<{ width: number; photo: string }>(JSON.parse(data))) {
          if (!entryOf(id) || !Number.isFinite(old?.width) || store.photos.has(portrait(site, id))) continue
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
    this.pages.get(this.site)!.push(...Array.from(pages, (p) => ({ ...p, ...this.notes?.[p.id] })))
  }

  follow(id: string): void {
    const page = this.pages.get(this.site)!.find((p) => p.id === id)
    if (page) this.habitat.follow(page)
  }

  private readonly arrived = Date.now()
  /** What was in plain view at the last look, and how far off. */
  visible: ReadonlyMap<string, number> = new Map()

  observe(glimpses: Glimpse[]) {
    const visible = new Map<string, number>()
    for (const { id, away } of glimpses) {
      if (!this.visible.has(id)) this.game.events.send('seen', { species: id, first: !this.game.profile.met[id], away })
      visible.set(id, away)
    }
    this.visible = visible
  }

  wants(id: string, width: number): boolean {
    if (!this.store) return false
    const had = this.store.photos.get(portrait(this.site, id))
    return this.pages.get(this.site)!.some(p => p.id === id) && (!had || width > (had.width ?? 0) * 1.2)
  }

  add(id: string, blob: Blob, width: number): Page | undefined {
    const { profile, swimmer, stage } = this.game
    const key = portrait(this.site, id)
    const store = this.store!
    const first = !store.photos.has(key)
    const { x, y, z } = swimmer.position
    const at = Date.now()
    store.put({ id: key, blob, site: this.site, at, species: [id], width, caption: '',
      activity: swimmer.activity, depth: Math.max(0, stage.waterAt(x, z) - y) })
    const met = profile.met[id] ??= { first: at, site: this.site, times: 0 }
    if (this.habitat.id === id) this.habitat.stop()
    met.photo = key
    met.times++
    return first ? this.pages.get(this.site)!.find(p => p.id === id) : undefined
  }

  open(): void {
    this.opened = undefined
    this.tabs.go(this.tabs.at, false)
  }

  close(): void {
    quiet()
    this.clear()
  }

  escape(): false | void {
    if (!this.opened) return false
    const { id } = this.opened
    this.opened = undefined
    this.photographs(id)
  }

  key(e: KeyboardEvent): boolean {
    return this.tabs.key(e)
  }

  private turn(to: number, focus: boolean): void {
    this.opened = undefined
    this.clear()
    if (!this.store) this.write(el('p', {}, 'Your notebook could not be opened. Reload the page to try again.'))
    else if (to === 0) void this.animals()
    else if (to === 1) this.photographs()
    else if (to === 2) this.dives()
    else if (to === 3) this.finds()
    else if (to === 5) this.knownAnimals()
    else this.saves()
    if (focus) this.first()
  }

  private first(): void {
    const item = this.body.querySelector<HTMLElement>('[data-first]') ?? this.body.querySelector<HTMLElement>('[data-item]')
    item?.focus()
  }

  private write(...nodes: HTMLElement[]): void {
    this.body.replaceChildren(...nodes)
  }

  private clear(): void {
    this.body.querySelector('audio')?.pause()
    this.body.replaceChildren()
    for (const url of this.urls.values()) URL.revokeObjectURL(url)
    this.urls.clear()
  }

  private image(p: Photo, alt: string): HTMLImageElement {
    let src = this.urls.get(p.blob)
    if (!src) {
      src = URL.createObjectURL(p.blob)
      this.urls.set(p.blob, src)
    }
    return el('img', { src, alt, decoding: 'async' })
  }

  private async animals(): Promise<void> {
    const { store } = this
    const site = this.selected
    const where = pick({
      name: 'Place', help: '', options: everywhere().map((p) => ({ value: p.id, label: p.name })), read: () => this.selected,
      write: (id) => {
        this.selected = id
        void this.fillAnimals(grid, page, count)
      },
    })
    const grid = el('div', { className: 'species' }), page = el('article', { className: 'page' }), count = el('p', { className: 'small' })
    this.write(el('div', { className: 'book' }, el('div', { className: 'shelf' }, el('div', { className: 'lines' }, where.root), count, grid), page))
    if (store) await this.fillAnimals(grid, page, count, site)
  }

  private async fillAnimals(grid: HTMLElement, page: HTMLElement, count: HTMLElement, site = this.selected): Promise<void> {
    let pages = this.pages.get(site)
    grid.replaceChildren()
    page.replaceChildren()
    if (!pages) {
      count.textContent = 'Reading the list of animals…'
      try {
        pages = await residents(site)
        this.pages.set(site, pages)
      } catch {
        count.textContent = 'This list could not be loaded. Check your connection, then choose the place again.'
        return
      }
      if (this.selected !== site || !grid.isConnected) return
    }
    if (this.game.settings.calmAnimals) pages = pages.filter(p => !frightening(p.name))
    const photos = this.store!.photos
    const met = (p: Page) => photos.get(portrait(site, p.id))
    const order = [...pages.filter(met), ...pages.filter((p) => !met(p))]
    count.textContent = `${pages.filter(met).length} of ${pages.length} met here. Look at an animal for a moment to add it, and press ${nameOf(this.game.settings.keys.inspect)} to study it.`
    grid.replaceChildren(...order.map((p) => {
      const photo = met(p)
      const tile = el('button', { type: 'button', className: photo ? 'tile' : 'tile unmet' }, ...(photo ? [this.image(photo, '')] : []), el('span', {}, p.name))
      tile.dataset.item = ''
      tile.onfocus = () => this.about(page, p, photo)
      tile.onclick = () => this.about(page, p, photo)
      return tile
    }))
    if (order[0]) this.about(page, order[0], met(order[0]))
  }

  /** The page of one animal, as full as it has been watched. */
  private about(page: HTMLElement, entry: Page, photo: Photo | undefined): void {
    const { id, name, latin, note, where } = entry
    const { settings, profile } = this.game
    const seconds = profile.totals[`watched:${id}`] ?? 0
    speak(settings, name + '. ' + (photo ? note : where ?? 'Not met yet.'))
    const animal = pageOf(id)
    const facts = factsOf(animal, animal.length ?? 1, settings.units)
    const open = (line: Fact) => !!photo && known(line, seconds)
    const sizes = animal.length === undefined ? ['size', 'weight'] : []
    const rows = (Object.keys(facts) as (keyof typeof facts)[]).filter((line) => facts[line] !== undefined && (!settings.calmAnimals || !frightening(facts[line]!)) && !sizes.includes(line))
    const follow = act(this.habitat.id === id ? 'Stop following' : 'Follow on compass', '', () => {
      if (this.habitat.id === id) this.habitat.stop()
      else if (!this.habitat.follow(entry)) {
        follow.root.textContent = this.game.herd.season?.present(id, 0) === false ? 'Try another month in Explore. ' + this.game.herd.season.note : 'No sightings nearby. Try again later.'
        return
      }
      if (this.game.mode === 'menu') this.back()
      else this.game.play()
    })
    page.replaceChildren(
      ...(photo ? [this.image(photo, name)] : []),
      el('div', {}, el('h3', {}, name), el('p', { className: 'latin' }, latin)),
      el('p', { className: 'story' }, photo ? note : `Not met yet. ${where ?? ''}`),
      ...(!photo && this.selected === this.site ? [follow.root] : []),
      ...(photo ? [
        el('dl', {}, ...rows.flatMap((line) => [el('dt', {}, labelOf(animal, line)), el('dd', { className: open(line) ? '' : 'unknown' }, open(line) ? facts[line]! : 'Not seen yet')])),
        ...(known('facts', seconds) ? animal.facts.filter(f => !settings.calmAnimals || !frightening(f)).map((f) => el('p', { className: 'story' }, f)) : []),
      ] : []),
    )
  }

  recognise(a: Creature, away: number, canvas: HTMLCanvasElement, atLens?: Glimpse) {
    if (!this.store || away > recognitionRange(a.length)) return
    const { profile, hud, swimmer } = this.game
    const key = this.site + ':' + a.id
    const book = profile.familiar ??= {}
    const at = Date.now(), old = book[key]
    if (old && old.last >= this.arrived && at - old.last < 60000) return
    const note = book[key] = { site: this.site, species: a.species, first: old?.first ?? at, last: at,
      name: old?.name ?? a.species + ' ' + (Object.keys(book).length + 1), times: (old?.times ?? 0) + 1 }
    hud.say((old ? 'Seen again · ' : 'Notebook → Known · ') + note.name + ' · ' + markings(a.id).description, 5)
    this.game.save()
    if (old && this.store.photos.has(portrait(this.site, key))) return
    const photo = document.createElement('canvas')
    photo.width = 480
    photo.height = 300
    const fov = this.game.cameras.camera.fov * Math.PI / 180
    const target = atLens ? Math.max(0.32, atLens.width / Math.tan(fov / 2)) * canvas.height : canvas.width
    const w = Math.min(canvas.width, canvas.height * 1.6, target), h = w / 1.6
    const left = Math.max(0, Math.min(canvas.width - w, (1 + (atLens?.u ?? 0)) * canvas.width / 2 - w / 2))
    const top = Math.max(0, Math.min(canvas.height - h, (1 - (atLens?.v ?? 0)) * canvas.height / 2 - h / 2))
    photo.getContext('2d')!.drawImage(canvas, left, top, w, h, 0, 0, photo.width, photo.height)
    const activity = swimmer.activity
    photo.toBlob(blob => {
      if (blob && profile.familiar?.[key]) this.store!.put({ id: portrait(this.site, key), site: this.site, species: [key], width: 1,
        at, blob, depth: Math.max(0, this.game.environment.sea.level - a.position.y), activity, caption: '' })
    }, 'image/jpeg', 0.9)
  }

  private knownAnimals() {
    const list = el('div', { className: 'lines' }), page = el('article', { className: 'page' })
    for (const [key, note] of Object.entries(this.game.profile.familiar ?? {})) {
      if (this.game.settings.calmAnimals && frightening(note.species)) continue
      const photo = this.store!.photos.get(portrait(note.site, key))
      const show = () => {
        const name = el('input', { type: 'text', value: note.name, maxLength: 32, ariaLabel: 'Animal name' })
        name.dataset.item = ''
        const letters = el('div', { className: 'spell', hidden: true })
        name.onkeydown = e => {
          if (e.key !== 'Enter') return
          e.preventDefault()
          if (device.now !== 'pad') return row.focus()
          name.value = ''
          spell(letters, name, 'Done', () => {}, () => { rename(); row.focus() })
        }
        const rename = name.onchange = () => {
          const note = this.game.profile.familiar?.[key]
          if (!note) return
          const chosen = name.value.trim()
          if (chosen && !(chosen in Object.prototype)) note.name = chosen
          name.value = note.name
          row.querySelector('.line-name')!.textContent = note.name
          this.game.save()
        }
        page.replaceChildren(...(photo ? [this.image(photo, note.species)] : []), name, letters,
          el('p', {}, note.species + ' · ' + markings(key.slice(note.site.length + 1)).description),
          el('p', {}, place(note.site) + ' · First met ' + date(note.first)),
          el('p', {}, note.times === 1 ? 'Seen once' : 'Seen ' + note.times + ' times · Last ' + date(note.last)))
      }
      const row = act(note.name, '', () => { show(); page.querySelector('input')!.focus() }).root
      row.onfocus = show
      list.append(row)
      if (!page.childElementCount) show()
    }
    if (!list.childElementCount) return this.write(el('p', { className: 'empty' }, 'Study a large animal or take its photograph close enough to see its spots. Give it a name here and look for it again.'))
    this.write(el('div', { className: 'book' }, el('div', { className: 'shelf' }, list), page))
  }

  private photographs(at?: string): void {
    this.clear()
    const photos = [...this.store!.photos.values()].filter((p) => p.width === undefined && (!this.game.settings.calmAnimals || !p.species.some(frightening))).sort((a, b) => b.at - a.at)
    if (!photos.length) return this.write(el('p', { className: 'empty' }, `No photographs yet. Press ${nameOf(this.game.settings.keys.photo)} while you swim to hold the world still and take one.`))
    const grid = el('div', { className: 'prints' }, ...photos.map((p) => {
      const tile = el('button', { type: 'button', className: 'tile' }, this.image(p, ''), el('span', {}, p.caption || place(p.site)))
      tile.dataset.item = ''
      if (p.id === at) tile.dataset.first = ''
      tile.onclick = () => this.photograph(p)
      return tile
    }))
    this.write(grid)
    if (at !== undefined) this.first()
  }

  private photograph(p: Photo): void {
    const store = this.store!
    this.opened = p
    this.clear()
    const caption = el('input', { type: 'text', maxLength: 240, value: p.caption, placeholder: 'Write a caption', ariaLabel: 'Caption' })
    caption.dataset.item = ''
    caption.oninput = () => store.caption(p.id, caption.value)
    const animals = p.species.map((id) => entryOf(id)?.name ?? id)
    const facts: [string, string][] = [['Place', place(p.site)], ['Taken', date(p.at)], ['Depth', lengthIn(p.depth, this.game.settings.units, 1)], ['While', activity(p.activity)], ...(animals.length ? [['In view', animals.join(', ')] as [string, string]] : [])]
    const back = act('Back to all photographs', '', () => this.escape())
    back.root.dataset.first = ''
    this.write(el('div', { className: 'print' },
      this.image(p, p.caption || `${place(p.site)}, ${date(p.at)}`),
      el('div', { className: 'page' }, caption, el('dl', {}, ...facts.flatMap(([a, b]) => [el('dt', {}, a), el('dd', {}, b)])),
        el('div', { className: 'lines' }, back.root,
          act('Save to this device', '', () => download(p.blob, `Bluebound ${new Date(p.at).toISOString().slice(0, 19).replace(/[T:]/g, '-')}.jpg`)).root,
          act('Share photograph', 'Keep a copy your friend can import.', () => download(pack({ profile: createProfile(), photos: [p] }), 'Photograph.bluebound')).root,
          act('Delete', '', () => {
            store.delete(p.id)
            this.escape()
            this.first()
          }, '', 'Delete for good? Press again').root)),
    ))
    this.first()
  }

  private dives(): void {
    const { records, totals, dives = [] } = this.store!.profile
    const { units } = this.game.settings
    const best = (key: string) => records[key]?.value ?? 0
    const long = (key: string) => lengthIn(best(key), units, 1)
    const stats: [string, string][] = [
      ['Time in the water', duration(totals.water ?? 0)], ['Distance swum', distanceIn(totals.metres ?? 0, units)], ['Longest swim without a stop', distanceIn(best('swim'), units)],
      ['Dives', String(totals.dives ?? 0)], ['Deepest dive', long('depth')], ['Deepest freedive', long('freedive')], ['Longest dive', duration(best('duration'))], ['Longest on one breath', duration(best('breath'))], ['Deepest on a line', long('line')], ['Longest breath held at the surface', duration(best('static'))],
      ...(!totals.rides && !rideable(this.game.site.info) ? [] : [['Waves ridden', String(totals.rides ?? 0)], ['Longest ride', best('ride') ? `${best('ride').toFixed(1)} s, ${distanceIn(best('rideMetres'), units)}` : 'None yet']] as [string, string][]),
      ...(totals.tubed ? [['Floated in a tube', distanceIn(totals.tubed, units)]] as [string, string][] : []),
      ['Distance paddled', distanceIn(totals.paddled ?? 0, units)], ['Distance sailed', distanceIn(totals.sailed ?? 0, units)],
      ['Fastest under sail', best('sailSpeed') ? speedIn(best('sailSpeed'), units) : 'None yet'], ['Longest stand on a paddleboard', duration(best('stand'))],
    ]
    const recent = dives.slice(0, 40)
    const deepest = Math.max(3, ...recent.map((d) => d.depth))
    const longest = Math.max(10, ...recent.map((d) => d.seconds))
    const drawn = recent.map((d) => {
      const line = el('i')
      line.style.height = `${(d.depth / deepest) * 100}%`
      line.style.flexGrow = String(0.35 + d.seconds / longest)
      return line
    }).reverse()
    const log = el('table', {}, el('thead', {}, el('tr', {}, ...['When', 'Where', 'Activity', 'Depth', 'Time'].map((t) => el('th', {}, t)))),
      el('tbody', {}, ...recent.map((d) => el('tr', {}, ...[date(d.at), place(d.site), activity(d.activity), lengthIn(d.depth, units, 1), duration(d.seconds)].map((t) => el('td', {}, t))))))
    const scroll = el('div', { className: 'log', tabIndex: 0 }, ...(recent.length ? [log] : [el('p', {}, 'Dive down and come up again. Each dive is written here.')]))
    scroll.dataset.item = ''
    this.write(el('div', { className: 'book' },
      el('dl', { className: 'sums' }, ...stats.flatMap(([a, b]) => [el('dt', {}, a), el('dd', {}, b)])),
      el('div', { className: 'page dives' }, ...(recent.length > 1 ? [el('div', { className: 'soundings', title: '' }, ...drawn), el('p', { className: 'small' }, `Your last ${recent.length} dives, latest on the right. Longer lines went deeper, down to ${lengthIn(deepest, units, 1)}, and wider ones lasted longer.`)] : []), scroll),
    ))
  }

  private finds(): void {
    const { profile, settings } = this.game
    const notes = Object.values(profile.finds ?? {}).filter(n => !settings.calmAnimals || !frightening(n.name)).sort((a, b) => b.at - a.at)
    const sources = new Set(notes.filter(n => n.kind === 'sound').map(n => n.name)).size
    const player = el('audio', { controls: true, hidden: true, volume: settings.volume })
    const title = el('h3', {}, `${notes.length} ${notes.length === 1 ? 'entry' : 'entries'} · ${sources} sound ${sources === 1 ? 'source' : 'sources'}`)
    const text = el('p', {}, `Use ${nameOf(settings.keys.use)} beside a find. Take out the recorder with ${nameOf(settings.keys.recorder)}, aim and hold ${nameOf(settings.keys.use)} for three seconds. Each place keeps the latest take of each sound.`)
    const rows = notes.map(n => act(n.name + ' · ' + labels[n.kind], place(n.site), () => {
      title.textContent = n.name
      text.textContent = [place(n.site), date(n.at), labels[n.kind]].join(' · ')
      player.hidden = !n.audio
      player.pause()
      if (n.audio) {
        player.src = n.audio
        void player.play().catch(() => { text.textContent += ' · Cannot play this recording here.' })
      }
    }).root)
    this.write(el('div', { className: 'book' },
      el('div', { className: 'shelf' }, el('div', { className: 'lines' }, ...rows)),
      el('div', { className: 'page' }, title, text, player)))
  }

  private saves(): void {
    const store = this.store!
    const note = el('p', { className: 'swimmer-status' })
    note.setAttribute('role', 'status')
    const file = el('input', { type: 'file', hidden: true, accept: '.bluebound' })
    let chosen: Awaited<ReturnType<typeof unpack>> | undefined
    let reading = 0
    const shared = el('input', { type: 'file', hidden: true, accept: '.bluebound' })
    shared.onchange = async () => {
      const file = shared.files?.[0]
      shared.value = ''
      if (!file) return
      try {
        const added = await store.addShared(await unpack(file))
        note.textContent = added
          ? 'Added photographs (' + added.photos + ') and runs (' + added.runs + '). Choose Friend in Goals → Races → Race ghost.'
          : 'These photographs and runs would make your copy too large. Nothing was added.'
      } catch { note.textContent = 'Could not read the shared file.' }
    }
    const replace = act('Put the copy in its place', 'Your progress and photographs here are replaced by those in the file.', () => {
      if (!chosen) return
      void store.replace(chosen).then(() => (note.textContent = 'Your copy is back in place.'), () => (note.textContent = 'The copy could not be written. Nothing was lost. Try again.'))
      chosen = undefined
      replace.root.hidden = true
    }, 'primary')
    replace.root.hidden = true
    file.onchange = async () => {
      const from = file.files?.[0]
      file.value = ''
      if (!from) return
      const request = ++reading
      chosen = undefined
      replace.root.hidden = true
      note.textContent = 'Reading the copy…'
      try {
        const copy = await unpack(from)
        if (request !== reading) return
        chosen = copy
        replace.root.hidden = false
        replace.root.focus()
        note.textContent = `${from.name} is ready.`
      } catch {
        if (request !== reading) return
        note.textContent = 'That file is not a Bluebound copy. Nothing was changed.'
      }
    }
    const keep = act('Keep a copy', 'Downloads one file with your progress and photographs. Do this before you clear the data of this site or change computers.', async () => {
        try {
          let trimmed = false
          download(await store.export(() => { trimmed = true }), 'Bluebound.bluebound')
          note.textContent = trimmed ? 'The copy is in your downloads. Some large race ghosts were left out to make it fit.' : 'The copy is in your downloads.'
        } catch {
          note.textContent = 'Your notebook is too large to copy. Try removing some photographs.'
        }
      })
    const erase = act('Erase everything', 'Progress, records and photographs of every place, on this device.', () => {
        reading++
        chosen = undefined
        replace.root.hidden = true
        void store.replace().then(() => (note.textContent = 'Everything was erased.'), () => (note.textContent = 'It could not be erased. Try again.'))
      }, '', 'Erase for good? Press again')
    const rows: Row[] = [
      keep,
      act('Bring back a copy', 'Opens a file that you kept earlier.', () => file.click()),
      replace,
      act('Share best runs', 'Only race ghosts are included.', () => {
        download(pack({ profile: { ...createProfile(), ghosts: this.game.profile.ghosts }, photos: [] }), 'Race ghosts.bluebound')
      }),
      act('Add from a friend', 'Copy ghosts and photographs from a Bluebound file. Your records stay yours.', () => shared.click()),
      erase,
    ]
    const name = el('h3'), text = el('p')
    const list = el('div', { className: 'lines' }, ...rows.filter((r) => keeping() === 'all' || r === keep || (r === erase && !guest)).map((r) => r.root))
    explain(list, (help) => {
      name.textContent = help.name
      text.textContent = help.text
    })
    this.write(el('div', { className: 'book' }, el('div', { className: 'shelf' }, list, file, shared), el('div', { className: 'page' }, name, text, note,
      el('p', { className: 'small' }, guest ? 'This is a guest outing. All of it ends with the outing, and the owner’s notebook is not touched.' : keeping() === 'settings' ? 'Only settings are kept. What you do now ends with this tab. Keep everything again under Settings.' : store.persistent ? 'Your progress is kept in this browser.' : 'This browser does not let the game keep anything. Your progress ends with this tab, so keep a copy.'))))
  }
}
