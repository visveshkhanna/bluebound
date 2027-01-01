import { Vector3 } from 'three/webgpu'
import type { Sex } from './people/manner'
import { Company } from './people/company'
import { Controls } from './input/controls'
import { loadSite, type Site } from './site/site'
import { createSwimmer, createWorld, step } from './sim/step'
import { type Environment, type Intent, type World } from './sim/types'
import { DebugOverlay } from './ui/debug'
import { Hud } from './ui/hud'
import { createCredits, PauseMenu, StartScreen, type Choices } from './ui/menus'
import { loadSettings, saveSettings } from './ui/settings'
import './ui/style.css'
import { CameraRig } from './view/cameras'
import { Avatar } from './view/character/avatar'
import { loadMotions, type Motions } from './view/character/motion'
import { Fish } from './view/life/fish/fish'
import { FixedClock, Interpolated } from './view/loop'
import { Stage } from './view/stage'

const ME = 'me'
const PEOPLE_CREDIT = 'People and their recorded movement: Microsoft Rocketbox avatar library, © 2020 Microsoft, used under the MIT licence. Changed for this game.'
const FISH_CREDIT = 'Reef fish: made from iNaturalist photographs by Robin White, Dean Hester, Don Loarie, Cricket Raspet, Lee Ismail, Jan Ebr & Ivana Ebrová, Attila Oláh, Louis Imbeau, Alison Copeland, Roger Rittmaster and cello caruso-turiello, used under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), and one in the public domain. Cut out, recoloured and shaped for this game. Each photograph is listed in life/LICENSE.txt.'
/** Decides who is on the beach, what they do, and where the fish are. */
const SEED = 7
const PEOPLE = `${import.meta.env.BASE_URL}people/`

const app = document.querySelector<HTMLElement>('#app')!
const settings = loadSettings()
let credits: HTMLDialogElement | undefined
const start = new StartScreen(() => credits?.showModal())
app.append(start.root)

interface Bodies {
  first: Avatar
  motions: Motions
}

function run(site: Site, stage: Stage, canvas: HTMLCanvasElement, cameras: CameraRig, { first, motions }: Bodies): void {
  const environment: Environment = { terrain: site.terrain, sea: site.sea, bounds: site.info.bounds }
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
  const hud = new Hud()
  const debug = new DebugOverlay()
  const clock = new FixedClock()
  const choices: Choices = { entry: site.info.entries[0]!.id, activity: 'swim', character: first.sex }
  let world: World = createWorld()
  let drawn: Interpolated
  let mode: 'menu' | 'play' | 'pause' = 'menu'
  let forced: Partial<Intent> | undefined
  let fixed: Parameters<CameraRig['place']> | undefined
  let last = performance.now()
  let density = window.devicePixelRatio

  debug.stats.backend = stage.backend
  stage.scene.add(human.object)

  const applySettings = () => {
    controls.look = settings
    cameras.reducedMotion = settings.reducedMotion
    saveSettings(settings)
  }
  const setPlaying = (on: boolean) => {
    mode = on ? 'play' : 'pause'
    clock.reset()
    hud.root.hidden = !on
    if (on) controls.start()
    else controls.stop()
  }
  const pause = new PauseMenu(settings, {
    resume: () => {
      pause.show(false)
      setPlaying(true)
    },
    leave: () => {
      pause.show(false)
      arrive()
      start.show(true)
    },
    credits: () => credits?.showModal(),
    changed: () => {
      applySettings()
      stage.setQuality(settings.quality)
    },
  })
  applySettings()
  app.append(hud.root, debug.root, pause.root)

  const entry = () => site.info.entries.find((e) => e.id === choices.entry)!

  const gather = () => {
    company?.join(drawn.now)
    stage.bathers = company?.bathers ?? [drawn.now]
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
    pause.show(true)
  }
  controls.onZoom = (steps) => cameras.zoom(steps)
  controls.onAction = (action) => {
    if (action === 'debug') debug.toggle()
    if (action === 'camera') {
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
    const mine = mode === 'play' ? { ...controls.read(), ...forced } : { ...STILL, ...resting }
    const go = (others: Record<string, Intent>) => step(world, { ...others, [ME]: mine }, environment)
    if (company) company.tick(world, go)
    else go({})
    fish?.tick(world.time, world.swimmers[ME]!.position)
  }

  const focus = new Vector3()
  const around = { dt: 0, time: 0, groundAt: stage.groundAt, waterAt: stage.waterAt }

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
      const t = clock.advance(seconds, tick)
      drawn.blend(t)
      company?.blend(t)
      fish?.blend(t)
    } else around.dt = 0
    around.time = drawn.time
    stage.setTime(drawn.time)
    human.pose(drawn.now, around)
    if (mode === 'menu') cameras.portrait(now / 1000, human, resting.yaw! - 2.75, around)
    else {
      const look = forced ?? {}
      cameras.update(drawn.now, human, look.yaw ?? controls.yaw, look.pitch ?? controls.pitch, around)
    }
    if (fixed) cameras.place(...fixed)
    human.setFirstPerson(!fixed && mode !== 'menu' && cameras.insideHead)
    focus.copy(human.centre)
    stage.draw(cameras.camera, focus, around.dt)
    const show = debug.record(seconds, performance.now() - began, stage.renderer.info.render)
    const { x, z } = drawn.now.position
    const depth = Math.max(0, stage.waterAt(x, z) - site.terrain.heightAt(x, z))
    hud.update(drawn.now, depth)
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
  const stock = async () => {
    const loaded = await Fish.load(`${import.meta.env.BASE_URL}life/fish.bin`, SEED, site, stage)
    await stage.prepare(loaded.object, cameras.camera)
    fish = loaded
    stage.add(loaded)
  }
  const filled = Promise.all([
    fill().catch((error: unknown) => console.error('The other people could not be loaded.', error)),
    stock().catch((error: unknown) => console.error('The fish could not be loaded.', error)),
  ]).then(() => {})

  start.ready(site, choices, {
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

async function boot(): Promise<void> {
  const canvas = document.createElement('canvas')
  canvas.tabIndex = -1
  app.prepend(canvas)
  const site = await loadSite('hanauma-bay')
  credits = createCredits([...site.info.credits, PEOPLE_CREDIT, FISH_CREDIT])
  app.append(credits)
  const stage = new Stage(site, canvas, new URLSearchParams(location.search).has('webgl'))
  const cameras = new CameraRig()
  stage.setQuality(settings.quality)
  const moving = loadMotions(`${PEOPLE}motion.bin`)
  await stage.start(cameras.camera)
  const motions = await moving
  const first = await loadAvatar(settings.character, motions, stage)
  await stage.prepare(first.object, cameras.camera)
  run(site, stage, canvas, cameras, { first, motions })
}

boot().catch((error: unknown) => {
  console.error(error)
  start.fail('The bay could not be loaded. Check your connection, and that your browser allows WebGL or WebGPU.')
})
