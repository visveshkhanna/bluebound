import { CylinderGeometry, DoubleSide, Mesh, MeshStandardNodeMaterial, Vector3 } from 'three/webgpu'
import { Response, gatherLine } from './response'
import { staysDry } from '../people/cast'
import { createDuty } from '../people/lifeguard'
import type { Person } from '../people/crowd'
import type { Animal } from '../life/minds/animal'
import { reachOf } from '../sim/tide'
import { TICK } from '../sim/types'
import { gullGeometry } from '../view/shore/birds'
import { beachObject } from '../view/finds'
import { remember } from './finds'
import type { Game } from './game'
import { lengthIn } from '../ui/units'
import { aside } from './lookout'
import { direction, distanceTo, offerUse } from './use'

export function safeCall(distance: number, lion: boolean, rushed: boolean, angle: number) {
  if (distance < (lion ? 46 : 5)) return 'Back away and give it room'
  if (rushed) return 'Slow down and wait for it to settle'
  if (Math.abs(angle) > 0.6) return 'Turn towards the orange float'
  return ''
}

export class Rescue {
  private net?: Mesh
  private bird?: Mesh
  private lifted = 0
  private readonly exit = new Vector3()
  private helper?: Person
  private backup?: Person
  private team?: Response
  private readonly standby = new Vector3()
  private readonly grasp = new Vector3()
  private readonly loose = new Vector3()
  private readonly liftedFrom = new Vector3()
  private alongside = 0
  private gullCall = false
  private flank: number | undefined
  private animal?: Animal
  private next = 0
  private engaged = false
  private held = 0
  private called = 0
  private retry = 0
  private worker?: Person
  private ready = 0
  private readonly snag = beachObject('Snag')
  private readonly float = beachObject('Buoy')
  private readonly cord = new Mesh(new CylinderGeometry(0.012, 0.012, 1, 5), new MeshStandardNodeMaterial({ color: '#bbb899' }))
  private readonly up = new Vector3(0, 1, 0)
  private readonly delta = new Vector3()
  hint = ''

  constructor(private game: Game) {
    game.stage.scene.add(this.snag, this.float, this.cord)
    const use = () => {
      this.engaged = true
      if (game.controls.activity === 'surf') game.controls.activity = game.choices.activity = 'swim'
      game.sound.ui('confirm')
    }
    offerUse(game, () => {
      if (!this.following) return
      if (this.bird?.visible && !this.lifted) {
        const distance = distanceTo(game, this.exit)
        if (distance <= 1.7) return { distance, label: this.hint, use }
      }
      const a = this.animal
      if (!a || this.called || !this.hint) return
      const distance = distanceTo(game, a.position)
      if (distance > this.range(a)) return
      return { distance, label: this.hint, use }
    })
    game.rescueCall = () => ({
      call: this.bird?.visible && !this.lifted ? 'Gull' : this.animal?.species ?? '',
      reported: !!this.animal && !!this.called,
    })
    game.startRescue = (species, reported) => {
      if (!this.begin(species)) return false
      if (reported && this.animal) this.called = game.world.time || TICK
      return true
    }
  }

  get following() {
    const { profile, guidance, hud } = this.game
    const id = profile.tracked
    return !guidance && !hud.raceTarget && (!id || id === 'none' || id === 'release' || profile.goals[id]?.done)
  }

  private sendHome() {
    this.team?.recall()
    for (const person of [this.helper, this.backup]) {
      const duty = person?.duty
      if (!person || !duty?.wildlife) continue
      person.gesture = undefined
      duty.wildlife = undefined
      if (duty.stage !== 'down') duty.stage = 'back'
    }
    this.helper = this.backup = undefined
    this.worker = undefined
    this.alongside = 0
    this.flank = undefined
  }

