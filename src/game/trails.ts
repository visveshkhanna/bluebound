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

export const passage = route('Turtle Passage', [
  [-166, -216, 'Here is the shell we came back for. Let the turtle choose how close to swim.'],
  [-181, -191, 'Watch for grazed patches where the rock looks almost bare.'],
  [-204, -163, 'Look back. The blue gap marks the channel between the gardens.'],
  [-223, -142, 'Leave a clear path overhead. Turtles come up for air even while resting.'],
  [-248, -116, 'This is the second feeding ground. See how the ledge shelters the water?'],
  [-220, -101, 'From here you can see both sides of the channel. Next time, lead the way.'],
])

const trails: Record<string, Trail> = {
  'sand-harbor': route('Boulder garden', [
    [-408, 302, 'These granite boulders were rounded where they lie by frost, rain and waves. Look for the gaps beneath them.'],
    [-395, 266, 'Crayfish shelter under the stones by day. Look for a pair of claws at the edge of the shade.'],
    [-389, 226, 'Small redsides keep to the rocks, where trout find them harder to catch. Hold still and let them come back.'],
    [-392, 182, 'Here the slope faces the open lake. Look west for a change from turquoise to deep blue.'],
    [-373, 145, 'We’re rounding the Point. Look along the line where sunlit rock drops away.'],
    [-373, 103, 'Watch the changing light on the sand. Ripples at the surface act like moving lenses.'],
    [-411, 130, 'Look back towards shore. Even in clear water the warm colours fade first.'],
    [-434, 166, 'The drop-off lies to the north. Notice how much less of the lake bed you can see out there.'],
  ]),
  'ginnie-springs': route('Across two waters', [
    [186, 57, 'We’re over Devil’s Ear. Blue water wells up below, and the brown river slides over the top.'],
    [196, 28, 'Hold out a hand and watch its colour. The brown comes from leaves steeped in the swamp, like tea.'],
    [180, 2, 'Feel how the river carries you here. Close to the bottom it runs slower, so fish rest down there.'],
    [178, -28, 'We’re crossing to the far bank. Aim a little upstream and let the current bring you round.'],
    [207, -57, 'Twin Spring is out of the current. Manatees come here when the river turns cold.'],
    [186, -36, 'Look back at the eelgrass. The long leaves all point the way the water goes.'],
    [148, -50, 'The outside of a bend is the deepest part. The river digs here and drops its sand on the other side.'],
    [102, -74, 'The fallen trees by the left bank belong to the turtles. Keep low and quiet and they will stay.'],
  ]),
  'neko-harbour': route('Along the ice', [
    [-46, -36, 'Breathe out slowly and let the cold settle. Your suit is full of air, so you float high.'],
    [-4, -58, 'Look down. The stones were carried here inside the glacier and dropped as it melted.'],
    [28, -72, 'Listen. The small ice around us hisses as old air escapes. Push it aside with an open hand.'],
    [56, -62, 'Brown weeds lie along the bottom here. Look between them for red sea stars.'],
    [84, -52, 'The edge of the sea ice. Never swim beneath it without a line. Ours leads to a hole.'],
    [96, -84, 'Look along the underside. Small algae grow there, and krill come to graze on them.'],
    [62, -104, 'Hang still and look out into the blue. Penguins pass here as fast as birds.'],
    [26, -118, 'Look back at the glacier. Stay well away from its front, as ice falls without warning.'],
  ]),
  'fifty-metre-pool': route('First breaths', [
    [1.25, 14, 'Stop and float here. Breathe slowly and keep your shoulders loose.'],
    [1.25, -22, 'The floor slopes away. Look back along the stripe to see where the shallow end begins.'],
    [1.25, 14, 'Watch the ripples on the floor. Try keeping your head still for the next length.'],
    [1.25, -22, 'The pool is five metres deep here. Float still and watch the light move across the wall.'],
    [1.25, 14, 'Check the lane line. A smooth kick leaves fewer bubbles behind your fins.'],
    [1.25, -22, 'Notice the end marking. It gives you time to turn before you reach the wall.'],
    [1.25, 14, 'One length left. Slow your kick and see how far you glide on each stroke.'],
    [1.25, -22, 'Look back down the lane. A steady line saves a surprising number of strokes.'],
  ]),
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
  if (trails[info.id] ?? info.trail) return trails[info.id] ?? info.trail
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
    if (distance(eye, plant) < best) offer({ ...plant, y: Math.max(plant.y, Math.min(site.sea.level - 1, eye.y)) },
      { name: 'Giant kelp', note: 'A gas bladder at the base of each blade lifts it towards the light.' }, 1)
  }
  if (site.info.reef.cover > 0 && site.info.reef.growth !== 'cold' && stage.ground) {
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
