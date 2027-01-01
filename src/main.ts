import { Vector3 } from 'three/webgpu'
import { Controls } from './input/controls'
import { loadSite, type Site } from './site/site'
import { createSwimmer, createWorld, step } from './sim/step'
import type { Environment, Intent, World } from './sim/types'
import { DebugOverlay } from './ui/debug'
import { Hud } from './ui/hud'
import { createCredits, PauseMenu, StartScreen, type Choices } from './ui/menus'
import { loadSettings, saveSettings } from './ui/settings'
import './ui/style.css'
import { CameraRig } from './view/cameras'
import { Human } from './view/character/human'
import { FixedClock, Interpolated } from './view/loop'
import { Stage } from './view/stage'

const ME = 'me'

const app = document.querySelector<HTMLElement>('#app')!
const settings = loadSettings()
let credits: HTMLDialogElement | undefined
const start = new StartScreen(() => credits?.showModal())
app.append(start.root)

function run(site: Site, stage: Stage, canvas: HTMLCanvasElement, cameras: CameraRig): void {
  const environment: Environment = { terrain: site.terrain, sea: site.sea, bounds: site.info.bounds }
  const controls = new Controls(canvas)
  const human = new Human()
  const hud = new Hud()
  const debug = new DebugOverlay()
  const clock = new FixedClock()
  const choices: Choices = { entry: site.info.entries[0]!.id, activity: 'swim' }
  let world: World = createWorld()
  let drawn: Interpolated | undefined
  let playing = false
  let forced: Partial<Intent> | undefined
  let fixed: Parameters<CameraRig['place']> | undefined
  let last = performance.now()
  let density = window.devicePixelRatio

  debug.stats.backend = stage.backend
  stage.scene.add(human.object)
  human.object.visible = false

  const applySettings = () => {
    controls.look = settings
    cameras.reducedMotion = settings.reducedMotion
    saveSettings(settings)
  }
  const setPlaying = (on: boolean) => {
    playing = on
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
      drawn = undefined
      stage.bathers = []
      human.object.visible = false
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

  const place = () => {
    drawn = new Interpolated(world, ME)
    stage.bathers = [drawn.now]
    human.reset()
    cameras.reset()
  }

  const enter = () => {
    const entry = site.info.entries.find((e) => e.id === choices.entry)!
    world = createWorld()
    const swimmer = (world.swimmers[ME] = createSwimmer(ME, entry, environment))
    controls.yaw = swimmer.yaw
    controls.pitch = -0.08
    controls.activity = swimmer.activity = choices.activity
    controls.stroke = swimmer.stroke
    human.object.visible = true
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
    drawn?.remember()
    step(world, { [ME]: { ...controls.read(), ...forced } }, environment)
  }

  const focus = new Vector3()
  const around = { dt: 0, time: 0, groundAt: stage.groundAt, waterAt: stage.waterAt }
  const first = site.info.entries[0]!

  const frame = (now: number) => {
    const began = performance.now()
    const seconds = Math.max(0, (now - last) / 1000)
    last = now
    around.dt = Math.min(seconds, 0.1)
    if (density !== window.devicePixelRatio) {
      density = window.devicePixelRatio
      stage.setDensity()
    }
    if (drawn) {
      if (playing) drawn.blend(clock.advance(seconds, tick))
      else around.dt = 0
      around.time = drawn.time
      stage.setTime(drawn.time)
      const s = drawn.now
      human.pose(s, around)
      const look = forced ?? {}
      cameras.update(s, human, look.yaw ?? controls.yaw, look.pitch ?? controls.pitch, around)
      if (fixed) cameras.place(...fixed)
      human.setFirstPerson(!fixed && cameras.insideHead)
      focus.copy(human.centre)
    } else {
      around.time = now / 1000
      stage.setTime(around.time)
      cameras.drift(around.time, first, around)
      focus.copy(cameras.camera.position)
    }
    stage.draw(cameras.camera, focus, around.dt)
    const show = debug.record(seconds, performance.now() - began, stage.renderer.info.render)
    if (drawn) {
      const { x, z } = drawn.now.position
      const depth = Math.max(0, stage.waterAt(x, z) - site.terrain.heightAt(x, z))
      hud.update(drawn.now, depth)
      if (show) debug.print(drawn.now, depth)
    }
  }

  const resize = () => {
    stage.resize(window.innerWidth, window.innerHeight)
    cameras.resize(window.innerWidth / Math.max(1, window.innerHeight))
  }
  window.addEventListener('resize', resize)
  resize()
  stage.renderer.setAnimationLoop(frame)
  canvas.classList.add('ready')
  start.ready(site, choices, enter)

  if (import.meta.env.DEV) {
    Object.assign(window, {
      bluebound: {
        get world() {
          return world
        },
        get camera() {
          return cameras.camera
        },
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

async function boot(): Promise<void> {
  const canvas = document.createElement('canvas')
  canvas.tabIndex = -1
  app.prepend(canvas)
  const site = await loadSite('hanauma-bay')
  credits = createCredits(site.info.credits)
  app.append(credits)
  const stage = new Stage(site, canvas, new URLSearchParams(location.search).has('webgl'))
  const cameras = new CameraRig()
  stage.setQuality(settings.quality)
  await stage.start(cameras.camera)
  run(site, stage, canvas, cameras)
}

boot().catch((error: unknown) => {
  console.error(error)
  start.fail('The bay could not be loaded. Check your connection, and that your browser allows WebGL or WebGPU.')
})
