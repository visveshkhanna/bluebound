import { shift } from './sim/day'
import { clockFace, DaylightControls } from './ui/daylight'
import { BaySound } from './sound/bay'
import { watchLayout } from './input/keys'
import { createBoat, point } from './sim/boat'
import { Vector3 } from 'three/webgpu'
import type { Sex } from './people/manner'
import { Company } from './people/company'
import { Controls } from './input/controls'
import { addressOf, placeIn, type Place } from './site/places'
import { loadSite, quietOf, swellOf, type Site } from './site/site'
import { clearSeaLions } from './life/large/cove'
import { forage } from './life/large/stingray'
import { glide } from './life/large/ray'
import { honu } from './life/large/honu'
import { AFLOAT, createSwimmer, createWorld, LIE_DOWN, step, within } from './sim/step'
import { type Environment, type Intent, type World } from './sim/types'
import { Atlas, type Sight } from './ui/atlas'
import { SHARED } from './ui/credits'
import { DebugOverlay } from './ui/debug'
import { DronePanel, type DronePlace } from './ui/drone'
import { Hud } from './ui/hud'
import { createCredits, PauseMenu, StartScreen, type Choices } from './ui/menus'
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
import { Stage } from './view/stage'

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
  const clock = new FixedClock()
  const choices: Choices = { sea: 0, entry: site.info.entries[0]!.id, activity: 'swim', character: first.sex }
  let world: World = createWorld()
  const droneLight = new DaylightControls(() => world.day)
  const pauseLight = new DaylightControls(() => world.day)
  let torch = false
  let fleet: Fleet
  let drawn: Interpolated
  let mode: 'menu' | 'play' | 'pause' = 'menu'
  let forced: Partial<Intent> | undefined
  let fixed: Parameters<CameraRig['place']> | undefined
  let last = performance.now()
  let density = window.devicePixelRatio

  debug.stats.backend = stage.backend
  stage.scene.add(human.object)

  const applySettings = () => {
    document.documentElement.style.fontSize = settings.textSize * 100 + '%'
    panel.showKeys(settings.keys, settings.hints)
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
    pause.refresh()
  })
  app.append(hud.root, atlas.root, panel.root, debug.root, pause.root)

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
    setPlaying(false)
    pauseLight.refresh()
    pause.show(true)
  }
  controls.onZoom = (steps) => (flying ? drone.zoom(steps) : cameras.zoom(steps))
  controls.onAction = (action) => {
    if (action === 'drone') return fly(!flying)
    if (action === 'debug') debug.toggle()
    if (action === 'earlier' || action === 'later') {
      shift(world.day, action === 'later' ? 0.5 : -0.5)
      if (!flying) hud.say(clockFace(world.day.hour))
    }
    if (flying) return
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
    const mine = mode === 'play' && flying ? { ...STILL, yaw: world.swimmers[ME]!.yaw, ...forced } : mode === 'play' ? { ...controls.read(), ...forced } : { ...STILL, ...resting }
    const pilot = world.swimmers[ME]!
    const heading = pilot.yaw
    const go = (others: Record<string, Intent>) => step(world, { ...others, [ME]: mine }, environment)
    if (company) company.tick(world, go)
    else go({})
    if (site.info.seaLions) clearSeaLions(site.info.seaLions, site, world)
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
    if (mode !== 'pause') {
      const t = clock.advance(seconds, tick, flying ? rate : 1)
      drawn.blend(t)
      fleet.blend(t)
      company?.blend(t)
      fish?.blend(t)
    } else around.dt = 0
    around.time = drawn.time
    stage.setTime(drawn.time, world.day.hour)
    human.pose(drawn.now, around)
    if (mode === 'menu') cameras.portrait(now / 1000, human, resting.yaw! - 2.75, around)
    else if (flying) {
      if (mode === 'play') drone.update(Math.min(seconds, 0.1), controls.read())
      droneLight.refresh()
      panel.setSpeed(drone.speed)
      atlas.update(drone.camera)
    } else {
      const look = forced ?? {}
      cameras.update(drawn.now, human, look.yaw ?? controls.yaw, look.pitch ?? controls.pitch, around)
    }
    if (fixed) cameras.place(...fixed)
    human.setFirstPerson(!fixed && mode !== 'menu' && !flying && cameras.insideHead)
    // Shadows, ripples and foam are finest around here.
    focus.copy(flying ? cameras.camera.position : human.centre)
    if (flying) focus.y = Math.min(focus.y, Math.max(0, stage.groundAt(focus.x, focus.z)) + 20)
    stage.diveLight(human.eye, cameras.camera, torch && !flying && drawn.now.mode === 'underwater')
    stage.draw(cameras.camera, focus, around.dt)
    const show = debug.record(seconds, performance.now() - began, stage.renderer.info.render)
    const { x, z } = drawn.now.position
    const depth = Math.max(0, stage.waterAt(x, z) - site.terrain.heightAt(x, z))
    if (mode === 'play') sound.update(drawn.now, world, drawn.time, flying ? drone.camera.position : human.eye, human.stepPhase, flying, stage.light.night.value)
    hud.update(drawn.now, depth, drawn.time)
    if (show) debug.print(drawn.now, depth)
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
    stage.add(loaded)
  }
  const without = (what: string) => (error: unknown) => console.error(`The ${what} could not be loaded.`, error)
  const filled = Promise.all([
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