  private sendHelp(at: Vector3 | Animal['position']) {
    const crowd = this.game.company?.crowd
    if (!crowd) return
    const gap = (p: Person) => Math.hypot(p.body.position.x - at.x, p.body.position.z - at.z)
    const guard = crowd.people.find(p => p.member.guard && !p.away && p.duty && !p.duty.guest)
    const volunteers = crowd.people.filter(p => !p.away && !p.surf && !p.outing && !p.duty && !staysDry(p.member))
      .sort((a, b) => gap(a) - gap(b))
    this.helper = volunteers[0] ?? guard
    this.backup = guard === this.helper ? undefined : guard ?? volunteers[1]
    for (const person of [this.helper, this.backup]) {
      if (!person) continue
      if (!person.duty) {
        person.doing = 'help'
        person.duty = createDuty('out')
      }
      person.tasks = []
      if (this.bird?.visible) {
        const a = this.bird.rotation.y
        const along = person === this.helper ? -2 : 2
        const x = at.x + 5 * Math.sin(a) + along * Math.cos(a)
        const z = at.z + 5 * Math.cos(a) - along * Math.sin(a)
        person.duty.wildlife = { x, y: this.game.stage.groundAt(x, z), z }
      } else person.duty.wildlife = at
      person.duty.stage = person.lifted ? 'down' : 'out'
      person.duty.since = this.game.world.time
      if (person.member.guard && !this.bird?.visible) this.team?.launch(person)
    }
    if (this.helper) crowd.cry('whistle', this.helper)
  }

  reset() {
    this.sendHome()
    this.game.liftingNet = false
    if (this.bird) this.bird.visible = false
    this.engaged = false
    this.gullCall = false
    this.lifted = 0
    this.next = this.game.world.time + 240
    if (this.animal) this.animal.snagged = false
    this.animal = undefined
    this.hint = ''
    this.held = this.called = this.ready = this.retry = 0
  }

  private begin(species?: string) {
    const { game } = this
    const local = game.herd.animals.filter(a => ['turtle', 'lion', 'eagle', 'stingray'].includes(a.kind) && (!species || a.species === species))
    const info = game.site.info
    if (info.birds?.some(b => b.kind === 'gull') && (species === 'Gull' || (!species && (!local.length || game.choices.entry === 'shores')))) {
      this.reset()
      if (!this.bird) {
        this.bird = new Mesh(gullGeometry(), new MeshStandardNodeMaterial({ side: DoubleSide, vertexColors: true }))
        this.net = beachObject('Net')
        game.stage.join(this.bird)
        game.stage.join(this.net)
      }
      const e = info.entries.find(entry => entry.id === game.choices.entry)!
      const a = Math.atan2(e.x - e.facing[0], e.z - e.facing[1])
      const x = Math.cos(a), z = -Math.sin(a)
      // Far enough up the beach that the tide does not reach the net.
      const { tide, sea } = game.environment
      const high = (tide ? reachOf(tide) : sea.level) + 0.2
      const inland = (d: number) => ({ x: e.x + d * Math.sin(a), z: e.z + d * Math.cos(a) })
      const props = game.company?.crowd?.props ?? []
      const clear = (d: number, side: number) => {
        const from = inland(d)
        for (let i = 0; i <= 6; i++) {
          const px = from.x + (side + i) * x, pz = from.z + (side + i) * z
          if (game.stage.groundAt(px, pz) < high || props.some(p => Math.hypot(p.x - px, p.z - pz) < 4)) return false
        }
        return true
      }
      let back = 0, side = 5
      search: for (; back < 40; back++) {
        for (const offset of [5, -11, 12, -18, 19, -25, 26, -32]) {
          if (!clear(back, offset)) continue
          side = offset
          break search
        }
      }
      const from = inland(back)
      this.exit.set(from.x + side * x, 0, from.z + side * z)
      this.exit.y = game.stage.groundAt(this.exit.x, this.exit.z) + 0.1
      const p = this.bird.position.set(from.x + (side + 6) * x, 0, from.z + (side + 6) * z)
      p.y = game.stage.groundAt(p.x, p.z) + 0.24
      this.bird.rotation.y = a
      this.bird.visible = true
      this.loose.copy(p)
      this.sendHelp(this.loose)
      this.gullCall = true
      return true
    }
    const a = local.sort((a, b) => distanceTo(game, a.position) - distanceTo(game, b.position))[0]
    if (!a) return false
    this.reset()
    this.animal = a
    a.snagged = true
    game.hud.say(a.species + ' trailing a float. Keep clear and call the rescue team.', 5, true)
    game.sound.active?.caption('A call from the shore')
    game.sound.ui('confirm')
    return true
  }

