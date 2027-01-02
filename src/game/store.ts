import { labels, type Find } from './finds'
import { surveys } from '../site/index'
import { clean } from './name'
import { PLACES } from '../site/places'
import { isScene, learn, readScene } from '../site/coast/scenes'
import type { Activity } from '../sim/types'
import { races } from './races'
import { activities } from './activities'
import { gearList, owns } from './gear'
import { brief, keeping, keepSettingsOnly } from './keeping'
import { dropBrief, forgetMoment, useGeneration } from './moment'
import { createProfile, type Dive, type Profile, type Skill, type Visit } from './profile'

export interface Photo {
  id: string
  blob: Blob
  site: string
  at: number
  depth: number
  activity: Activity
  species: string[]
  caption: string
  /** Angular width for the automatic notebook pictures only. */
  width?: number
}

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const number = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
const id = (v: unknown): v is string => typeof v === 'string' && !!v && v.length <= 120 && !(v in Object.prototype)
const site = (v: unknown): v is string => PLACES.some(p => p.id === v) || isScene(v)
const courses = new Set(Object.values(races).flat().map(c => c.id))
/** Scenes have courses of the same names as surveyed places. */
const kinds = new Set([...courses].map(c => c.split('/')[2]))
const course = (v: string) => {
  const [race, at, kind, ...rest] = v.split('/')
  return courses.has(v) || (race === 'race' && isScene(at) && kinds.has(kind) && !rest.length)
}
const activity = (v: unknown): v is Activity => activities.some(a => a.id === v)
const time = (v: unknown): v is number => number(v) && v < 8.64e15
const entries = (v: unknown) => object(v) ? Object.entries(v).filter(([k]) => id(k)) : []
const dive = (v: unknown): v is Dive =>
  object(v) && site(v.site) && activity(v.activity) && time(v.at) && number(v.depth) && number(v.seconds)

function picture(v: unknown): v is Photo {
  return object(v) && id(v.id) && v.blob instanceof Blob && v.blob.type === 'image/jpeg' && v.blob.size > 0 &&
    site(v.site) && time(v.at) && number(v.depth) && activity(v.activity) && Array.isArray(v.species) &&
    v.species.every(id) && typeof v.caption === 'string' && v.caption.length <= 240 &&
    (v.width === undefined ? !v.id.includes('/') : number(v.width) && v.species.length === 1 && v.id === portrait(v.site, v.species[0]!))
}

export const portrait = (site: string, species: string) => site + '/' + species

