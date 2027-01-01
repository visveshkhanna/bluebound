import { shift } from './sim/day'
import { clockFace, DaylightControls } from './ui/daylight'
import { BaySound } from './sound/bay'
import { watchLayout } from './input/keys'
import { createBoat, point } from './sim/boat'
import { Line3, Vector3 } from 'three/webgpu'
import type { Sex } from './people/manner'
import { Company } from './people/company'
import { Controls } from './input/controls'
import { addressOf, placeIn, type Place } from './site/places'
import { loadSite, quietOf, swellOf, type Site } from './site/site'
import { clearSeaLions } from './life/large/cove'
import { forage } from './life/large/stingray'
import { glide } from './life/large/ray'
import { honu } from './life/large/honu'
import { FISH, LARGE, placeOf } from './life/catalogue'
import { Attention, LINGER, type Candidate } from './life/notice'
import { AFLOAT, createSwimmer, createWorld, LIE_DOWN, step, within } from './sim/step'
import { type Environment, type Intent, type World } from './sim/types'
import { Atlas, type Sight } from './ui/atlas'
import { SHARED } from './ui/credits'
import { DebugOverlay } from './ui/debug'
import { DronePanel, type DronePlace } from './ui/drone'
import { Hud } from './ui/hud'
import { createCredits, PauseMenu, StartScreen, type Choices } from './ui/menus'
import { Notebook } from './ui/notebook'
import { PhotoPanel } from './ui/photo'
import { createPlaces } from './ui/places'
import { loadSettings, saveSettings } from './ui/settings'
import './ui/style.css'
import { CameraRig } from './view/cameras'
import { Avatar } from './view/character/avatar'
import { loadMotions, type Motions } from './view/character/motion'
import { Drone } from './view/drone'
import { Fish } from './view/life/fish/fish'
import { FixedClock, Interpolated, Fleet } from './view/loop'
import { coveSights } from './view/life/large/cove'
import { offshoreSights } from './view/life/large/cetaceans'
import { largeAnimals } from './view/life/large/animals'
import { TROPICAL } from './view/medium'
import { Stage } from './view/stage'
import { features } from './game/features'
import { Events } from './game/events'
import type { Feature, Game } from './game/game'
import { createProfile } from './game/profile'

const ME = 'me'
/** Decides who is on the beach, what they do, and where the fish are. */
const SEED = 7
const PEOPLE = `${import.meta.env.BASE_URL}people/`

const app = document.querySelector<HTMLElement>('#app')!
const settings = loadSettings()
document.documentElement.style.fontSize = settings.textSize * 100 + '%'
let credits: HTMLDialogElement | undefined
const { place, unknown } = placeIn(location.search)
const start = place && new StartScreen(place, addressOf(undefined, location.search), () => credits?.showModal())
app.append(start?.root ?? createPlaces(location.search, unknown))

interface Bodies {
  first: Avatar
  motions: Motions
}

