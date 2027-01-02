import { FISH, LARGE } from '../life/catalogue'
import { ROW, X, Y, Z } from '../life/fish/shoals'
import type { Vec3 } from '../sim/types'
import type { Site } from '../site/site'
import { BRAIN, ELKHORN, FAN } from '../view/reef/caribbean'
import { CELL, Reef } from '../view/reef/reef'
import type { Game } from './game'
import { distance } from './races'

type Point = { x: number; z: number; story: string }
interface Trail { name: string; stops: Point[] }

function route(name: string, points: [number, number, string][]): Trail {
  return { name, stops: points.map(([x, z, story]) => ({ x, z, story })) }
}

const trails: Record<string, Trail> = {
  'hanauma-bay': route('Coral gardens', [
    [-166, -216, 'We’re above a turtle feeding ground. Keep the water over their backs clear so they can breathe.'],
    [-202, -209, 'Here the bottom climbs towards the crest. Look for the last ripples of waves that broke on it.'],
    [-222, -193, 'The gardens narrow here. Small grazers can retreat between the heads when a shadow passes.'],
    [-224, -155, 'Watch the slope towards Cable channel. A change from rock to sand can split a school in two.'],
    [-248, -116, 'The dark patches are worth a second look. A resting turtle can be as still as the rock.'],
    [-205, -104, 'Look across the channel. Fine sand collects in the hollows where the current eases.'],
    [-163, -122, 'Notice how the reef shelters the water on this side. Watch which way the fish face.'],
    [-121, -94, 'These are Ray sands. A ray hunting here can find buried prey without seeing it.'],
  ]),
  'waimea-bay': route('Pinballs to the Point', [
    [182, 188, 'This is the sheltered side of the river mouth. Sand moves out into the bay after rain.'],
    [151, 164, 'Look shoreward at the shallows. A turtle can use the surge to reach algae on the rocks.'],
    [107, 150, 'The shelf at Pinballs lifts the swell. Watch the light pulse across the ledge.'],
    [72, 132, 'The rocks here are grazing grounds. Look for short turf cropped close to the surface.'],
    [33, 111, 'Watch the water over the uneven bottom. The shallow side slows a wave and bends its crest.'],
    [-8, 96, 'Look along the edge. A ledge gives small fish cover with open water just a fin stroke away.'],
    [-54, 104, 'Watch the blue beyond the rock. Passing animals show up in silhouette first.'],
    [-85, 78, 'We’re off the Point. Look back across Pinballs to see how far the shelf reaches.'],
  ]),
  'la-jolla': route('Cove to kelp forest', [
    [-570, 221, 'Look back at the Cove. The cliffs take the force of waves before they reach the beach.'],
    [-540, 199, 'Here the rock shelf broadens. An orange garibaldi may chase much larger fish off its patch.'],
    [-540, 157, 'Look up from the rock. Kelp grows towards the brightest water and spreads out at the top.'],
    [-578, 126, 'Try looking through a gap in the canopy. A kelp bass breaks up its outline with pale patches.'],
    [-620, 109, 'The bottom changes quickly here. Follow the contour with your eyes towards Point La Jolla.'],
    [-654, 78, 'Look across the forest. A holdfast grips rock, while the blades absorb nutrients from the water.'],
    [-697, 58, 'Watch for a clear lane among the fronds. Sea lions can turn sharply using their front flippers.'],
    [-738, 40, 'The forest opens towards deeper water. From here you can see why fish shelter under the canopy.'],
  ]),
}