export function readProfile(raw: unknown): Profile {
  const p = createProfile()
  if (!object(raw) || raw.version !== 1) return p
  if (typeof raw.name === 'string') p.name = clean(raw.name)
  const { skills, unlocked, look, gear, visit, dives, tracked } = raw
  for (const [key, v] of entries(raw.scenes)) {
    const scene = readScene(v)
    if (scene?.id === key) (p.scenes ??= {})[key] = scene
  }
  if (p.scenes) learn(...Object.values(p.scenes))
  if (Array.isArray(raw.favourites)) p.favourites = [...new Set(raw.favourites.filter(site))] as string[]
  if (id(tracked)) p.tracked = tracked
  if (object(visit) && site(visit.site) && id(visit.entry) && (isScene(visit.site) || surveys[visit.site]?.entries.includes(visit.entry)) && activity(visit.activity))
    p.visit = {
      site: visit.site, entry: visit.entry, activity: visit.activity,
      ...(number(visit.sea) && { sea: Math.floor(visit.sea) }), ...(number(visit.hour) && visit.hour < 24 && { hour: visit.hour }), ...(number(visit.sky) && { sky: Math.floor(visit.sky) }),
    }
  if (p.visit && object(visit) && object(visit.surface)) {
    const { x, z, yaw } = visit.surface
    const coordinate = (n: unknown): n is number => typeof n === 'number' && Math.abs(n) < 1e6
    if (coordinate(x) && coordinate(z) && coordinate(yaw)) p.visit.surface = { x, z, yaw }
  }
  if (Array.isArray(dives)) p.dives = dives.filter(dive).slice(0, 100)
  for (const k of Object.keys(p.skills) as Skill[]) {
    const value = object(skills) && skills[k]
    if (number(value)) p.skills[k] = Math.min(1, value)
  }
  if (Array.isArray(unlocked)) p.unlocked = [...new Set(unlocked.filter(id))]
  for (const k of ['skin', 'hair', 'hairColour', 'swimwear', 'swimwearColour', 'swimwearPattern'] as const) {
    if (object(look) && id(look[k])) p.look[k] = look[k]
  }
  if (object(raw.stowed)) p.stowed = { bag: raw.stowed.bag === true, recorder: raw.stowed.recorder === true }
  for (const group of ['ghosts', 'guests'] as const) {
    for (const [key, v] of entries(raw[group])) {
      if (!object(v) || !course(key) || !activity(v.activity) || !number(v.seconds) || !number(v.step) || v.step < 0.1 ||
        !Array.isArray(v.path) || !v.path.length || v.path.length > 30000 || v.path.length % 5 ||
        !v.path.every(n => Number.isSafeInteger(n) && Math.abs(n) < 1e8) || Math.abs(v.path.length / 5 * v.step - v.seconds) > v.step + 0.05) continue
      ;(p[group] ??= {})[key] = { activity: v.activity, seconds: v.seconds, step: v.step, path: v.path }
    }
  }
  for (const [key, v] of entries(raw.familiar)) {
    if (object(v) && site(v.site) && id(v.species) && id(v.name) && time(v.first) && time(v.last) && number(v.times))
      (p.familiar ??= {})[key] = { site: v.site, species: v.species, name: v.name, first: v.first, last: v.last, times: v.times }
  }
  for (const [k, v] of entries(raw.finds)) {
    if (!object(v) || !site(v.site) || !time(v.at) || !id(v.name) || !id(v.kind) || !Object.hasOwn(labels, v.kind)) continue
    const note: Find = { name: v.name, site: v.site, at: v.at, kind: v.kind as Find['kind'] }
    if (note.kind === 'sound') {
      if (typeof v.audio !== 'string' || v.audio.length > 250000 || !/^data:audio\/(webm|mp4|ogg)(;codecs=[a-z0-9.]+)?;base64,[A-Za-z0-9+/]+=*$/i.test(v.audio)) continue
      note.audio = v.audio
    }
    ;(p.finds ??= {})[k] = note
  }
  for (const [k, v] of entries(raw.totals)) if (number(v)) p.totals[k] = v
  for (const [k, v] of entries(raw.met)) {
    if (object(v) && time(v.first) && site(v.site) && number(v.times))
      p.met[k] = { first: v.first, site: v.site, times: v.times, photo: id(v.photo) ? v.photo : undefined }
  }
  for (const [k, v] of entries(raw.goals)) {
    if (object(v) && number(v.progress) && v.progress <= 1)
      p.goals[k] = { progress: v.progress, done: v.progress === 1 && time(v.done) ? v.done : undefined }
  }
  for (const item of gearList) {
    if (owns(p, item) && object(gear) && gear[item.slot] === item.id) p.gear[item.slot] = item.id
  }
  for (const [k, v] of entries(raw.records)) {
    if (object(v) && number(v.value) && time(v.at) && site(v.site))
      p.records[k] = { value: v.value, at: v.at, site: v.site }
  }
  return p
}