function run(start: StartScreen, site: Site, stage: Stage, canvas: HTMLCanvasElement, cameras: CameraRig, { first, motions }: Bodies): void {
  const environment: Environment = { terrain: site.terrain, sea: site.sea, bounds: site.info.bounds, quiet: quietOf(site.info) }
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
  const sound = new BaySound(settings, stage.ground, site.sea, site.info.offshore, site.info.seaLions)
  controls.keys = settings.keys
  controls.onLook = () => { if (!flying) hud.guide.look() }
  canvas.addEventListener('click', () => {
    if (!flying && !hud.guide.root.hidden && document.pointerLockElement === canvas) hud.guide.skip()
  })
  const debug = new DebugOverlay()
  const added: Feature[] = []
  const clock = new FixedClock()
  const choices: Choices = { sea: 0, entry: site.info.entries[0]!.id, activity: 'swim', character: first.sex }
  let world: World = createWorld()
  const droneLight = new DaylightControls(() => world.day, stage.weather)
  const pauseLight = new DaylightControls(() => world.day, stage.weather)
  const photoLight = new DaylightControls(() => world.day, stage.weather)
  let torch = false
  let fleet: Fleet
  let drawn: Interpolated
  let mode: 'menu' | 'play' | 'pause' | 'photo' = 'menu'
  let forced: Partial<Intent> | undefined
  let fixed: Parameters<CameraRig['place']> | undefined
  let last = performance.now()
  let density = window.devicePixelRatio

  debug.stats.backend = stage.backend
  stage.scene.add(human.object)

  const applySettings = () => {
    document.documentElement.style.fontSize = settings.textSize * 100 + '%'
    panel.showKeys(settings.keys, settings.hints)
    photo.showKeys(settings.keys)
    notebook.key = settings.keys.notebook
    sound.volume()
    controls.look = settings
    cameras.reducedMotion = settings.reducedMotion
    saveSettings(settings)
  }
  const setPlaying = (on: boolean) => {
    sound.play(on)
    mode = on ? 'play' : 'pause'
    clock.reset()
    show()
    if (on) controls.start()
    else controls.stop()
  }

  const drone = new Drone(cameras.camera, site.terrain)
  let flying = false
  let rate = 1
  const show = () => {
    hud.root.hidden = mode !== 'play' || flying
    panel.root.hidden = mode !== 'play' || !flying
    atlas.show(mode === 'play' && flying)
    photo.root.hidden = mode !== 'photo'
  }
  const fly = (on: boolean) => {
    if (flying === on) return
    flying = on
    controls.setFree(on)
    drone.stop()
    if (!on) {
      controls.yaw = world.swimmers[ME]!.yaw
      controls.pitch = -0.08
      cameras.reset()
    }
    debug.root.hidden = !on
    show()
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
  const drop = (x: number, z: number, y = site.terrain.heightAt(x, z)) => {
    if (site.terrain.walls) ({ x, z } = site.terrain.walls.near(x, z))
    const s = world.swimmers[ME]!
    if (site.terrain.heightAt(x, z) < 0) ({ x, z } = within(site.info.bounds, x, z))
    s.passage = undefined
    const floor = site.terrain.heightAt(x, z)
    // Deep enough to swim in, or to join an animal that is well under.
    const swims = -floor > s.height * (y < -0.8 ? LIE_DOWN : AFLOAT)
    Object.assign(s.position, { x, y: swims ? Math.min(-0.17, Math.max(y, floor + 0.5)) : floor, z })
    Object.assign(s.velocity, { x: 0, y: 0, z: 0 })
    Object.assign(s, swims ? { prone: 1, mode: y < -0.8 ? 'underwater' : 'surface', grounded: false } : { prone: 0, mode: 'walk', grounded: true })
    place()
  }
  /** What the waves are scaled by, as set from the drone. */
  let size = 1
  const raise = () => {
    const day = [site.info.sea, ...(site.info.otherSeas ?? [])][choices.sea]
    site.sea.field = swellOf(site.info, site.terrain, day, size)
    stage.refreshSea()
  }
  const panel = new DronePanel({
    daylight: droneLight.root,
    places: places(),
    time: (to) => (rate = to),
    waves(to) {
      size = to
      raise()
    },
    land: () => {
      const { x, y, z } = drone.camera.position
      fly(false)
      drop(x, z, y)
    },
    leave: () => fly(false),
  })
  const { honu: homes = [], eagleRay } = site.info
  const animalSights: Sight[] = homes.map((home) => ({
    name: home.species === 'hawksbill' ? 'Hawksbill turtle' : 'Green turtle',
    where: () => honu(home, SEED, site.terrain, site.sea, drawn.time),
  }))
  for (const home of site.info.stingrays ?? []) {
    animalSights.push({ name: 'Southern stingray', where: () => forage(home, site.terrain, drawn.time) })
  }
  if (eagleRay) animalSights.push({ name: 'Eagle ray', where: () => glide(eagleRay, drawn.time, SEED) })
  if (site.info.offshore) animalSights.push(...offshoreSights(site.info.offshore, site, () => drawn.time))
  animalSights.push(...coveSights(site, () => drawn.time))
  const atlas = new Atlas(canvas, site.info.regions, {
    inside: (x, z) => {
      const to = within(site.info.bounds, x, z)
      return to.x === x && to.z === z
    },
    groundAt: stage.landAt,
    fly: ({ x, y, z }, far) => visit(x, y, z, controls.yaw, far * 1.3, far * 0.35 + 0.2),
    swim({ x, y, z }) {
      fly(false)
      const animal = y < -0.2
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
      land: () => ({ ...point(fleet.now[i]!, 2.4, 1.35), y: 0 }),
    }),
  )
  const notebook = new Notebook(site.info.id, site.info.name)
  const met = new Set(animalSights.map((s) => s.species ?? s.name))
  notebook.include([...met].flatMap((id) => (LARGE[id] ? [{ id, ...LARGE[id] }] : [])))
  notebook.onClose = () => setPlaying(true)
  const read = () => {
    setPlaying(false)
    notebook.show()
  }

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
    show()
  }
  const develop = () => {
    shutter = false
    const { x, y, z } = cameras.camera.position
    const shot = { species: scan(new Attention(murk), LINGER).map(g => g.id), at: Date.now(), activity: game.swimmer.activity, depth: Math.max(0, stage.waterAt(x, z) - y) }
    canvas.toBlob((blob) => {
      if (!blob) return photo.say('That photo could not be saved. Please try again.')
      game.events.send('photo', { ...shot, blob })
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = `Bluebound ${site.info.name} ${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.jpg`
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
      photo.say('Saved to your notebook and downloads.')
    }, 'image/jpeg', 0.94)
  }

  const murk = 0.7 * (site.info.water?.clear ?? TROPICAL.clear)[0]!
  const attention = new Attention(murk)
  const sketch = document.createElement('canvas')
  sketch.width = 224
  sketch.height = 168
  const spot = new Vector3()
  let sinceLook = 0
  const sight = new Line3()
  const nearest = new Vector3()
  const part = new Vector3()
  /** Whether the player's own body, from head to heels, hides a point from the eye. */
  const behindMe = (c: Candidate, eye: Vector3) => {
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
  const scan = (watch: Attention, seconds: number) => {
    const { camera } = cameras
    const eye = camera.position
    const candidates: Candidate[] = animalSights.map((s) => ({ id: s.species ?? s.name, size: s.size ?? 1.2, ...s.where() }))
    if (fish) candidates.push(...fish.shoals.around(eye.x, eye.y, eye.z, 9))
    return watch.look(candidates, seconds, eye.y - stage.waterAt(eye.x, eye.z), (c) => {
      const away = spot.set(c.x, c.y, c.z).distanceTo(eye)
      if (spot.applyMatrix4(camera.matrixWorldInverse).z > -0.2) return
      spot.applyMatrix4(camera.projectionMatrix)
      return { u: spot.x, v: spot.y, away }
    }, (c) => {
      if (!cameras.insideHead && behindMe(c, eye)) return false
      const solid = fish?.shoals.bed
      for (let t = 0.1; t < 0.9; t += 0.11) {
        const x = eye.x + (c.x - eye.x) * t, z = eye.z + (c.z - eye.z) * t
        const y = eye.y + (c.y - eye.y) * t
        if (Math.max(solid?.topAt(x, z) ?? -Infinity, stage.groundAt(x, z)) > y || stage.roofAt(x, z) < y || stage.topAt(x, z, 0) > y) return false
      }
      return true
    })
  }
  /** Notes any animal the player is looking at, with a picture cut from what has just been drawn. */
  const notice = (seconds: number) => {
    sinceLook += seconds
    if (sinceLook < 0.2) return
    const glimpses = scan(attention, sinceLook)
    sinceLook = 0
    notebook.observe(glimpses)
    const best = glimpses.find((g) => notebook.wants(g.id, g.width))
    if (!best) return
    const { width, height } = canvas
    const tall = Math.min(height, Math.max(height * 0.14, (best.width / (cameras.camera.fov * Math.PI / 180)) * height * 1.25))
    const wide = Math.min(width, tall * (sketch.width / sketch.height))
    const inside = (v: number, most: number) => Math.min(most, Math.max(0, v))
    sketch.getContext('2d')!.drawImage(canvas, inside((best.u * 0.5 + 0.5) * width - wide / 2, width - wide), inside((0.5 - best.v * 0.5) * height - tall / 2, height - tall), wide, tall, 0, 0, sketch.width, sketch.height)
    const page = notebook.add(best.id, sketch.toDataURL('image/jpeg', 0.82), best.width)
    if (page) hud.say(`${page.name} · added to your notebook`, 4)
  }

  let quality = settings.quality
  const pause = new PauseMenu(settings, {
    daylight: pauseLight.root,
    replay: () => {
      hud.guide.replay()
      applySettings()
      pause.show(false)
      fly(false)
      setPlaying(true)
    },
    drone: () => {
      pause.show(false)
      fly(true)
      setPlaying(true)
    },
    resume: () => {
      pause.show(false)
      setPlaying(true)
    },
    leave: () => {
      pause.show(false)
      fly(false)
      arrive()
      start.show(true)
    },
    notebook: () => {
      pause.show(false)
      read()
    },
    elsewhere: () => location.assign(addressOf(undefined, location.search)),
    credits: () => credits?.showModal(),
    changed: () => {
      applySettings()
      if (quality !== settings.quality) {
        quality = settings.quality
        stage.setQuality(quality)
      }
    },
  })
  applySettings()
  watchLayout(() => {
    panel.showKeys(settings.keys, settings.hints)
    photo.showKeys(settings.keys)
    pause.refresh()
  })
  app.append(hud.root, atlas.root, panel.root, photo.root, debug.root, pause.root, notebook.root)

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

  /** Puts the player on the sand at the chosen entry, among everyone else there. */
  const arrive = () => {
    mode = 'menu'
    world = createWorld()
    torch = false
    world.boats = (site.info.moorings ?? []).map(createBoat)
    fleet = new Fleet(world.boats)
    stage.boats = cameras.boats = fleet.now
    const swimmer = (world.swimmers[ME] = createSwimmer(ME, entry(), environment))
    swimmer.height = human.height
    // Turned towards the picture until the walk begins.
    swimmer.yaw += 2.75
    resting.yaw = swimmer.yaw
    company?.enter(SEED, entry())
    for (const f of added) f.arrive?.()
    place()
  }
  const resting: Partial<Intent> = { yaw: 0 }

  const become = (sex: Sex) => {
    const next = avatars[sex]
    if (!next || next === human) return
    human.object.removeFromParent()
    human = next
    stage.scene.add(human.object)
    world.swimmers[ME]!.height = human.height
    place()
  }

  const enter = () => {
    const swimmer = world.swimmers[ME]!
    controls.yaw = swimmer.yaw = createSwimmer(ME, entry(), environment).yaw
    controls.pitch = -0.08
    controls.activity = swimmer.activity = choices.activity
    controls.stroke = swimmer.stroke
    hud.clear()
    place()
    start.show(false)
    setPlaying(true)
  }

  controls.onRelease = () => {
    if (mode === 'photo') {
      frameUp(false)
      if (!document.hidden) return controls.start()
    }
    setPlaying(false)
    pauseLight.refresh()
    pause.show(true)
  }
  controls.onZoom = (steps) => mode === 'photo' ? (tripod.fov = Math.min(75, Math.max(12, tripod.fov * 1.08 ** steps))) : (flying ? drone.zoom(steps) : cameras.zoom(steps))
  controls.onAction = (action) => {
    if (action === 'photo') return frameUp(mode !== 'photo')
    if (mode === 'photo' && action !== 'earlier' && action !== 'later') return
    if (action === 'notebook') return read()
    if (action === 'drone') return fly(!flying)
    if (action === 'debug') debug.toggle()
    if (action === 'earlier' || action === 'later') {
      shift(world.day, action === 'later' ? 0.5 : -0.5)
      if (!flying && mode === 'play') hud.say(clockFace(world.day.hour))
    }
    if (flying) return
    if (added.some((f) => f.action?.(action))) return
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
      hud.say(controls.activity === 'swim' ? 'Swimming' : 'Freediving')
    }
  }

  const tick = () => {
    drawn.remember()
    fleet.remember()
    let mine: Intent = mode === 'play' && flying ? { ...STILL, yaw: world.swimmers[ME]!.yaw, ...forced } : mode === 'play' ? { ...controls.read(), ...forced } : { ...STILL, ...resting }
    if (mode === 'play' && !flying) for (const f of added) mine = f.intent?.(mine) ?? mine
    const pilot = world.swimmers[ME]!
    const heading = pilot.yaw
    const go = (others: Record<string, Intent>) => step(world, { ...others, [ME]: mine }, environment)
    if (company) company.tick(world, go)
    else go({})
    if (site.info.seaLions) clearSeaLions(site.info.seaLions, site, world)
    for (const f of added) f.tick?.()
    fish?.tick(world.time, flying ? drone.camera.position : world.swimmers[ME]!.position, stage.light.night.value)
    if (!flying && pilot.passage) {
      if (pilot.passage.phase === 'helm') controls.yaw += pilot.yaw - heading
      if (pilot.passage.phase === 'climb' || pilot.passage.phase === 'launch') {
        const d = pilot.yaw - controls.yaw
        controls.yaw += Math.atan2(Math.sin(d), Math.cos(d)) * 0.09
      }
    }
  }

  const focus = new Vector3()
  const around = { dt: 0, time: 0, groundAt: stage.groundAt, roofAt: stage.roofAt, topAt: stage.topAt, waterAt: stage.waterAt }

  const frame = (now: number) => {
    const began = performance.now()
    const seconds = Math.max(0, (now - last) / 1000)
    last = now
    around.dt = Math.min(seconds, 0.1)
    if (density !== window.devicePixelRatio) {
      density = window.devicePixelRatio
      stage.setDensity()
    }
    if (mode !== 'pause' && mode !== 'photo') {
      const t = clock.advance(seconds, tick, flying ? rate : 1)
      drawn.blend(t)
      fleet.blend(t)
      company?.blend(t)
      fish?.blend(t)
    } else around.dt = 0
    around.time = drawn.time
    for (const f of added) f.frame?.(around.dt, drawn.time)
    stage.weather.advance(seconds)
    stage.setTime(drawn.time, world.day.hour)
    human.pose(drawn.now, around)
    if (mode === 'menu') cameras.portrait(now / 1000, human, resting.yaw! - 2.75, around)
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
      panel.setSpeed(drone.speed)
      atlas.update(drone.camera)
    } else {
      const look = forced ?? {}
      cameras.update(drawn.now, human, look.yaw ?? controls.yaw, look.pitch ?? controls.pitch, around)
    }
    if (fixed) cameras.place(...fixed)
    human.setFirstPerson(!fixed && mode !== 'menu' && mode !== 'photo' && !flying && cameras.insideHead)
    // Shadows, ripples and foam are finest around here.
    focus.copy(flying ? cameras.camera.position : human.centre)
    if (flying) focus.y = Math.min(focus.y, Math.max(0, stage.groundAt(focus.x, focus.z)) + 20)
    stage.diveLight(human.eye, cameras.camera, torch && !flying && drawn.now.mode === 'underwater')
    stage.draw(cameras.camera, focus, around.dt)
    if (shutter) develop()
    if (mode === 'play' && !flying) notice(around.dt)
    const show = debug.record(seconds, performance.now() - began, stage.renderer.info.render)
    const { x, z } = drawn.now.position
    const depth = Math.max(0, stage.waterAt(x, z) - site.terrain.heightAt(x, z))
    if (mode === 'play') sound.update(drawn.now, world, drawn.time, flying ? drone.camera.position : human.eye, human.stepPhase, flying, stage.light.night.value, stage.weather.rain)
    hud.update(drawn.now, depth, drawn.time)
    if (show) debug.print(drawn.now, depth)
  }

  const game: Game = {
    site, stage, environment, settings, controls, cameras, hud, sound, notebook,
    me: ME,
    seed: SEED,
    events: new Events(),
    profile: createProfile(),
    sights: animalSights,
    get world() { return world },
    get swimmer() { return world.swimmers[ME]! },
    get drawn() { return drawn.now },
    get human() { return human },
    get company() { return company },
    get fish() { return fish },
    get mode() { return mode },
    get flying() { return flying },
    get choices() { return choices },
    attach: (...roots) => app.append(...roots),
    drop,
    arrive,
    /** Opens or closes a dialog that holds the world still. */
    halt: (on) => setPlaying(!on),
  }

  const resize = () => {
    stage.resize(window.innerWidth, window.innerHeight)
    cameras.resize(window.innerWidth / Math.max(1, window.innerHeight))
  }
  window.addEventListener('resize', resize)
  resize()
  arrive()
  stage.renderer.setAnimationLoop(frame)
  canvas.classList.add('ready')

  const fill = async () => {
    const loaded = await Company.load(`${PEOPLE}crowd.bin`, SEED, motions, stage.noise, environment, stage)
    await stage.prepare(loaded.object, cameras.camera)
    loaded.enter(SEED, entry())
    company = loaded
    stage.add(loaded)
    gather()
  }
  const animals = async () => {
    const layer = await largeAnimals(site, SEED, stage)
    await stage.prepare(layer.object, cameras.camera)
    stage.add(layer)
    for (const sight of animalSights) atlas.add(sight)
  }
  const stock = async () => {
    const loaded = await Fish.load(`${import.meta.env.BASE_URL}life/${site.info.fishPack ?? 'fish.bin'}`, SEED, site, stage)
    await stage.prepare(loaded.object, cameras.camera)
    fish = loaded
    notebook.include(loaded.residents.map((r) => ({ id: r.id, ...FISH[r.id], where: placeOf(r) })))
    stage.add(loaded)
  }
  const without = (what: string) => (error: unknown) => console.error(`The ${what} could not be loaded.`, error)
  const equip = async () => {
    for (const create of features) {
      const feature = await create(game)
      added.push(feature)
      feature.arrive?.()
    }
  }
  const filled = Promise.all([
    equip().catch(without('game')),
    fill().catch(without('other people')),
    animals().catch(without('larger animals')),
    stock().catch(without('fish')),
  ]).then(() => {})

  start.ready(site, choices, {
    sea() {
      raise()
      arrive()
    },
    entry: arrive,
    company: filled,
    async character(sex) {
      if (!avatars[sex]) {
        const avatar = await fetchAvatar(sex)
        await stage.prepare(avatar.object, cameras.camera)
        avatars[sex] = avatar
      }
      if (choices.character === sex) {
        become(sex)
        settings.character = sex
        saveSettings(settings)
      }
    },
    start: enter,
    drone() {
      fly(true)
      enter()
    },
  })

  // Fetched early so that changing who you are is quick. Choosing them tries again if this fails.
  void filled.then(() => fetchAvatar(first.sex === 'man' ? 'woman' : 'man')).catch(() => {})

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

