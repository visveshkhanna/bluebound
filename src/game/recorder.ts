import type { Mixer } from '../sound/mixer'
import type { Game } from './game'
import { aside } from './lookout'
import { remember } from './finds'

type Source = keyof Mixer['field']

function capture(m: Mixer, source: Source, save: (audio: string) => void, failed: () => void) {
  const output = m.context.createMediaStreamDestination()
  const boost = m.context.createGain()
  boost.gain.value = source === 'Birds' || source === 'Whale song' ? 6 : 2
  const take = new MediaRecorder(output.stream, { audioBitsPerSecond: 96000 })
  let keep = false
  take.ondataavailable = e => {
    if (!keep) return
    if (!e.data.size) return failed()
    const reader = new FileReader()
    reader.onload = () => save(String(reader.result))
    reader.onerror = failed
    reader.readAsDataURL(e.data)
  }
  take.onerror = failed
  take.start()
  m.field[source].connect(boost).connect(output)
  return (done: boolean) => {
    keep = done
    if (take.state !== 'inactive') take.stop()
    m.field[source].disconnect(boost)
    for (const track of output.stream.getTracks()) track.stop()
  }
}

export class Recorder {
  out = false
  private finish?: (keep: boolean) => void
  private started = 0
  private signal = false
  private source?: Source
  private mixer?: Mixer
  private whale = -Infinity
  private fish = -Infinity
  private saved = false
  private meter?: AnalyserNode
  private channel?: AudioNode
  private samples = new Float32Array(2048)
  private peak = 0

  private level(node: AudioNode) {
    if (!this.meter) this.meter = node.context.createAnalyser()
    if (this.channel !== node) {
      this.channel?.disconnect(this.meter)
      node.connect(this.meter)
      this.channel = node
      this.peak = 0
    }
    this.meter.getFloatTimeDomainData(this.samples)
    let peak = this.peak * 0.91
    for (const v of this.samples) peak = Math.max(peak, Math.abs(v))
    this.peak = peak
    const bars = Math.min(10, Math.round(Math.log1p(peak * 500) * 2))
    return '▮'.repeat(bars) + '·'.repeat(10 - bars)
  }

  constructor(private game: Game) {}

  private get body() { return this.game.site.info.waters?.body ?? 'sea' }

  private called(source: Source) { return source === 'Surf' && this.body !== 'sea' ? 'Lapping water' : source }

  stop() {
    this.finish?.(false)
    this.finish = undefined
    this.saved = false
    this.whale = this.fish = -Infinity
    if (this.mixer) {
      this.mixer.listening = undefined
      this.mixer.heard = undefined
    }
    if (this.meter) this.channel?.disconnect(this.meter)
    this.channel = undefined
    this.out = false
  }

  private aim(m: Mixer): Source | undefined {
    const { controls, stage, swimmer, site, choices } = this.game
    const p = swimmer.position
    const now = m.context.currentTime
    if (swimmer.mode === 'underwater') {
      if (!this.game.settings.calmAnimals && now - this.whale < 0.4 && controls.pitch > -0.4) return 'Whale song'
      if (now - this.fish < 4 && controls.pitch < 0.1) return 'Parrotfish'
      if (this.body === 'sea' && controls.pitch < -0.25 && stage.ground.brokenAt(p.x, p.z) > 0.25 && p.y - stage.groundAt(p.x, p.z) < 9) return 'Snapping shrimp'
    } else {
      if (controls.pitch > 0.34) return 'Birds'
      const entry = site.info.entries.find(e => e.id === choices.entry)!
      const sea = { x: p.x + entry.facing[0] - entry.x, z: p.z + entry.facing[1] - entry.z }
      if (Math.abs(aside(p, controls.yaw, sea)) < 1.25) return 'Surf'
    }
  }

  frame() {
    const { game } = this
    const { sound, controls, profile, hud } = game
    const m = sound.active
    if (!m || typeof MediaRecorder === 'undefined') return 'Recording unavailable in this browser'
    this.mixer = m
    m.heard = (source, at) => {
      if (at && Math.abs(aside(game.swimmer.position, controls.yaw, at)) > 1.1) return
      if (source === 'Whale song') this.whale = m.context.currentTime
      if (source === 'Parrotfish') this.fish = m.context.currentTime
      if (source === this.source) this.signal = true
    }
    const target = this.aim(m)
    const held = controls.holding('use')
    const now = m.context.currentTime
    if (!held) this.saved = false
    if (!held || this.source !== target) {
      this.finish?.(false)
      this.finish = undefined
    }
    this.source = target
    m.listening = held ? target : undefined
    if (this.saved) return 'Release to record again'
    if (!target) return game.swimmer.mode === 'underwater' ? this.body === 'sea' ? 'Aim down over reef or towards a singer' : 'Little sings down here. Listen at the surface' : 'Aim out over the water or up for birds'
    const level = this.level(m.field[target])
    if (!held) return this.called(target) + '  ' + level + '  Hold to record'
    if (!this.finish) {
      this.started = now
      this.signal = target === 'Surf'
      const site = game.site.info.id
      const previous = profile.finds
      const failed = () => hud.say('Could not record here. Try another browser.', 4, true)
      try {
        this.finish = capture(m, target, audio => {
          if (profile.finds !== previous) return
          remember(profile, site + '/' + target, { site, at: Date.now(), name: this.called(target), kind: 'sound', audio })
          game.save()
          sound.ui('chime')
          hud.say(this.called(target) + ' saved in Notebook › Finds', 3, true)
        }, failed)
      } catch {
        failed()
        this.stop()
      }
    }
    const elapsed = now - this.started
    if (elapsed >= 3) {
      this.finish?.(this.signal)
      this.finish = undefined
      this.saved = true
      if (!this.signal) hud.say('No call this time. Listen for a bird by day or a fish feeding.', 4, true)
    }
    return this.called(target) + '  ' + level + '  ' + (this.signal ? 'Recording ' : 'Listening ') + Math.ceil(3 - elapsed) + ' s'
  }
}