export function trailAt({ info, terrain }: Site): Trail | undefined {
  if (trails[info.id]) return trails[info.id]
  const signs = info.reef.trail
  if (signs?.length && info.id === 'trunk-bay') {
    const stops = signs.filter((_, i) => i % 2 === 0 && i !== 2).map(({ x, z, title, lines }) => ({ x, z, story: title + '. ' + lines[0] }))
    stops.unshift({ x: -46, z: 111, story: 'Look for the bright sand leading towards Trunk Cay. The darker band ahead marks the underwater trail.' },
      { x: -7, z: 76, story: 'The cay shelters this side from the swell. Watch for fish moving between sand and reef.' })
    return { name: 'Trunk Cay reef trail', stops }
  }
  if (signs?.length) return { name: signs[0]!.title, stops: signs.map(s => ({ ...s, story: s.lines.join(' ') })) }
  for (const r of info.regions) {
    for (const sign of [1, -1]) {
      const stops: Point[] = []
      for (let d = 0; d <= 280; d++) {
        const x = r.x, z = r.z + sign * d
        const depth = -terrain.heightAt(x, z)
        if (depth < 2 || Number.isFinite(terrain.roofAt(x, z))) break
        if (d % 40 === 0) stops.push({ x, z, story: r.name + ' · The bottom here is about ' + Math.round(depth) + ' metres down.' })
      }
      if (stops.length >= 6) return { name: r.name, stops }
    }
  }
}

export function highlight(game: Game, stop: Point, seen: Set<string>) {
  const { swimmer: { position: eye }, fish, stage, site } = game
  let best = Math.min(12, game.murk), sight: { at: Vec3; name: string; note: string } | undefined
  function offer(at: Vec3, entry: { name: string; note: string } | undefined, size: number) {
    if (!entry || seen.has(entry.name)) return
    const d = Math.hypot(distance(eye, at), eye.y - at.y)
    if (d >= best || size < d * 0.035) return
    for (let i = 1; i < 8; i++) {
      const t = i / 8
      if (site.terrain.heightAt(eye.x + t * (at.x - eye.x), eye.z + t * (at.z - eye.z)) > eye.y + t * (at.y - eye.y)) return
    }
    best = d
    sight = { at, name: entry.name, note: entry.note.split(/(?<=\.) /)[0]! }
  }
  for (const animal of game.herd.animals) offer(animal.position, LARGE[animal.species], 1)
  if (fish) {
    const { shoals: s, residents } = fish
    for (let i = 0; i < s.top; i++) {
      if (!s.alive[i]) continue
      const j = i * ROW
      offer({ x: s.now[j + X]!, y: s.now[j + Y]!, z: s.now[j + Z]! }, FISH[residents[s.who[i]!]!.id], s.length[i]!)
    }
  }
  for (const plant of stage.forest?.plants ?? []) {
    if (distance(eye, plant) < best) offer({ ...plant, y: Math.max(plant.y, Math.min(-1, eye.y)) },
      { name: 'Giant kelp', note: 'A gas bladder at the base of each blade lifts it towards the light.' }, 1)
  }
  if (site.info.reef.growth !== 'cold' && stage.ground) {
    const a = Math.floor(eye.x / CELL), b = Math.floor(eye.z / CELL)
    for (let i = a - 1; i <= a + 1; i++) for (let j = b - 1; j <= b + 1; j++) {
      for (const head of Reef.populate(stage.ground, i, j)) {
        const kind = head.kind
        const entry = kind === BRAIN ? { name: 'Brain coral', note: 'The winding grooves shelter rows of tiny feeding polyps.' } :
          kind === ELKHORN ? { name: 'Elkhorn coral', note: 'A broken branch can take root and start a new colony.' } :
          kind === FAN ? { name: 'Sea fan', note: 'The broad side catches food carried by the current.' } :
          kind >= 2 && kind <= 4 ? { name: 'Coral colony', note: 'Tiny algae inside the polyps turn sunlight into food.' } : undefined
        offer({ x: head.x, y: head.y + head.h, z: head.z }, entry, head.r * 2)
      }
    }
  }
  if (sight) seen.add(sight.name)
  return sight ?? { at: { ...stop, y: site.terrain.heightAt(stop.x, stop.z) }, name: '', note: stop.story }
}