const STILL: Intent = { forward: 0, strafe: 0, vertical: 0, yaw: 0, pitch: 0, fast: false, stroke: 'freestyle', activity: 'swim' }

function loadAvatar(sex: Sex, motions: Motions, stage: Stage): Promise<Avatar> {
  return Avatar.load(sex, `${PEOPLE}${sex}.bin`, motions, stage.noise)
}

async function boot(place: Place, start: StartScreen): Promise<void> {
  const canvas = document.createElement('canvas')
  canvas.tabIndex = -1
  app.prepend(canvas)
  const gpu = navigator.gpu && await navigator.gpu.requestAdapter().catch(() => null)
  if (!gpu && !document.createElement('canvas').getContext('webgl2')) {
    start.fail('Bluebound needs WebGPU or WebGL 2 to draw the sea. Try turning on hardware acceleration or opening the game in a newer browser.')
    return
  }
  const site = await loadSite(place.id)
  credits = createCredits([...site.info.credits, ...SHARED])
  app.append(credits)
  start.progress(2, 'Building the shore and waves…')
  const stage = new Stage(site, canvas, new URLSearchParams(location.search).has('webgl'))
  const cameras = new CameraRig()
  stage.setQuality(settings.quality)
  const moving = loadMotions(`${PEOPLE}motion.bin`)
  await stage.start(cameras.camera)
  start.progress(3, 'Getting your swimmer ready…')
  const motions = await moving
  const first = await loadAvatar(settings.character, motions, stage)
  await stage.prepare(first.object, cameras.camera)
  // Kept pages would hold on to hundreds of megabytes of a place nobody is at.
  window.addEventListener('pagehide', () => stage.dispose())
  window.addEventListener('pageshow', (e) => e.persisted && location.reload())
  run(start, site, stage, canvas, cameras, { first, motions })
}

if (place && start) {
  document.title = `${place.name} · Bluebound`
  boot(place, start).catch((error: unknown) => {
    console.error(error)
    start.fail(`${place.name} could not be loaded. Check your connection, and that your browser allows WebGL or WebGPU.`)
  })
}