// Inside the write transaction, add only this tab's new distance, dives and sightings.
export function combine(saved: Profile, before: Profile, now: Profile): Profile {
  for (const [key, run] of Object.entries(now.ghosts ?? {})) {
    if ((saved.ghosts?.[key]?.seconds ?? Infinity) > run.seconds) (saved.ghosts ??= {})[key] = run
  }
  for (const [key, run] of Object.entries(now.guests ?? {})) {
    if (JSON.stringify(run) !== JSON.stringify(before.guests?.[key])) (saved.guests ??= {})[key] = run
  }
  for (const [key, note] of Object.entries(now.familiar ?? {})) {
    const old = before.familiar?.[key], current = saved.familiar?.[key]
    if (!current) (saved.familiar ??= {})[key] = note
    else {
      current.times += note.times - (old?.times ?? 0)
      current.last = Math.max(note.last, current.last)
      if (note.name !== old?.name) current.name = note.name
    }
  }
  for (const tool of ['bag', 'recorder'] as const) {
    if (!!before.stowed?.[tool] !== !!now.stowed?.[tool]) (saved.stowed ??= {})[tool] = !!now.stowed?.[tool]
  }
  for (const [key, note] of Object.entries(now.finds ?? {})) {
    if (before.finds?.[key]?.at !== note.at && (saved.finds?.[key]?.at ?? -1) <= note.at) (saved.finds ??= {})[key] = note
  }
  for (const k of Object.keys(now.skills) as Skill[]) {
    const start = before.skills[k], end = now.skills[k]
    if (end <= start) continue
    // Practice closes a fraction of the remaining gap to full skill.
    const gain = (end - start) / (1 - start)
    saved.skills[k] = saved.skills[k] <= start ? end : saved.skills[k] + (1 - saved.skills[k]) * gain
  }
  for (const [k, v] of Object.entries(now.totals)) saved.totals[k] = (saved.totals[k] ?? 0) + (v - (before.totals[k] ?? 0))
  for (const [k, v] of Object.entries(now.goals)) if ((saved.goals[k]?.progress ?? -1) < v.progress) saved.goals[k] = v
  for (const [k, v] of Object.entries(now.records)) {
    const was = saved.records[k]
    if (!was || (k.startsWith('race/') ? v.value < was.value : v.value > was.value)) saved.records[k] = v
  }
  for (const [k, v] of Object.entries(now.met)) {
    const was = saved.met[k]
    const extra = v.times - (before.met[k]?.times ?? 0)
    if (!was) saved.met[k] = v
    else if (extra) saved.met[k] = { ...(was.first < v.first ? was : v), photo: v.photo, times: was.times + extra }
  }
  saved.unlocked = [...new Set([...saved.unlocked, ...now.unlocked])]
  if (now.dives?.length) {
    const log = new Map((saved.dives ?? []).map(d => [d.at, d]))
    for (const d of now.dives) log.set(d.at, d)
    saved.dives = [...log.values()].sort((a, b) => b.at - a.at).slice(0, 100)
  }
  for (const group of ['gear', 'look'] as const) {
    const next = now[group] as Record<string, string>, old = before[group] as Record<string, string>
    const out = saved[group] as Record<string, string>
    for (const k of Object.keys({ ...old, ...next })) {
      if (old[k] === next[k]) continue
      if (next[k]) out[k] = next[k]
      else delete out[k]
    }
  }
  if (now.scenes) saved.scenes = { ...saved.scenes, ...now.scenes }
  if (before.favourites || now.favourites) {
    const favourites = new Set(saved.favourites)
    for (const id of before.favourites ?? []) if (!now.favourites?.includes(id)) favourites.delete(id)
    for (const id of now.favourites ?? []) if (!before.favourites?.includes(id)) favourites.add(id)
    saved.favourites = [...favourites]
  }
  if (now.name !== before.name && now.name !== undefined) saved.name = now.name
  if (now.tracked !== before.tracked) saved.tracked = now.tracked
  if (JSON.stringify(now.visit) !== JSON.stringify(before.visit)) saved.visit = now.visit
  return saved
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('bluebound', 3)
    request.onupgradeneeded = e => {
      if (e.oldVersion < 1) request.result.createObjectStore('profile')
      if (e.oldVersion < 2) request.result.createObjectStore('photos', { keyPath: 'id' })
      if (e.oldVersion < 3) request.result.createObjectStore('pending', { autoIncrement: true })
    }
    request.onerror = () => reject(request.error)
    request.onblocked = () => {
      request.onsuccess = () => request.result.close()
      reject(new Error('Storage blocked'))
    }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => db.close()
      resolve(db)
    }
  })
}

function done(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
  })
}

