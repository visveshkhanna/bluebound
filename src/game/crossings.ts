import { plan, type Animal } from '../life/minds/animal'
import { Chance } from '../people/chance'
import { TICK } from '../sim/types'
import { NOWHERE } from '../view/life/large/sights'
import { nextBuoy } from './progress'
import type { Feature, Game } from './game'

/** Time is counted only while making way across open water. */
export function crossings(game: Game): Feature {
  const { site, site: { info, terrain }, herd } = game
  const seed = game.seed + 381
  const chance = new Chance(seed)
  let left = 0
  let passing: Animal | undefined
  let last = ''
  const escorted = new Set<string>()
  const school = info.school ?? (info.id === 'trunk-bay' ? 'yellowtailSnapper' : info.id === 'la-jolla' ? 'blacksmith' : 'trevally')

  return {
    arrive() {
      chance.state = seed
      left = chance.between(53, 68)
      passing = undefined
      last = ''
    },
    tick() {
      if (game.mode !== 'play' || game.flying || nextBuoy()) return
      const { swimmer: s, world, fish } = game
      const p = s.position
      if (passing && world.tick % 12 === 0) {
        const dx = passing.position.x - p.x, dz = passing.position.z - p.z
        if (!herd.find(passing.id)) passing = undefined
        else if (Math.hypot(dx, dz, passing.position.y - p.y) < 15) {
          const { yaw } = game.controls
          const side = dx * Math.cos(yaw) - dz * Math.sin(yaw)
          const where = dx * Math.sin(yaw) + dz * Math.cos(yaw) > 0 ? 'behind you'
            : Math.abs(side) < 3 ? 'ahead' : side < 0 ? 'to your left' : 'to your right'
          if (game.settings.hints) game.hud.say((passing.kind === 'turtle' ? 'A turtle ' : 'A ray ') + where, 3)
          passing = undefined
        }
      }
      if (s.ride || s.vitals?.out || (!s.passage && s.crew?.phase !== 'ride' && s.prone < 1)) return
      const speed = Math.hypot(s.velocity.x, s.velocity.z)
      if (speed < 0.8 || (s.effort < 0.1 && !s.powered && s.passage?.phase !== 'helm' && s.crew?.kind !== 'sail')) return
      if (world.tick % 30 !== 0 || site.sea.level - terrain.heightAt(p.x, p.z) < 3) return
      if (info.entries.some(e => Math.hypot(p.x - e.x, p.z - e.z) < 65)) return
      left -= 30 * TICK
      if (left > 0) return
      const yaw = Math.atan2(-s.velocity.x, -s.velocity.z)
      const depth = site.sea.level - terrain.heightAt(p.x, p.z)
      const side = chance.next() < 0.5 ? -1 : 1
      const options: string[] = [school]
      if (info.honu?.length && speed < 5 && p.y > site.sea.level - 6) options.push('Green turtle')
      if (info.eagleRay && depth > 5 && speed < 5) options.push('Eagle ray')
      if (info.id === 'trunk-bay' && !game.settings.calmAnimals && depth < 20) options.push('barracuda')
      const pod = info.offshore && herd.animals.find(a => a.pod && a.plan === 'lane' &&
        Math.hypot(a.position.x - p.x, a.position.z - p.z) < 155)
      if (pod && depth > 8) options.push('dolphins', 'dolphins')
      if (info.id === 'hanauma-bay' && !game.settings.calmAnimals && depth > 10 && p.y < site.sea.level - 0.5) options.push('song')
      const choice = chance.pick(options.length > 1 ? options.filter(o => o !== last || o === school) : options)
      left = chance.between(60, 90)
      if (choice === 'dolphins' && pod) {
        plan(pod, 'visit', world, 55)
        pod.target = s.id
        last = choice
        return
      }
      if (choice === 'song' && game.sound.offshoreSong()) {
        last = choice
        return
      }
      if (choice === 'Green turtle' || choice === 'Eagle ray') {
        const a = herd.pass(world, choice, p, yaw, speed, side)
        if (a) {
          passing = a
          if (!escorted.has(choice)) {
            game.sights.push({ name: choice, size: a.length, where: () => herd.visitor(choice)?.position ?? NOWHERE })
            escorted.add(choice)
          }
          last = choice
          return
        }
      }
      const kind = choice === 'barracuda' ? choice : school
      if (fish?.shoals.stream(kind, p, yaw, speed, chance)) last = kind
      else left = chance.between(5, 10)
    },
  }
}