  private range(a: Animal) { return a.kind === 'lion' ? 95 : 28 }

  get gesture() {
    if (this.held > 0 && !this.called) return this.bird?.visible ? 'gather' : 'film'
  }

  get target() { return this.bird?.visible ? this.exit : undefined }

  get since() { return this.game.world.time - Math.min(1.52, this.held) }

  get destination() {
    if (this.bird?.visible && !this.lifted) return { name: 'Loose net', at: this.exit }
    if (this.animal) return { name: 'Orange float', at: this.animal.position }
  }

  private look(at: { x: number; y: number; z: number }) {
    const { controls, swimmer, settings } = this.game
    if (settings.reducedMotion || this.game.guidance) return
    this.game.cameras.watch(at, this.bird?.visible ? 0.2 : 2.5, this.bird?.visible ? Infinity : 3.8, this.flank)
    const p = swimmer.position
    controls.yaw += aside(p, controls.yaw, at) * 5 * TICK
    const pitch = Math.atan2(at.y - p.y - (this.bird?.visible ? 1.5 : 0), Math.hypot(at.x - p.x, at.z - p.z))
    controls.pitch += (Math.max(-0.55, pitch) - controls.pitch) * 5 * TICK
  }

  private openNet(free: boolean) {
    const { game, exit } = this
    const { world, swimmer, controls, profile, sound } = game
    const bird = this.bird!
    if (this.lifted) {
      const t = world.time - this.lifted
      game.liftingNet = t < 3
      if (game.liftingNet) this.look(bird.position)
      else if (this.helper || this.backup) this.sendHome()
      bird.position.y += TICK * Math.min(3, t * 2)
      bird.translateZ(-TICK * Math.min(8, t * 4))
      bird.rotation.z = 0.15 * Math.sin(4 * t)
      if (t > 45) bird.visible = false
      return
    }
    const near = distanceTo(game, exit) <= 1.7
    const v = swimmer.velocity
    if (Math.hypot(v.x, v.z) > 1.6) this.ready = world.time + 0.6
    const calm = world.time >= this.ready
    bird.rotation.z = (calm ? 0.03 : 0.24) * Math.sin(world.time * 9)
    this.held = near && calm && free && controls.holding('use') && !swimmer.vitals?.out ? this.held + TICK : 0
    game.liftingNet = this.held > 0
    if (game.liftingNet) this.look(bird.position)
    this.hint = !near ? 'Loose net · ' + direction(game, exit) : !calm ? 'Stand still by the loose end' : 'Hold to lift net · ' + Math.ceil(2 - this.held) + ' s'
    if (this.held < 2) return
    this.liftedFrom.copy(this.float.position)
    this.lifted = world.time
    this.next = Infinity
    this.held = 0
    this.hint = ''
    const site = game.site.info.id
    remember(profile, site + '/help/Gull', { site, at: Date.now(), name: 'Gull', kind: 'help' })
    game.save()
    sound.active?.caption('Wings beating')
    sound.ui('chime')
    game.hud.say('A clear way out. Watch the gull take off.', 4, true)
  }