// Page teardown can stop JS before a read-modify-write finishes. Replay committed
// changes in order, clearing them only in the transaction that applies them.
async function replay(db: IDBDatabase) {
  const tx = db.transaction(['profile', 'photos', 'pending'], 'readwrite')
  const pending = tx.objectStore('pending')
  const slot = tx.objectStore('profile')
  const photos = tx.objectStore('photos')
  const generation = slot.get('generation')
  const saved = slot.get('player')
  const changes = pending.getAll()
  changes.onsuccess = () => {
    if (!changes.result.length) return
    const p = readProfile(saved.result)
    const edits = new Map<string, Photo | undefined>()
    const captions = new Map<string, string>()
    for (const change of changes.result) {
      if (!object(change) || change.stamp !== (generation.result ?? '')) continue
      combine(p, readProfile(change.before), readProfile(change.now))
      if (!Array.isArray(change.edits)) continue
      for (const edit of change.edits) {
        if (!object(edit) || !id(edit.id)) continue
        if (typeof edit.caption === 'string' && edit.caption.length <= 240) {
          captions.set(edit.id, edit.caption)
          continue
        }
        if (edit.photo === undefined) edits.set(edit.id, undefined)
        else if (picture(edit.photo) && edit.id === edit.photo.id &&
          (edit.photo.width === undefined || edit.photo.width > (edits.get(edit.id)?.width ?? 0))) edits.set(edit.id, edit.photo)
      }
    }
    slot.put(p, 'player')
    for (const [id, caption] of captions) {
      if (edits.has(id)) {
        const photo = edits.get(id)
        if (photo) photo.caption = caption
      } else {
        const old = photos.get(id)
        old.onsuccess = () => {
          if (picture(old.result)) photos.put({ ...old.result, caption })
        }
      }
    }
    for (const [id, photo] of edits) {
      if (!photo) photos.delete(id)
      else if (photo.width === undefined) photos.put(photo)
      else {
        const old = photos.get(id)
        old.onsuccess = () => {
          if (!picture(old.result) || (old.result.width ?? 0) < photo.width!) photos.put(photo)
        }
      }
    }
    pending.clear()
  }
  await done(tx)
  return generation.result ?? ''
}

/** What was done in this tab since it stopped keeping progress for good, if anything. */
function briefly(): Profile | undefined {
  try {
    const text = keeping() === 'all' ? null : brief.read('profile')
    return text ? readProfile(JSON.parse(text)) : undefined
  } catch {
    return undefined
  }
}

/** What was kept, or nothing where the browser keeps nothing. */
export async function lastProfile(): Promise<Profile | undefined> {
  if (keeping() === 'guest') return briefly()
  let db
  try {
    db = await open()
    useGeneration(await replay(db))
    const tx = db.transaction('profile')
    const request = tx.objectStore('profile').get('player')
    await done(tx)
    return briefly() ?? readProfile(request.result)
  } catch {
    return undefined
  } finally {
    db?.close()
  }
}

export const lastVisit = async (): Promise<Visit | undefined> => (await lastProfile())?.visit

/** Notes the name of a newcomer, and where they begin, before the game itself has started. */
export async function enrol(name: string, to: string): Promise<void> {
  let db
  try {
    db = await open()
    const tx = db.transaction('profile', 'readwrite')
    const slot = tx.objectStore('profile')
    const saved = slot.get('player')
    saved.onsuccess = () => slot.put({ ...readProfile(saved.result), name: clean(name), visit: { site: to, entry: surveys[to]?.entries[0] ?? '', activity: 'swim' } satisfies Visit }, 'player')
    await done(tx)
  } catch {
    // They are asked again next time.
  } finally {
    db?.close()
  }
}

interface Save {
  profile: Profile
  photos: Photo[]
}

// A UTF-8 manifest followed by JPEGs keeps the original blobs out of JS strings.
const limit = 32e6
function manifestOf({ profile, photos }: Save) {
  return new TextEncoder().encode(JSON.stringify({
    bluebound: 1, profile, photos: photos.map(({ blob, ...meta }) => ({ ...meta, size: blob.size })),
  }))
}

export function pack(save: Save, trimmed?: () => void): Blob {
  const { photos } = save
  let manifest = manifestOf(save)
  if (manifest.length + 4 > limit) {
    const profile = { ...save.profile }
    let excess = manifest.length + 4 - limit
    for (const group of ['guests', 'ghosts'] as const) {
      const runs = profile[group] = { ...profile[group] }
      const sizes = Object.entries(runs).map(([key, run]) => ({ key, size: JSON.stringify(run).length }))
      for (const { key, size } of sizes.sort((a, b) => b.size - a.size)) {
        if (excess <= 0) break
        delete runs[key]
        excess -= size + key.length + 3
      }
    }
    manifest = manifestOf({ profile, photos })
    if (manifest.length + 4 > limit) throw Error('The notebook is too large to copy.')
    trimmed?.()
  }
  const header = new DataView(new ArrayBuffer(4))
  header.setUint32(0, manifest.length)
  return new Blob([header, manifest, ...photos.map(p => p.blob)], { type: 'application/octet-stream' })
}

