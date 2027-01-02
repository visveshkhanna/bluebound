import { markings } from '../life/marks'
import { surveys } from '../site/index'
import { addressOf, PLACES } from '../site/places'
import { guest } from './keeping'
import { leaveFor } from '../ui/visit'
import { nameOf } from '../input/keys'
import type { Game } from './game'
import { held } from './travel'
import { distance } from './races'

export const HOME = 'homecoming'
const bay = 'hanauma-bay'
const turtle = 'green-turtle-2'
const sites = [bay, 'fifty-metre-pool', 'la-jolla', bay, bay]
const titles = ['Meet a turtle at Hanauma', 'Swim 25 m in the pool', 'Glide into the La Jolla kelp', 'Recognise your turtle back home', 'Follow the Turtle Passage']
const marks = markings(turtle).description.toLowerCase()
const lane = { x: 1.25, z: -18 }
const forest = { x: -540, z: 150 }

export function homecoming(game: Game) {
  const { profile, site } = game
  const chapter = () => Math.round((profile.goals[HOME]?.progress ?? 0) * 4)
  const active = () => profile.tracked === HOME
  const note = () => profile.familiar?.[bay + ':' + turtle]
  const place = () => PLACES.find(p => p.id === sites[chapter()])!
  const here = () => site.info.id === sites[chapter()]
  const animal = () => game.herd.animals.find(a => a.id === turtle)
  const target = () => chapter() === 1 ? lane : chapter() === 2 ? forest : animal()?.position
  let guiding = false, rest = 0
  const say = (words: string) => {
    game.hud.say('Guide · ' + words, 7)
    game.sound.active?.caption(words)
  }
  function release() {
    if (guiding) game.ahead?.()
    guiding = false
    rest = 0
  }
  function pause() {
    release()
    profile.tracked = 'none'
    game.save()
  }
  function blocked() {
    if (game.guidance) return 'Leave the current outing first.'
    if (game.flying) return 'Land the drone first.'
    if (chapter() === 4 && here() && game.settings.shallow) return 'Turn off Shallows to follow Turtle Passage.'
    if (here() && !game.company?.buddy) return 'Wait for the guide to arrive.'
    return held(game)
  }
  async function go() {
    if (blocked()) return
    const n = chapter()
    profile.tracked = HOME
    game.notebook.habitat.stop()
    game.save()
    if (!here()) {
      if (guest) await game.keepNow?.()
      const to = place()
      leaveFor({ site: to.id, entry: surveys[to.id]!.entries[0]!, activity: 'snorkel', hour: 12 })
      location.assign(addressOf(to, location.search))
      return
    }
    if (n === 4) {
      profile.tracked = 'none'
      game.save()
      game.outings?.find(o => o.id === 'passage')?.go()
      return
    }
    const at = target()
    if (!at) return
    game.play()
    const s = game.swimmer
    game.controls.activity = game.choices.activity = s.activity = 'snorkel'
    if (n === 1) game.drop(lane.x, 7)
    else if (n === 2) game.drop(forest.x, 174)
    else {
      const a = animal()!
      game.cameras.view = 'first'
      game.drop(at.x - 3.2 * Math.sin(a.yaw), at.z - 3.2 * Math.cos(a.yaw))
    }
    game.controls.yaw = s.yaw = Math.atan2(s.position.x - at.x, s.position.z - at.z)
    game.controls.pitch = n === 1 || n === 2 ? -0.24 : Math.atan2(animal()!.position.y - s.position.y, 3.2)
    if (n === 1) profile.goals.laneStart = { progress: 1, done: Date.now() }
    rest = 0
    say(['Remember the spots on this shell. We’ll come back to look for them.',
      'Let’s practise a quiet kick. Follow my line down the lane.',
      'Try that kick here. Swim to the kelp, then stop and drift.',
      'Look for ' + marks + '. Is that our friend?'][n]!)
  }
  function finish(n: number) {
    release()
    profile.goals[HOME] = { progress: (n + 1) / 4, done: n === 3 ? Date.now() : undefined }
    game.save()
    say(['That shell is in your notebook. Let’s practise approaching quietly at the pool.',
      'A steady line saves energy. Now try it among the kelp.',
      'See how the blades keep moving after you stop? Let’s try that quiet approach back home.',
      'There’s ' + note()?.name + ' again! You’ve earned a new route. Join me on Turtle Passage.'][n]!)
  }
  function track(busy: boolean) {
    if (!active() || busy) { release(); return }
    const n = chapter()
    const progress = n / 4
    if (!here() || n === 4) return { name: 'Goals → Homecoming · ' + titles[n], progress }
    const at = target(), s = game.swimmer, p = s.position
    if (!at || s.activity !== 'snorkel' || distance(p, at) > 45 || s.passage || s.crew) {
      release()
      return { name: 'Goals → Homecoming · Meet the guide', progress }
    }
    const d = distance(p, at)
    if (!guiding && (n === 1 || n === 2)) {
      game.ahead?.({ ...at, y: game.environment.sea.level - 0.15 })
      guiding = true
    }
    const afloat = s.mode === 'surface' || s.mode === 'underwater'
    if (n === 2) rest = afloat && d < 4 && s.effort < 0.15 ? rest + 1 : 0
    if ((n === 1 && profile.goals.laneStart?.done && afloat && d < 1.5) || (n === 2 && rest >= 30) ||
        (n === 0 && note()) || (n === 3 && (note()?.times ?? 0) > (profile.totals.homecomingReturn ?? Infinity))) {
      if (n === 2) profile.totals.homecomingReturn = note()?.times ?? 0
      finish(n)
      return { name: 'Goals → Homecoming · ' + titles[n + 1], progress: (n + 1) / 4 }
    }
    const name = n === 1 ? 'Follow the lane to the guide' : n === 2 ? d < 4 ? 'Drift for 3 seconds' : 'Follow the guide to the kelp' :
      (s.mode === 'surface' ? nameOf(game.settings.keys.dive) + ' dip down · ' : '') + nameOf(game.settings.keys.inspect) + ' study · ' + marks
    return { name, progress, at }
  }
  return { active, chapter, pause, go, track, titles, state: () => !here() ? 'Travel' : chapter() === 4 ? 'Earned' : active() ? 'Meet guide' : chapter() ? 'Resume' : 'Begin',
    story: () => blocked() || (!here() ? 'Travel to ' + place().name + ', then choose Homecoming in Goals to meet me.' :
      ['I know a turtle by its shell. Study it or take a photo. Can we find the same one after two trips away?',
        'A quiet approach starts with a steady line. Swim with me to the deep end.',
        'Now use that steady kick in open water. Stop at the kelp and drift for three seconds.',
        'Remember ' + note()?.name + '? Look for ' + marks + '. Study the turtle or take another photograph.',
        'You found the same turtle twice. Come along the route between two feeding grounds.'][chapter()]!) }
}