  tick(free: boolean) {
    const { game } = this
    this.checkAnimal()
    const { world, controls, swimmer, profile, hud, sound } = game
    if (game.mode !== 'play' || game.flying) return
    if (game.company?.crowd !== this.team?.crowd) {
      this.team?.dispose()
      this.team = game.company?.crowd ? new Response(game) : undefined
    }
    this.team?.step()
    if (!controls.holding('use') || !free) this.engaged = false
    if (this.bird?.visible) {
      const ashore = swimmer.mode === 'walk' && !swimmer.passage && !swimmer.crew && !swimmer.ride
      if (this.gullCall && this.following && free && (ashore || distanceTo(game, this.exit) < 35)) {
        this.gullCall = false
        game.hud.say('A gull is penned in by a fallen net. Lift the loose end well away from the bird.', 5, true)
      }
      if (this.gullCall && profile.tracked !== 'release') return
      return this.openNet(this.engaged)
    }
    const a = this.animal
    if (!a) {
      if (this.next === Infinity) return
      const requested = profile.tracked === 'release' && !profile.goals.release?.done
      if (this.following && (world.time >= this.next || (requested && world.time > 2))) {
        this.next = Infinity
        if (!this.begin() && requested) {
          hud.say('No wildlife rescue calls at this place. Try a coastal bay.', 5)
          profile.tracked = undefined
        }
      }
      return
    }
    const distance = distanceTo(game, a.position)
    const ray = a.kind === 'eagle' || a.kind === 'stingray'
    if (this.called) {
      const gapTo = (p: Person) => Math.hypot(p.body.position.x - a.position.x, p.body.position.z - a.position.z, (p.body.position.y ?? 0) - a.position.y)
      const responders = [this.helper, this.backup].filter((p): p is Person => !!p && !p.away && (p.duty?.wildlife === a.position || p.duty?.wildlife === this.standby))
      const nearest = this.worker && responders.includes(this.worker) && gapTo(this.worker) <= 2.5
        ? this.worker : responders.sort((p, q) => gapTo(p) - gapTo(q))[0]
      const room = distance < (a.kind === 'lion' ? 46 : 5) ? 'Back up' : 'Keep clear'
      if (!nearest || gapTo(nearest) > 2.5 || nearest !== this.worker) {
        if (this.worker?.gesture === 'gather') this.worker.gesture = undefined
        this.alongside = 0
        this.flank = undefined
        this.worker = nearest
      }
      if (!nearest) {
        this.hint = 'Waiting for an available responder · ' + room
        if (world.time >= this.retry) {
          this.sendHome()
          this.sendHelp(a.position)
          this.retry = world.time + 3
        }
        return
      }
      const gap = gapTo(nearest)
      nearest.duty!.wildlife = a.position
      const other = responders.find(p => p !== nearest)
      if (other && gap < 9 && other.duty!.wildlife !== this.standby) {
        const { x, z } = nearest.body.position
        const angle = Math.atan2(x - a.position.x, z - a.position.z)
        this.standby.copy(a.position)
        this.standby.x += 4.8 * Math.sin(angle)
        this.standby.z += 4.8 * Math.cos(angle)
        other.duty!.wildlife = this.standby
      }
      if (gap > 2.5) {
        const wait = responders.length > 1 ? 'Backup on the way' : 'Approaching'
        this.hint = `Responder · ${lengthIn(gap, game.settings.units)} away · ${wait} · ${room}`
        return
      }
      if (this.flank === undefined) {
        const { x, z } = nearest.body.position
        const angle = Math.atan2(x - a.position.x, z - a.position.z)
        const side = (swimmer.position.x - x) * Math.cos(angle) - (swimmer.position.z - z) * Math.sin(angle)
        // Look across the hands from the responder's side of the line.
        this.flank = angle - Math.PI / 2 + (side < 0 ? -1 : 1) * Math.PI / 3
      }
      if (distance <= this.range(a) && this.following) this.look(a.position)
      if (!game.company?.figure(nearest.id)) {
        this.hint = 'Look towards the orange float to watch the rescue'
        return
      }
      this.hint = 'Rescue team working · ' + Math.ceil(5 - this.alongside) + ' s · ' + room
      this.grasp.copy(a.position)
      const hand = nearest.body.position
      this.grasp.x += (hand.x - a.position.x) * 0.28
      this.grasp.z += (hand.z - a.position.z) * 0.28
      this.grasp.y += 0.23 + 0.05 * Math.sin(world.time * 8) + Math.max(0, this.alongside - 3.5) * 0.45
      gatherLine(nearest, this.grasp, world.time, this.alongside)
      this.alongside += TICK
      if (this.alongside < 5) return
      this.sendHome()
      a.snagged = false
      this.animal = undefined
      this.hint = ''
      this.next = Infinity
      const site = game.site.info.id
      remember(profile, site + '/help/' + a.species, { site, at: Date.now(), name: a.species, kind: 'help' })
      game.save()
      sound.ui('chime')
      if (this.following) hud.say('Team report · ' + (ray ? 'Hook removed' : 'Line removed') + '. Watch the ' + a.species.toLowerCase() + ' move freely again.', 5, true)
      else hud.toast({ title: a.species, text: 'Released by the rescue team' })
      return
    }
    if (!this.following) {
      this.held = 0
      this.hint = ''
      return
    }
    const v = swimmer.velocity
    if (Math.hypot(v.x, v.z) > 1.5 || a.mood === 'flee') this.ready = world.time + 1
    const blocked = safeCall(distance, a.kind === 'lion', world.time < this.ready, aside(swimmer.position, controls.yaw, a.position))
    const near = distance <= this.range(a)
    const watching = this.engaged && near && !blocked && controls.holding('use') && !swimmer.vitals?.out
    this.held = watching ? this.held + TICK : 0
    const sign = (ray ? 'Hooked ' : 'Tangled ') + a.species.toLowerCase() + ' · '
    this.hint = !near ? (profile.tracked === 'release' ? 'Orange float · ' + direction(game, a.position) : '')
      : sign + (blocked ? blocked + ' · ' + direction(game, a.position) : 'Hold to report location · ' + Math.ceil(2 - this.held) + ' s')
    if (this.held >= 2) {
      this.called = world.time
      this.sendHelp(a.position)
      hud.say('Location received. Stay back while trained responders free it.', 5, true)
      sound.active?.caption('Radio confirms location')
      sound.ui('confirm')
    }
  }