export async function unpack(file: Blob): Promise<Save> {
  const invalid = new Error('This is not a complete Bluebound save.')
  if (file.size < 5) throw invalid
  const offset = 4 + new DataView(await file.slice(0, 4).arrayBuffer()).getUint32(0)
  if (offset > file.size || offset > limit) throw invalid
  const data: unknown = JSON.parse(await file.slice(4, offset).text())
  if (!object(data) || data.bluebound !== 1 || !object(data.profile) || data.profile.version !== 1 || !Array.isArray(data.photos)) throw invalid
  const profile = readProfile(data.profile)
  if (object(data.profile.skills) && Object.keys(data.profile.skills).some((k) => !(k in profile.skills))) throw invalid
  for (const key of ['ghosts', 'guests', 'familiar'] as const) {
    const v = data.profile[key]
    if (v !== undefined && (!object(v) || Object.keys(v).length !== Object.keys(profile[key] ?? {}).length)) throw invalid
  }
  const finds = data.profile.finds
  if (finds !== undefined && (!object(finds) || Object.keys(finds).length !== Object.keys(profile.finds ?? {}).length)) throw invalid
  for (const k of ['met', 'goals', 'records', 'totals', 'gear', 'look'] as const) {
    const v = data.profile[k]
    if (!object(v) || Object.keys(v).length !== Object.keys(profile[k]).length) throw invalid
  }
  const { skills, visit, dives, tracked } = data.profile
  if (!object(skills) || Object.entries(profile.skills).some(([k, value]) => value !== (skills[k] ?? 0))) throw invalid
  if (data.profile.favourites !== undefined && (!Array.isArray(data.profile.favourites) || profile.favourites?.length !== data.profile.favourites.length)) throw invalid
  if (object(visit) && (['sea', 'sky', 'hour'] as const).some(key => visit[key] !== profile.visit?.[key])) throw invalid
  if (object(visit) && visit.surface !== undefined && !profile.visit?.surface) throw invalid
  if (visit !== undefined && !profile.visit || tracked !== undefined && !profile.tracked) throw invalid
  if (dives !== undefined && (!Array.isArray(dives) || profile.dives?.length !== dives.length)) throw invalid
  if (!Array.isArray(data.profile.unlocked) || data.profile.unlocked.length !== profile.unlocked.length) throw invalid
  let start = offset
  const photos: Photo[] = []
  for (const v of data.photos) {
    if (!object(v) || !number(v.size) || !Number.isSafeInteger(v.size)) throw invalid
    const blob = file.slice(start, start + v.size, 'image/jpeg')
    const photo = { ...v, blob }
    if (!picture(photo) || blob.size !== v.size || v.size < 4) throw invalid
    const markers = await new Blob([blob.slice(0, 2), blob.slice(-2)]).arrayBuffer()
    if (new DataView(markers).getUint32(0) !== 0xffd8ffd9) throw invalid
    photos.push(photo)
    start += v.size
  }
  if (start !== file.size || new Set(photos.map(p => p.id)).size !== photos.length) throw invalid
  return { profile, photos }
}

async function encodePhoto({ blob, ...meta }: Photo) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let data = ''
  for (let i = 0; i < bytes.length; i += 16384) data += String.fromCharCode(...bytes.subarray(i, i + 16384))
  return { ...meta, data: btoa(data) }
}

function guestPhotos(): Photo[] {
  try {
    const saved = JSON.parse(brief.read('album') ?? '[]')
    return saved.map(({ data, ...meta }: Awaited<ReturnType<typeof encodePhoto>>) => ({
      ...meta, blob: new Blob([Uint8Array.from(atob(data), ch => ch.charCodeAt(0))], { type: 'image/jpeg' }),
    })).filter(picture)
  } catch {
    return []
  }
}

