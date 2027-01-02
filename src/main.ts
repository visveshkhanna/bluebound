import { inMonth, shift, today } from './sim/day'
import { dampAt, flood, follow, levelAt, lifted, tideOf } from './sim/tide'
import { safeSurface } from './game/return'
import { bodiesOf, keepMoment, lastMoment, profileGeneration, putBack, type Moment } from './game/moment'
import { where } from './ui/whereabouts'
import { quiet } from './ui/speech'
import { currentMonth, season } from './site/seasons'
import { fallback, offline, supported, updateNotice, upgrade } from './ui/offline'
import { clockFace, DaylightControls } from './ui/daylight'
import { BaySound } from './sound/bay'
import { handheld } from './input/device'
import { watchLayout } from './input/keys'
import { atHelm, createBoat, point } from './sim/boat'
import { CRAFTS, dropCraft, HULLS, onHull } from './sim/craft'
import { CALLED } from './game/crafts'
import { Line3, Vector3 } from 'three/webgpu'
import type { Sex } from './people/manner'
import { Company } from './people/company'
import { Controls } from './input/controls'
import { surveys } from './site/index'
import { addressOf, PLACES, type Place } from './site/places'
import { placeBy, placeIn } from './site/coast/scenes'
import { loadScene, Unmade } from './site/coast/maker'
import { loadSite, quietOf, swellOf, under, type Site } from './site/site'
import { lidoOf } from './site/pool'
import { watersOf } from './site/waters'
import { Herd } from './life/minds/herd'
import { FISH, LARGE, placeOf } from './life/catalogue'
import { traitsOf } from './life/traits'
import { Attention, LINGER, type Candidate } from './life/notice'
import { AFLOAT, createSwimmer, createWorld, step, within } from './sim/step'
import type { Environment, Gear, Intent, Swimmer, Vec3, World } from './sim/types'
import { Atlas } from './ui/atlas'
import { el } from './ui/dom'
import { SHARED } from './ui/credits'
import { DebugOverlay } from './ui/debug'
import { DronePanel, type DronePlace } from './ui/drone'
import { Hud } from './ui/hud'
import { ExploreScreen } from './ui/explore'
import { MapScreen } from './ui/map'
import { ActivityScreen, CreditsScreen, Loading, Menu, plainScreen, type Choices } from './ui/menus'
import { Notebook } from './ui/notebook'
import { FamilyScreen } from './ui/family'
import { Options } from './ui/options'
import { PhotoPanel } from './ui/photo'
import { foot, Screens, type Screen } from './ui/screens'
import { hold, loadSettings, saveSettings, type Settings } from './ui/settings'
import { trial } from './game/trial'
import { Sketch, SHAPE } from './ui/sketch'
import { SwimmerScreen } from './ui/swimmer'
import { tideNow } from './ui/tidetable'
import { leaveFor, takeTrip } from './ui/visit'
import { Welcome, type Arrival } from './ui/welcome'
import { enrol, lastProfile } from './game/store'
import './ui/style.css'
import './ui/hud.css'
import './ui/touch.css'
import { skies } from './view/weather'
import { CameraRig } from './view/cameras'
import { Avatar } from './view/character/avatar'
import { loadMotions, type Motions } from './view/character/motion'
import { Drone } from './view/drone'
import { Fish } from './view/life/fish/fish'
import { FixedClock, Flotilla, Interpolated, Fleet } from './view/loop'
import { herdSights } from './view/life/large/sights'
import { largeAnimals } from './view/life/large/animals'
import { TROPICAL } from './view/medium'
import { Stage } from './view/stage'
import { features } from './game/features'
import { summon } from './game/minds'
import { Events } from './game/events'
import type { Feature, Game } from './game/game'
import { activities } from './game/activities'
import { guest, inviteGuest, keeping, keepSettingsOnly, seeGuestOff } from './game/keeping'
import { setAfloat } from './game/begin'
import { activityOf, type Begin } from './game/doing'
import { Handling } from './game/handling'
import { Interface } from './game/interface'
import { createProfile } from './game/profile'
import { icy } from './site/sealife'

const ME = 'me'
/** Decides who is on the beach, what they do, and where the fish are. */
const SEED = 7
const PEOPLE = `${import.meta.env.BASE_URL}people/`

const app = document.querySelector<HTMLElement>('#app')!
const settings = loadSettings()
keepSettingsOnly(settings.keep === 'settings')
const screens = new Screens(settings)
/** Set when this page was opened to swim at once, by choosing the place on another. */
const trip = takeTrip()
const known = trip ? undefined : await lastProfile()
const before = trip ?? known?.visit
const left = trip ? undefined : lastMoment()
const { place: asked, unknown } = placeIn(location.search)
show(settings)
app.append(screens.root)
/** Someone who was never asked their name, and came for no place in particular. */
const arrival = !trip && !location.search.includes('site=') && keeping() === 'all' && known?.name === undefined
  ? await new Promise<Arrival>((done) => screens.only(new Welcome((src, drifts) => screens.picture(src, drifts), { character: settings.character, place: PLACES.find((p) => p.id === (left ?? before)?.site) }, done)))
  : undefined
if (arrival) {
  settings.character = arrival.character
  saveSettings(settings)
  await enrol(arrival.name)
}
const requested = arrival?.place ?? asked ?? placeBy((left ?? before)?.site ?? '') ?? PLACES[0]!
const place = await fallback(requested.id) ?? requested
const loading = new Loading(place, (src, drifts) => screens.picture(src, drifts), settings.calmAnimals)
screens.only(loading)

/** Everything about the look of the screens that can be set. */
function show({ textSize, hudOpacity, highContrast, safeColours, reducedMotion }: Settings): void {
  const { style, classList } = document.documentElement
  style.setProperty('--text', String(textSize))
  style.setProperty('--hud', String(hudOpacity))
  classList.toggle('contrast', highContrast)
  classList.toggle('safe', safeColours)
  classList.toggle('calm', reducedMotion)
}

interface Bodies {
  crowd: ReturnType<typeof Company.unpack>
  first: Avatar
  motions: Motions
}