  private checkAnimal() {
    if (this.animal && this.game.herd.find(this.animal.id) !== this.animal) this.reset()
  }

  frame(hand?: Vector3) {
    this.checkAnimal()
    const a = this.animal
    if (this.net) this.net.visible = false
    this.snag.visible = this.float.visible = this.cord.visible = !!a
    if (this.bird?.visible && (!this.lifted || this.game.world.time - this.lifted < 1)) {
      const t = this.lifted ? 2 + this.game.world.time - this.lifted : this.held
      const p = this.grasp.copy(this.loose).lerp(this.exit, Math.max(0, t - 1) / 2)
      this.snag.visible = this.cord.visible = this.float.visible = true
      this.snag.scale.setScalar(1.6)
      this.snag.rotation.set(0, 0, 0)
      if (!this.lifted) {
        this.float.position.copy(t >= 0.74 && hand ? hand : this.exit)
      } else this.float.position.lerpVectors(this.liftedFrom, this.exit, Math.min(1, t - 2))
      this.snag.position.copy(this.float.position)
      this.snag.scale.multiplyScalar(Math.min(1, 3 - t))
      this.float.scale.setScalar(Math.min(1, 3 - t))
      this.cord.position.lerpVectors(p, this.float.position, 0.5)
      this.delta.subVectors(p, this.float.position)
      const net = this.net!
      net.visible = true
      net.position.copy(this.cord.position)
      net.scale.z = this.delta.length()
      net.lookAt(p)
      this.cord.scale.y = this.delta.length()
      this.cord.quaternion.setFromUnitVectors(this.up, this.delta.normalize())
      return
    }
    if (!a) return
    this.float.scale.setScalar(1)
    const body = this.game.herd.seen(a.id) ?? a
    const p = this.snag.position.copy(body.position)
    this.snag.rotation.set(0.6, body.yaw, 0.2)
    this.snag.scale.setScalar(body.length * 1.1)
    const at = this.float.position.set(p.x - 0.8 * Math.sin(body.yaw), p.y, p.z - 0.8 * Math.cos(body.yaw))
    at.y = Math.max(p.y, this.game.stage.waterAt(at.x, at.z), this.game.stage.groundAt(at.x, at.z) + 0.1)
    const drawn = Math.min(1, Math.max(0, (this.alongside - 3.5) / 1.5))
    if (this.alongside > 0) p.lerp(this.grasp, Math.min(1, this.alongside))
    this.snag.scale.multiplyScalar(1 - drawn * 0.88)
    at.lerp(p, drawn)
    this.cord.position.lerpVectors(p, at, 0.5)
    this.delta.subVectors(at, p)
    this.cord.scale.y = this.delta.length()
    this.cord.quaternion.setFromUnitVectors(this.up, this.delta.normalize())
  }
}
