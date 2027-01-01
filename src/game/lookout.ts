import { CapsuleGeometry, Mesh, MeshBasicNodeMaterial, Vector3 } from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { turnTo } from '../life/minds/animal'
import { SHADE } from '../view/shadows'
import type { Feature, Game } from './game'

/** Radians from the middle of the picture beyond which something is out of sight. */
export const ASIDE = 0.75
/** Radians that the view turns by itself. */
const NUDGE = 0.17
/** Seconds that a glance lasts, and that pass before the next one at the same animal. */
const GLANCE = 2.8
const AGAIN = 16

/** Radians to the left of where somebody looks at which something lies. */
export const aside = (from: { x: number; z: number }, yaw: number, at: { x: number; z: number }) => turnTo(yaw, Math.atan2(from.x - at.x, from.z - at.z))

/** The outline of a shark one metre long, as the sun sees it. */
function outline() {
  const part = (r: number, long: number, x: number, z: number, turn: number, wide = 1) =>
    new CapsuleGeometry(r, long, 3, 8).rotateX(Math.PI / 2).scale(wide, 0.5, 1).rotateY(turn).translate(x, 0, z)
  return mergeGeometries([
    part(0.1, 0.46, 0, 0.14, 0), part(0.045, 0.36, 0, -0.3, 0),
    part(0.035, 0.2, 0.16, 0.13, -1, 1.4), part(0.035, 0.2, -0.16, 0.13, 1, 1.4),
    part(0.02, 0.14, 0.05, -0.53, -0.6, 1.4), part(0.02, 0.14, -0.05, -0.53, 0.6, 1.4),
  ])
}

/** Turns the swimmer's head, and a little of the view, towards large animals that come near unseen, and sends the shadow of a shark ahead of it. */
export function lookout(game: Game): Feature {
  const { herd, cameras, controls, settings, stage, me } = game
  const heeded = new Map<string, number>()
  let ticks = 0
  let until = 0
  let who: string | undefined
  const shade = new Mesh(outline(), new MeshBasicNodeMaterial())
  shade.layers.set(SHADE)
  shade.castShadow = true
  shade.visible = false
  stage.scene.add(shade)
  const sun = new Vector3()

  /** Sweeps from behind over the bottom in front of the eyes, or over the swimmer where that is too deep to see. */
  const cast = () => {
    shade.visible = false
    if (game.mode !== 'play' || game.flying) return
    const a = herd.animals.find((h) => h.plan === 'charge' && h.blind && h.target === me)
    if (!a) return
    const t = (game.world.time - a.began) / 3
    sun.copy(stage.light.direction.value)
    if (t > 1 || sun.y < 0.15) return
    const { x, y, z } = game.drawn.position
    const { yaw } = controls
    const along = (from: number, to: number) => from + (to - from) * t
    const ground = stage.groundAt(x, z)
    const low = y - ground < 8
    const far = low ? along(-2, 9) : along(-3, 3)
    const at = shade.position.set(x - Math.sin(yaw) * far, 0, z - Math.cos(yaw) * far)
    // On top of the coral rather than between it.
    at.y = low ? stage.groundAt(at.x, at.z) + 0.7 : y
    at.addScaledVector(sun, (y - at.y + 2) / sun.y)
    shade.rotation.y = yaw + Math.PI
    // Larger than life, as one of its own size is lost on broken ground.
    shade.scale.setScalar(Math.min(8, Math.max(4.5, a.length * 2)))
    shade.visible = true
  }

  return {
    arrive() {
      heeded.clear()
      who = undefined
    },
    tick() {
      if (++ticks % 12) return
      const { world, swimmer } = game
      if (world.time > until) who = undefined
      if (who || game.mode !== 'play' || game.flying || swimmer.immersion < 0.25 || swimmer.passage) return
      let nearest = Infinity
      for (const a of herd.animals) {
        const { x, y, z } = a.position
        const gap = Math.hypot(x - swimmer.position.x, y - swimmer.position.y, z - swimmer.position.z) - a.length * 0.4
        const rushed = a.plan === 'charge' && a.target === me
        if (a.length < 1.4 || a.stance || gap > (rushed ? 18 : 6) || gap > nearest) continue
        if (world.time - (heeded.get(a.id) ?? -Infinity) < (rushed ? 5 : AGAIN)) continue
        if (Math.abs(aside(swimmer.position, controls.yaw, a.position)) < ASIDE) continue
        nearest = gap
        who = a.id
      }
      if (!who) return
      heeded.set(who, world.time)
      until = world.time + GLANCE
    },
    frame() {
      const at = who && game.mode === 'play' && !game.flying ? herd.seen(who)?.position : undefined
      game.human.glance = at
      cameras.aside = at && settings.lookRound ? Math.sign(aside(game.drawn.position, controls.yaw, at)) * NUDGE : 0
      cast()
    },
  }
}