function run(site: Site, stage: Stage, canvas: HTMLCanvasElement, cameras: CameraRig, { first, motions, crowd }: Bodies): void {
  const environment: Environment = { terrain: site.terrain, sea: site.sea, bounds: site.info.bounds, quiet: quietOf(site.info), tide: tideOf(site.info), waters: watersOf(site.info), ...(site.info.pool && { lido: lidoOf(site.info.pool) }), ...(site.terrain.ice && { ice: site.terrain.ice }) }
  under(environment, site.terrain)
  const controls = new Controls(canvas)
  const avatars: Partial<Record<Sex, Avatar>> = { [first.sex]: first }
  const coming: Partial<Record<Sex, Promise<Avatar>>> = { [first.sex]: Promise.resolve(first) }
  const fetchAvatar = (sex: Sex) =>
    (coming[sex] ??= loadAvatar(sex, motions, stage).catch((error: unknown) => {
      delete coming[sex]
      throw error
    }))
  let human = first
  let company: Company | undefined
  let fish: Fish | undefined
  const hud = new Hud(settings, !!site.info.moorings?.length)
  const sound = new BaySound(settings, stage.ground, site.sea, !!site.info.offshore)
  controls.onLook = () => { if (!flying) hud.guide.look() }
  const debug = new DebugOverlay()
  const added: Feature[] = []
  const clock = new FixedClock()
  const again = before?.site === site.info.id ? before : undefined
  const choices: Choices = {
    sea: Math.min(again?.sea ?? 0, site.info.otherSeas?.length ?? 0),
    entry: (site.info.entries.find((e) => e.id === again?.entry) ?? site.info.entries[0]!).id,
    activity: again?.activity ?? 'swim', character: first.sex, hour: again?.hour ?? 12, pace: trip?.pace,
  }
  stage.weather.choice = skies[again?.sky ?? 0] ?? skies[0]!
  let world: World = createWorld()
  const herd = new Herd(site, SEED)
  herd.enter(world)
  const calendar = {
    read: () => settings.month ?? 0,
    change(month: number) {
      settings.month = month
      saveSettings(settings)
      applyMonth()
      world.day.date = inMonth(today(), month)
      herd.enter(world)
      company?.enter(SEED, entry(), world.day.date)
      gather()
      redraw()
    },
  }
  const droneLight = new DaylightControls(() => world.day, stage.weather, calendar, { tide: environment.tide, units: () => settings.units }, icy(site.info))
  const benchLight = new DaylightControls(() => world.day, stage.weather, calendar, { tide: environment.tide, units: () => settings.units }, icy(site.info))
  const photoLight = new DaylightControls(() => world.day, stage.weather, calendar, { tide: environment.tide, units: () => settings.units }, icy(site.info))
  let torch = false
  let fleet: Fleet
  const flotilla = new Flotilla(() => world.crafts ?? [])
  let drawn: Interpolated
  let mode: 'menu' | 'play' | 'pause' | 'photo' = 'menu'
  let forced: Partial<Intent> | undefined
  let fixed: Parameters<CameraRig['place']> | undefined
  let last = performance.now()
  /** Frames still to draw while the world is held still behind a screen. After those the last one stays up. */
  let fresh = 0
  const redraw = (frames = 4) => (fresh = Math.max(fresh, frames))
  let density = window.devicePixelRatio

  debug.stats.backend = stage.backend
  stage.scene.add(human.object)

  const applySettings = () => {
    hold(settings)
    if (herd.calm !== settings.calmAnimals) {
      herd.calm = settings.calmAnimals
      herd.enter(world)
      notebook.habitat?.stop()
      if (fish) {
        fish.shoals.calm = settings.calmAnimals
        fish.reset()
      }
      hud.clear()
      quiet()
    }
    show(settings)
    controls.keys = settings.keys
    stage.setGraphics(settings)
    panel.showKeys(settings.keys, settings.hints)
    photo.showKeys(settings.keys)
    sound.volume()
    controls.look = settings
    handling.apply()
    cameras.reducedMotion = settings.reducedMotion
    cameras.fov = settings.fov
    saveSettings(settings)
    // Long enough to measure how smoothly it runs now.
    redraw(90)
  }
  const setPlaying = (on: boolean) => {
    redraw()
    quiet()
    sound.play(on)
    mode = on ? 'play' : 'pause'
    if (!on) handling.rest()
    clock.reset()
    arrange()
    if (on) controls.start()
    else controls.stop()
  }

  const drone = new Drone(cameras.camera, site.terrain)
  let flying = false
  let rate = 1
  const arrange = () => {
    hud.root.hidden = mode !== 'play' || flying
    panel.root.hidden = mode !== 'play' || !flying
    atlas.show(mode === 'play' && flying)
    photo.root.hidden = mode !== 'photo'
  }
  const fly = (on: boolean) => {
    if (flying === on) return
    if (on && settings.family) return hud.say('Dev mode is off with the family settings.', 4)
    if (on) note()
    flying = on
    controls.setFree(on)
    drone.stop()
    if (!on) {
      controls.yaw = world.swimmers[ME]!.yaw
      controls.pitch = -0.08
      cameras.reset()
    }
    arrange()
  }
  /** Looks at a point from `away` metres behind, and `up` metres above it. */
  const visit = (x: number, y: number, z: number, yaw: number, away: number, up: number) => {
    drone.stop()
    drone.camera.position.set(x + Math.sin(yaw) * away, y + up, z + Math.cos(yaw) * away)
    controls.yaw = yaw
    controls.pitch = Math.max(-1.5, -Math.atan2(up, away))
  }
  /** Straight down on every region near the shore, or out at sea, in the part of the window the panel leaves free. */
  const overview = (offshore = false) => {
    const regions = site.info.regions.filter((r) => !!r.offshore === offshore)
    const west = Math.min(...regions.map((r) => r.x - r.radius))
    const east = Math.max(...regions.map((r) => r.x + r.radius))
    const north = Math.min(...regions.map((r) => r.z - r.radius))
    const south = Math.max(...regions.map((r) => r.z + r.radius))
    const taken = Math.min(0.7, panel.root.getBoundingClientRect().right / window.innerWidth)
    const tall = 2 * Math.tan(Math.PI / 6)
    const wide = tall * cameras.camera.aspect
    const up = 1.2 * Math.max((south - north) / tall, (east - west) / (wide * (1 - taken)))
    // The drone never looks quite straight down, hence the step back.
    visit((west + east - taken * wide * up) / 2, 0, (north + south) / 2 + 0.07 * up, 0, 0, up)
  }
  const places = (): DronePlace[] => {
    const { entries } = site.info
    return [
      { name: 'Top view', go: () => overview() },
      ...(site.info.regions.some((r) => r.offshore) ? [{ name: 'Deep water', go: () => overview(true) }] : []),
      ...entries.map((e) => ({
        name: e.name,
        // From over the water, looking back at the beach.
        go: () => visit(e.x, stage.groundAt(e.x, e.z), e.z, Math.atan2(e.facing[0] - e.x, e.facing[1] - e.z), 55, 16),
      })),
      {
        name: 'Swimmer',
        go: () => {
          const { x, y, z } = drawn.now.position
          visit(x, y, z, drawn.now.yaw, 6, 2)
        },
      },
    ]
  }
  const drop = (x: number, z: number, y = Infinity) => {
    const { level } = site.sea
    if (site.terrain.walls) ({ x, z } = site.terrain.walls.near(x, z))
    const s = world.swimmers[ME]!
    if (site.terrain.heightAt(x, z) < level) ({ x, z } = within(site.info.bounds, x, z))
    s.passage = undefined
    s.tube = undefined
    s.haul = undefined
    dropCraft(world, s)
    const top = y > level - 0.8 ? (site.terrain.ice?.topAt(x, z) ?? -Infinity) : -Infinity
    const floor = Math.max(top, site.terrain.heightAt(x, z))
    // Deep enough to swim in, or to join an animal that is well under.
    const under = y < level - 0.8
    const swims = level - floor > s.height * AFLOAT
    Object.assign(s.position, { x, y: swims ? Math.min(level - 0.17, Math.max(y, floor + 0.5)) : floor, z })
    Object.assign(s.velocity, { x: 0, y: 0, z: 0 })
    Object.assign(s, swims ? { prone: 1, mode: under ? 'underwater' : 'surface', grounded: false } : { prone: 0, mode: 'walk', grounded: true })
    place()
  }
  /** What the waves are scaled by, as set from the drone. */
  let size = 1
  const seas = [site.info.sea, ...(site.info.otherSeas ?? [])]
  const raise = () => {
    const day = seas[choices.sea]
    const scale = size * (herd.season?.swell ?? 1)
    const { field } = site.sea
    if (field.swells !== day?.swells || field.size !== scale) site.sea.field = swellOf(site.info, site.terrain, day, scale)
    stage.refreshSea()
  }
  const panel = new DronePanel({
    daylight: [droneLight.root, benchLight.root],
    places: places(),
    time: (to) => (rate = to),
    waves(to) {
      size = to
      raise()
    },
    water: site.info.waters?.body && site.info.waters.body !== 'sea' ? 'Water' : 'Sea',
    seas: seas.map((d) => d.name ?? 'Usual day'),
    sea(day) {
      choices.sea = day
      raise()
    },
    land: () => {
      const { x, y, z } = drone.camera.position
      fly(false)
      drop(x, z, y)
    },
    leave: () => fly(false),
  })
  const animalSights = herdSights(site, herd)
  const atlas = new Atlas(canvas, site.info.regions, {
    calm: () => settings.calmAnimals,
    inside: (x, z) => {
      const to = within(site.info.bounds, x, z)
      return to.x === x && to.z === z
    },
    groundAt: stage.landAt,
    level: () => site.sea.level,
    fly: ({ x, y, z }, far) => visit(x, y, z, controls.yaw, far * 1.3, far * 0.35 + 0.2),
    swim({ x, y, z }) {
      fly(false)
      const animal = y < site.sea.level - 0.2
      // Next to an animal, turned so that it shows past the swimmer's own body.
      if (animal) controls.yaw = world.swimmers[ME]!.yaw = Math.PI / 2 + 0.6
      drop(x + (animal ? 2.6 : 0), z, y)
    },
  })
  site.info.moorings?.forEach((_, i) =>
    atlas.add({
      name: 'Boat',
      about: 'Climb the ladder, take the wheel and jump in wherever you like.',
      size: 9,
      where: () => fleet.now[i]!,
      land: () => ({ ...point(fleet.now[i]!, 2.4, 1.35), y: Infinity }),
    }),
  )
  for (const [i, kind] of CRAFTS.entries()) {
    atlas.add({
      name: CALLED[kind].on,
      about: 'Walk up to it, take hold and it goes to the water with you.',
      size: HULLS[kind].length,
      where: () => world.crafts?.[i] ?? { x: NaN, y: 0, z: NaN },
      land: () => ({ ...onHull(world.crafts![i]!, HULLS[kind].beam / 2 + 0.8, 0), y: site.sea.level }),
    })
  }
  const notebook = new Notebook(site.info.id, site.info.notes)
  const met = new Set(animalSights.map((s) => s.species ?? s.name))
  notebook.include([...met].flatMap((id) => (LARGE[id] ? [{ id, ...LARGE[id] }] : [])))
  notebook.back = () => screens.back()
  const open = (screen: Screen) => {
    if (mode !== 'play') return screens.push(screen)
    setPlaying(false)
    screens.only(screen)
  }
  const read = () => open(notebook)

  /** The camera in the player's hands while the world is held still. */
  const tripod = new Drone(cameras.camera, site.terrain)
  tripod.speed = 1.6
  const pose = { yaw: 0, pitch: 0, at: new Vector3() }
  let shutter = false
  const photo = new PhotoPanel({ daylight: photoLight.root, take: () => (shutter = true), leave: () => frameUp(false) })
  const frameUp = (on: boolean) => {
    if (on === (mode === 'photo')) return
    const { camera } = cameras
    if (on) {
      Object.assign(pose, { yaw: controls.yaw, pitch: controls.pitch })
      pose.at.copy(camera.position)
      controls.yaw = camera.rotation.y
      controls.pitch = camera.rotation.x
      tripod.fov = camera.fov
      tripod.stop()
      photoLight.refresh()
    } else {
      controls.yaw = pose.yaw
      controls.pitch = pose.pitch
      if (flying) camera.position.copy(pose.at)
      cameras.reset()
      human.object.visible = true
    }
    mode = on ? 'photo' : 'play'
    clock.reset()
    controls.setFree(on || flying)
    arrange()
  }
  const develop = () => {
    shutter = false
    const { x, y, z } = cameras.camera.position
    const animals = scan(new Attention(murk), LINGER, true)
    for (const g of animals) {
      const a = herd.seen(g.id)
      if (a) notebook.recognise(a, g.away, canvas, g)
    }
    const shot = { species: scan(new Attention(murk), LINGER).map(g => g.id), at: Date.now(), activity: game.swimmer.activity, depth: Math.max(0, stage.waterAt(x, z) - y) }
    canvas.toBlob((blob) => {
      if (!blob) return photo.say('That photo could not be saved. Please try again.')
      game.events.send('photo', { ...shot, blob })
      if (guest) return photo.say('Saved to your notebook until this guest outing ends.')
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = `Bluebound ${site.info.name} ${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.jpg`
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
      photo.say('Saved to your notebook and downloads.')
    }, 'image/jpeg', 0.94)
  }

  let murk = 0.7 * (site.info.water?.clear ?? TROPICAL.clear)[0]!
  const attention = new Attention(murk)
  const sketch = new Sketch()
  const spot = new Vector3()
  let sinceLook = 0
  const sight = new Line3()
  const nearest = new Vector3()
  const part = new Vector3()
  /** Whether the player's own body, from head to heels, hides a point from the eye. */
  const behindMe = (c: Vec3, eye: Vector3) => {
    sight.set(eye, spot.set(c.x, c.y, c.z))
    const { yaw, prone, pitch, height } = drawn.now
    const long = Math.cos(pitch) * prone
    for (const k of [-0.45, -0.22, 0, 0.22, 0.45]) {
      part.copy(human.centre)
      part.x -= Math.sin(yaw) * long * k * height
      part.y += (Math.sin(pitch) * prone + 1 - prone) * k * height
      part.z -= Math.cos(yaw) * long * k * height
      if (sight.closestPointToPoint(part, true, nearest).distanceTo(part) < 0.3) return true
    }
    return false
  }
  const sees = (c: Vec3) => {
    const eye = cameras.camera.position
    if (!cameras.insideHead && behindMe(c, eye)) return false
    const solid = fish?.shoals.bed
    for (let t = 0.1; t < 0.9; t += 0.11) {
      const x = eye.x + (c.x - eye.x) * t, z = eye.z + (c.z - eye.z) * t
      const y = eye.y + (c.y - eye.y) * t
      if (Math.max(solid?.topAt(x, z) ?? -Infinity, stage.groundAt(x, z)) > y || stage.roofAt(x, z) < y || stage.topAt(x, z, 0) > y) return false
    }
    return true
  }
  const scan = (watch: Attention, seconds: number, individuals = false) => {
    const { camera } = cameras
    const eye = camera.position
    const candidates: Candidate[] = individuals ? herd.drawn.map(a => ({ id: a.id, size: a.length, ...a.position })) : animalSights.map((s) => ({ id: s.species ?? s.name, size: s.size ?? 1.2, ...s.where() }))
    // Any of a colony counts, and not only the one that the drone is sent to.
    if (!individuals) for (const a of herd.drawn) if (a.kind === 'penguin' || a.kind === 'seal') candidates.push({ id: a.species, size: a.length, ...a.position })
    if (fish && !individuals) candidates.push(...fish.shoals.around(eye.x, eye.y, eye.z, 9))
    return watch.look(candidates, seconds, eye.y - stage.waterAt(eye.x, eye.z), (c) => {
      const away = spot.set(c.x, c.y, c.z).distanceTo(eye)
      if (spot.applyMatrix4(camera.matrixWorldInverse).z > -0.2) return
      spot.applyMatrix4(camera.projectionMatrix)
      return { u: spot.x, v: spot.y, away }
    }, sees)
  }
  /** Notes any animal the player is looking at, with a picture cut from what has just been drawn. */
  const notice = (seconds: number) => {
    sinceLook += seconds
    if (sinceLook < 0.2) return
    const glimpses = scan(attention, sinceLook)
    sinceLook = 0
    notebook.observe(glimpses)
    const best = glimpses.find((g) => notebook.wants(g.id, g.width))
    if (!best || sketch.busy) return
    const { width, height } = canvas
    const tall = Math.min(height, Math.max(height * 0.14, (best.width / (cameras.camera.fov * Math.PI / 180)) * height * 1.25))
    const wide = Math.min(width, tall * SHAPE)
    const inside = (v: number, most: number) => Math.min(most, Math.max(0, v))
    const cut = {
      x: inside((best.u * 0.5 + 0.5) * width - wide / 2, width - wide), y: inside((0.5 - best.v * 0.5) * height - tall / 2, height - tall),
      width: wide, height: tall,
    }
    sketch.take(canvas, cut).then((picture) => {
      const page = notebook.add(best.id, picture, best.width)
      if (page) hud.toast({ title: page.name, text: 'Added to your notebook', picture })
    }, (error: unknown) => console.error('The sighting could not be sketched.', error))
  }

  const resume = () => {
    screens.only()
    setPlaying(true)
  }
  const back = () => screens.back()
  screens.leave = () => mode === 'pause' && resume()
  screens.spent = () => controls.spent
  const home = () => {
    note()
    fly(false)
    choices.hour = world.day.hour
    arrive()
    arrange()
    screens.only(main)
  }
  const swim = (by = false, begin?: Begin) => {
    if (by) fly(true)
    enter()
    if (!begin || begin.start === 'shore') return
    if (begin.start === 'afloat') {
      if (!setAfloat(game, begin)) hud.say('The water is not safe to begin in just now. Starting from shore.', 5)
      return
    }
    if (entry().aboard || !world.boats?.length) return
    const s = world.swimmers[ME]!
    atHelm(s, world, 0)
    controls.yaw = s.yaw
    place()
  }
  /** Writes down where everything stands, to carry on from. Not from the air, where the swimmer only waits. */
  let swimGeneration = profileGeneration
  const note = () => {
    if (mode === 'menu' || flying) return
    const parts: Moment['parts'] = {}
    for (const f of added) {
      const kept = f.name && f.keep?.()
      if (kept) parts[f.name!] = kept
    }
    keepMoment({
      version: 1, at: Date.now(), site: site.info.id, entry: choices.entry, activity: controls.activity,
      sea: choices.sea, sky: skies.indexOf(stage.weather.choice), month: settings.month ?? 0,
      view: { yaw: mode === 'photo' ? pose.yaw : controls.yaw, pitch: mode === 'photo' ? pose.pitch : controls.pitch, person: cameras.view, torch, stroke: controls.stroke },
      ...bodiesOf(world, ME), parts,
    }, swimGeneration)
  }
  for (const [on, type] of [[document, 'visibilitychange'], [window, 'pagehide']] as const) on.addEventListener(type, () => (type === 'pagehide' || document.hidden) && note())
  const moment = () => {
    const last = lastMoment()
    return last?.site === site.info.id && site.info.entries.some((e) => e.id === last.entry) && seas[last.sea] && activities.some((a) => a.id === last.activity) ? last : undefined
  }
  const carryOn = (m: Moment) => {
    swimGeneration = profileGeneration
    const { view } = m
    Object.assign(choices, { sea: m.sea, entry: m.entry, activity: m.activity, hour: m.day.hour, pace: m.day.speed })
    settings.month = m.month
    saveSettings(settings)
    stage.weather.choice = skies[m.sky] ?? skies[0]!
    stage.weather.settle()
    applyMonth()
    arrive(m.day.date)
    putBack(world, ME, m, environment)
    fleet = new Fleet(world.boats!)
    stage.boats = cameras.boats = fleet.now
    flotilla.remember()
    controls.yaw = view.yaw
    controls.pitch = view.pitch
    controls.activity = m.activity
    controls.stroke = view.stroke
    cameras.view = view.person === 'first' ? 'first' : 'third'
    hud.clear()
    const told = added.map((f) => f.name && f.resume?.(m.parts[f.name])).filter(Boolean)
    torch = view.torch
    place()
    resume()
    hud.say(told.join(' ') || `Carrying on from where you were, ${where(m, environment.sea.level, settings.units)}.`, told.length ? 7 : 3, told.length > 0)
  }
  /** Opens what another part of the game keeps, or says that there is nothing yet. */
  const ask = (action: 'goals', otherwise: Screen) => {
    if (!added.some((f) => f.action?.(action))) screens.push(otherwise)
  }
  const gear = () => {
    swimmer.gearFirst = true
    open(swimmer)
  }
  const travel: ConstructorParameters<typeof ExploreScreen>[1]['travel'] = async (to, plan) => {
    if (guest) await game.keepNow?.()
    const { doing, start, ...visit } = plan
    leaveFor({ site: to, activity: activityOf(doing), ...visit, begin: { doing, start } })
    location.assign(addressOf(placeBy(to)!, location.search))
  }
  const planning = { calendar, choices, weather: stage.weather, picture: (src?: string) => screens.picture(src), travel, back, units: () => settings.units, shallow: () => settings.shallow }
  const explore = new ExploreScreen(site, {
    ...planning,
    player: () => game,
    changed(what) {
      if (what === 'hour') world.day.hour = choices.hour
      else if (what !== 'pace') {
        if (what === 'sea') raise()
        arrive()
      }
    },
    enter: (begin) => swim(false, begin),
  })
  const otherEntry = new ExploreScreen(site, {
    ...planning,
    enter(begin) {
      raise()
      arrive()
      swim(false, begin)
    },
  }, false)
  const family = new FamilyScreen(settings, () => {
    applySettings()
    options.refresh()
  }, back)
  const options = new Options(settings, {
    body: environment.waters?.body ?? 'sea',
    changed: () => applySettings(),
    replay() {
      hud.guide.replay()
      if (mode === 'pause') resume()
    },
    tilt: () => handling.tilting(),
    family: () => screens.push(family),
    keeping(what) {
      note()
      void game.settingsOnly?.(what === 'settings').then(() => heading.classList.toggle('brief', what === 'settings'))
    },
    measure: () => ({ width: canvas.width, height: canvas.height, fps: debug.stats.fps }),
    back,
  })
  /** How far the body is turned for a look at it, and whether it is being looked at. */
  const model: { turn: number; on: boolean; gear: Gear } = { turn: 0, on: false, gear: {} }
  const swimmer = new SwimmerScreen({
    profile: () => game.profile,
    sex: () => choices.character,
    cold: !!site.terrain.ice,
    become: (sex) => change(sex),
    wear: () => dress(),
    equip(gear, board) {
      const { board: held, tank, ...rest } = gear
      model.gear = { ...rest, ...(site.terrain.ice && { suit: 'dry' }), ...(board ? held && { board: held } : tank ? { tank } : mode === 'pause' && world.swimmers[ME]!.gear?.tank && { tank: 'tank' }) }
    },
    save: () => game.save(),
    named: (name) => greet(name),
    turn: (by) => (model.turn += by),
    frame(on) {
      model.on = on
      model.turn = 0
      human.reset()
      redraw()
      if (!on) cameras.reset()
    },
    back,
  })
  /** How somebody in the water is shown for a look at them: upright and all of them, whichever way they swim. */
  let upright: Swimmer | undefined
  const stand = (s: Swimmer): Swimmer => {
    const { x, z } = s.position
    if (s.passage || s.crew || s.tube || (s.ride && s.ride.phase !== 'carry')) return s
    const floor = stage.groundAt(x, z)
    const top = stage.waterAt(x, z)
    // Under the surface altogether where there is the depth for it.
    const y = top - floor > s.height + 0.9 ? Math.max(floor, Math.min(s.position.y - 0.9, top - s.height - 0.7)) : floor
    upright ??= structuredClone(s)
    const { position, velocity } = upright
    Object.assign(upright, s, { mode: 'walk', prone: 0, pitch: 0, effort: 0, immersion: 0, grounded: true, yaw: resting.yaw! + model.turn, own: undefined, legs: undefined, ride: undefined })
    upright.position = Object.assign(position, { x, y, z })
    upright.velocity = Object.assign(velocity, { x: 0, y: 0, z: 0 })
    return upright
  }
  const map = new MapScreen(site, {
    game: () => game,
    me: () => drawn.now,
    boats: () => fleet.now,
    visited: (region) => shown.visited(region),
    found: () => shown.found,
    units: () => settings.units,
    back,
  })
  const doing = new ActivityScreen(
    () => activities.map(({ id, name, allowed, why }) => ({ id, name, allowed: allowed(game), why: why?.(game), now: controls.activity === id })),
    (id) => {
      controls.activity = choices.activity = id
      resume()
    },
    back,
  )
  const credits = new CreditsScreen(site.info.name, site.info.credits, SHARED, back, site.info.approximate, PLACES.filter((p) => p.id !== site.info.id).map(({ id, name }) => ({ name, credits: surveys[id]!.credits })))
  const noGoals = plainScreen('Goals', 'There is nothing to aim for here yet. Swim, look around and fill your notebook.', back)
  const entryName = () => entry().name
  const shared = {
    settings: { name: 'Settings', note: () => '', go: () => screens.push(options) },
    goals: { name: 'Goals', go: () => ask('goals', noGoals) },
    notebook: { name: 'Notebook', go: read },
  }
  const rough = () => (site.info.approximate ? [el('p', { className: 'rough' }, 'Approximate scene')] : [])
  const unkept = guest ? 'Guest outing · Nothing is kept' : 'Only settings are kept'
  const marks = () => el('p', { className: 'unkept' }, unkept)
  const greeting = el('p', { className: 'greeting' })
  const greet = (name = guest ? undefined : game.profile.name ?? arrival?.name ?? known?.name) => {
    greeting.textContent = name ? `Welcome, ${name}` : ''
    greeting.hidden = !name
  }
  greet()
  const heading = el('header', {}, el('h1', {}, 'Bluebound'), greeting, marks(), el('p', { className: 'where' }, el('strong', {}, site.info.name), ` ${site.info.region}`), ...rough(), ...(unknown && !asked ? [el('p', { className: 'small' }, `There is no place called “${unknown}”, so this is ${site.info.name}.`)] : []))
  heading.classList.toggle('brief', keeping() !== 'all')
  if (guest) app.append(el('p', { className: 'guest-mark' }, 'Guest outing'))
  if (supported) void updateNotice(heading)
  let ending = false
  /** Hands the game to a guest, or back. The page starts again, so that neither finds anything of the other's. */
  const swap = async () => {
    if (guest && !ending) {
      ending = true
      main.refresh()
      return
    }
    if (guest) seeGuestOff()
    else {
      await game.keepNow?.()
      if (!inviteGuest({ ...settings, guided: false, hints: true })) return hud.say('This browser keeps nothing, so every visit is like a guest’s.', 5)
    }
    location.assign(addressOf(placeBy(site.info.id)!, location.search))
  }
  const main = new Menu(0.37, 'Main menu', heading, [
    { name: () => (moment() || again ? 'Continue' : 'Walk in'), note() {
      const m = moment()
      return m ? `${capital(where(m, environment.tide ? levelAt(environment.tide, m.day) : site.sea.level, settings.units))}, ${clockFace(m.day.hour)}` : `${again?.surface && again.entry === choices.entry ? 'Last swim' : entryName()}, ${clockFace(world.day.hour)}`
    }, go() {
      const m = moment()
      if (m) return carryOn(m)
      const at = game.profile.visit?.surface
      swim()
      if (!again?.surface || !at || game.profile.visit?.site !== site.info.id || again.entry !== choices.entry) return
      if (!safeSurface(game, at)) return hud.say('Conditions have changed. Starting from shore.', 5)
      controls.yaw = game.swimmer.yaw = at.yaw
      drop(at.x, at.z)
    } },
    { name: 'Walk in again', hidden: () => !moment(), note: () => `${entryName()}, ${clockFace(world.day.hour)}`, go: () => swim() },
    { name: 'Explore', note: () => 'Places, activities and conditions', go: () => screens.push(explore) },
    { name: 'Swimmer', note: () => 'Looks and gear', go: () => screens.push(swimmer) },
    shared.goals,
    shared.notebook,
    shared.settings,
    { name: () => (guest ? ending ? 'End it? Press again' : 'End guest outing' : 'Guest outing'), note: () => (guest ? 'All of it is forgotten' : 'Your own journal stays as it is'), go: () => void swap() },
    { name: 'Dev mode', hidden: () => !!settings.family, note: () => 'Fly over the place', go: () => swim(true) },
    { name: 'Credits', go: () => screens.push(credits) },
  ], foot([['↑ ↓', 'Choose'], ['Enter', 'Open']]))
  const pause = new Menu(0.34, 'Paused', el('header', {}, el('h2', {}, 'Paused'), ...(guest ? [marks()] : []), el('p', { className: 'where' }, el('strong', {}, site.info.name)), ...rough()), [
    { name: 'Resume', go: resume },
    { name: 'Map', go: () => screens.push(map) },
    shared.notebook,
    shared.goals,
    { name: 'Gear', go: gear },
    shared.settings,
    { name: 'Change activity', note: () => activities.find((a) => a.id === controls.activity)?.name ?? '', go: () => screens.push(doing) },
    { name: 'Change entry', note: entryName, go: () => {
      choices.hour = world.day.hour
      screens.push(otherEntry)
    } },
    { name: 'Main menu', go: home },
  ], foot([['↑ ↓', 'Choose'], ['Enter', 'Open']], { label: 'Resume', go: resume }), resume)
  watchLayout(() => {
    panel.showKeys(settings.keys, settings.hints)
    photo.showKeys(settings.keys)
    options.refresh()
  })
  app.prepend(hud.root, atlas.root, panel.root, photo.root, debug.root)
  app.prepend(canvas)

  const entry = () => site.info.entries.find((e) => e.id === choices.entry)!

  const gather = () => {
    company?.join(drawn.now)
    stage.bathers = company?.bathers ?? [drawn.now]
    stage.figure = (id) => (id === ME ? human.figure : company?.figure(id))
  }

  const place = () => {
    drawn = new Interpolated(world, ME)
    gather()
    human.reset()
    cameras.reset()
  }

  /** Where the others are, who never begin at sea. */
  const landing = () => (entry().aboard ? site.info.entries.find((e) => !e.aboard)! : entry())

  /** Puts the player on the sand at the chosen entry, among everyone else there. */
  const arrive = (date = inMonth(today(), settings.month)) => {
    mode = 'menu'
    world = createWorld()
    world.day.hour = choices.hour
    world.day.date = date
    flood(world, environment)
    torch = false
    world.boats = (site.info.moorings ?? []).map(createBoat)
    fleet = new Fleet(world.boats)
    stage.boats = cameras.boats = fleet.now
    stage.crafts = flotilla.now
    const swimmer = (world.swimmers[ME] = createSwimmer(ME, entry(), environment))
    swimmer.height = human.height
    // Turned towards the picture until the walk begins.
    if (entry().aboard && world.boats.length) atHelm(swimmer, world, 0)
    else swimmer.yaw += 2.75
    resting.yaw = swimmer.yaw
    company?.enter(SEED, landing(), world.day.date)
    herd.enter(world)
    attention.reset()
    notebook.observe([])
    sinceLook = 0
    for (const f of added) f.arrive?.()
    place()
  }
  const resting: Partial<Intent> = { yaw: 0 }

  const dress = () => {
    human.wear(game.profile.look)
    // Nothing moves on behind a screen, so the copy that is drawn is told as well.
    drawn.now.height = world.swimmers[ME]!.height = human.height
    redraw()
  }
  const become = (sex: Sex) => {
    const next = avatars[sex]
    if (!next || next === human) return
    human.object.removeFromParent()
    human = next
    dress()
    stage.scene.add(human.object)
    place()
  }
  const change = async (sex: Sex) => {
    if (!avatars[sex]) {
      const avatar = await fetchAvatar(sex)
      await stage.prepare(avatar.object, cameras.camera)
      avatars[sex] = avatar
    }
    choices.character = settings.character = sex
    become(sex)
    saveSettings(settings)
  }

  const enter = () => {
    swimGeneration = profileGeneration
    // The hour was changed since, and the water has yet to follow.
    if (mode === 'menu' && environment.tide && Math.abs(levelAt(environment.tide, world.day) - site.sea.level) > 0.2) arrive()
    const swimmer = world.swimmers[ME]!
    controls.yaw = swimmer.yaw = createSwimmer(ME, entry(), environment).yaw
    world.day.speed = choices.pace ?? 0
    controls.pitch = -0.08
    controls.activity = swimmer.activity = choices.activity
    controls.stroke = swimmer.stroke
    hud.clear()
    place()
    resume()
  }

  controls.onRelease = () => {
    if (mode === 'photo') {
      frameUp(false)
      if (!document.hidden) return controls.start()
    }
    setPlaying(false)
    screens.only(pause)
  }
  controls.onZoom = (steps) => mode === 'photo' ? (tripod.fov = Math.min(75, Math.max(12, tripod.fov * 1.08 ** steps))) : (flying ? drone.zoom(steps) : cameras.zoom(steps))
  controls.onAction = (action) => {
    if (mode === 'play' && handling.action(action)) return
    if (action === 'photo') return frameUp(mode !== 'photo')
    if (mode === 'photo' && action !== 'earlier' && action !== 'later') return
    if (action === 'notebook') return read()
    if (action === 'drone') return fly(!flying)
    if (action === 'debug') debug.toggle()
    if (action === 'earlier' || action === 'later') {
      shift(world.day, action === 'later' ? 0.5 : -0.5)
      if (!flying && mode === 'play') hud.say(environment.tide ? `${clockFace(world.day.hour)} · Tide: ${tideNow(environment.tide, world.day, settings.units).now.toLowerCase()}` : clockFace(world.day.hour), 2.6)
    }
    if (flying) return
    if (added.some((f) => f.action?.(action))) return
    if (action === 'gear') return gear()
    if (action === 'torch') {
      torch = !torch
      hud.say(torch ? 'Dive torch on' : 'Dive torch off')
    }
    if (action === 'skip') hud.guide.skip()
    if (action === 'camera') {
      hud.guide.view()
      cameras.view = cameras.view === 'third' ? 'first' : 'third'
      hud.say(cameras.view === 'third' ? 'Third person' : 'First person')
    }
    if (action === 'stroke') {
      controls.stroke = controls.stroke === 'freestyle' ? 'breaststroke' : 'freestyle'
      hud.say(controls.stroke === 'freestyle' ? 'Freestyle' : 'Breaststroke')
    }
    if (action === 'activity') {
      controls.activity = controls.activity === 'swim' ? 'freedive' : 'swim'
    }
  }

  const tick = () => {
    drawn.remember()
    fleet.remember()
    flotilla.remember()
    let mine: Intent = mode === 'play' && flying ? { ...STILL, yaw: world.swimmers[ME]!.yaw, ...forced } : mode === 'play' ? { ...controls.read(), ...forced } : { ...STILL, ...resting }
    if (mode === 'play' && !flying) for (const f of added) mine = f.intent?.(mine) ?? mine
    const pilot = world.swimmers[ME]!
    const heading = pilot.yaw
    const go = (others: Record<string, Intent>) => step(world, { ...others, [ME]: mine }, environment)
    if (company) company.tick(world, go)
    else go({})
    for (const f of added) f.tick?.()
    if (mode === 'play' && world.tick % 120 === 0) note()
    fish?.tick(world.time, flying ? drone.camera.position : world.swimmers[ME]!.position, Math.max(stage.light.night.value, stage.weather.rain * 0.48))
    if (!flying && pilot.passage) {
      if (pilot.passage.phase === 'helm') controls.yaw += pilot.yaw - heading
      if (pilot.passage.phase === 'climb' || pilot.passage.phase === 'launch') {
        const d = pilot.yaw - controls.yaw
        controls.yaw += Math.atan2(Math.sin(d), Math.cos(d)) * 0.09
      }
    }
  }

  /** Keeps the shore wet up to where the sea has lately been, and moves the sea itself while the world is held still. */
  let damp = -Infinity
  const wash = (seconds: number, held: boolean) => {
    const { tide } = environment
    if (!tide) return
    const from = site.sea.level
    if (held) flood(world, environment, seconds)
    const { level } = site.sea
    if (level !== from) {
      const by = lifted(site.terrain, from, level)
      for (const some of [drawn, fleet, flotilla, herd, company, fish?.shoals]) some?.carry(by)
      if (mode === 'photo') for (const at of [cameras.camera.position, pose.at]) by(at)
    }
    damp = Math.max(level, mode === 'menu' || damp === -Infinity ? dampAt(tide, world.day) : follow(damp, dampAt(tide, world.day), seconds))
    stage.damp = damp
  }

  const focus = new Vector3()
  const { ice } = site.terrain
  /** Whether the player is on the sea ice, which is a roof to everybody below it. */
  let onIce = false
  const around = {
    dt: 0, time: 0,
    groundAt: (x: number, z: number) => (onIce ? ice!.over.heightAt(x, z) : stage.groundAt(x, z)),
    roofAt: (x: number, z: number) => (onIce ? Infinity : stage.roofAt(x, z)),
    topAt: stage.topAt, waterAt: stage.waterAt }

  /** When the next frame may be drawn, if there is a limit. */
  let next = 0
  const frame = (now: number) => {
    if (settings.frameLimit) {
      if (now < next - 1) return
      next = Math.max(next + 1000 / settings.frameLimit, now)
    }
    const began = performance.now()
    const seconds = Math.max(0, (now - last) / 1000)
    last = now
    around.dt = Math.min(seconds, 0.1)
    if (density !== window.devicePixelRatio) {
      density = window.devicePixelRatio
      stage.setDensity()
      redraw()
    }
    const held = mode === 'pause' ? !model.on : mode === 'menu' && screens.front === options
    if (--fresh < 0 && held && !fixed) return
    if (mode !== 'pause' && mode !== 'photo') {
      const t = clock.advance(seconds, tick, flying ? rate : 1)
      drawn.blend(t)
      fleet.blend(t)
      flotilla.blend(t)
      herd.blend(t)
      company?.blend(t)
      fish?.blend(t)
    } else around.dt = 0
    wash(Math.min(seconds, 0.1), mode === 'photo' || (flying && !rate))
    around.time = drawn.time
    onIce = !!ice?.holds(drawn.now)
    for (const f of added) f.frame?.(around.dt, drawn.time)
    if (mode === 'photo') stage.weather.advance(seconds, false)
    stage.setTime(drawn.time, world.day.hour)
    const { yaw } = drawn.now
    const { gear } = drawn.now
    drawn.now.yaw += model.turn
    if (model.on) drawn.now.gear = model.gear
    const looked = model.on && mode === 'pause' ? stand(drawn.now) : drawn.now
    human.pose(looked, around)
    drawn.now.yaw = yaw
    if (gear) drawn.now.gear = gear
    if (mode !== 'photo') human.object.visible = mode !== 'menu' || !screens.front?.scenery
    if (model.on) model.turn += settings.reducedMotion ? 0 : seconds * 0.22
    if (mode === 'menu' || model.on) cameras.portrait(now / 1000, human, (model.on && looked === drawn.now ? yaw : resting.yaw!) - 2.75, around, model.on)
    else if (mode === 'photo') {
      tripod.update(Math.min(seconds, 0.1), controls.read())
      const { position } = tripod.camera
      position.sub(pose.at).clampLength(0, 25).add(pose.at)
      // From inside the head, the body would fill the picture.
      human.object.visible = position.distanceTo(human.eye) > 0.4
      photoLight.refresh()
      photo.setLens(tripod.fov)
    } else if (flying) {
      if (mode === 'play') drone.update(Math.min(seconds, 0.1), controls.read())
      droneLight.refresh()
      benchLight.refresh()
      panel.setSpeed(drone.speed)
      atlas.update(drone.camera)
    } else {
      const look = forced ?? {}
      cameras.update(drawn.now, human, look.yaw ?? controls.yaw, look.pitch ?? controls.pitch, around)
    }
    if (fixed) cameras.place(...fixed)
    human.setFirstPerson(!fixed && mode !== 'menu' && mode !== 'photo' && !flying && !model.on && cameras.insideHead, cameras.camera.rotation.y)
    // Shadows, ripples and foam are finest around here.
    focus.copy(flying ? cameras.camera.position : human.centre)
    if (flying) focus.y = Math.min(focus.y, Math.max(site.sea.level, stage.groundAt(focus.x, focus.z)) + 20)
    stage.diveLight(human.eye, cameras.camera, torch && !flying && drawn.now.mode === 'underwater')
    stage.draw(cameras.camera, focus, around.dt)
    if (shutter) develop()
    for (const f of added) f.drawn?.()
    if (mode === 'play' && !flying) notice(around.dt)
    const print = debug.record(seconds, performance.now() - began, stage.renderer.info.render)
    const { x, z } = drawn.now.position
    const depth = Math.max(0, stage.waterAt(x, z) - site.terrain.heightAt(x, z))
    if (mode === 'play') sound.update(drawn.now, world, drawn.time, flying ? drone.camera.position : human.eye, human.stepPhase, flying, stage.light.night.value, stage.weather.rain)
    hud.update(drawn.now, depth, drawn.time, controls.captured)
    hud.setRate(debug.stats.fps)
    if (print) debug.print(drawn.now, depth)
  }

  const game: Game = {
    site, stage, environment, settings, controls, cameras, hud, sound, notebook,
    herd,
    me: ME,
    seed: SEED,
    events: new Events(),
    profile: createProfile(),
    sights: animalSights,
    get world() { return world },
    get flotilla() { return flotilla.now },
    get swimmer() { return world.swimmers[ME]! },
    get drawn() { return drawn.now },
    get human() { return human },
    get company() { return company },
    get fish() { return fish },
    get mode() { return mode },
    get flying() { return flying },
    get choices() { return choices },
    attach: (...roots) => app.append(...roots),
    get murk() { return murk },
    sees,
    drop,
    arrive: () => arrive(),
    /** Opens or closes a dialog that holds the world still, which any screen behind it does already. */
    halt: (on) => screens.front || setPlaying(!on),
    open,
    back,
    play: () => (mode === 'menu' ? swim() : resume()),
    save() {},
  }
  const shown = new Interface(game)
  const handling = new Handling(game, screens, canvas)
  added.push(handling, shown)
  screens.cue = (cue) => sound.ui(cue)
  sound.onCaption((text) => hud.caption(text))

  const resize = () => {
    stage.resize(window.innerWidth, window.innerHeight)
    cameras.resize(window.innerWidth / Math.max(1, window.innerHeight))
    redraw()
  }
  window.addEventListener('resize', resize)
  resize()
  applySettings()
  function applyMonth() {
    const cycle = herd.season = season(currentMonth(settings.month), site.info.seasons)
    stage.weather.climate(site.info, currentMonth(settings.month))
    stage.light.season(cycle.tilt)
    stage.clarity = cycle.clarity
    attention.murk = murk = 0.7 * (site.info.water?.clear ?? TROPICAL.clear)[0]! * cycle.clarity
    raise()
  }
  applyMonth()
  arrive()
  stage.renderer.setAnimationLoop(frame)
  canvas.classList.add('ready')

  const fill = async (crowd: Bodies['crowd']) => {
    const loaded = await Company.load(await crowd, SEED, motions, stage.noise, environment, stage)
    await stage.prepare(loaded.object, cameras.camera)
    loaded.enter(SEED, landing(), world.day.date)
    company = loaded
    stage.add(loaded)
    gather()
  }
  const animals = async () => {
    const layer = await largeAnimals(site, stage, herd)
    await stage.prepare(layer.object, cameras.camera)
    stage.add(layer)
    for (const sight of animalSights) atlas.add(sight)
  }
  const stock = async () => {
    if (site.info.fishPack === null) return
    const loaded = await Fish.load(`${import.meta.env.BASE_URL}life/${site.info.fishPack ?? 'fish.bin'}`, SEED, site, stage)
    await stage.prepare(loaded.object, cameras.camera)
    loaded.shoals.calm = settings.calmAnimals
    fish = loaded
    herd.bed = loaded.shoals.bed
    notebook.include(loaded.residents.map((r) => ({ id: r.id, ...FISH[r.id], where: placeOf(r, site.info.waters?.body) })))
    stage.add(loaded)
  }
  const without = (what: string) => (error: unknown) => console.error(`The ${what} could not be loaded.`, error)
  const equip = async () => {
    for (const create of features) {
      const feature = await create(game)
      // What is shown comes last, so that it tells of the same step as everything else.
      added.splice(-1, 0, feature)
      feature.arrive?.()
    }
  }
  const filled = Promise.all([
    equip().catch(without('game')),
    fill(crowd).catch(without('other people')),
    animals().catch(without('larger animals')),
    stock().catch(without('fish')),
  ]).then(() => {})

  const local = new Set(animalSights.map((s) => s.species ?? s.name))
  const kinds = [...local, ...Object.keys(LARGE).filter((id) => !local.has(id))].map((id) => ({ id, name: LARGE[id]?.name ?? id }))
  const call = (species: string) => {
    const { position: { x, z }, rotation } = drone.camera
    return summon(species, { x, z, yaw: rotation.y })
  }
  const arrival = (e: { x: number; z: number }) => {
    fly(false)
    drop(e.x, e.z)
  }
  void filled.then(async () => {
    dress()
    await stage.rehearse(cameras.camera).catch(without('graphics'))
    panel.equip({
      animals: kinds,
      summon: (species) => !!call(species),
      rescue: game.startRescue,
      join(species) {
        const found = animalSights.find((s) => (s.species ?? s.name) === species)
        let at = found?.land?.() ?? found?.where()
        // Visitors are only now and then about.
        if (!at || !Number.isFinite(at.x)) at = call(species)?.position
        if (!at) return false
        const { x, y, z } = at
        fly(false)
        drop(x + (found?.land ? 2.6 : Math.max(2.6, traitsOf(species)!.length[1] * 0.6)), z, y)
        return true
      },
      spots: [...site.info.entries, ...site.info.regions].map((at) => ({ name: at.name, go: () => arrival(at) })),
      crafts: CRAFTS.map((kind) => ({
        name: CALLED[kind].on,
        go() {
          fly(false)
          controls.activity = kind
        },
      })),
      winds: ([['As the weather brings it'], ['Light air, 2 m/s', 2], ['Breeze, 5 m/s', 5], ['Fresh, 8 m/s', 8], ['Strong, 11 m/s', 11]] as [string, number?][])
        .map(([name, speed]) => ({ name, go: () => (trial.wind = speed) })),
      switches: [
        { name: 'Breath and strength run out', read: () => trial.limits, write: (on) => (trial.limits = on) },
        { name: 'Snag on next dive', read: () => trial.snag, write: on => (trial.snag = on) },
        { name: 'Flood mask on scuba', read: () => trial.flood, write: on => (trial.flood = on) },
        { name: 'Empty scuba tank', read: () => trial.empty, write: on => (trial.empty = on) },
        { name: 'Nothing can harm you', read: () => trial.god, write: (on) => (trial.god = on) },
        { name: 'Frame rate', read: () => settings.showFps, write(on) {
          settings.showFps = on
          applySettings()
        } },
        { name: 'Numbers for developers', read: () => !debug.root.hidden, write: (on) => (debug.root.hidden = !on) },
      ],
    })
    screens.picture()
    if (trip) {
      const { begin } = trip
      loading.arrived(() => swim(false, begin), begin && begin.start !== 'shore' ? 'Start' : 'Walk in')
    } else screens.only(main)
  })

  // Fetched early so that changing who you are is quick. Choosing them tries again if this fails.
  // Phones and tablets wait until then, and save the download.
  if (!handheld) void filled.then(() => fetchAvatar(first.sex === 'man' ? 'woman' : 'man')).catch(() => {})

  if (import.meta.env.DEV) {
    Object.assign(window, {
      bluebound: {
        game,
        get world() {
          return world
        },
        get camera() {
          return cameras.camera
        },
        get company() {
          return company
        },
        get fish() {
          return fish
        },
        herd,
        summon,
        become,
        stats: debug.stats,
        sound,
        stage,
        waterAt: stage.waterAt,
        /** Overrides parts of the player's intent until called with nothing. */
        setIntent(intent?: Partial<Intent>) {
          forced = intent
        },
        /** Holds the camera at x, y, z, yaw, pitch until called with nothing. */
        setCamera(...at: Parameters<CameraRig['place']> | []) {
          fixed = at.length ? at : undefined
        },
        fly,
        visit,
        notebook,
        teleport(x: number, z: number, y = site.terrain.heightAt(x, z)) {
          const s = world.swimmers[ME]
          if (!s) return
          Object.assign(s.position, { x, y, z })
          Object.assign(s.velocity, { x: 0, y: 0, z: 0 })
          place()
        },
      },
    })
  }
}