export class Store {
  readonly photos = new Map<string, Photo>()
  private db?: IDBDatabase
  private generation = ''
  private before = createProfile()
  private timer?: number
  private changed = new Set<string>()
  private captions = new Set<string>()
  private writes = 0
  private album?: Promise<void>
  onReplace = () => {}
  onLook = () => {}
  onHide = () => {}

  get persistent() { return !!this.db && keeping() === 'all' }

  constructor(readonly profile: Profile, private notice: (text: string) => void) {}

  async load(): Promise<void> {
    if (keeping() !== 'guest') {
      try {
        this.db = await open()
        await this.refresh()
      } catch {
        this.fallback()
      }
    }
    if (keeping() === 'guest') for (const p of guestPhotos()) this.photos.set(p.id, p)
    const since = briefly()
    if (since) this.apply({ profile: since, photos: [...this.photos.values()] }, this.generation)
    const hide = () => {
      this.onHide()
      void this.flush()
    }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) hide()
      else if (keeping() === 'all') void this.refresh().catch(() => this.fallback())
    })
    window.addEventListener('pagehide', hide)
  }

  private fallback() {
    this.db?.close()
    this.db = undefined
    this.notice('Storage unavailable. Progress stays in this tab. Export a copy in the notebook.')
    this.notice = () => {}
  }

  private apply({ profile, photos }: Save, generation: string) {
    const { gear, look } = this.profile
    const changedLook = JSON.stringify(look) !== JSON.stringify(profile.look)
    for (const key of Object.keys(look) as (keyof typeof look)[]) delete look[key]
    Object.assign(look, profile.look)
    for (const slot of Object.keys(gear) as (keyof typeof gear)[]) delete gear[slot]
    Object.assign(gear, profile.gear)
    Object.assign(this.profile, { name: undefined, ghosts: undefined, guests: undefined, familiar: undefined, favourites: undefined, scenes: undefined, finds: undefined, stowed: undefined, visit: undefined, tracked: undefined, dives: undefined }, profile, { gear, look })
    this.before = structuredClone(profile)
    const replaced = generation !== this.generation
    useGeneration(generation)
    this.generation = generation
    this.photos.clear()
    for (const p of photos) this.photos.set(p.id, p)
    if (changedLook) this.onLook()
    if (replaced) this.onReplace()
  }

  private async refresh(afresh = false) {
    if (!this.db) return
    const writes = this.writes
    await replay(this.db)
    const tx = this.db.transaction(['profile', 'photos'])
    const p = tx.objectStore('profile').get('player')
    const generation = tx.objectStore('profile').get('generation')
    const photos = tx.objectStore('photos').getAll()
    await done(tx)
    if (writes !== this.writes) return
    const stamp = generation.result ?? ''
    const saved = readProfile(p.result)
    if (afresh || stamp !== this.generation) {
      this.changed.clear()
      this.captions.clear()
    }
    const profile = !afresh && stamp === this.generation ? combine(structuredClone(saved), this.before, this.profile) : saved
    const pending = new Map([...this.changed, ...this.captions].map(id => [id, this.photos.get(id)]))
    this.apply({ profile, photos: photos.result.filter(picture) }, stamp)
    if (profile !== saved) this.before = saved
    for (const [id, photo] of pending) {
      if (this.captions.has(id) && !this.photos.has(id)) this.captions.delete(id)
      else if (photo) this.photos.set(id, photo)
      else this.photos.delete(id)
    }
  }

  save() {
    this.timer ??= window.setTimeout(() => void this.flush(), 500)
  }

  put(photo: Photo) {
    this.photos.set(photo.id, photo)
    this.changed.add(photo.id)
    this.save()
  }

  caption(id: string, caption: string) {
    const photo = this.photos.get(id)
    if (!photo) return
    photo.caption = caption
    if (!this.changed.has(id)) this.captions.add(id)
    this.save()
  }

  delete(id: string) {
    this.captions.delete(id)
    this.photos.delete(id)
    this.changed.add(id)
    this.save()
  }

  async flush(): Promise<void> {
    clearTimeout(this.timer)
    this.timer = undefined
    if (keeping() !== 'all') {
      brief.write('profile', JSON.stringify(this.profile))
      if (keeping() === 'guest' && (this.changed.size || this.captions.size)) {
        this.changed.clear()
        this.captions.clear()
        const photos = [...this.photos.values()]
        this.album = Promise.all(photos.map(encodePhoto)).then(saved => {
          if (this.album !== writing) return
          if (!brief.tryWrite('album', JSON.stringify(saved))) this.notice('Tab storage full. New photos may be lost on travel.')
        })
        const writing = this.album
      }
      return this.album
    }
    if (!this.db) return
    const now = structuredClone(this.profile)
    const before = this.before
    const edits = [
      ...[...this.changed].map(id => ({ id, photo: this.photos.get(id) })),
      ...[...this.captions].map(id => ({ id, photo: null, caption: this.photos.get(id)!.caption })),
    ]
    if (!edits.length && JSON.stringify(before) === JSON.stringify(now)) return
    this.changed.clear()
    this.captions.clear()
    this.before = now
    this.writes++
    try {
      const stamp = this.generation
      const db = this.db
      const tx = db.transaction('pending', 'readwrite')
      tx.objectStore('pending').add({ stamp, before, now, edits })
      tx.commit?.()
      await done(tx)
      const stored = await replay(db)
      if (stored !== stamp && this.generation === stamp) await this.refresh()
    } catch {
      this.fallback()
    }
  }

  /** Stops keeping progress, or starts again from what was kept before that. */
  async settingsOnly(on: boolean): Promise<void> {
    if (keeping() === 'guest' || on === (keeping() === 'settings')) return
    if (on) {
      await this.flush()
      keepSettingsOnly(true)
      dropBrief()
      return
    }
    clearTimeout(this.timer)
    this.timer = undefined
    brief.remove('profile')
    dropBrief()
    keepSettingsOnly(false)
    await this.refresh(true).catch(() => this.fallback())
  }

  async addShared(copy: Save) {
    const photos = copy.photos.filter(p => p.width === undefined).map(p => ({ ...p, id: crypto.randomUUID() }))
    const runs = copy.profile.ghosts ?? {}
    const merge = (profile: Profile, existing: Photo[]) => {
      profile.guests = { ...profile.guests, ...runs }
      return manifestOf({ profile, photos: [...existing, ...photos] }).length + 4 <= limit
    }
    await this.flush()
    if (this.db) {
      await replay(this.db)
      const tx = this.db.transaction(['profile', 'photos'], 'readwrite')
      const slot = tx.objectStore('profile'), album = tx.objectStore('photos')
      const stamp = slot.get('generation'), player = slot.get('player'), all = album.getAll()
      let accepted = false
      all.onsuccess = () => {
        if ((stamp.result ?? '') !== this.generation) return
        const profile = readProfile(player.result)
        if (!merge(profile, all.result.filter(picture))) return
        slot.put(profile, 'player')
        for (const photo of photos) album.add(photo)
        accepted = true
      }
      await done(tx)
      if ((stamp.result ?? '') !== this.generation) throw Error('Profile changed')
      if (!accepted) return
      await this.refresh()
    } else {
      if (!merge({ ...this.profile }, [...this.photos.values()])) return
      this.profile.guests = { ...this.profile.guests, ...runs }
      for (const p of photos) this.photos.set(p.id, p)
    }
    return { photos: photos.length, runs: Object.keys(runs).length }
  }

  async export(trimmed?: () => void): Promise<Blob> {
    await this.flush()
    if (keeping() === 'all') await this.refresh().catch(() => this.fallback())
    return pack({ profile: this.profile, photos: [...this.photos.values()] }, trimmed)
  }

  async replace(save: Save = { profile: createProfile(), photos: [] }): Promise<void> {
    const generation = crypto.randomUUID()
    this.writes++
    if (this.db) {
      const tx = this.db.transaction(['profile', 'photos', 'pending'], 'readwrite')
      tx.objectStore('pending').clear()
      const slot = tx.objectStore('profile')
      slot.put(generation, 'generation')
      slot.put(save.profile, 'player')
      const photos = tx.objectStore('photos')
      photos.clear()
      for (const p of save.photos) photos.put(p)
      await done(tx)
    }
    this.changed.clear()
    this.captions.clear()
    brief.remove('profile')
    if (keeping() === 'guest') {
      this.album = undefined
      brief.remove('album')
      for (const p of save.photos) this.changed.add(p.id)
    }
    this.apply(save, generation)
    forgetMoment()
  }
}
