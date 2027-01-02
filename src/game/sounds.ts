import { between, limit, type Mixer } from '../sound/mixer'
import type { Happenings } from './events'
import type { Game, Feature } from './game'
import { ASIDE, aside } from './lookout'

function cry(m: Mixer, { kind, at }: Happenings['cry']) {
  if (m.distance(at) > (kind === 'whistle' ? 175 : kind === 'hoot' ? 95 : 62)) return
  const whistle = kind === 'whistle'
  const to = m.at(m.voices, at, whistle ? 30 : 9)
  if (whistle) {
    m.caption('Lifeguard whistle')
    for (const delay of [0, 0.32]) {
      m.tone(to, 2580, 2710, 0.091, 0.36, delay, 0.31)
      m.tone(to, 2630, 2670, 0.044, 0.32, delay, 0.4)
      m.rush(to, 3200, 0.082, 0.35, delay)
    }
    return
  }
  if (kind === 'hoot') {
    // A rising "yew", drawn out at the top.
    m.caption('A surfer cheers')
    const voice = m.filter(to, 'bandpass', 1250, 0.9)
    const pitch = between(330, 430)
    m.tone(voice, pitch, pitch * 1.75, 0.2, 0.26, 0, 0.2, 'sawtooth')
    m.tone(voice, pitch * 1.75, pitch * 1.6, 0.22, 0.5, 0.2, 0.12, 'sawtooth')
    m.rush(voice, 1900, 0.07, 0.55, 0.05)
    return
  }
  const laugh = kind === 'laugh'
  m.caption(laugh ? 'Laughter' : 'Shouts of alarm')
  if (m.sample(to, kind, laugh ? 0.32 : 0.51, between(0.88, 1.12))) return
  const throat = m.filter(to, 'bandpass', laugh ? 820 : 1100, 1.4)
  const pitch = between(194, 310)
  for (let i = 0; i < (laugh ? 4 : 2); i++) {
    const delay = i * (laugh ? 0.17 : 0.48)
    const f = pitch * between(0.95, 1.18) * (1 - i * 0.045)
    m.tone(throat, f, f * 0.59, laugh ? 0.18 : 0.4, laugh ? 0.24 : 0.68, delay, 0.18, 'sawtooth')
    m.rush(to, 1250, 0.12, 0.21, delay)
  }
}

export function sounds(game: Game): Feature {
  const { sound, events } = game
  sound.site = game.site.info
  const chime = () => {
    if (game.mode === 'play') {
      sound.ui('chime')
      sound.discover?.()
    }
  }
  events.on('seen', e => { if (e.first) chime() })
  events.on('goal', chime)
  events.on('skill', chime)
  events.on('unlocked', chime)
  events.on('race', e => { if (e.finished) chime() })
  events.on('cry', e => { if (sound.active) cry(sound.active, e) })
  events.on('regulator', ({ swimmer, phase, at }) => {
    const m = sound.active
    const own = swimmer === game.me && !game.flying
    if (!m || (!own && m.distance(at) > 22)) return
    const to = own ? m.close : m.at(m.reef, at, 3)
    if (phase === 'in') {
      m.rush(to, 410, 0.27, 0.24)
      m.rush(to, 2170, 0.2, 1.54, 0, 0.41, 1.4)
      m.rush(to, 980, 0.14, 1.75, 0.12, 0.36)
      if (own) m.caption('Regulator hissing')
    } else {
      const clear = phase === 'clear'
      m.bubbles(to, clear ? 1.48 : 1, clear ? 0.42 : 1.63)
      m.rush(to, clear ? 1380 : 285, 0.4, clear ? 0.42 : 1.7)
      if (own) m.caption(clear ? 'Water clearing' : 'Bubbles rising')
    }
  })
  events.on('submerged', () => {
    if (sound.active && !game.flying) sound.body?.inhale(game.swimmer)
  })
  events.on('surfaced', ({ seconds, activity }) => {
    if (sound.active && !game.flying) sound.body?.surface(seconds, activity)
  })
  events.on('struck', ({ swimmer, at, harm }) => {
    const m = sound.active
    if (!m) return
    if (swimmer !== game.me || game.flying) {
      if (m.distance(at) < 40) m.splash(1.1, m.at(m.close, at, 5))
      return
    }
    const power = 0.52 + 0.48 * limit(harm * 3)
    m.caption('Heavy impact')
    m.tone(m.close, 148, 41, 0.42 * power, 0.47, 0, 0.016)
    m.rush(m.close, 440, 1.2 * power, 0.33, 0, 0.02)
    m.rush(m.close, 85, 1.4 * power, 1.2, 0.045)
    m.bubbles(m.close, power, 0.52)
  })
  events.on('noticed', ({ creature, mood }) => {
    const m = sound.active
    const p = mood === 'charge' && game.herd.find(creature)?.position
    if (!m || !p || game.flying) return
    // Swells from its side as it comes.
    const to = m.at(m.close, p, 18)
    m.rush(to, 92, 1.7, 3.4, 0, 0.8)
    m.rush(to, 330, 0.6, 3.1, 0.3, 0.85)
    m.tone(to, 38, 64, 0.5, 3.3, 0, 0.85, 'triangle')
    const left = aside(game.swimmer.position, game.controls.yaw, p)
    m.caption(`Rushing water ${Math.abs(left) < ASIDE ? 'ahead' : Math.abs(left) > 2.3 ? 'behind you' : left > 0 ? 'on your left' : 'on your right'}`)
  })
  events.on('defended', () => sound.splash(0.95))
  return {
    intent(mine) {
      if (sound.active) sound.body?.intent(game.swimmer, mine)
      return mine
    },
    frame() {
      sound.yaw = game.cameras.camera.rotation.y
      sound.fish = game.fish
    },
  }
}