const capital = (text: string) => text[0]!.toUpperCase() + text.slice(1)

const STILL: Intent = { forward: 0, strafe: 0, vertical: 0, yaw: 0, pitch: 0, fast: false, stroke: 'freestyle', activity: 'swim' }

function loadAvatar(sex: Sex, motions: Motions, stage: Stage): Promise<Avatar> {
  return Avatar.load(sex, `${PEOPLE}${sex}.bin`, motions, stage.noise)
}

async function boot(place: Place): Promise<void> {
  const canvas = document.createElement('canvas')
  canvas.tabIndex = -1
  const gpu = navigator.gpu && await navigator.gpu.requestAdapter().catch(() => null)
  if (!gpu && !document.createElement('canvas').getContext('webgl2')) {
    loading.fail('Bluebound needs WebGPU or WebGL 2 to draw the water. Try turning on hardware acceleration or opening the game in a newer browser.')
    return
  }
  const crowd = Company.unpack(`${PEOPLE}crowd.bin`)
  crowd.catch(() => {})
  const site = place.approximate ? await loadScene(place.id, (share, text) => loading.ready(4 + share * 22, text)) : await loadSite(place.id, currentMonth(settings.month))
  if (supported) void offline(place.id, 'download')
  loading.ready(28, place.body === 'pool' ? 'Filling the pool' : 'Building the shore and the waves')
  const stage = new Stage(site, canvas, new URLSearchParams(location.search).has('webgl'))
  const cameras = new CameraRig()
  stage.setGraphics(settings, true)
  const moving = loadMotions(`${PEOPLE}motion.bin`)
  await stage.start(cameras.camera)
  loading.ready(62, 'Getting your swimmer ready')
  const motions = await moving
  const first = await loadAvatar(settings.character, motions, stage)
  await stage.prepare(first.object, cameras.camera)
  // Kept pages would hold on to hundreds of megabytes of a place nobody is at.
  window.addEventListener('pagehide', () => stage.dispose())
  window.addEventListener('pageshow', (e) => e.persisted && location.reload())
  loading.ready(82, 'People and animals are arriving')
  run(site, stage, canvas, cameras, { first, motions, crowd })
}

document.title = `${place.name} · Bluebound`
if (!trip && await upgrade()) {
  loading.ready(5, 'Applying update…')
} else boot(place).catch((error: unknown) => {
  console.error(error)
  if (error instanceof Unmade) return loading.fail(error.message)
  loading.fail(`${place.name} could not be loaded. Check your connection, and that your browser allows WebGL or WebGPU.`)
})
